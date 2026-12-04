/*
  Logistica de equipos - X ENVIAR (pestana "x Enviar" del FrmLogistic_v1) para la app movil.
  PV: NO ejecutado ni probado contra la BD. Requiere 36 (amplia ImagenEnvio/ImagenGuia a 300), 24 (sp_Logistica_Auditar) y los scripts de stock (sp_Stock_Mover).
  Reglas fuente: codigo VB GrabarEnvioSalida / CargarSalida (Logistica_25112026.txt) y LogisticaEtapaConfig (ENVIAR: 5 -> 11, Enviado -> Campo).

  Alcance (igual que x Despachar, decidido 2026-12-01): se consultan y operan solicitudes de AMBOS sistemas; CabSolicitud.IdWeb = 1 solo es referencia,
  salvo en el stock:
    - IdWeb = 1  : sp_Stock_Mover Enviado -> Campo (libro StockSaldo).
    - IdWeb NULL : colas de dbo.MaterialStock (del sistema antiguo): Enviado - cant, Campo + cant (lo mismo que hace el VB). Sin validar saldo de la cola.

  sp_Logistica_Envio_Consultar : lineas pendientes de enviar (DetSolicitud.IdEstado = 5, IdDespacho = 1) con filtros opcionales
                                 (solicitud(es) y relacion cliente-proyecto-site, igual que x Campo en el ERP web).
  sp_Logistica_Envio_Grabar    : registra la GUIA DE REMISION de lo seleccionado. Una sola guia para todas las lineas enviadas:
    - DetSolicitud (por linea): IdEstado 5 -> 11, NroGuia, IdAgencia, MontoEnvio (el mismo valor en cada linea, como el VB), FechaEnvio, HoraEnvio,
      ComenEnvio (descripcion), IdRespEnvio (quien envia = empleado de la sesion; NO hay validador), Aplica (1 si el material es 10 o 40, si no 0),
      ImagenEnvio (foto de ENVIO propia de cada linea; NULL si no se asigno), ImagenGuia (foto de la guia, la misma en todas las lineas), CantEnvio = cantidad despachada. En envio NO hay cantidad parcial (el VB la tenia pero su logica era
      inconsistente: ver docs/mobile/despachos-reglas-legado.md); lo despachado se envia completo.
    - CabSolicitud: IdEstado = 11 cuando ya no quedan lineas por enviar (5) y hay enviadas (11); si no, no cambia. NO se pisa IdDespachador
      (el VB lo sobrescribia con el responsable del envio).
    - MovMaterial, Kardex (3 / 'ENVIADO'), auditoria (sp_Logistica_Auditar) y stock.
  Errores propios: 51430..51439 (Envio).
*/
SET NOCOUNT ON;
GO

