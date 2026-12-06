/*
  Logistica de equipos - RECOJER (pestana "Recojer" = XtabRecojer del FrmLogistic_v1) para la app movil.
  PV: NO ejecutado ni probado contra la BD. Requiere 24 (sp_Logistica_Auditar), 02 (sp_Stock_Mover), 37 (Excedente) y 39 (ImagenRecojo a 300).
  Reglas fuente: VB CargarRecojer / GrabarRecojer (Logistica_25112026.txt).

  sp_Logistica_Recojer_Consultar : lineas en RECOJO EXCEDENTES (DetSolicitud.IdEstado = 28, IdDespacho = 1), con los datos del retorno (guia, agencia, foto).
  sp_Logistica_Recojer_Grabar    : conformidad del recojo (28 -> 19, estado final del flujo):
    - DetSolicitud: IdEstado 19, FechaRecojer (hoy), IdRecojer (empleado de la sesion), Observacion (solo si se indica), ImagenRecojo (foto propia de la linea; si no trae, la general del registro).
    - CabSolicitud: IdEstado 19 cuando ya no quedan lineas en 28 (el VB la pasaba a 19 con la primera linea).
    - MovMaterial (IdEstado 19) y Kardex (1 / 'DEV-EXCEDENTE'), auditoria.
    - Stock: Excedente -> Disponible. IdWeb = 1: sp_Stock_Mover; sistema antiguo: colas de MaterialStock (como el VB).
    - DetLogistica: la serie vuelve a IdEstado 2 si estaba en 88 (igual que el VB).
  Errores propios: 51460..51469 (Recojer).
*/
SET NOCOUNT ON;
GO

CREATE OR ALTER PROCEDURE dbo.sp_Logistica_Recojer_Consultar
  @Solicitudes nvarchar(max) = NULL,   -- lista separada por comas
  @IdCliente   int           = NULL,
  @IdProyecto  int           = NULL,
  @IdSite      nvarchar(50)  = NULL,
  @CorreSite   int           = NULL
