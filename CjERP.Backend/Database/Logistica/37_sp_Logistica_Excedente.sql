/*
  Logistica de equipos - EXCEDENTE (pestana "Excedente" = XtabRecojo del FrmLogistic_v1) para la app movil.
  PV: NO ejecutado ni probado contra la BD. Requiere 24 (sp_Logistica_Auditar) y 35 (agencias).
  Reglas fuente: VB CargarRecojo / GrabarRecojo (Logistica_25112026.txt).

  Alcance (igual que x Despachar / x Enviar): se consultan y operan solicitudes de AMBOS sistemas (CabSolicitud.IdWeb solo es referencia).

  sp_Logistica_Excedente_Consultar : lineas con excedente pendiente de registrar el retorno: DetSolicitud.IdEstado IN (15, 17, 25) (9.RECOJO, 9.1.EXCEDENTE,
                                     NO_INSTALADO), IdDespacho = 1; filtros opcionales por solicitud(es) y relacion cliente-proyecto-site.
  sp_Logistica_Excedente_Grabar    : registra el RETORNO del excedente: una sola guia de retorno, agencia de retorno y foto para todas las lineas:
    - DetSolicitud (por linea): IdEstado -> 28 (RECOJO EXCEDENTES), FechaExce (hoy), IdAgenciaExce, IdExcedente (quien registra = empleado de la sesion),
      NroGuiaExce (guia de retorno), ImagenExcedente (foto PROPIA de la linea; si una linea no trae foto se usa la general del registro). No cambia la observacion ni las cantidades.
    - CabSolicitud: IdEstado = 28 cuando ya no quedan lineas de la solicitud en 15/17/25 (el VB la pasaba a 28 con la primera linea; asi no se adelanta
      la cabecera mientras queden lineas por registrar).
    - NO mueve stock ni escribe MovMaterial/Kardex: el VB lo deja para el paso siguiente (pestana Recojer, 28 -> 19: Excedente -> Disponible).
    - Auditoria (sp_Logistica_Auditar).
  Errores propios: 51450..51459 (Excedente).
*/
SET NOCOUNT ON;
GO

CREATE OR ALTER PROCEDURE dbo.sp_Logistica_Excedente_Consultar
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
    AND b.IdEstado IN (15, 17, 25)
    AND (@Solicitudes IS NULL OR CAST(b.NroSolicitud AS nvarchar(50)) IN (SELECT Nro FROM @sol))
    AND (@IdCliente IS NULL OR b.IdCliente = @IdCliente)
    AND (@IdProyecto IS NULL OR b.IdProyecto = @IdProyecto)
    AND (@IdSite IS NULL OR (b.IdSite = @IdSite AND b.CorreSite = ISNULL(@CorreSite, b.CorreSite)))
  ORDER BY b.IdSite, b.CorreSite, b.NroSolicitud, b.CodPap, TRY_CONVERT(int, b.Posicion)
  OPTION (RECOMPILE);
END;
GO


/* ------------------------------------------------------------------------------------------------
   Registrar excedente: guia de retorno + agencia de retorno + foto (15/17/25 -> 28).
   @Items = [{"nroSolicitud":"123","posicion":"0"}]
------------------------------------------------------------------------------------------------ */
CREATE OR ALTER PROCEDURE dbo.sp_Logistica_Excedente_Grabar
  @Items            nvarchar(max),
  @NroGuia          nvarchar(50),
  @IdAgencia        int,
  @ImagenExcedente  nvarchar(250) = NULL,   -- foto general: la usan las lineas que no traen la suya
  @Usuario          nvarchar(50),
  @IdEmpleadoCj     int = NULL,
  @IdResponsable    int = NULL,
  @Procesadas       int OUTPUT
