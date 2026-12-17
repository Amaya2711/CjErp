/*
  Logistica de equipos - x DESPACHAR: "Actualizar stock" cuando el libro (StockSaldo) no tiene stock en Despachado.
  PV: NO ejecutado ni probado contra la BD. Requiere 01-05 (sp_Stock_Mover) y 25 (despacho).

  Caso: una solicitud del sistema nuevo (CabSolicitud.IdWeb = 1) esta en estado 3/4 pero el libro no tiene la cantidad en el bucket Despachado
  (aprobada en el sistema antiguo, stock cargado a mano, etc.). Despachar o rechazar falla con "Stock insuficiente de X en Despachado".
  La web abre un popup, pide el STOCK REAL de cada material y llama a sp_Logistica_Despacho_ActualizarStock.

  Reglas:
   - Solo cuentan lineas IdWeb = 1 en estado 3/4 (IdDespacho = 1). Las del sistema antiguo trabajan sobre MaterialStock y no usan el libro.
   - El servidor calcula lo que falta (el usuario NO elige la cantidad a sumar): necesita = Requerido - Despachado; se cubre primero con
     Aprobado, luego con Disponible (todo o nada, igual que el cuadre de sp_Logistica_Despacho_Grabar) y el resto entra como ENTRADA
     (sin bucket de origen) a Despachado.
   - Para la entrada el stock real declarado debe ser >= lo requerido; si no, no se actualiza (hay que bajar la cantidad o rechazar la linea).
   - Todos los movimientos llevan Operacion 'ACTUALIZAR_STOCK', el usuario, el motivo y el stock real declarado (StockMovimiento).
   - Idempotente por naturaleza: una vez cubierto Despachado, volver a llamar no mueve nada.
*/
SET NOCOUNT ON;
GO

/* Calculo compartido por la consulta y por la actualizacion (un solo lugar para la regla). */
CREATE OR ALTER FUNCTION dbo.fn_Logistica_Despacho_StockMaterial (@Items nvarchar(max))
RETURNS TABLE
AS
RETURN
(
  SELECT s.CodPap, s.Requerido, s.Despachado, s.Aprobado, s.Disponible,
         a.DesdeAprobado, d.DesdeDisponible, c.Faltante
  FROM (
    SELECT r.CodPap, r.Requerido,
           (SELECT ISNULL(SUM(Cantidad), 0) FROM dbo.StockSaldo WHERE CodPap = r.CodPap AND Bucket = 'Despachado') AS Despachado,
           (SELECT ISNULL(SUM(Cantidad), 0) FROM dbo.StockSaldo WHERE CodPap = r.CodPap AND Bucket = 'Aprobado')   AS Aprobado,
           (SELECT ISNULL(SUM(Cantidad), 0) FROM dbo.StockSaldo WHERE CodPap = r.CodPap AND Bucket = 'Disponible') AS Disponible
    FROM (
      SELECT CAST(b.CodPap AS nvarchar(50)) AS CodPap, CAST(SUM(b.CantSap) AS decimal(18,4)) AS Requerido
      FROM OPENJSON(@Items) WITH (nroSolicitud nvarchar(50) '$.nroSolicitud', posicion nvarchar(20) '$.posicion') x
      INNER JOIN dbo.DetSolicitud b
              ON CAST(b.NroSolicitud AS nvarchar(50)) = LTRIM(RTRIM(x.nroSolicitud))
             AND CAST(b.Posicion AS nvarchar(20)) = LTRIM(RTRIM(x.posicion))
             AND b.IdDespacho = 1 AND b.IdEstado IN (3, 4)
      WHERE EXISTS (SELECT 1 FROM dbo.CabSolicitud w WHERE CAST(w.NroSolicitud AS nvarchar(50)) = LTRIM(RTRIM(x.nroSolicitud)) AND w.IdWeb = 1)
      GROUP BY CAST(b.CodPap AS nvarchar(50))
    ) r
  ) s
  CROSS APPLY (SELECT CASE WHEN s.Requerido - s.Despachado > 0 THEN s.Requerido - s.Despachado ELSE CAST(0 AS decimal(18,4)) END AS Necesita) n
  CROSS APPLY (SELECT CASE WHEN n.Necesita < s.Aprobado THEN n.Necesita ELSE s.Aprobado END AS DesdeAprobado) a
  CROSS APPLY (SELECT CASE WHEN n.Necesita - a.DesdeAprobado <= s.Disponible THEN n.Necesita - a.DesdeAprobado ELSE CAST(0 AS decimal(18,4)) END AS DesdeDisponible) d
  CROSS APPLY (SELECT n.Necesita - a.DesdeAprobado - d.DesdeDisponible AS Faltante) c
);
GO