AS
BEGIN
  SET NOCOUNT ON;

  SET @Solicitudes = NULLIF(LTRIM(RTRIM(@Solicitudes)), N'');
  SET @IdSite = NULLIF(LTRIM(RTRIM(@IdSite)), N'');

  DECLARE @sol TABLE (Nro nvarchar(50) PRIMARY KEY);
  IF @Solicitudes IS NOT NULL
    INSERT INTO @sol (Nro)
    SELECT DISTINCT LTRIM(RTRIM(x.value)) FROM STRING_SPLIT(@Solicitudes, N',') x WHERE LTRIM(RTRIM(x.value)) <> N'';

  SELECT TOP (5000)
         CAST(b.NroSolicitud AS nvarchar(50))   AS NroSolicitud,
         CAST(b.PedidoSap AS nvarchar(50))      AS PedidoSap,
         CAST(b.Correlativo AS nvarchar(50))    AS Correlativo,
         CAST(b.Posicion AS nvarchar(20))       AS Posicion,
         CAST(b.CodPap AS nvarchar(50))         AS CodPap,
         m.NombreMaterial,
         m.UnidadMedida,
         CAST(CASE WHEN LEFT(CAST(b.CodPap AS nvarchar(50)), 2) = N'40' THEN 1 ELSE 0 END AS bit) AS EsEquipo,
         CAST(b.CantSap AS decimal(18,4))       AS CantSap,
         CAST(b.Serie AS nvarchar(100))         AS Serie,
         CAST(b.Observacion AS nvarchar(500))   AS Observacion,
         CAST(b.RutaImagen AS nvarchar(500))    AS RutaImagen,
         b.IdEstado,
         e.Nombre                               AS NomEstado,
         b.IdCliente, b.IdProyecto,
         CAST(b.IdSite AS nvarchar(50))         AS IdSite,
         b.CorreSite,
         CAST(b.TipoTrabajo AS nvarchar(100))   AS TipoTrabajo,
         s.NombreSite,
         pr.NombreProyecto,
         cl.NombreCliente,
         a.FechaCreacion,
         b.FechaSolicitud,
         b.FechaAprobar,
         b.FechaDespacho,
         sol.Nombre                             AS Solicitante,
         o.Nuevo                                AS EsSistemaNuevo,
         CAST(b.NroGuiaExce AS nvarchar(100))   AS NroGuiaExce,
         b.FechaExce,
         CAST(b.ImagenExcedente AS nvarchar(500)) AS ImagenExcedente,
         ag.ValorIni                            AS AgenciaRetorno
  FROM dbo.DetSolicitud b
  OUTER APPLY (SELECT TOP (1) c.FechaCreacion, c.IdSolicitante
               FROM dbo.CabSolicitud c
               WHERE c.NroSolicitud = b.NroSolicitud
               ORDER BY CASE WHEN c.IdMovimiento = 1 THEN 0 ELSE 1 END) a
  OUTER APPLY (SELECT CAST(CASE WHEN EXISTS (SELECT 1 FROM dbo.CabSolicitud w WHERE w.NroSolicitud = b.NroSolicitud AND w.IdWeb = 1)
                                THEN 1 ELSE 0 END AS bit) AS Nuevo) o
  OUTER APPLY (SELECT CASE WHEN o.Nuevo = 1
                           THEN (SELECT TOP (1) ec.NombreEmpleado FROM dbo.EmpleadoCj ec WHERE ec.IdEmpleado = a.IdSolicitante)
                           ELSE (SELECT TOP (1) ea.NombreEmpleado FROM dbo.Empleado ea WHERE ea.IdEmpleado = a.IdSolicitante) END AS Nombre) sol
  LEFT JOIN dbo.Material m  ON CAST(m.CodPap AS nvarchar(50)) = CAST(b.CodPap AS nvarchar(50))
  LEFT JOIN (SELECT TRY_CONVERT(int, c.Correlativo) AS IdEstado, MAX(c.ValorFin) AS Nombre
             FROM dbo.Constante c
             WHERE c.Campo = 'ESTADO_LOG' AND TRY_CONVERT(int, c.Correlativo) IS NOT NULL
             GROUP BY TRY_CONVERT(int, c.Correlativo)) e ON e.IdEstado = b.IdEstado
  LEFT JOIN dbo.Constante ag ON ag.Campo = 'AGENCIA' AND TRY_CONVERT(int, ag.Correlativo) = b.IdAgenciaExce
  LEFT JOIN dbo.Site s      ON s.IdSite = b.IdSite AND s.Correlativo = b.CorreSite
  LEFT JOIN dbo.Proyecto pr ON pr.IdProyecto = b.IdProyecto
  LEFT JOIN dbo.Cliente cl  ON cl.IdCliente = b.IdCliente
  WHERE b.IdDespacho = 1
    AND b.IdEstado = 28
    AND (@Solicitudes IS NULL OR CAST(b.NroSolicitud AS nvarchar(50)) IN (SELECT Nro FROM @sol))
    AND (@IdCliente IS NULL OR b.IdCliente = @IdCliente)
    AND (@IdProyecto IS NULL OR b.IdProyecto = @IdProyecto)
    AND (@IdSite IS NULL OR (b.IdSite = @IdSite AND b.CorreSite = ISNULL(@CorreSite, b.CorreSite)))
  ORDER BY b.IdSite, b.CorreSite, b.NroSolicitud, b.CodPap, TRY_CONVERT(int, b.Posicion)
  OPTION (RECOMPILE);
END;
GO


/* ------------------------------------------------------------------------------------------------
   Recojer: conformidad del recojo (28 -> 19) y retorno del excedente al stock disponible.
   @Items = [{"nroSolicitud":"123","posicion":"0"}]
------------------------------------------------------------------------------------------------ */
CREATE OR ALTER PROCEDURE dbo.sp_Logistica_Recojer_Grabar
  @Items          nvarchar(max),
  @Observacion    nvarchar(500) = NULL,
  @ImagenRecojo   nvarchar(300) = NULL,   -- foto general: la usan las lineas que no traen la suya
  @Usuario        nvarchar(50),
  @IdEmpleadoCj   int = NULL,
  @IdResponsable  int = NULL,
  @Procesadas     int OUTPUT
