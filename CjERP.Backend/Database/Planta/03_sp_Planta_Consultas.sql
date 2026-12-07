/* ------------------------------------------------------------------------------------------------
   Planta - consultas de lineas por etapa, anexos y ordenes de compra.
   PV: NO ejecutado ni probado contra la BD. Idempotente (CREATE OR ALTER).

   sp_Planta_Consultar @Etapa: ASIGNAR (IdEstado 1) | REQUERIR (2) | COMPRAR (6) | RECEPCIONAR (7, IdSub 1, con OC) |
                               FABRICAR (9, con OC) | GALVANIZAR (10, con OC) | DESPACHAR (12) | REPORTE (todos > 0).
   Los estados son los de CargarReponsable del VB. @IdResponsable filtra por el responsable propio de la etapa:
   ASIGNAR/COMPRAR -> IdRespReq, REQUERIR -> IdRespAprobar, RECEPCIONAR -> IdRespCompra, FABRICAR -> IdRespFab,
   GALVANIZAR -> IdRespGal, DESPACHAR -> IdRespDespacho.
   REPORTE oculta la fila "padre" de una compra (IdEstado 7, IdSub 1, sin OC): su trabajo continua en las filas por OC.
   Sin @NroSolicitud, REPORTE usa los ultimos 90 dias de FechaSolicitud si no se indica @Desde. Maximo @Top filas.
   El VB hacia GROUP BY con count(h.idsite); aqui el conteo de anexos es un subquery y el galvanizado un TOP 1 (sin duplicar filas).
------------------------------------------------------------------------------------------------ */
SET NOCOUNT ON;
GO
CREATE OR ALTER PROCEDURE dbo.sp_Planta_Consultar
  @Etapa          varchar(20),
  @NroSolicitud   nvarchar(20) = NULL,
  @Usuario        nvarchar(50) = NULL,      -- solo REPORTE: usuario que creo la solicitud
  @IdResponsable  int          = NULL,
  @IdCliente      int          = NULL,
  @IdProyecto     int          = NULL,
  @IdSite         nvarchar(50) = NULL,
  @CorreSite      int          = NULL,
  @Desde          date         = NULL,
  @Hasta          date         = NULL,
  @Top            int          = 5000