/* Materiales de las lineas marcadas que NO se pueden cubrir con el libro (Faltante > 0). Solo lectura. */
CREATE OR ALTER PROCEDURE dbo.sp_Logistica_Despacho_StockFaltante
  @Items nvarchar(max)   -- [{"nroSolicitud":"123","posicion":"1"}]
AS
BEGIN
  SET NOCOUNT ON;
  SELECT f.CodPap, m.NombreMaterial, f.Requerido, f.Despachado, f.Aprobado, f.Disponible, f.Faltante
  FROM dbo.fn_Logistica_Despacho_StockMaterial(@Items) f
  LEFT JOIN dbo.Material m ON CAST(m.CodPap AS nvarchar(50)) = f.CodPap
  WHERE f.Faltante > 0
  ORDER BY f.CodPap;
END;
GO

/* Actualiza el libro con el stock real declarado. */
CREATE OR ALTER PROCEDURE dbo.sp_Logistica_Despacho_ActualizarStock
  @Items         nvarchar(max),     -- [{"nroSolicitud":"123","posicion":"1"}] (las lineas marcadas)
  @Reales        nvarchar(max),     -- [{"codPap":"4079014","stockReal":5}]
  @Motivo        nvarchar(300),
  @Usuario       nvarchar(50),
  @IdEmpleadoCj  int = NULL,
  @Procesados    int OUTPUT
