/* ------------------------------------------------------------------------------------------------
   Planta - registrar una solicitud (pestana Solicitud). Reemplaza GrabarSolicitudNewAdicional del VB.
   PV: NO ejecutado ni probado contra la BD. Idempotente (CREATE OR ALTER).

   Mejoras frente al VB: una sola transaccion; sin SQL concatenado (JSON + parametros); el correlativo se toma con UPDATE
   atomico sobre Constante (CORRELATIVO / 8) en vez de leer-y-escribir al final; una solicitud = un solo sitio;
   valida cantidad > 0, fecha de entrega >= hoy y al menos un anexo.

   @Items = [{"codPap":"5000000209","cantidad":2,"fechaEntrega":"2026-12-20","observacion":"...","anexos":["ruta1","ruta2"]}]
   La posicion de cada linea es su orden (1..n). Efectos (los mismos del VB):
     CabPlanta (IdEstado 1) + DetPlanta (IdEstado 1) + DetPlantaDoc (anexos) + MovMaterial (IdMovimiento 1) + Kardex (TipoMovimiento 3)
     + MaterialStock (solicitado - cant, aprobado + cant).   PV: el sentido del ajuste de MaterialStock es el del VB; validar con Logistica.
   Devuelve una fila: NroSolicitud, Lineas.
------------------------------------------------------------------------------------------------ */
SET NOCOUNT ON;
GO
CREATE OR ALTER PROCEDURE dbo.sp_Planta_Solicitud_Registrar
  @IdCliente     int,
  @IdProyecto    int,
  @IdSite        nvarchar(50),
  @CorreSite     int,
  @TipoTrabajo   nvarchar(100),
  @Comentario    nvarchar(500) = NULL,
  @Items         nvarchar(max),
  @Usuario       nvarchar(50),
  @IdSolicitante int           = NULL,   -- CodEmpleado del JWT (pCodEmpleado)
  @IdEmpleadoCj  int           = NULL    -- IdEmpleadoCj del JWT (pIdEmpleadoCj)