AS
BEGIN
  SET NOCOUNT ON;
  SET XACT_ABORT ON;

  IF OBJECT_ID(N'dbo.sp_Stock_Mover', N'P') IS NULL
    THROW 51460, 'Falta dbo.sp_Stock_Mover (ejecute los scripts de stock 01 a 05).', 1;
  IF OBJECT_ID(N'dbo.sp_Logistica_Auditar', N'P') IS NULL
    THROW 51461, 'Falta dbo.sp_Logistica_Auditar (ejecute el script 24).', 1;

  SET @Observacion = NULLIF(LTRIM(RTRIM(@Observacion)), N'');
  SET @ImagenRecojo = NULLIF(LTRIM(RTRIM(@ImagenRecojo)), N'');
  DECLARE @ahora datetime = CONVERT(datetime, SYSDATETIMEOFFSET() AT TIME ZONE 'SA Pacific Standard Time');
  DECLARE @hoy datetime = CAST(CAST(@ahora AS date) AS datetime);

  CREATE TABLE #Aud (Entidad nvarchar(100), IdRegistro nvarchar(100), Seccion nvarchar(100) NULL, Campo nvarchar(100),
                     ValorAnterior nvarchar(max) NULL, ValorNuevo nvarchar(max) NULL);

  DECLARE @j TABLE (Nro nvarchar(50), Pos nvarchar(20), Img nvarchar(300) NULL, PRIMARY KEY (Nro, Pos));
  INSERT INTO @j (Nro, Pos, Img)
  SELECT LTRIM(RTRIM(j.nroSolicitud)), LTRIM(RTRIM(j.posicion)), MAX(NULLIF(LTRIM(RTRIM(j.imagen)), N''))
  FROM OPENJSON(@Items) WITH (nroSolicitud nvarchar(50) '$.nroSolicitud', posicion nvarchar(20) '$.posicion', imagen nvarchar(300) '$.imagen') j
  WHERE LTRIM(RTRIM(ISNULL(j.nroSolicitud, N''))) <> N'' AND LTRIM(RTRIM(ISNULL(j.posicion, N''))) <> N''
  GROUP BY LTRIM(RTRIM(j.nroSolicitud)), LTRIM(RTRIM(j.posicion));

  IF NOT EXISTS (SELECT 1 FROM @j) THROW 51462, 'No hay registros seleccionados.', 1;
  IF EXISTS (SELECT 1 FROM @j WHERE Img IS NULL) AND @ImagenRecojo IS NULL
    THROW 51465, 'Hay lineas sin foto del recojo: cargue la foto de cada linea o una general.', 1;
  IF LEN(@ImagenRecojo) > 300 OR EXISTS (SELECT 1 FROM @j WHERE LEN(Img) > 300)
    THROW 51466, 'La ruta de una foto supera los 300 caracteres de DetSolicitud.ImagenRecojo.', 1;
  IF EXISTS (SELECT 1 FROM @j x WHERE NOT EXISTS
             (SELECT 1 FROM dbo.DetSolicitud b WHERE CAST(b.NroSolicitud AS nvarchar(50)) = x.Nro
                AND CAST(b.Posicion AS nvarchar(20)) = x.Pos AND b.IdDespacho = 1 AND b.IdEstado = 28))
    THROW 51463, 'Hay registros que ya no estan pendientes de recojo. Vuelva a consultar.', 1;

  DECLARE @m TABLE (
    Id int IDENTITY(1,1) PRIMARY KEY,
    Nro nvarchar(50) NOT NULL, Pos nvarchar(20) NOT NULL, Corr nvarchar(50) NOT NULL, CodPap nvarchar(50) NOT NULL,
    Cant decimal(18,4) NOT NULL, Serie nvarchar(100) NULL, ObsAnt nvarchar(500) NULL, ImagenAnt nvarchar(300) NULL, ImagenNueva nvarchar(300) NULL,
    IdCliente int NULL, IdProyecto int NULL, IdSite nvarchar(50) NULL, CorreSite int NULL, TipoTrabajo nvarchar(100) NULL,
    EsNuevo bit NOT NULL DEFAULT (0));

  INSERT INTO @m (Nro, Pos, Corr, CodPap, Cant, Serie, ObsAnt, ImagenAnt, ImagenNueva, IdCliente, IdProyecto, IdSite, CorreSite, TipoTrabajo, EsNuevo)
  SELECT x.Nro, x.Pos, CAST(b.Correlativo AS nvarchar(50)), CAST(b.CodPap AS nvarchar(50)), b.CantSap,
         NULLIF(CAST(b.Serie AS nvarchar(100)), N''), CAST(b.Observacion AS nvarchar(500)),
         CAST(b.ImagenRecojo AS nvarchar(300)), ISNULL(x.Img, @ImagenRecojo),
         b.IdCliente, b.IdProyecto, CAST(b.IdSite AS nvarchar(50)), b.CorreSite, CAST(b.TipoTrabajo AS nvarchar(100)),
         CAST(CASE WHEN EXISTS (SELECT 1 FROM dbo.CabSolicitud w WHERE w.NroSolicitud = x.Nro AND w.IdWeb = 1) THEN 1 ELSE 0 END AS bit)
  FROM @j x
  INNER JOIN dbo.DetSolicitud b ON CAST(b.NroSolicitud AS nvarchar(50)) = x.Nro AND CAST(b.Posicion AS nvarchar(20)) = x.Pos
                               AND b.IdDespacho = 1 AND b.IdEstado = 28;

  IF EXISTS (SELECT 1 FROM @m WHERE Cant <= 0)
    THROW 51464, 'Hay lineas con cantidad en cero; no se pueden recojer.', 1;

  BEGIN TRY
    BEGIN TRANSACTION;

    UPDATE b
       SET b.IdEstado = 19, b.FechaRecojer = @hoy, b.IdRecojer = @IdResponsable,
           b.Observacion = ISNULL(@Observacion, b.Observacion), b.ImagenRecojo = m.ImagenNueva
    FROM dbo.DetSolicitud b
    INNER JOIN @m m ON CAST(b.NroSolicitud AS nvarchar(50)) = m.Nro AND CAST(b.Posicion AS nvarchar(20)) = m.Pos
                   AND b.IdDespacho = 1 AND b.IdEstado = 28;

    INSERT INTO #Aud (Entidad, IdRegistro, Seccion, Campo, ValorAnterior, ValorNuevo)
    SELECT N'DetSolicitud', CONCAT(m.Nro, N'-', m.Pos), N'RECOJER', N'IdEstado', CONVERT(nvarchar(50), 28), CONVERT(nvarchar(50), 19)
    FROM @m m;
    INSERT INTO #Aud (Entidad, IdRegistro, Seccion, Campo, ValorAnterior, ValorNuevo)
    SELECT N'DetSolicitud', CONCAT(m.Nro, N'-', m.Pos), N'RECOJER', N'ImagenRecojo', m.ImagenAnt, m.ImagenNueva FROM @m m;
    IF @Observacion IS NOT NULL
      INSERT INTO #Aud (Entidad, IdRegistro, Seccion, Campo, ValorAnterior, ValorNuevo)
      SELECT N'DetSolicitud', CONCAT(m.Nro, N'-', m.Pos), N'RECOJER', N'Observacion', m.ObsAnt, @Observacion
      FROM @m m;

    -- Cabecera: 19 cuando ya no quedan lineas en 28 y hay alguna en 19.
    UPDATE a
       SET a.IdEstado = 19
    OUTPUT N'CabSolicitud', CONVERT(nvarchar(100), inserted.NroSolicitud), N'RECOJER', N'IdEstado',
           CONVERT(nvarchar(50), deleted.IdEstado), CONVERT(nvarchar(50), inserted.IdEstado)
      INTO #Aud (Entidad, IdRegistro, Seccion, Campo, ValorAnterior, ValorNuevo)
    FROM dbo.CabSolicitud a
    WHERE CAST(a.NroSolicitud AS nvarchar(50)) IN (SELECT Nro FROM @m)
      AND a.IdEstado <> 19
      AND NOT EXISTS (SELECT 1 FROM dbo.DetSolicitud d WHERE d.NroSolicitud = a.NroSolicitud AND d.IdDespacho = 1 AND d.IdEstado = 28)
      AND EXISTS (SELECT 1 FROM dbo.DetSolicitud d WHERE d.NroSolicitud = a.NroSolicitud AND d.IdDespacho = 1 AND d.IdEstado = 19);

    EXEC dbo.sp_Logistica_Auditar @Usuario = @Usuario;

    INSERT INTO dbo.MovMaterial
      (PedidoSap, Correlativo, Posicion, IdEstado, Usuario, Fecha, Hora, Observacion, CodPap, CantSap, NroSolicitud, IdMovimiento,
       IdCliente, IdProyecto, IdSite, CorreSite, TipoTrabajo, IdSolicitante)
    SELECT N'0', m.Corr, m.Pos, 19, @Usuario, @hoy, @ahora, ISNULL(@Observacion, ''), m.CodPap, m.Cant, m.Nro, 1,
           m.IdCliente, m.IdProyecto, m.IdSite, m.CorreSite, m.TipoTrabajo, @IdResponsable
    FROM @m m;

    INSERT INTO dbo.Kardex
      (TipoMovimiento, CantSap, CodPap, CantAnterior, CantRestante, Observaciones, IdCliente, IdProyecto, IdSite, CorreSite,
       IdEmpleadoCj, Fecha, Hora, IdEstado, NroSolicitud, FilaSolicitud, Serie)
    SELECT 1, m.Cant, m.CodPap, 0, 0, 'DEV-EXCEDENTE', m.IdCliente, m.IdProyecto, m.IdSite, m.CorreSite,
           @IdEmpleadoCj, @hoy, @ahora, 17, m.Nro, TRY_CONVERT(int, m.Pos), ISNULL(m.Serie, '')
    FROM @m m;

    -- La serie del sistema antiguo vuelve a quedar libre en DetLogistica (88 -> 2).
    UPDATE l SET l.IdEstado = 2
    FROM dbo.DetLogistica l
    WHERE l.IdEstado = 88 AND l.Serie IN (SELECT m.Serie FROM @m m WHERE m.Serie IS NOT NULL);

    -- Stock: Excedente -> Disponible.
    DECLARE @i int = 1, @max int = (SELECT MAX(Id) FROM @m);
    DECLARE @cod nvarchar(50), @cant decimal(18,4), @nro nvarchar(50), @pos nvarchar(20), @corr nvarchar(50), @serie nvarchar(100),
            @esNuevo bit, @clave nvarchar(100);
    WHILE @i <= @max
    BEGIN
      SELECT @cod = CodPap, @cant = Cant, @nro = Nro, @pos = Pos, @corr = Corr, @serie = Serie, @esNuevo = EsNuevo FROM @m WHERE Id = @i;

      IF @esNuevo = 0
      BEGIN
        UPDATE dbo.MaterialStock
           SET Excedente  = ISNULL(Excedente, 0) - @cant,
               Disponible = ISNULL(Disponible, 0) + @cant
         WHERE CodPap = @cod;
        IF @@ROWCOUNT = 0 THROW 51460, 'El material no tiene fila en MaterialStock; no se puede mover su stock.', 1;
      END
      ELSE
      BEGIN
        SET @clave = CONCAT(N'RECOJER:', @nro, N'|', @pos);
        EXEC dbo.sp_Stock_Mover
          @CodPap = @cod, @BucketOrigen = 'Excedente', @BucketDestino = 'Disponible', @Cantidad = @cant,
          @Operacion = 'RECOJER', @Serie = @serie, @NroSolicitud = @nro, @Posicion = @pos, @CorrelativoDet = @corr,
          @IdEstadoDoc = 19, @Usuario = @Usuario, @IdEmpleadoCj = @IdEmpleadoCj, @Observacion = @Observacion,
          @ClaveIdempotencia = @clave;
      END;
      SET @i += 1;
    END;

    SET @Procesadas = (SELECT COUNT(*) FROM @m);
    COMMIT TRANSACTION;
  END TRY
  BEGIN CATCH
    IF XACT_STATE() <> 0 ROLLBACK TRANSACTION;
    THROW;
  END CATCH;
END;
GO