/* ------------------------------------------------------------------------------------------------
   Consulta: lineas por enviar (estado 5)
------------------------------------------------------------------------------------------------ */
CREATE OR ALTER PROCEDURE dbo.sp_Logistica_Envio_Consultar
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
         o.Nuevo                                AS EsSistemaNuevo
  FROM dbo.DetSolicitud b
  OUTER APPLY (SELECT TOP (1) c.FechaCreacion, c.IdSolicitante
               FROM dbo.CabSolicitud c
               WHERE c.NroSolicitud = b.NroSolicitud
               ORDER BY CASE WHEN c.IdMovimiento = 1 THEN 0 ELSE 1 END) a
  OUTER APPLY (SELECT CAST(CASE WHEN EXISTS (SELECT 1 FROM dbo.CabSolicitud w WHERE w.NroSolicitud = b.NroSolicitud AND w.IdWeb = 1)
                                THEN 1 ELSE 0 END AS bit) AS Nuevo) o
  -- El solicitante se busca en EmpleadoCj (solicitudes del sistema nuevo) o en Empleado (sistema antiguo), como hace el ERP web.
  OUTER APPLY (SELECT CASE WHEN o.Nuevo = 1
                           THEN (SELECT TOP (1) ec.NombreEmpleado FROM dbo.EmpleadoCj ec WHERE ec.IdEmpleado = a.IdSolicitante)
                           ELSE (SELECT TOP (1) ea.NombreEmpleado FROM dbo.Empleado ea WHERE ea.IdEmpleado = a.IdSolicitante) END AS Nombre) sol
  LEFT JOIN dbo.Material m  ON CAST(m.CodPap AS nvarchar(50)) = CAST(b.CodPap AS nvarchar(50))
  LEFT JOIN (SELECT TRY_CONVERT(int, c.Correlativo) AS IdEstado, MAX(c.ValorFin) AS Nombre
             FROM dbo.Constante c
             WHERE c.Campo = 'ESTADO_LOG' AND TRY_CONVERT(int, c.Correlativo) IS NOT NULL
             GROUP BY TRY_CONVERT(int, c.Correlativo)) e ON e.IdEstado = b.IdEstado
  LEFT JOIN dbo.Site s      ON s.IdSite = b.IdSite AND s.Correlativo = b.CorreSite
  LEFT JOIN dbo.Proyecto pr ON pr.IdProyecto = b.IdProyecto
  LEFT JOIN dbo.Cliente cl  ON cl.IdCliente = b.IdCliente
  WHERE b.IdDespacho = 1
    AND b.IdEstado = 5
    AND (@Solicitudes IS NULL OR CAST(b.NroSolicitud AS nvarchar(50)) IN (SELECT Nro FROM @sol))
    AND (@IdCliente IS NULL OR b.IdCliente = @IdCliente)
    AND (@IdProyecto IS NULL OR b.IdProyecto = @IdProyecto)
    AND (@IdSite IS NULL OR (b.IdSite = @IdSite AND b.CorreSite = ISNULL(@CorreSite, b.CorreSite)))
  ORDER BY b.IdSite, b.CorreSite, b.NroSolicitud, b.CodPap, TRY_CONVERT(int, b.Posicion)
  OPTION (RECOMPILE);
END;
GO

/* ------------------------------------------------------------------------------------------------
   Enviar: registra la guia de remision de las lineas indicadas (5 -> 11).
   @Items = [{"nroSolicitud":"123","posicion":"0"}]
------------------------------------------------------------------------------------------------ */
CREATE OR ALTER PROCEDURE dbo.sp_Logistica_Envio_Grabar
  @Items          nvarchar(max),
  @NroGuia        nvarchar(100),
  @IdAgencia      int,
  @Monto          decimal(18,2),
  @FechaEnvio     date,
  @HoraEnvio      datetime,
  @Descripcion    nvarchar(1000) = NULL,
  @ImagenGuia     nvarchar(300),
  @Usuario        nvarchar(50),
  @IdEmpleadoCj   int = NULL,
  @IdResponsable  int = NULL,
  @Procesadas     int OUTPUT