AS
BEGIN
  SET NOCOUNT ON;
  SET XACT_ABORT ON;

  IF OBJECT_ID(N'dbo.sp_Stock_Mover', N'P') IS NULL
    THROW 51430, 'Falta dbo.sp_Stock_Mover (ejecute los scripts de stock 01 a 05).', 1;

  SET @Motivo = NULLIF(LTRIM(RTRIM(@Motivo)), N'');
  IF @Motivo IS NULL THROW 51431, 'Debe indicar el motivo de la actualizacion de stock.', 1;

  DECLARE @r TABLE (CodPap nvarchar(50) PRIMARY KEY, StockReal decimal(18,4) NOT NULL);
  INSERT INTO @r (CodPap, StockReal)
  SELECT LTRIM(RTRIM(j.codPap)), MAX(j.stockReal)
  FROM OPENJSON(@Reales) WITH (codPap nvarchar(50) '$.codPap', stockReal decimal(18,4) '$.stockReal') j
  WHERE LTRIM(RTRIM(ISNULL(j.codPap, N''))) <> N'' AND j.stockReal IS NOT NULL
  GROUP BY LTRIM(RTRIM(j.codPap));

  DECLARE @f TABLE (Id int IDENTITY(1,1) PRIMARY KEY, CodPap nvarchar(50), Requerido decimal(18,4),
                    DesdeAprobado decimal(18,4), DesdeDisponible decimal(18,4), Faltante decimal(18,4));
  INSERT INTO @f (CodPap, Requerido, DesdeAprobado, DesdeDisponible, Faltante)
  SELECT CodPap, Requerido, DesdeAprobado, DesdeDisponible, Faltante
  FROM dbo.fn_Logistica_Despacho_StockMaterial(@Items)
  WHERE Requerido - Despachado > 0;

  IF NOT EXISTS (SELECT 1 FROM @f) THROW 51433, 'Las lineas indicadas ya tienen stock en Despachado o no son del sistema nuevo. Vuelva a intentar.', 1;

  IF EXISTS (SELECT 1 FROM @f f WHERE f.Faltante > 0 AND NOT EXISTS (SELECT 1 FROM @r r WHERE r.CodPap = f.CodPap))
    THROW 51434, 'Indique el stock real de todos los materiales que lo requieren.', 1;

  DECLARE @malo nvarchar(1000) = (
    SELECT STRING_AGG(CONCAT(f.CodPap, N' (real ', CONVERT(nvarchar(30), r.StockReal), N', requerido ', CONVERT(nvarchar(30), f.Requerido), N')'), N'; ')
    FROM @f f INNER JOIN @r r ON r.CodPap = f.CodPap
    WHERE f.Faltante > 0 AND r.StockReal < f.Requerido);
  IF @malo IS NOT NULL
  BEGIN
    DECLARE @msg nvarchar(1200) = LEFT(N'El stock real es menor que lo requerido: ' + @malo + N'. Reduzca la cantidad o rechace la linea.', 1200);
    THROW 51432, @msg, 1;
  END;

  BEGIN TRY
    BEGIN TRANSACTION;

    DECLARE @i int = 1, @max int = (SELECT MAX(Id) FROM @f);
    DECLARE @cod nvarchar(50), @ap decimal(18,4), @di decimal(18,4), @fa decimal(18,4), @real decimal(18,4), @obs nvarchar(500);
    WHILE @i <= @max
    BEGIN
      SELECT @cod = CodPap, @ap = DesdeAprobado, @di = DesdeDisponible, @fa = Faltante FROM @f WHERE Id = @i;
      SELECT @real = StockReal FROM @r WHERE CodPap = @cod;

      IF @ap > 0
      BEGIN
        SET @obs = LEFT(CONCAT(N'Actualizar stock (desde Aprobado): ', @Motivo), 500);
        EXEC dbo.sp_Stock_Mover @CodPap = @cod, @BucketOrigen = 'Aprobado', @BucketDestino = 'Despachado', @Cantidad = @ap,
             @Operacion = 'ACTUALIZAR_STOCK', @Usuario = @Usuario, @IdEmpleadoCj = @IdEmpleadoCj, @Observacion = @obs;
      END;
      IF @di > 0
      BEGIN
        SET @obs = LEFT(CONCAT(N'Actualizar stock (desde Disponible): ', @Motivo), 500);
        EXEC dbo.sp_Stock_Mover @CodPap = @cod, @BucketOrigen = 'Disponible', @BucketDestino = 'Despachado', @Cantidad = @di,
             @Operacion = 'ACTUALIZAR_STOCK', @Usuario = @Usuario, @IdEmpleadoCj = @IdEmpleadoCj, @Observacion = @obs;
      END;
      IF @fa > 0
      BEGIN
        -- Entrada sin bucket de origen: el faltante se declara como stock real fisico.
        SET @obs = LEFT(CONCAT(N'Actualizar stock (stock real declarado ', CONVERT(nvarchar(30), @real), N'): ', @Motivo), 500);
        EXEC dbo.sp_Stock_Mover @CodPap = @cod, @BucketOrigen = NULL, @BucketDestino = 'Despachado', @Cantidad = @fa,
             @Operacion = 'ACTUALIZAR_STOCK', @Usuario = @Usuario, @IdEmpleadoCj = @IdEmpleadoCj, @Observacion = @obs;
      END;
      SET @i += 1;
    END;

    SET @Procesados = (SELECT COUNT(*) FROM @f);
    COMMIT TRANSACTION;
  END TRY
  BEGIN CATCH
    IF XACT_STATE() <> 0 ROLLBACK TRANSACTION;
    THROW;
  END CATCH;
END;
GO
