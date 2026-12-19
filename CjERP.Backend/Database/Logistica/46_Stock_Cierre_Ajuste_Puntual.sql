/*
  46_Stock_Cierre_Ajuste_Puntual.sql

  Logistica / pagina Cierre: error "Stock insuficiente de <CodPap> en Cierre" (51001) al pasar x Cerrar -> 16/20.
  Causa: la linea llego a x Cerrar por el sistema antiguo (VB), que no mueve StockSaldo; el bucket 'Cierre' del libro nuevo
  no tiene la cantidad que sp_Stock_Mover debe descontar.

  Que hace: para los codigos de @Codigos compara
     requerido = suma de CantSap de las lineas en x Cerrar (21,7,22,23,24,25) de DetSolicitud (IdDespacho = 1)
     saldo     = StockSaldo.Cierre (IdAlmacen 0)
     legado    = MaterialStock.Cierre (referencia del sistema antiguo)
  y, SOLO con @Aplicar = 1, carga la diferencia (requerido - saldo) en Cierre con un movimiento 'AJUSTE' via sp_Stock_Mover
  (entrada, sin bucket origen). Idempotente por (codigo, @Lote): repetir no vuelve a sumar.

  PV: NO ejecutado. Por defecto solo simula (@Aplicar = 0). Antes de aplicar:
   - revisar en la simulacion que 'legado' respalde la cantidad (si MaterialStock.Cierre < requerido, la unidad no existe en ningun lado);
   - sp_Stock_Mover proyecta el resultado a MaterialStock (script 30 limita la proyeccion a los buckets compartidos: confirmar cual
     version de sp_Stock_ProyectarMaterialStock esta vigente para no pisar las colas del sistema antiguo);
   - hacer backup (28_Backup_Tablas_Previo.sql) y ejecutar en ventana acordada (la BD es unica).
  Ejecutar en JC_Db.
*/
SET NOCOUNT ON;
GO
DECLARE @Codigos nvarchar(max) = N'1070305,1055096';   -- CodPap separados por coma
DECLARE @Aplicar bit           = 0;                    -- 0 = solo simula; 1 = aplica
DECLARE @Usuario nvarchar(50)  = N'AJUSTE_CIERRE';
DECLARE @Lote    nvarchar(20)  = N'20261218';          -- cambiar si hay que repetir otro dia

CREATE TABLE #Plan (CodPap nvarchar(50) PRIMARY KEY, Requerido decimal(18,4), SaldoCierre decimal(18,4), Legado decimal(18,4), Faltante decimal(18,4));

INSERT INTO #Plan (CodPap, Requerido, SaldoCierre, Legado, Faltante)
SELECT c.CodPap,
       ISNULL(r.Requerido, 0),
       ISNULL(s.Cantidad, 0),
       ISNULL(m.Cierre, 0),
       -- Faltante = lo requerido que no esta en el libro, pero NUNCA mas de lo que respalda MaterialStock.Cierre (no se crea stock de la nada).
       CASE WHEN ISNULL(r.Requerido, 0) > ISNULL(s.Cantidad, 0)
            THEN CASE WHEN ISNULL(m.Cierre, 0) > ISNULL(s.Cantidad, 0)
                      THEN (CASE WHEN ISNULL(r.Requerido, 0) < ISNULL(m.Cierre, 0) THEN ISNULL(r.Requerido, 0) ELSE ISNULL(m.Cierre, 0) END) - ISNULL(s.Cantidad, 0)
                      ELSE 0 END
            ELSE 0 END
FROM (SELECT DISTINCT LTRIM(RTRIM(value)) AS CodPap FROM STRING_SPLIT(@Codigos, ',') WHERE LTRIM(RTRIM(value)) <> '') c
OUTER APPLY (SELECT SUM(d.CantSap) AS Requerido
             FROM dbo.DetSolicitud d
             WHERE CAST(d.CodPap AS nvarchar(50)) = c.CodPap AND d.IdDespacho = 1 AND d.IdEstado IN (21, 7, 22, 23, 24, 25)) r
LEFT JOIN dbo.StockSaldo s ON s.CodPap = c.CodPap AND s.IdAlmacen = 0 AND s.Bucket = 'Cierre'
LEFT JOIN dbo.MaterialStock m ON m.CodPap = c.CodPap;

SELECT CodPap, Requerido, SaldoCierre, Legado AS MaterialStock_Cierre, Faltante,
       CASE WHEN Requerido <= SaldoCierre THEN 'OK: ya alcanza'
            WHEN Legado >= Requerido THEN 'Ajustable: el sistema antiguo respalda la cantidad'
            WHEN Faltante > 0 THEN 'PARCIAL: se carga solo lo que respalda MaterialStock.Cierre; el resto no existe en el antiguo'
            ELSE 'REVISAR: MaterialStock.Cierre no respalda nada' END AS Diagnostico
FROM #Plan;

IF @Aplicar = 1
BEGIN
  DECLARE @cod nvarchar(50), @falta decimal(18,4), @clave nvarchar(100);
  DECLARE c CURSOR LOCAL FAST_FORWARD FOR SELECT CodPap, Faltante FROM #Plan WHERE Faltante > 0;
  OPEN c; FETCH NEXT FROM c INTO @cod, @falta;
  WHILE @@FETCH_STATUS = 0
  BEGIN
    SET @clave = CONCAT(N'AJUSTE_CIERRE:', @cod, N':', @Lote);
    EXEC dbo.sp_Stock_Mover
      @CodPap = @cod, @BucketOrigen = NULL, @BucketDestino = 'Cierre', @Cantidad = @falta,
      @Operacion = 'AJUSTE', @Usuario = @Usuario,
      @Observacion = N'Carga de Cierre: lineas en x Cerrar provenientes del sistema antiguo', @ClaveIdempotencia = @clave;
    FETCH NEXT FROM c INTO @cod, @falta;
  END;
  CLOSE c; DEALLOCATE c;

  SELECT p.CodPap, p.Requerido, s.Cantidad AS SaldoCierreNuevo
  FROM #Plan p LEFT JOIN dbo.StockSaldo s ON s.CodPap = p.CodPap AND s.IdAlmacen = 0 AND s.Bucket = 'Cierre';
END;
DROP TABLE #Plan;
GO