AS
BEGIN
  SET NOCOUNT ON;

  SET @Etapa = UPPER(LTRIM(RTRIM(@Etapa)));
  IF @Etapa NOT IN ('ASIGNAR','REQUERIR','COMPRAR','RECEPCIONAR','FABRICAR','GALVANIZAR','DESPACHAR','REPORTE')
    THROW 52100, 'Etapa de planta no valida.', 1;

  SET @NroSolicitud = NULLIF(LTRIM(RTRIM(@NroSolicitud)), N'');
  SET @Usuario      = NULLIF(LTRIM(RTRIM(@Usuario)), N'');
  SET @IdSite       = NULLIF(LTRIM(RTRIM(@IdSite)), N'');
  IF @Top IS NULL OR @Top <= 0 OR @Top > 20000 SET @Top = 5000;
  IF @Etapa = 'REPORTE' AND @NroSolicitud IS NULL AND @Desde IS NULL SET @Desde = DATEADD(DAY, -90, CAST(GETDATE() AS date));

  SELECT TOP (@Top)
         CAST(a.NroSolicitud AS nvarchar(20))            AS NroSolicitud,
         CAST(a.Posicion AS nvarchar(20))                AS Posicion,
         NULLIF(LTRIM(RTRIM(CAST(a.IdOcRel AS nvarchar(50)))), N'') AS IdOcRel,
         a.CorrelativoRel,
         CAST(a.CodPap AS nvarchar(50))                  AS CodPap,
         e.NombreMaterial,
         e.UnidadMedida,
         a.CantSap,
         a.IdCliente, b.NombreCliente, a.IdProyecto, c.NombreProyecto,
         a.IdSite, a.CorreSite, d.NombreSite, a.TipoTrabajo,
         a.IdEstado, j.ValorIni                          AS NomEstado,
         a.FechaSolicitud, a.FechaEntrega,
         DATEDIFF(DAY, CAST(GETDATE() AS date), a.FechaEntrega) AS DiasParaEntrega,
         a.Usuario                                       AS UsuarioSolicitud,
         a.Observacion                                   AS ObservacionLinea,
         a1.Observacion                                  AS Comentario,
         a.IdRespReq,     f.NombreEmpleado               AS Responsable,
         a.IdRespAprobar, v.NombreEmpleado               AS Validador,
         a.IdRespCompra,  g.NombreEmpleado               AS Comprador,
         a.RutaPre,
         (SELECT COUNT(*) FROM dbo.DetPlantaDoc h WHERE h.NroSolicitud = a.NroSolicitud AND h.Posicion = a.Posicion) AS CantImg,
         a.FechaRecojo, a.IdEstAdicional,
         a.FechaFab, a.FechaFinFab, a.IdEstadoFab, a.PesoDet,
         (SELECT TOP (1) i.NroGalvanizado FROM dbo.DetGalvanizado i WHERE i.NroSolicitud = a.NroSolicitud AND i.Posicion = a.Posicion) AS NroGalvanizado,
         a.IdProveedorGal, a.FechaGal, a.FechaFinGal, a.ImgGuiaGal, a.ImgPckGal,
         a.FechaDespacho, a.IdEstadoDespacho, a.ImgDespacho,
         (SELECT TOP (1) o.Detalle FROM dbo.DetOrdenCompra o
           WHERE CAST(o.IdOc AS nvarchar(50)) = CAST(a.IdOcRel AS nvarchar(50)) AND o.IdCliente = a.IdCliente
             AND o.IdProyecto = a.IdProyecto AND o.IdSite = a.IdSite AND o.Correlativo = a.CorreSite) AS DetalleOc
  FROM dbo.DetPlanta a
  LEFT JOIN dbo.CabPlanta a1 ON a1.NroSolicitud = a.NroSolicitud
  LEFT JOIN dbo.Cliente  b ON b.IdCliente = a.IdCliente
  LEFT JOIN dbo.Proyecto c ON c.IdProyecto = a.IdProyecto
  LEFT JOIN dbo.Site     d ON d.IdSite = a.IdSite AND d.Correlativo = a.CorreSite
  LEFT JOIN dbo.Material e ON e.CodPap = a.CodPap
  LEFT JOIN dbo.EmpleadoCj f ON f.IdEmpleado = a.IdRespReq
  LEFT JOIN dbo.EmpleadoCj v ON v.IdEmpleado = a.IdRespAprobar
  LEFT JOIN dbo.EmpleadoCj g ON g.IdEmpleado = a.IdRespCompra
  LEFT JOIN dbo.Constante  j ON j.Campo = 'estado_planta' AND j.Correlativo = a.IdEstado
  WHERE ( (@Etapa = 'ASIGNAR'     AND a.IdEstado = 1)
       OR (@Etapa = 'REQUERIR'    AND a.IdEstado = 2)
       OR (@Etapa = 'COMPRAR'     AND a.IdEstado = 6)
       OR (@Etapa = 'RECEPCIONAR' AND a.IdEstado = 7  AND a.IdSub = 1 AND NULLIF(LTRIM(RTRIM(CAST(a.IdOcRel AS nvarchar(50)))), N'') IS NOT NULL)
       OR (@Etapa = 'FABRICAR'    AND a.IdEstado = 9  AND NULLIF(LTRIM(RTRIM(CAST(a.IdOcRel AS nvarchar(50)))), N'') IS NOT NULL)
       OR (@Etapa = 'GALVANIZAR'  AND a.IdEstado = 10 AND NULLIF(LTRIM(RTRIM(CAST(a.IdOcRel AS nvarchar(50)))), N'') IS NOT NULL)
       OR (@Etapa = 'DESPACHAR'   AND a.IdEstado = 12)
       OR (@Etapa = 'REPORTE'     AND a.IdEstado > 0
                                  AND NOT (a.IdEstado = 7 AND a.IdSub = 1 AND NULLIF(LTRIM(RTRIM(CAST(a.IdOcRel AS nvarchar(50)))), N'') IS NULL)) )
    AND (@NroSolicitud IS NULL OR CAST(a.NroSolicitud AS nvarchar(20)) = @NroSolicitud)
    AND (@Usuario IS NULL OR a.Usuario = @Usuario)
    AND (@IdCliente IS NULL OR a.IdCliente = @IdCliente)
    AND (@IdProyecto IS NULL OR a.IdProyecto = @IdProyecto)
    AND (@IdSite IS NULL OR (a.IdSite = @IdSite AND a.CorreSite = @CorreSite))
    AND (@Desde IS NULL OR a.FechaSolicitud >= @Desde)
    AND (@Hasta IS NULL OR a.FechaSolicitud < DATEADD(DAY, 1, @Hasta))
    AND (@IdResponsable IS NULL OR @IdResponsable = (CASE @Etapa
           WHEN 'ASIGNAR'     THEN a.IdRespReq
           WHEN 'COMPRAR'     THEN a.IdRespReq
           WHEN 'REQUERIR'    THEN a.IdRespAprobar
           WHEN 'RECEPCIONAR' THEN a.IdRespCompra
           WHEN 'FABRICAR'    THEN a.IdRespFab
           WHEN 'GALVANIZAR'  THEN a.IdRespGal
           WHEN 'DESPACHAR'   THEN a.IdRespDespacho
           ELSE @IdResponsable END))
  ORDER BY a.FechaEntrega, a.NroSolicitud, a.Posicion;