AS
BEGIN
  SET NOCOUNT ON;
  SET XACT_ABORT ON;

  IF OBJECT_ID(N'dbo.sp_Stock_Mover', N'P') IS NULL
    THROW 51430, 'Falta dbo.sp_Stock_Mover (ejecute los scripts de stock 01 a 05).', 1;
  IF OBJECT_ID(N'dbo.sp_Logistica_Auditar', N'P') IS NULL
    THROW 51431, 'Falta dbo.sp_Logistica_Auditar (ejecute el script 24).', 1;

  SET @NroGuia = NULLIF(LTRIM(RTRIM(@NroGuia)), N'');
  SET @ImagenGuia = NULLIF(LTRIM(RTRIM(@ImagenGuia)), N'');
  SET @Descripcion = NULLIF(LTRIM(RTRIM(@Descripcion)), N'');

  DECLARE @ahora datetime = CONVERT(datetime, SYSDATETIMEOFFSET() AT TIME ZONE 'SA Pacific Standard Time');
  DECLARE @hoy date = CAST(@ahora AS date);

  IF @NroGuia IS NULL THROW 51432, 'Debe ingresar el numero de la guia.', 1;
  IF @ImagenGuia IS NULL THROW 51433, 'Debe adjuntar la imagen de la guia.', 1;
  IF LEN(@ImagenGuia) > 300 THROW 51433, 'La ruta de la imagen de la guia supera los 300 caracteres de DetSolicitud.ImagenGuia.', 1;
  IF @Monto IS NULL OR @Monto < 0 THROW 51434, 'Debe ingresar el valor de la guia (cero o mayor).', 1;
  IF @FechaEnvio IS NULL OR @HoraEnvio IS NULL THROW 51435, 'Debe indicar la fecha y la hora del envio.', 1;
  -- El VB exige fecha/hora no futura; se admite 5 minutos de diferencia entre el reloj del celular y el del servidor.
  IF @HoraEnvio > DATEADD(MINUTE, 5, @ahora) THROW 51436, 'La fecha y hora del envio no pueden ser futuras.', 1;
  IF NOT EXISTS (SELECT 1 FROM dbo.Constante c WHERE c.Campo = 'AGENCIA' AND TRY_CONVERT(int, c.Correlativo) = @IdAgencia AND ISNULL(c.ValorFin, N'') <> N'DEL')
    THROW 51437, 'La agencia indicada no existe o esta eliminada.', 1;

  CREATE TABLE #Aud (Entidad nvarchar(100), IdRegistro nvarchar(100), Seccion nvarchar(100) NULL, Campo nvarchar(100),
                     ValorAnterior nvarchar(max) NULL, ValorNuevo nvarchar(max) NULL);

  DECLARE @j TABLE (Nro nvarchar(50), Pos nvarchar(20), Img nvarchar(300) NULL);
  INSERT INTO @j (Nro, Pos, Img)
  SELECT LTRIM(RTRIM(j.nroSolicitud)), LTRIM(RTRIM(j.posicion)), MAX(NULLIF(LTRIM(RTRIM(j.imagen)), N''))
  FROM OPENJSON(@Items) WITH (nroSolicitud nvarchar(50) '$.nroSolicitud', posicion nvarchar(20) '$.posicion', imagen nvarchar(300) '$.imagen') j
  WHERE LTRIM(RTRIM(ISNULL(j.nroSolicitud, N''))) <> N'' AND LTRIM(RTRIM(ISNULL(j.posicion, N''))) <> N''
  GROUP BY LTRIM(RTRIM(j.nroSolicitud)), LTRIM(RTRIM(j.posicion));

  IF NOT EXISTS (SELECT 1 FROM @j) THROW 51438, 'No hay registros seleccionados.', 1;
  IF EXISTS (SELECT 1 FROM @j WHERE LEN(Img) > 300) THROW 51433, 'La ruta de una foto de envio supera los 300 caracteres de DetSolicitud.ImagenEnvio.', 1;
  IF EXISTS (SELECT 1 FROM @j x WHERE NOT EXISTS
             (SELECT 1 FROM dbo.DetSolicitud b WHERE CAST(b.NroSolicitud AS nvarchar(50)) = x.Nro
                AND CAST(b.Posicion AS nvarchar(20)) = x.Pos AND b.IdDespacho = 1 AND b.IdEstado = 5))
    THROW 51439, 'Hay registros que ya no estan pendientes de envio. Vuelva a consultar.', 1;

  DECLARE @m TABLE (
    Id int IDENTITY(1,1) PRIMARY KEY,
    Nro nvarchar(50) NOT NULL, Pos nvarchar(20) NOT NULL, Corr nvarchar(50) NOT NULL, CodPap nvarchar(50) NOT NULL,
    Cant decimal(18,4) NOT NULL, Serie nvarchar(100) NULL, GuiaAnt nvarchar(100) NULL, AgenciaAnt int NULL, MontoAnt decimal(18,4) NULL,
    ImagenAnt nvarchar(300) NULL, ImagenGuiaAnt nvarchar(300) NULL, ImagenNueva nvarchar(300) NULL,
    IdCliente int NULL, IdProyecto int NULL, IdSite nvarchar(50) NULL, CorreSite int NULL, TipoTrabajo nvarchar(100) NULL, PedidoSap nvarchar(50) NULL,
    EsNuevo bit NOT NULL DEFAULT (0));

  INSERT INTO @m (Nro, Pos, Corr, CodPap, Cant, Serie, GuiaAnt, AgenciaAnt, MontoAnt, ImagenAnt, ImagenGuiaAnt, ImagenNueva,
                  IdCliente, IdProyecto, IdSite, CorreSite, TipoTrabajo, PedidoSap, EsNuevo)
  SELECT x.Nro, x.Pos, CAST(b.Correlativo AS nvarchar(50)), CAST(b.CodPap AS nvarchar(50)), b.CantSap,
         NULLIF(CAST(b.Serie AS nvarchar(100)), N''), CAST(b.NroGuia AS nvarchar(100)), b.IdAgencia, CAST(b.MontoEnvio AS decimal(18,4)),
         CAST(b.ImagenEnvio AS nvarchar(300)), CAST(b.ImagenGuia AS nvarchar(300)), x.Img,
         b.IdCliente, b.IdProyecto, CAST(b.IdSite AS nvarchar(50)), b.CorreSite, CAST(b.TipoTrabajo AS nvarchar(100)), CAST(b.PedidoSap AS nvarchar(50)),
         CAST(CASE WHEN EXISTS (SELECT 1 FROM dbo.CabSolicitud w WHERE w.NroSolicitud = x.Nro AND w.IdWeb = 1) THEN 1 ELSE 0 END AS bit)
  FROM @j x
  INNER JOIN dbo.DetSolicitud b ON CAST(b.NroSolicitud AS nvarchar(50)) = x.Nro AND CAST(b.Posicion AS nvarchar(20)) = x.Pos
                               AND b.IdDespacho = 1 AND b.IdEstado = 5;

  IF EXISTS (SELECT 1 FROM @m WHERE Cant <= 0)
    THROW 51439, 'Hay lineas con cantidad despachada en cero; no se pueden enviar.', 1;

  BEGIN TRY
    BEGIN TRANSACTION;

    UPDATE b
       SET b.IdEstado = 11, b.ComenEnvio = @Descripcion, b.FechaEnvio = @FechaEnvio, b.HoraEnvio = @HoraEnvio,
           b.NroGuia = @NroGuia, b.IdAgencia = @IdAgencia, b.MontoEnvio = @Monto, b.IdRespEnvio = @IdResponsable,
           b.Aplica = CASE WHEN LEFT(CAST(b.CodPap AS nvarchar(50)), 2) IN (N'10', N'40') THEN 1 ELSE 0 END,
           b.ImagenEnvio = m.ImagenNueva, b.ImagenGuia = @ImagenGuia, b.CantEnvio = m.Cant
    FROM dbo.DetSolicitud b
    INNER JOIN @m m ON CAST(b.NroSolicitud AS nvarchar(50)) = m.Nro AND CAST(b.Posicion AS nvarchar(20)) = m.Pos
                   AND b.IdDespacho = 1 AND b.IdEstado = 5;

    -- Auditoria de los UPDATE via dbo.sp_Logistica_Auditar (script 24).
    INSERT INTO #Aud (Entidad, IdRegistro, Seccion, Campo, ValorAnterior, ValorNuevo)
    SELECT N'DetSolicitud', CONCAT(m.Nro, N'-', m.Pos), N'ENVIO', v.Campo, v.Ant, v.Nue
    FROM @m m
    CROSS APPLY (VALUES (N'IdEstado', CONVERT(nvarchar(50), 5), CONVERT(nvarchar(50), 11)),
                        (N'NroGuia', m.GuiaAnt, @NroGuia),
                        (N'IdAgencia', CONVERT(nvarchar(50), m.AgenciaAnt), CONVERT(nvarchar(50), @IdAgencia)),
                        (N'MontoEnvio', CONVERT(nvarchar(50), m.MontoAnt), CONVERT(nvarchar(50), @Monto)),
                        (N'ImagenEnvio', m.ImagenAnt, m.ImagenNueva),
                        (N'ImagenGuia', m.ImagenGuiaAnt, @ImagenGuia)) v (Campo, Ant, Nue);

    -- Cabecera: 11 cuando ya no quedan lineas por enviar (5) y hay enviadas (11); si no, no cambia el estado.
    UPDATE a
       SET a.IdEstado = x.Nuevo
    OUTPUT N'CabSolicitud', CONVERT(nvarchar(100), inserted.NroSolicitud), N'ENVIO', N'IdEstado',
           CONVERT(nvarchar(50), deleted.IdEstado), CONVERT(nvarchar(50), inserted.IdEstado)
      INTO #Aud (Entidad, IdRegistro, Seccion, Campo, ValorAnterior, ValorNuevo)
    FROM dbo.CabSolicitud a
    CROSS APPLY (SELECT CASE
        WHEN EXISTS (SELECT 1 FROM dbo.DetSolicitud d WHERE d.NroSolicitud = a.NroSolicitud AND d.IdDespacho = 1 AND d.IdEstado = 5) THEN a.IdEstado
        WHEN EXISTS (SELECT 1 FROM dbo.DetSolicitud d WHERE d.NroSolicitud = a.NroSolicitud AND d.IdDespacho = 1 AND d.IdEstado = 11) THEN 11
        ELSE a.IdEstado END AS Nuevo) x
    WHERE CAST(a.NroSolicitud AS nvarchar(50)) IN (SELECT Nro FROM @m)
      AND a.IdEstado <> x.Nuevo;

    EXEC dbo.sp_Logistica_Auditar @Usuario = @Usuario;

    INSERT INTO dbo.MovMaterial
      (PedidoSap, Correlativo, Posicion, IdEstado, Usuario, Fecha, Hora, Observacion, CodPap, CantSap, NroSolicitud, IdMovimiento,
       IdCliente, IdProyecto, IdSite, CorreSite, TipoTrabajo, IdSolicitante)
    SELECT ISNULL(m.PedidoSap, ''), m.Corr, m.Pos, 11, @Usuario, @hoy, @ahora, ISNULL(@Descripcion, ''), m.CodPap, m.Cant, m.Nro, 1,
           m.IdCliente, m.IdProyecto, m.IdSite, m.CorreSite, m.TipoTrabajo, @IdResponsable
    FROM @m m;

    INSERT INTO dbo.Kardex
      (TipoMovimiento, CantSap, CodPap, CantAnterior, CantRestante, Observaciones, IdCliente, IdProyecto, IdSite, CorreSite,
       IdEmpleadoCj, Fecha, Hora, IdEstado, NroSolicitud, FilaSolicitud, Serie)
    SELECT 3, m.Cant, m.CodPap, 0, 0, 'ENVIADO', m.IdCliente, m.IdProyecto, m.IdSite, m.CorreSite,
           @IdEmpleadoCj, @hoy, @ahora, 5, m.Nro, TRY_CONVERT(int, m.Pos), ISNULL(m.Serie, '')
    FROM @m m;

    -- Stock: Enviado -> Campo.
    DECLARE @i int = 1, @max int = (SELECT MAX(Id) FROM @m);
    DECLARE @cod nvarchar(50), @cant decimal(18,4), @nro nvarchar(50), @pos nvarchar(20), @corr nvarchar(50), @serie nvarchar(100),
            @esNuevo bit, @clave nvarchar(100);
    WHILE @i <= @max
    BEGIN
      SELECT @cod = CodPap, @cant = Cant, @nro = Nro, @pos = Pos, @corr = Corr, @serie = Serie, @esNuevo = EsNuevo FROM @m WHERE Id = @i;

      IF @esNuevo = 0
      BEGIN
        -- Sistema antiguo: colas de MaterialStock (las del VB; no estan en el libro).
        UPDATE dbo.MaterialStock
           SET Enviado = ISNULL(Enviado, 0) - @cant,
               Campo   = ISNULL(Campo, 0) + @cant
         WHERE CodPap = @cod;
        IF @@ROWCOUNT = 0 THROW 51430, 'El material no tiene fila en MaterialStock; no se puede mover su stock.', 1;
      END
      ELSE
      BEGIN
        SET @clave = CONCAT(N'ENVIAR:', @nro, N'|', @pos);
        EXEC dbo.sp_Stock_Mover
          @CodPap = @cod, @BucketOrigen = 'Enviado', @BucketDestino = 'Campo', @Cantidad = @cant,
          @Operacion = 'ENVIAR', @Serie = @serie, @NroSolicitud = @nro, @Posicion = @pos, @CorrelativoDet = @corr,
          @IdEstadoDoc = 11, @Usuario = @Usuario, @IdEmpleadoCj = @IdEmpleadoCj, @Observacion = @Descripcion,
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