AS
BEGIN
  SET NOCOUNT ON;
  SET XACT_ABORT ON;

  DECLARE @ahora datetime = CONVERT(datetime, SYSDATETIMEOFFSET() AT TIME ZONE 'SA Pacific Standard Time');
  DECLARE @hoy   datetime = CAST(CAST(@ahora AS date) AS datetime);

  DECLARE @l TABLE (Pos int NOT NULL PRIMARY KEY, CodPap nvarchar(50) NOT NULL, Cant decimal(18,4) NOT NULL,
                    FechaEntrega datetime NOT NULL, Obs nvarchar(500) NULL, Anexos nvarchar(max) NULL);
  INSERT INTO @l (Pos, CodPap, Cant, FechaEntrega, Obs, Anexos)
  SELECT ROW_NUMBER() OVER (ORDER BY (SELECT 1)), LTRIM(RTRIM(j.codPap)), ISNULL(j.cantidad, 0),
         ISNULL(CAST(j.fechaEntrega AS datetime), '19000101'), NULLIF(LTRIM(RTRIM(ISNULL(j.observacion, N''))), N''), j.anexos
  FROM OPENJSON(@Items) WITH (codPap nvarchar(50) '$.codPap', cantidad decimal(18,4) '$.cantidad',
                              fechaEntrega date '$.fechaEntrega', observacion nvarchar(500) '$.observacion',
                              anexos nvarchar(max) '$.anexos' AS JSON) j
  WHERE LTRIM(RTRIM(ISNULL(j.codPap, N''))) <> N'';

  IF NOT EXISTS (SELECT 1 FROM @l) THROW 52001, 'Agregue al menos un material.', 1;
  IF EXISTS (SELECT 1 FROM @l WHERE Cant <= 0) THROW 52002, 'Todas las cantidades deben ser mayores a cero.', 1;
  IF EXISTS (SELECT 1 FROM @l WHERE FechaEntrega < @hoy) THROW 52003, 'La fecha de entrega es obligatoria y no puede ser anterior a hoy.', 1;
  IF EXISTS (SELECT 1 FROM @l x WHERE NOT EXISTS (SELECT 1 FROM dbo.Material m WHERE CAST(m.CodPap AS nvarchar(50)) = x.CodPap))
    THROW 52004, 'Hay materiales que no existen en el catalogo.', 1;
  IF NOT EXISTS (SELECT 1 FROM @l l CROSS APPLY OPENJSON(ISNULL(l.Anexos, N'[]')) a WHERE LTRIM(RTRIM(ISNULL(a.value, N''))) <> N'')
    THROW 52005, 'Falta agregar al menos una imagen o documento anexo.', 1;

  DECLARE @nomCli nvarchar(300) = (SELECT TOP (1) NombreCliente FROM dbo.Cliente WHERE IdCliente = @IdCliente);
  DECLARE @nomPro nvarchar(300) = (SELECT TOP (1) NombreProyecto FROM dbo.Proyecto WHERE IdProyecto = @IdProyecto);
  IF @nomCli IS NULL OR @nomPro IS NULL THROW 52006, 'Cliente o proyecto no validos.', 1;

  DECLARE @nro bigint, @nroTxt nvarchar(20);

  BEGIN TRY
    BEGIN TRANSACTION;

    -- Correlativo atomico (Constante CORRELATIVO / 8, como el VB, pero sin lectura previa).
    UPDATE dbo.Constante SET @nro = CAST(ValorFin AS bigint) + 1, ValorFin = @nro
    WHERE Campo = 'CORRELATIVO' AND Correlativo = 8;
    IF @nro IS NULL THROW 52007, 'No existe el correlativo de solicitudes de planta (Constante CORRELATIVO/8).', 1;
    SET @nroTxt = CAST(@nro AS nvarchar(20));

    INSERT INTO dbo.CabPlanta (Idcliente, IdProyecto, IdSite, CorreSite, TipoTrabajo, PedidoSap, NroSolicitud, IdSolicitud, ObsSolicitud,
                               Region, Oc, IdZona, NroGuia, Observacion, Usuario, FechaCreacion, HoraCreacion, IdEstado,
                               NombreCliente, NombreProyecto, NombreTrabajo, FormaEnvio, RazonSocial, Ubigeo, Direccion, Referencia,
                               IdConEntrega1, IdConEntrega2, IdSolicitante, IdMovimiento, DirDocumento)
    VALUES (@IdCliente, @IdProyecto, @IdSite, @CorreSite, @TipoTrabajo, '', @nroTxt, '', '',
            '', '', 0, '', ISNULL(@Comentario, N''), @Usuario, @hoy, @ahora, 1,
            @nomCli, @nomPro, '', 0, '', '', '', '',
            '', '', @IdSolicitante, 1, '');

    INSERT INTO dbo.DetPlanta (Idcliente, IdProyecto, IdSite, CorreSite, TipoTrabajo, PedidoSap, Correlativo, CodPap, Posicion, CantSap,
                               Centro, Almacen, Lote, Usuario, Fecha, Hora, IdEstado, NroEnvio, IdClienteOrigen, IdProyectoOrigen,
                               IdSiteOrigen, CorreSiteOrigen, TipoTrabajoOrigen, NroSolicitud, Serie, IdDespacho, FechaSolicitud,
                               IdRespSolicitud, FechaAprobar, ImagenSolicitud, CantDesp, IdBloqueo, FechaEntrega, Observacion)
    SELECT @IdCliente, @IdProyecto, @IdSite, @CorreSite, @TipoTrabajo, '', '', l.CodPap, l.Pos, l.Cant,
           '', '', '', @Usuario, @hoy, @ahora, 1, 0, 0, 0,
           '', 0, '', @nroTxt, '', 1, @hoy,
           @IdSolicitante, '', '', l.Cant, 0, l.FechaEntrega, l.Obs
    FROM @l l;

    INSERT INTO dbo.DetPlantaDoc (Idcliente, IdProyecto, IdSite, CorreSite, TipoTrabajo, PedidoSap, NroSolicitud, Usuario, Fecha, Hora,
                                  IdEstado, FechaCarga, IdRespCarga, ImagenCarga, Posicion, Correlativo)
    SELECT @IdCliente, @IdProyecto, @IdSite, @CorreSite, @TipoTrabajo, '', @nroTxt, @Usuario, @hoy, @ahora,
           1, @hoy, @IdEmpleadoCj, LTRIM(RTRIM(a.value)), l.Pos, 0
    FROM @l l CROSS APPLY OPENJSON(ISNULL(l.Anexos, N'[]')) a
    WHERE LTRIM(RTRIM(ISNULL(a.value, N''))) <> N'';

    -- Stock del material (mismo ajuste del VB).
    UPDATE s SET s.Solicitado = s.Solicitado - t.Cant, s.Aprobado = s.Aprobado + t.Cant
    FROM dbo.MaterialStock s
    INNER JOIN (SELECT CodPap, SUM(Cant) AS Cant FROM @l GROUP BY CodPap) t ON CAST(s.CodPap AS nvarchar(50)) = t.CodPap;

    INSERT INTO dbo.Kardex (TipoMovimiento, CantSap, CodPap, CantAnterior, CantRestante, Observaciones, IdCliente, IdProyecto, IdSite,
                            CorreSite, IdEmpleadoCj, Fecha, Hora, IdEstado, NroSolicitud, FilaSolicitud, Serie)
    SELECT 3, l.Cant, l.CodPap, 0, 0, 'PLANTA', @IdCliente, @IdProyecto, @IdSite, @CorreSite, @IdEmpleadoCj, @hoy, @ahora, 0,
           @nroTxt, l.Pos, ''
    FROM @l l;

    INSERT INTO dbo.MovMaterial (PedidoSap, Correlativo, Posicion, IdEstado, Usuario, Fecha, Hora, Observacion, CodPap, CantSap,
                                 NroSolicitud, IdMovimiento, IdCliente, IdProyecto, IdSite, CorreSite, TipoTrabajo, IdSolicitante)
    SELECT '', '', l.Pos, 1, @Usuario, @hoy, @ahora, ISNULL(l.Obs, N''), l.CodPap, l.Cant,
           @nroTxt, 1, @IdCliente, @IdProyecto, @IdSite, @CorreSite, @TipoTrabajo, @IdSolicitante
    FROM @l l;

    COMMIT;
  END TRY
  BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK;
    THROW;
  END CATCH;

  SELECT @nroTxt AS NroSolicitud, (SELECT COUNT(*) FROM @l) AS Lineas;
END;
GO