END;
GO

/* Anexos (DetPlantaDoc) de una linea. Rutas: SharePoint (web) o codigo del gestor antiguo. */
CREATE OR ALTER PROCEDURE dbo.sp_Planta_Anexo_Listar
  @NroSolicitud nvarchar(20),
  @Posicion     nvarchar(20)
AS
BEGIN
  SET NOCOUNT ON;
  SELECT CAST(d.NroSolicitud AS nvarchar(20)) AS NroSolicitud, CAST(d.Posicion AS nvarchar(20)) AS Posicion,
         CAST(d.ImagenCarga AS nvarchar(500)) AS ImagenCarga, d.Usuario, d.FechaCarga
  FROM dbo.DetPlantaDoc d
  WHERE CAST(d.NroSolicitud AS nvarchar(20)) = @NroSolicitud AND CAST(d.Posicion AS nvarchar(20)) = @Posicion
  ORDER BY d.FechaCarga, d.ImagenCarga;
END;
GO

/* Ordenes de compra para la etapa Comprar (como GrdCompra_Click del VB).
   Con @IdSite/@CorreSite/@TipoTrabajo: las OC de ese sitio y trabajo ("Propias"). Sin ellos: todas las no rechazadas
   ("OC totales"), filtradas por @Texto (Nro. OC, cliente, proyecto, sitio) y limitadas a @Top.
   Importes en la moneda real de la OC (Moneda): NO se convierten. Estado 0 = OC no aprobada (no se puede relacionar). */
CREATE OR ALTER PROCEDURE dbo.sp_Planta_OrdenCompra_Listar
  @IdSite      nvarchar(50) = NULL,
  @CorreSite   int          = NULL,
  @TipoTrabajo nvarchar(100) = NULL,
  @Texto       nvarchar(100) = NULL,
  @Top         int          = 500
AS
BEGIN
  SET NOCOUNT ON;
  SET @IdSite = NULLIF(LTRIM(RTRIM(@IdSite)), N'');
  SET @Texto  = NULLIF(LTRIM(RTRIM(@Texto)), N'');
  IF @Top IS NULL OR @Top <= 0 OR @Top > 2000 SET @Top = 500;

  SELECT TOP (@Top)
         CAST(a.IdOc AS nvarchar(50)) AS IdOc, a.Correlativo, b.NombreCliente, c.NombreProyecto, a.IdSite, d.NombreSite, a.TipoTrabajo,
         e.Subtotal, e.Igv, e.Total, g.ValorIni AS Moneda, a.UsuarioCreacion AS Usuario, f.ValorIni AS FormaPago,
         h.ValorIni AS Comprobante, a.FechaCreacion, i.NombreEmpleado AS Responsable, e.IdEstado
  FROM dbo.DetOrdenCompra a
  INNER JOIN dbo.CabOrdenCompra e ON e.IdOc = a.IdOc
  LEFT JOIN dbo.Cliente  b ON b.IdCliente = a.IdCliente
  LEFT JOIN dbo.Proyecto c ON c.IdProyecto = a.IdProyecto
  LEFT JOIN dbo.Site     d ON d.IdSite = a.IdSite AND d.Correlativo = a.Correlativo
  LEFT JOIN dbo.Constante f ON f.Campo = 'FORMA_PAGO'  AND f.Correlativo = e.IdFormaPago
  LEFT JOIN dbo.Constante g ON g.Campo = 'TIPO_MONEDA' AND g.Correlativo = e.IdMoneda
  LEFT JOIN dbo.Constante h ON h.Campo = 'tipo_comprobante' AND h.Correlativo = e.IdComprobante
  LEFT JOIN dbo.Empleado  i ON i.IdEmpleado = e.IdResponsable
  WHERE e.IdEstado <> 6
    AND (@IdSite IS NULL OR (a.IdSite = @IdSite AND a.Correlativo = @CorreSite AND a.TipoTrabajo = @TipoTrabajo))
    AND (@Texto IS NULL OR CAST(a.IdOc AS nvarchar(50)) LIKE N'%' + @Texto + N'%' OR b.NombreCliente LIKE N'%' + @Texto + N'%'
         OR c.NombreProyecto LIKE N'%' + @Texto + N'%' OR d.NombreSite LIKE N'%' + @Texto + N'%' OR a.IdSite LIKE N'%' + @Texto + N'%')
  ORDER BY a.FechaCreacion DESC, a.IdOc DESC;
END;
GO