AS
BEGIN
  SET NOCOUNT ON;
  SET XACT_ABORT ON;

  IF OBJECT_ID(N'dbo.sp_Logistica_Auditar', N'P') IS NULL
    THROW 51451, 'Falta dbo.sp_Logistica_Auditar (ejecute el script 24).', 1;

  SET @NroGuia = NULLIF(LTRIM(RTRIM(@NroGuia)), N'');
  SET @ImagenExcedente = NULLIF(LTRIM(RTRIM(@ImagenExcedente)), N'');

  DECLARE @ahora datetime = CONVERT(datetime, SYSDATETIMEOFFSET() AT TIME ZONE 'SA Pacific Standard Time');
  DECLARE @hoy datetime = CAST(CAST(@ahora AS date) AS datetime);

  IF @NroGuia IS NULL THROW 51452, 'Debe ingresar el numero de la guia de retorno.', 1;
  IF NOT EXISTS (SELECT 1 FROM dbo.Constante c WHERE c.Campo = 'AGENCIA' AND TRY_CONVERT(int, c.Correlativo) = @IdAgencia AND ISNULL(c.ValorFin, N'') <> N'DEL')
    THROW 51454, 'La agencia de retorno no existe o esta eliminada.', 1;

  CREATE TABLE #Aud (Entidad nvarchar(100), IdRegistro nvarchar(100), Seccion nvarchar(100) NULL, Campo nvarchar(100),
                     ValorAnterior nvarchar(max) NULL, ValorNuevo nvarchar(max) NULL);

  DECLARE @j TABLE (Nro nvarchar(50), Pos nvarchar(20), Img nvarchar(250) NULL, PRIMARY KEY (Nro, Pos));
  INSERT INTO @j (Nro, Pos, Img)
  SELECT LTRIM(RTRIM(j.nroSolicitud)), LTRIM(RTRIM(j.posicion)), MAX(NULLIF(LTRIM(RTRIM(j.imagen)), N''))
  FROM OPENJSON(@Items) WITH (nroSolicitud nvarchar(50) '$.nroSolicitud', posicion nvarchar(20) '$.posicion', imagen nvarchar(250) '$.imagen') j
  WHERE LTRIM(RTRIM(ISNULL(j.nroSolicitud, N''))) <> N'' AND LTRIM(RTRIM(ISNULL(j.posicion, N''))) <> N''
  GROUP BY LTRIM(RTRIM(j.nroSolicitud)), LTRIM(RTRIM(j.posicion));

  IF NOT EXISTS (SELECT 1 FROM @j) THROW 51455, 'No hay registros seleccionados.', 1;
  IF EXISTS (SELECT 1 FROM @j WHERE Img IS NULL) AND @ImagenExcedente IS NULL
    THROW 51453, 'Hay lineas sin foto del excedente: cargue la foto de cada linea o una general.', 1;
  IF EXISTS (SELECT 1 FROM @j x WHERE NOT EXISTS
             (SELECT 1 FROM dbo.DetSolicitud b WHERE CAST(b.NroSolicitud AS nvarchar(50)) = x.Nro
                AND CAST(b.Posicion AS nvarchar(20)) = x.Pos AND b.IdDespacho = 1 AND b.IdEstado IN (15, 17, 25)))
    THROW 51456, 'Hay registros que ya no estan pendientes de excedente. Vuelva a consultar.', 1;

  DECLARE @m TABLE (Nro nvarchar(50) NOT NULL, Pos nvarchar(20) NOT NULL, EstadoAnt int NULL, GuiaAnt nvarchar(100) NULL,
                    AgenciaAnt int NULL, ImagenAnt nvarchar(500) NULL, ImagenNueva nvarchar(250) NOT NULL, PRIMARY KEY (Nro, Pos));
  INSERT INTO @m (Nro, Pos, EstadoAnt, GuiaAnt, AgenciaAnt, ImagenAnt, ImagenNueva)
  SELECT x.Nro, x.Pos, b.IdEstado, CAST(b.NroGuiaExce AS nvarchar(100)), b.IdAgenciaExce, CAST(b.ImagenExcedente AS nvarchar(500)), ISNULL(x.Img, @ImagenExcedente)
  FROM @j x
  INNER JOIN dbo.DetSolicitud b ON CAST(b.NroSolicitud AS nvarchar(50)) = x.Nro AND CAST(b.Posicion AS nvarchar(20)) = x.Pos
                               AND b.IdDespacho = 1 AND b.IdEstado IN (15, 17, 25);

  BEGIN TRY
    BEGIN TRANSACTION;

    UPDATE b
       SET b.IdEstado = 28, b.FechaExce = @hoy, b.IdAgenciaExce = @IdAgencia, b.IdExcedente = @IdResponsable,
           b.NroGuiaExce = @NroGuia, b.ImagenExcedente = m.ImagenNueva
    FROM dbo.DetSolicitud b
    INNER JOIN @m m ON CAST(b.NroSolicitud AS nvarchar(50)) = m.Nro AND CAST(b.Posicion AS nvarchar(20)) = m.Pos
                   AND b.IdDespacho = 1 AND b.IdEstado IN (15, 17, 25);

    INSERT INTO #Aud (Entidad, IdRegistro, Seccion, Campo, ValorAnterior, ValorNuevo)
    SELECT N'DetSolicitud', CONCAT(m.Nro, N'-', m.Pos), N'EXCEDENTE', v.Campo, v.Ant, v.Nue
    FROM @m m
    CROSS APPLY (VALUES (N'IdEstado', CONVERT(nvarchar(50), m.EstadoAnt), CONVERT(nvarchar(50), 28)),
                        (N'NroGuiaExce', m.GuiaAnt, @NroGuia),
                        (N'IdAgenciaExce', CONVERT(nvarchar(50), m.AgenciaAnt), CONVERT(nvarchar(50), @IdAgencia)),
                        (N'ImagenExcedente', m.ImagenAnt, m.ImagenNueva)) v (Campo, Ant, Nue);

    -- Cabecera: 28 cuando ya no quedan lineas por registrar (15/17/25) y hay alguna en 28.
    UPDATE a
       SET a.IdEstado = 28
    OUTPUT N'CabSolicitud', CONVERT(nvarchar(100), inserted.NroSolicitud), N'EXCEDENTE', N'IdEstado',
           CONVERT(nvarchar(50), deleted.IdEstado), CONVERT(nvarchar(50), inserted.IdEstado)
      INTO #Aud (Entidad, IdRegistro, Seccion, Campo, ValorAnterior, ValorNuevo)
    FROM dbo.CabSolicitud a
    WHERE CAST(a.NroSolicitud AS nvarchar(50)) IN (SELECT Nro FROM @m)
      AND a.IdEstado <> 28
      AND NOT EXISTS (SELECT 1 FROM dbo.DetSolicitud d WHERE d.NroSolicitud = a.NroSolicitud AND d.IdDespacho = 1 AND d.IdEstado IN (15, 17, 25))
      AND EXISTS (SELECT 1 FROM dbo.DetSolicitud d WHERE d.NroSolicitud = a.NroSolicitud AND d.IdDespacho = 1 AND d.IdEstado = 28);

    EXEC dbo.sp_Logistica_Auditar @Usuario = @Usuario;

    SET @Procesadas = (SELECT COUNT(*) FROM @m);
    COMMIT TRANSACTION;
  END TRY
  BEGIN CATCH
    IF XACT_STATE() <> 0 ROLLBACK TRANSACTION;
    THROW;
  END CATCH;
END;
GO
