using System.Data;
using System.Globalization;
using System.Text.Json;
using CjERP.Application.DTOs;
using CjERP.Application.Interfaces.Services;
using CjERP.Infrastructure.Persistence.Sql;
using CjERP.Shared.Configuration;
using Dapper;
using MailKit.Security;
using MailKitSmtpClient = MailKit.Net.Smtp.SmtpClient;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using MimeKit;
using QuestPDF.Fluent;

namespace CjERP.Infrastructure.Services;

public class OrdenCompraService : IOrdenCompraService
{
    private static decimal ObtenerTasaIgv(int? idComprobante) => idComprobante switch
    {
        2 or 6 => 0.18m,
        5 => 0.08m,
        _ => 0m,
    };

    private const string BuscarCabeceraSp = "dbo.sp_OrdenCompra_BuscarCabecera";
    private const string BuscarDetalleSp = "dbo.sp_OrdenCompra_BuscarDetalle";
    private const string BuscarRecibosAsociadosSp = "dbo.sp_OrdenCompra_BuscarRecibosAsociados";
    private const string InsertarSp = "dbo.sp_OrdenCompra_Insertar";
    private const string RechazarMasivoSp = "dbo.sp_OrdenCompra_RechazarMasivo";
    private const string BuscarOrigenPagoNuevoSql = """
        SELECT TOP 1
            det.IdProyecto,
            det.IdCliente,
            det.IdSite,
            det.Correlativo AS CorreSite,
            det.IdTarea,
            det.TipoTrabajo,
            det.Detalle,
            det.Ot,
            cab.IdAprobador1,
            cab.IdSolicitante,
            cab.IdResponsable,
            cab.IdGestor,
            cab.IdValidador,
            cab.IdMoneda,
            cab.IdComprobante,
            cab.IdFormaPago,
            ISNULL(cab.IdWeb, 0) AS IdWeb,
            -- Saldo por posición: subtotal de la fila (cantidad x precio), no el de toda la OC.
            CAST(det.Cantidad AS DECIMAL(18,4)) * CAST(det.PrecioUnitario AS DECIMAL(18,4)) AS SubtotalOc,
            site.NombreSite AS SiteNombre
        FROM dbo.CabOrdenCompra cab
        INNER JOIN dbo.DetOrdenCompra det ON det.IdOc = cab.IdOc
        LEFT JOIN dbo.Site site ON site.IdSite = det.IdSite AND site.Correlativo = det.Correlativo
        WHERE cab.IdOc = @IdOc
          AND det.Fila = @Fila;
        """;
    // La grilla envía los textos ya limpios (el trim de JS quita espacios duros y de control), pero
    // CuentaEmpleado puede traer NBSP, tabulaciones o saltos de línea que LTRIM/RTRIM de SQL no quitan.
    private static string NormalizarTextoCuentaSql(string expresion) =>
        $"LTRIM(RTRIM(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(ISNULL({expresion}, N''), NCHAR(160), N' '), NCHAR(9), N' '), NCHAR(10), N' '), NCHAR(13), N' '), NCHAR(8203), N''), NCHAR(65279), N'')))";

    private static readonly string BuscarBancoCuentaPagoNuevoSql = $"""
        SELECT TOP 1 cuenta.IdBanco
        FROM dbo.CuentaEmpleado cuenta
        WHERE cuenta.IdEmpleado = @IdResponsable
          AND {NormalizarTextoCuentaSql("cuenta.Cuenta")} = {NormalizarTextoCuentaSql("@Cuenta")}
          AND {NormalizarTextoCuentaSql("cuenta.CuentaInter")} = {NormalizarTextoCuentaSql("@CuentaInter")}
          AND {NormalizarTextoCuentaSql("cuenta.NombreCta")} = {NormalizarTextoCuentaSql("@NombreCta")};
        """;
    private const string BuscarSaldoPagoNuevoSql = """
        SELECT ISNULL(SUM(ISNULL(planilla.Subtotal, 0)), 0)
        FROM dbo.Planilla planilla
        WHERE planilla.IdOc = @IdOcTexto
          AND TRY_CONVERT(INT, NULLIF(LTRIM(RTRIM(CONVERT(VARCHAR(50), planilla.IdOc))), '')) = @IdOc
          AND planilla.Fila = @Fila
          AND ISNULL(planilla.Estado, 0) <> 3;
        """;
    private const string AsociarPagoNuevoOcSql = """
        UPDATE dbo.Planilla
        SET IdOc = CONVERT(VARCHAR(50), @IdOc),
            Fila = @Fila
        WHERE Correlativo = @Correlativo;
        """;
    private const string ActualizarIdWebSql = """
        UPDATE dbo.CabOrdenCompra
        SET IdWeb = @IdWeb
        WHERE IdOc = @IdOc;
        """;
    private const string BuscarAprobacionSql = """
        SELECT TOP 1 IdOc, IdAprobador1, IdAprobador2, IdAprobador3, IdEstado
        FROM dbo.CabOrdenCompra
        WHERE IdOc = @IdOc;
        """;
    private const string BuscarEstadosAprobacionBandejaSql = """
        SELECT IdOc, IdAprobador1, IdAprobador2, IdAprobador3, IdEstado
        FROM dbo.CabOrdenCompra
        WHERE IdOc IN (
            SELECT TRY_CONVERT(int, ids.value)
            FROM STRING_SPLIT(@IdsOcCsv, ',') ids
        );
        """;
    // Combinaciones distintas Cliente/Proyecto/Site/Tipo de trabajo/Tarea por OC (todas las posiciones, no solo la primera).
    private const string BuscarOtsCabeceraSql = """
        SELECT det.IdOc,
               ISNULL(LTRIM(RTRIM(cli.NombreCliente)), '') AS Cliente,
               ISNULL(LTRIM(RTRIM(pro.NombreProyecto)), '') AS Proyecto,
               ISNULL(NULLIF(LTRIM(RTRIM(siteOc.NombreSite)), ''), ISNULL(CONVERT(varchar(50), det.IdSite), '')) AS Site,
               ISNULL(LTRIM(RTRIM(det.TipoTrabajo)), '') AS TipoTrabajo,
               ISNULL(LTRIM(RTRIM(tarea.ValorIni)), '') AS Tarea
        FROM dbo.DetOrdenCompra det
        LEFT JOIN dbo.Cliente cli ON cli.IdCliente = det.IdCliente
        LEFT JOIN dbo.Proyecto pro ON pro.IdProyecto = det.IdProyecto
        LEFT JOIN dbo.Site siteOc ON siteOc.IdSite = det.IdSite AND siteOc.Correlativo = det.Correlativo
        LEFT JOIN dbo.Constante tarea ON tarea.Campo = 'TAREA' AND tarea.Correlativo = det.IdTarea
        WHERE det.IdOc IN (SELECT TRY_CONVERT(int, ids.value) FROM STRING_SPLIT(@IdsOcCsv, ',') ids)
        GROUP BY det.IdOc, cli.NombreCliente, pro.NombreProyecto, siteOc.NombreSite, det.IdSite, det.TipoTrabajo, tarea.ValorIni
        ORDER BY det.IdOc, cli.NombreCliente, pro.NombreProyecto, siteOc.NombreSite;
        """;
    private const string BuscarDetallePosicionesSql = """
        SELECT det.IdOc,
               det.Fila,
               ISNULL(LTRIM(RTRIM(cli.NombreCliente)), '') AS Cliente,
               ISNULL(LTRIM(RTRIM(pro.NombreProyecto)), '') AS Proyecto,
               ISNULL(NULLIF(LTRIM(RTRIM(siteOc.NombreSite)), ''), ISNULL(CONVERT(varchar(50), det.IdSite), '')) AS Site,
               ISNULL(LTRIM(RTRIM(det.TipoTrabajo)), '') AS TipoTrabajo,
               ISNULL(CONVERT(varchar(50), det.Ot), '') AS Ot,
               ISNULL(LTRIM(RTRIM(tarea.ValorIni)), '') AS Tarea,
               ISNULL(LTRIM(RTRIM(det.Detalle)), '') AS Detalle
        FROM dbo.DetOrdenCompra det
        LEFT JOIN dbo.Cliente cli ON cli.IdCliente = det.IdCliente
        LEFT JOIN dbo.Proyecto pro ON pro.IdProyecto = det.IdProyecto
        LEFT JOIN dbo.Site siteOc ON siteOc.IdSite = det.IdSite AND siteOc.Correlativo = det.Correlativo
        LEFT JOIN dbo.Constante tarea ON tarea.Campo = 'TAREA' AND tarea.Correlativo = det.IdTarea
        WHERE det.IdOc IN (SELECT TRY_CONVERT(int, ids.value) FROM STRING_SPLIT(@IdsOcCsv, ',') ids)
        ORDER BY det.IdOc, det.Fila;
        """;
    private const string BuscarDestinatariosCorreoOcSql = """
        SELECT DISTINCT LTRIM(RTRIM(ValorIni))
        FROM dbo.Constante
        WHERE UPPER(LTRIM(RTRIM(Campo))) = 'CORREO_OC'
          AND TRY_CONVERT(INT, ValorFin) = 1
          AND NULLIF(LTRIM(RTRIM(ValorIni)), '') IS NOT NULL;
        """;
    private const string BuscarCorreoSolicitanteOcSql = """
        SELECT TOP 1
            empleado.Correo
        FROM dbo.CabOrdenCompra cab
        INNER JOIN dbo.Empleado empleado ON empleado.IdEmpleado = cab.IdSolicitante
        WHERE cab.IdOc = @IdOc;
        """;
    private const string BuscarPdfMetadataSql = """
        SELECT TOP 1
            cab.FechaCreacion AS FechaOrden,
            COALESCE(forma.ValorIni, '') AS FormaPago,
            cab.DiasPago,
            CAST(CASE
                WHEN cab.IdEstado IN (3, 6)
                  OR EXISTS (
                      SELECT 1
                      FROM dbo.DetOrdenCompra det
                      WHERE det.IdOc = cab.IdOc
                        AND det.IdEstado IN (3, 6)
                  ) THEN 1
                ELSE 0
            END AS bit) AS EsRechazada
        FROM dbo.CabOrdenCompra cab
        OUTER APPLY (
            SELECT TOP 1 c.ValorIni
            FROM dbo.Constante c
            WHERE c.Correlativo = cab.IdFormaPago
              AND c.Campo = 'TIPO_PAGO'
              AND c.Sociedad = 'PE01'
              AND c.Programa = 'PLANTILLA'
        ) forma
        WHERE cab.IdOc = @IdOc;
        """;
    private const string BuscarAprobadoresRegistradosPdfSql = """
        SELECT TOP 1
            ISNULL(cab.IdWeb, 0) AS IdWeb,
            cab.IdAprobador1,
            cab.IdAprobador2,
            cab.IdAprobador3
        FROM dbo.CabOrdenCompra cab
        WHERE cab.IdOc = @IdOc;
        """;
    private const string BuscarDetalleEditarSql = """
        SELECT TOP 1
            IdOc,
            IdSite,
            Correlativo,
            Fila,
            IdAprobador3,
            {0} AS ValorAnterior
        FROM dbo.DetOrdenCompra
        WHERE IdOc = @IdOc
          AND IdSite = @IdSite
          AND (@Correlativo IS NULL OR Correlativo = @Correlativo)
          AND (@Fila IS NULL OR Fila = @Fila);
        """;
    private const string ActualizarDetalleSql = """
        UPDATE dbo.DetOrdenCompra
        SET {0} = {1}
        WHERE IdOc = @IdOc
          AND IdSite = @IdSite
          AND (@Correlativo IS NULL OR Correlativo = @Correlativo)
          AND (@Fila IS NULL OR Fila = @Fila);
        """;
    private const string BuscarRecibosSinAsociarSql = """
        SELECT
            a.Correlativo,
            a.FecIngreso,
            a.Subtotal,
            a.Igv,
            a.Total,
            b.ValorIni AS Moneda,
            a.Detalle,
            COALESCE(a.ImgSustento, '') AS RutaImagen,
            a.IdCliente,
            a.IdProyecto,
            a.IdSite,
            a.CorreSite,
            a.Tipo_Trabajo AS TipoTrabajo,
            c.ValorIni AS Comprobante,
            tipoPago.ValorIni AS TipoPago,
            d.NombreEmpleado AS Responsable,
            COALESCE(gestorCj.NombreEmpleado, gestorLegacy.NombreEmpleado, '') AS Gestor,
            COALESCE(validadorCj.NombreEmpleado, validadorLegacy.NombreEmpleado, '') AS Validador,
            d.NroDocumento,
            e.ValorIni AS Estado,
            f.ValorIni AS Tarea,
            a.Fila,
            TRY_CONVERT(int, NULLIF(LTRIM(RTRIM(CONVERT(varchar(50), a.IdOc))), '')) AS IdOc
        FROM dbo.Planilla a
        LEFT JOIN dbo.Constante b ON b.Campo = 'TIPO_MONEDA' AND a.TipoMoneda = b.Correlativo
        LEFT JOIN dbo.Constante c ON c.Campo = 'TIPO_COMPROBANTE' AND a.IdComprobante = c.Correlativo
        LEFT JOIN dbo.Constante tipoPago ON tipoPago.Campo = 'TIPO_PAGO' AND a.IdTipoPago = tipoPago.Correlativo
        LEFT JOIN dbo.Empleado d ON a.IdResponsable = d.IdEmpleado
        LEFT JOIN dbo.Empleado gestorLegacy ON a.IdGestor = gestorLegacy.IdEmpleado AND ISNULL(a.IdWeb, 0) <> 1
        LEFT JOIN dbo.EmpleadoCj gestorCj ON a.IdGestor = gestorCj.IdEmpleado AND ISNULL(a.IdWeb, 0) = 1
        LEFT JOIN dbo.Empleado validadorLegacy ON a.IdValidador = validadorLegacy.IdEmpleado AND ISNULL(a.IdWeb, 0) <> 1
        LEFT JOIN dbo.EmpleadoCj validadorCj ON a.IdValidador = validadorCj.IdEmpleado AND ISNULL(a.IdWeb, 0) = 1
        LEFT JOIN dbo.Constante e ON e.Campo = 'ESTADO' AND a.Estado = e.Correlativo
        LEFT JOIN dbo.Constante f ON f.Campo = 'TAREA' AND f.Correlativo = a.IdTarea
        WHERE (a.Fila IS NULL OR TRY_CONVERT(varchar(50), a.Fila) = '')
          AND a.Estado IN (0, 1, 2, 4, 5, 6, 7)
          AND (a.IdOc IS NULL OR LTRIM(RTRIM(CONVERT(varchar(50), a.IdOc))) = '')
          AND EXISTS (
              SELECT 1
              FROM dbo.DetOrdenCompra doc
              WHERE doc.IdOc = @IdOc
                AND (@Fila IS NULL OR doc.Fila = @Fila)
                AND doc.IdCliente = a.IdCliente
                AND doc.IdProyecto = a.IdProyecto
                AND doc.IdSite = a.IdSite
                AND ISNULL(doc.Correlativo, 0) = ISNULL(a.CorreSite, 0)
                AND ISNULL(doc.TipoTrabajo, '') = ISNULL(a.Tipo_Trabajo, '')
          )
        ORDER BY a.TipoMoneda, a.FecIngreso, a.Correlativo;
        """;
    private const string AsociarReciboSql = """
        UPDATE a
        SET IdOc = CONVERT(varchar(50), @IdOc),
            Fila = doc.Fila
        FROM dbo.Planilla a
        CROSS APPLY (
            SELECT TOP 1 d.Fila
            FROM dbo.DetOrdenCompra d
            WHERE d.IdOc = @IdOc
              AND (@Fila IS NULL OR d.Fila = @Fila)
              AND d.IdCliente = a.IdCliente
              AND d.IdProyecto = a.IdProyecto
              AND d.IdSite = a.IdSite
              AND ISNULL(d.Correlativo, 0) = ISNULL(a.CorreSite, 0)
              AND ISNULL(d.TipoTrabajo, '') = ISNULL(a.Tipo_Trabajo, '')
            ORDER BY d.Fila
        ) doc
        WHERE a.Correlativo = @Correlativo
          AND (a.IdOc IS NULL OR LTRIM(RTRIM(CONVERT(varchar(50), a.IdOc))) = '')
          AND (@RequierePagado = 0 OR a.Estado = 4);
        """;
    private const string BuscarMontoOcSql = """
        WITH PosicionObjetivo AS (
            SELECT TOP 1
                doc.IdSite,
                doc.TipoTrabajo
            FROM dbo.DetOrdenCompra doc
            WHERE doc.IdOc = @IdOc
              AND (@Fila IS NULL OR doc.Fila = @Fila)
            ORDER BY doc.Fila
        )
        SELECT
            f.IdOc,
            cab.FechaCreacion AS FechaOc,
            f.IdCliente,
            f.IdProyecto,
            f.Correlativo,
            b.NombreCliente,
            c.NombreProyecto,
            f.TipoTrabajo,
            f.IdSite,
            d.NombreSite,
            COALESCE(a.MontoOc, 0) AS MontoOc,
            COALESCE(f.Cantidad * f.PrecioUnitario, 0) AS PagadoFic,
            CASE WHEN COALESCE(a.MontoOc, 0) = 0 THEN 0
                 ELSE COALESCE(f.Cantidad * f.PrecioUnitario, 0) / NULLIF(a.MontoOc, 0)
            END AS AvanceFic,
            CASE WHEN f.IdEstado = 1 THEN COALESCE(f.Cantidad * f.PrecioUnitario, 0) ELSE 0 END AS Pagado,
            CASE WHEN COALESCE(a.MontoOc, 0) = 0 THEN 0
                 ELSE (CASE WHEN f.IdEstado = 1 THEN COALESCE(f.Cantidad * f.PrecioUnitario, 0) ELSE 0 END) / NULLIF(a.MontoOc, 0)
            END AS Avance,
            COALESCE(a.MontoOc, 0) - COALESCE(f.Cantidad * f.PrecioUnitario, 0) AS Saldo,
            f.Detalle,
            CASE
                WHEN f.IdEstado = 6 THEN COALESCE(n.ValorIni, 'Rechazado')
                WHEN f.IdAprobador3 > 0 THEN 'Aprobado'
                WHEN f.IdAprobador2 > 0 THEN 'En 3er. Aprob'
                WHEN f.IdAprobador1 > 0 THEN 'En 2da. Aprob'
                ELSE 'En 1er. Aprob'
            END AS Estado,
            f.Fila,
            COALESCE(sol.NombreEmpleado, solWeb.NombreEmpleado, '') AS Solicitante
        FROM PosicionObjetivo objetivo
        INNER JOIN dbo.DetOrdenCompra f
            ON f.IdSite = objetivo.IdSite
           AND ISNULL(f.TipoTrabajo, '') = ISNULL(objetivo.TipoTrabajo, '')
        OUTER APPLY (
            SELECT TOP 1 imp.MontoOc, imp.Correlativo
            FROM dbo.Importar imp
            WHERE imp.IdSite = f.IdSite
              AND ISNULL(imp.TipoTrabajo, '') = ISNULL(f.TipoTrabajo, '')
              AND imp.IdEstado = 1
            ORDER BY
                CASE WHEN imp.IdCliente = f.IdCliente THEN 0 ELSE 1 END,
                CASE WHEN imp.IdProyecto = f.IdProyecto THEN 0 ELSE 1 END,
                CASE WHEN ISNULL(imp.Correlativo, 0) = ISNULL(f.Correlativo, 0) THEN 0 ELSE 1 END
        ) a
        LEFT JOIN dbo.CabOrdenCompra cab ON cab.IdOc = f.IdOc
        LEFT JOIN dbo.Empleado empSol
            ON cab.IdSolicitante = empSol.IdEmpleado
           AND (cab.IdWeb <> 1 OR cab.IdWeb IS NULL)
        LEFT JOIN dbo.EmpleadoCj sol
            ON sol.IdEmpleado = empSol.IdEmpleadoCj
           AND (cab.IdWeb <> 1 OR cab.IdWeb IS NULL)
        LEFT JOIN dbo.EmpleadoCj solWeb
            ON cab.IdSolicitante = solWeb.IdEmpleado
           AND cab.IdWeb = 1
        LEFT JOIN dbo.Cliente b ON f.IdCliente = b.IdCliente
        LEFT JOIN dbo.Proyecto c ON f.IdProyecto = c.IdProyecto
        LEFT JOIN dbo.Site d ON f.IdSite = d.IdSite AND f.Correlativo = d.Correlativo
        LEFT JOIN dbo.Constante n ON f.IdEstado = n.Correlativo AND n.Campo = 'estado_log'
        WHERE ISNULL(f.IdEstado, 0) <> 6
        ORDER BY f.TipoTrabajo, f.IdOc, f.Fila;
        """;
    private const string BuscarEdicionCabeceraSql = """
        SELECT TOP 1
            IdOc, IdSolicitante, IdResponsable, IdValidador, IdGestor,
            IdMoneda, IdComprobante, IdFormaPago, DiasPago,
            FechaCreacion AS FechaOrden, ISNULL(Observacion, '') AS Observacion
        FROM dbo.CabOrdenCompra
        WHERE IdOc = @IdOc;
        """;
    // Una sola sentencia para todas las posiciones (JSON con su número de posición): con la BD remota lenta,
    // un UPDATE por posición (round-trip cada uno) superaba el timeout al guardar OC de más de 100 posiciones.
    private const string ActualizarDatosOperativosInsertSql = """
        ;WITH DetalleOrdenado AS (
            SELECT
                IdOc,
                Fila,
                ROW_NUMBER() OVER (PARTITION BY IdOc ORDER BY Fila) AS Posicion
            FROM dbo.DetOrdenCompra
            WHERE IdOc = @IdOc
        ),
        Datos AS (
            SELECT Posicion, Correlativo, TipoTrabajo, IdTarea, Ot, IdComprobante, IdEstadoDetalle, PrecioUnitario
            FROM OPENJSON(@DatosJson) WITH (
                Posicion INT '$.posicion',
                Correlativo INT '$.correlativo',
                TipoTrabajo NVARCHAR(200) '$.tipoTrabajo',
                IdTarea INT '$.idTarea',
                Ot NVARCHAR(200) '$.ot',
                IdComprobante INT '$.idComprobante',
                IdEstadoDetalle INT '$.idEstadoDetalle',
                PrecioUnitario DECIMAL(18,4) '$.precioUnitario'
            )
        )
        UPDATE det
        SET Correlativo = datos.Correlativo,
            TipoTrabajo = datos.TipoTrabajo,
            IdTipoTrabajo = COALESCE(tipoTrabajo.IdTipoTrabajo, det.IdTipoTrabajo),
            IdTarea = datos.IdTarea,
            Ot = datos.Ot,
            IdComprobante = COALESCE(datos.IdComprobante, @IdComprobanteCabecera),
            IdEstado = COALESCE(datos.IdEstadoDetalle, det.IdEstado),
            -- sp_OrdenCompra_Insertar (no versionado) graba el precio a 2 decimales; la columna es numeric(18,4).
            PrecioUnitario = datos.PrecioUnitario,
            UsuarioCreacion = @UsuarioCreacion,
            FechaCreacion = @FechaCreacion,
            HoraCreacion = @HoraCreacion
        FROM dbo.DetOrdenCompra det
        INNER JOIN DetalleOrdenado ordenado
            ON ordenado.IdOc = det.IdOc
           AND ordenado.Fila = det.Fila
        INNER JOIN Datos datos
            ON datos.Posicion = ordenado.Posicion
        OUTER APPLY (
            SELECT TOP (1) constante.Correlativo AS IdTipoTrabajo
            FROM dbo.Constante constante
            WHERE constante.Campo = 'TIPO_TRABAJO'
              AND UPPER(LTRIM(RTRIM(constante.ValorIni))) = UPPER(LTRIM(RTRIM(datos.TipoTrabajo)))
            ORDER BY constante.Correlativo
        ) tipoTrabajo
        WHERE det.IdOc = @IdOc;
        """;
    private const string ActualizarCabeceraEdicionSql = """
        UPDATE dbo.CabOrdenCompra
        SET IdSolicitante = @IdSolicitante,
            IdResponsable = @IdResponsable,
            UsuarioCreacion = @UsuarioCreacion,
            FechaCreacion = @FechaCreacion,
            HoraCreacion = @HoraCreacion,
            Observacion = @Observacion,
            IdMoneda = @IdMoneda,
            IdComprobante = @IdComprobante,
            IdValidador = @IdValidador,
            IdGestor = @IdGestor,
            IdFormaPago = @IdFormaPago,
            DiasPago = @DiasPago,
            Subtotal = @Subtotal,
            Igv = @Igv,
            Total = @Total
        WHERE IdOc = @IdOc;
        """;
    private const string BuscarPosicionEliminarSql = """
        SELECT CAST(IdSite AS NVARCHAR(100)) AS IdSite,
               CAST(Detalle AS NVARCHAR(500)) AS Detalle,
               CAST(Cantidad AS DECIMAL(18,4)) AS Cantidad,
               CAST(PrecioUnitario AS DECIMAL(18,4)) AS PrecioUnitario
        FROM dbo.DetOrdenCompra
        WHERE IdOc = @IdOc AND Fila = @Fila;
        """;
    private const string RecalcularTotalesCabeceraSql = """
        UPDATE cab
        SET Subtotal = ISNULL(x.Subtotal, 0),
            Igv = ISNULL(x.Igv, 0),
            Total = ISNULL(x.Subtotal, 0) + ISNULL(x.Igv, 0)
        FROM dbo.CabOrdenCompra cab
        OUTER APPLY (
            SELECT
                SUM(CAST(det.Cantidad AS DECIMAL(18,4)) * CAST(det.PrecioUnitario AS DECIMAL(18,4))) AS Subtotal,
                SUM(
                    CAST(det.Cantidad AS DECIMAL(18,4)) * CAST(det.PrecioUnitario AS DECIMAL(18,4))
                    * CASE det.IdComprobante
                        WHEN 2 THEN 0.18
                        WHEN 5 THEN 0.08
                        WHEN 6 THEN 0.18
                        ELSE 0
                      END
                ) AS Igv
            FROM dbo.DetOrdenCompra det
            WHERE det.IdOc = cab.IdOc
              AND ISNULL(det.IdEstado, 0) <> 6
        ) x
        WHERE cab.IdOc = @IdOc;

        SELECT CAST(Subtotal AS DECIMAL(18,4)) AS Subtotal,
               CAST(Igv AS DECIMAL(18,4)) AS Igv,
               CAST(Total AS DECIMAL(18,4)) AS Total
        FROM dbo.CabOrdenCompra
        WHERE IdOc = @IdOc;
        """;
    private const string EliminarPosicionSql = """
        DELETE FROM dbo.DetOrdenCompra
        WHERE IdOc = @IdOc AND Fila = @Fila;
        """;
    private const string ExistePlanillaPosicionSql = """
        SELECT CASE WHEN EXISTS (
            SELECT 1
            FROM dbo.Planilla
            WHERE TRY_CONVERT(INT, IdOc) = @IdOc
              AND Fila = @Fila
        ) THEN 1 ELSE 0 END;
        """;
    private const string ActualizarDetalleEdicionSql = """
        UPDATE dbo.DetOrdenCompra
        SET IdCliente = COALESCE(NULLIF(@IdCliente, 0), IdCliente),
            IdProyecto = COALESCE(NULLIF(@IdProyecto, 0), IdProyecto),
            IdSite = COALESCE(NULLIF(@IdSite, ''), IdSite),
            Correlativo = COALESCE(NULLIF(@Correlativo, 0), Correlativo),
            TipoTrabajo = COALESCE(NULLIF(@TipoTrabajo, ''), TipoTrabajo),
            IdTarea = COALESCE(NULLIF(@IdTarea, 0), IdTarea),
            Ot = COALESCE(NULLIF(@Ot, ''), Ot),
            Detalle = @Detalle,
            Cantidad = @Cantidad,
            PrecioUnitario = @PrecioUnitario,
            IdComprobante = @IdComprobante,
            ImgOc = @ImgOc,
            ImgPresupuesto = @ImgPresupuesto
        WHERE IdOc = @IdOc AND Fila = @Fila;
        """;
    private const string BuscarEdicionDetalleSql = """
        SELECT
            det.IdOc,
            cab.IdSolicitante,
            cab.IdResponsable,
            cab.IdMoneda,
            det.IdCliente,
            cli.NombreCliente,
            det.IdProyecto,
            pro.NombreProyecto,
            det.IdSite,
            COALESCE(NULLIF(sit.NombreSite, ''), NULLIF(imp.Site, ''), '') AS NombreSite,
            COALESCE(NULLIF(det.TipoTrabajo, ''), NULLIF(planilla.TipoTrabajo, ''), NULLIF(imp.TipoTrabajo, ''), '') AS TipoTrabajo,
            COALESCE(NULLIF(det.IdTarea, 0), planilla.IdTarea) AS IdTarea,
            COALESCE(NULLIF(tarea.ValorIni, ''), '') AS Tarea,
             det.Detalle,
             det.Cantidad,
             det.PrecioUnitario,
             COALESCE(det.Cantidad, 0) * COALESCE(det.PrecioUnitario, 0) AS SubtotalD,
             COALESCE(NULLIF(det.Ot, ''), NULLIF(planilla.Ot, ''), NULLIF(imp.Ot, ''), '') AS Ot,
            det.Fila,
            det.Correlativo,
            det.ImgOc,
            det.ImgPresupuesto,
            det.IdComprobante
        FROM dbo.DetOrdenCompra det
        INNER JOIN dbo.CabOrdenCompra cab ON cab.IdOc = det.IdOc
        LEFT JOIN dbo.Cliente cli ON cli.IdCliente = det.IdCliente
        LEFT JOIN dbo.Proyecto pro ON pro.IdProyecto = det.IdProyecto
        OUTER APPLY (
            SELECT TOP 1 site.NombreSite
            FROM dbo.Site site
            WHERE site.IdSite = det.IdSite
            ORDER BY CASE WHEN site.Correlativo = det.Correlativo THEN 0 ELSE 1 END, site.Correlativo
        ) sit
        OUTER APPLY (
            SELECT TOP 1
                p.Tipo_Trabajo AS TipoTrabajo,
                p.IdTarea,
                p.Ot
            FROM dbo.Planilla p
            -- IdOc de Planilla se almacena como texto. Compararlo directamente
            -- evita convertir toda la tabla por cada fila de DetOrdenCompra y
            -- permite aprovechar un índice por (IdOc, Fila, Correlativo).
            WHERE p.IdOc = CONVERT(varchar(50), det.IdOc)
              AND (p.Fila = det.Fila OR det.Fila IS NULL)
            ORDER BY CASE WHEN p.Fila = det.Fila THEN 0 ELSE 1 END, p.Correlativo DESC
        ) planilla
        OUTER APPLY (
            SELECT TOP 1 i.Site, i.TipoTrabajo, i.Ot
            FROM dbo.Importar i
            WHERE i.IdCliente = det.IdCliente
              AND i.IdProyecto = det.IdProyecto
              AND i.IdSite = det.IdSite
            ORDER BY CASE WHEN i.Correlativo = det.Correlativo THEN 0 ELSE 1 END, i.Correlativo
        ) imp
        LEFT JOIN dbo.Constante tarea ON tarea.Correlativo = COALESCE(NULLIF(det.IdTarea, 0), planilla.IdTarea)
            AND LOWER(tarea.Campo) IN ('tarea', 'tipo_tarea')
        WHERE det.IdOc = @IdOc
        ORDER BY det.Fila;
        """;
    private const string InsertarDetalleEdicionSql = """
        INSERT INTO dbo.DetOrdenCompra
            (IdOc, Fila, IdCliente, IdProyecto, IdSite, Correlativo, TipoTrabajo, IdTipoTrabajo, IdTarea, Ot,
             Detalle, Cantidad, PrecioUnitario, IdComprobante, ImgOc, ImgPresupuesto,
             UsuarioCreacion, FechaCreacion, HoraCreacion)
        SELECT
            @IdOc, @Fila, @IdCliente, @IdProyecto, @IdSite, @Correlativo, @TipoTrabajo,
            tipoTrabajo.IdTipoTrabajo, @IdTarea, @Ot,
            @Detalle, @Cantidad, @PrecioUnitario, COALESCE(@IdComprobante, @IdComprobanteCabecera), @ImgOc, @ImgPresupuesto,
            @UsuarioCreacion, @FechaCreacion, @HoraCreacion
        FROM (VALUES (1)) origen(Id)
        OUTER APPLY (
            SELECT TOP (1) constante.Correlativo AS IdTipoTrabajo
            FROM dbo.Constante constante
            WHERE constante.Campo = 'TIPO_TRABAJO'
              AND UPPER(LTRIM(RTRIM(constante.ValorIni))) = UPPER(LTRIM(RTRIM(@TipoTrabajo)))
            ORDER BY constante.Correlativo
        ) tipoTrabajo;
        """;
    private const string BuscarConsumoOcSql = """
        SELECT TOP (1)
            cab.IdOc,
            @Fila AS Fila,
            COALESCE(cab.Subtotal, 0) AS TotalOc,
            COALESCE((
                SELECT SUM(COALESCE(p.Subtotal, 0))
                FROM dbo.Planilla p
                WHERE TRY_CONVERT(INT, NULLIF(LTRIM(RTRIM(CONVERT(VARCHAR(50), p.IdOc))), '')) = @IdOc
                  AND (@Fila IS NULL OR p.Fila = @Fila)
                  AND p.Estado = 4
            ), 0) AS PagadoOc
        FROM dbo.CabOrdenCompra cab
        WHERE cab.IdOc = @IdOc
          AND (
              @Fila IS NULL
              OR EXISTS (
                  SELECT 1
                  FROM dbo.DetOrdenCompra det
                  WHERE det.IdOc = cab.IdOc
                    AND det.Fila = @Fila
              )
          );
        """;
    private readonly ISqlCommandFactory _sqlCommandFactory;
    private readonly IPlanillaService _planillaService;
    private readonly SmtpSettings _smtpSettings;
    private readonly IGraphMailSender _graphMailSender;
    private readonly ILogger<OrdenCompraService> _logger;

    private sealed class PagoNuevoOrigen
    {
        public int IdProyecto { get; set; }
        public int IdCliente { get; set; }
        public string IdSite { get; set; } = string.Empty;
        public int CorreSite { get; set; }
        public int IdTarea { get; set; }
        public string? TipoTrabajo { get; set; }
        public string? Detalle { get; set; }
        public string? Ot { get; set; }
        public int IdAprobador1 { get; set; }
        public int IdSolicitante { get; set; }
        public int IdResponsable { get; set; }
        public int IdGestor { get; set; }
        public int IdValidador { get; set; }
        public int IdMoneda { get; set; }
        public int IdComprobante { get; set; }
        public int IdFormaPago { get; set; }
        public int IdWeb { get; set; }
        public decimal SubtotalOc { get; set; }
        public string? SiteNombre { get; set; }
    }

    private sealed class OtCabeceraLookup
    {
        public int IdOc { get; set; }
        public string Cliente { get; set; } = string.Empty;
        public string Proyecto { get; set; } = string.Empty;
        public string Site { get; set; } = string.Empty;
        public string TipoTrabajo { get; set; } = string.Empty;
        public string Tarea { get; set; } = string.Empty;
    }

    private sealed class DetallePosicionLookup
    {
        public int IdOc { get; set; }
        public int Fila { get; set; }
        public string Cliente { get; set; } = string.Empty;
        public string Proyecto { get; set; } = string.Empty;
        public string Site { get; set; } = string.Empty;
        public string TipoTrabajo { get; set; } = string.Empty;
        public string Ot { get; set; } = string.Empty;
        public string Tarea { get; set; } = string.Empty;
        public string Detalle { get; set; } = string.Empty;
    }

    private sealed class EmpleadoEquivalenciaCj
    {
        public int IdEmpleado { get; set; }
        public int? IdEmpleadoCj { get; set; }
    }

    public OrdenCompraService(
        ISqlCommandFactory sqlCommandFactory,
        IPlanillaService planillaService,
        IOptions<SmtpSettings> smtpSettings,
        IGraphMailSender graphMailSender,
        ILogger<OrdenCompraService> logger)
    {
        _sqlCommandFactory = sqlCommandFactory;
        _planillaService = planillaService;
        _smtpSettings = smtpSettings.Value;
        _graphMailSender = graphMailSender;
        _logger = logger;
    }

    public async Task<IEnumerable<OrdenCompraCabeceraDto>> BuscarCabeceraAsync(
        OrdenCompraConsultaRequestDto request,
        CancellationToken cancellationToken = default)
    {
        await using var connection = _sqlCommandFactory.CreateConnection();
        // El rango de fechas (CabOrdenCompra.FechaCreacion) lo resuelve el SP con @FechaInicio/@FechaFin.
        var cabeceras = (await connection.QueryAsync<OrdenCompraCabeceraDto>(
            _sqlCommandFactory.Create(
                BuscarCabeceraSp,
                BuildConsultaParameters(request, incluirFechas: true),
                CommandType.StoredProcedure,
                cancellationToken,
                commandTimeout: 120))).ToList();

        // La bandeja de aprobación solo necesita las OC pendientes de validar: se descartan aquí, antes del
        // enriquecimiento y de la serialización, en lugar de enviar todo el historial al navegador.
        if (request.SoloPendientesAprobacion)
        {
            cabeceras = cabeceras.Where(OrdenCompraBandeja.EsPendienteDeAprobacion).ToList();
        }

        // Rendimiento: el filtro por OC debe ser un semi-join sobre STRING_SPLIT. La version anterior
        // (CHARINDEX sobre una lista CSV con todas las OC) recorria la lista completa por cada fila de
        // CabOrdenCompra y crecia de forma cuadratica con el numero de OC, provocando timeouts en produccion.
        // Los tres niveles vigentes se definen en EmpleadoCjDetalle del
        // solicitante. No se deben reutilizar los nombres históricos que pueda
        // devolver sp_OrdenCompra_BuscarCabecera para los niveles 2 y 3.
        var idsOc = cabeceras
            .Select(item => item.IdOc)
            .Where(idOc => idOc > 0)
            .Distinct()
            .ToArray();

        if (idsOc.Length == 0)
            return cabeceras;

        try
        {
        var estadosAprobacion = await connection.QueryAsync<EstadoAprobacionBandejaLookup>(
            new CommandDefinition(
                BuscarEstadosAprobacionBandejaSql,
                new { IdsOcCsv = string.Join(',', idsOc) },
                cancellationToken: cancellationToken,
                commandTimeout: 120));
        var estadosAprobacionPorOc = estadosAprobacion
            .GroupBy(item => item.IdOc)
            .ToDictionary(group => group.Key, group => group.First());

        foreach (var cabecera in cabeceras)
        {
            if (!estadosAprobacionPorOc.TryGetValue(cabecera.IdOc, out var estadoAprobacion))
                continue;

            cabecera.IdAprobador1 = estadoAprobacion.IdAprobador1;
            cabecera.IdAprobador2 = estadoAprobacion.IdAprobador2;
            cabecera.IdAprobador3 = estadoAprobacion.IdAprobador3;
            cabecera.IdEstado = estadoAprobacion.IdEstado;
        }

        var otsFilas = await connection.QueryAsync<OtCabeceraLookup>(
            new CommandDefinition(
                BuscarOtsCabeceraSql,
                new { IdsOcCsv = string.Join(',', idsOc) },
                cancellationToken: cancellationToken,
                commandTimeout: 120));
        var otsPorOc = otsFilas
            .GroupBy(item => item.IdOc)
            .ToDictionary(
                group => group.Key,
                group => group.Select(item => new OrdenCompraCabeceraOtDto
                {
                    Cliente = item.Cliente,
                    Proyecto = item.Proyecto,
                    Site = item.Site,
                    TipoTrabajo = item.TipoTrabajo,
                    Tarea = item.Tarea,
                }).ToList());
        foreach (var cabecera in cabeceras)
        {
            if (otsPorOc.TryGetValue(cabecera.IdOc, out var ots))
                cabecera.Ots = ots;
        }

        var detallesFilas = await connection.QueryAsync<DetallePosicionLookup>(
            new CommandDefinition(
                BuscarDetallePosicionesSql,
                new { IdsOcCsv = string.Join(',', idsOc) },
                cancellationToken: cancellationToken,
                commandTimeout: 120));
        var detallesPorOc = detallesFilas
            .GroupBy(item => item.IdOc)
            .ToDictionary(
                group => group.Key,
                group => group.Select(item => new OrdenCompraCabeceraDetalleDto
                {
                    Fila = item.Fila,
                    Cliente = item.Cliente,
                    Proyecto = item.Proyecto,
                    Site = item.Site,
                    TipoTrabajo = item.TipoTrabajo,
                    Ot = item.Ot,
                    Tarea = item.Tarea,
                    Detalle = item.Detalle,
                }).ToList());
        foreach (var cabecera in cabeceras)
        {
            if (detallesPorOc.TryGetValue(cabecera.IdOc, out var detallePosiciones))
                cabecera.DetallePosiciones = detallePosiciones;
        }

        var validadores = await connection.QueryAsync<ValidadorOcLookup>(
            new CommandDefinition(
                """
                SELECT cab.IdOc,
                       responsable.NombreEmpleado AS Validador,
                       segundo.NombreEmpleado AS Validador2,
                       tercero.NombreEmpleado AS Validador3,
                       COALESCE(solicitanteCj.NombreEmpleado, solicitanteUnificado.NombreEmpleado, solicitanteLegacy.NombreEmpleado, CONVERT(varchar(20), cab.IdSolicitante), '') AS SolicitanteCabecera,
                       COALESCE(validadorCj.NombreEmpleado, validadorNombreLegacy.NombreEmpleado, CONVERT(varchar(20), cab.IdValidador), '') AS ValidadorCabecera
                FROM dbo.CabOrdenCompra cab
                LEFT JOIN dbo.Empleado solicitanteLegacy
                    ON solicitanteLegacy.IdEmpleado = cab.IdSolicitante
                   AND ISNULL(cab.IdWeb, 0) <> 1
                LEFT JOIN dbo.EmpleadoCj solicitanteCj
                    ON solicitanteCj.IdEmpleado = cab.IdSolicitante
                    AND ISNULL(cab.IdWeb, 0) = 1
                LEFT JOIN dbo.EmpleadoCj solicitanteUnificado
                    ON solicitanteUnificado.IdEmpleado = solicitanteLegacy.IdEmpleadoCj
                LEFT JOIN dbo.Empleado validadorNombreLegacy
                    ON validadorNombreLegacy.IdEmpleado = cab.IdValidador
                    AND ISNULL(cab.IdWeb, 0) <> 1
                LEFT JOIN dbo.EmpleadoCj validadorCj
                    ON validadorCj.IdEmpleado = cab.IdValidador
                    AND ISNULL(cab.IdWeb, 0) = 1
                OUTER APPLY (
                    SELECT TOP 1
                        detalle.IdResponsableCj,
                        detalle.IdSegundoVacaciones,
                        detalle.IdTerceroVacaciones
                    FROM dbo.EmpleadoCjDetalle detalle
                    WHERE detalle.IdEmpleadoCj = CASE
                        WHEN ISNULL(cab.IdWeb, 0) = 1 THEN cab.IdSolicitante
                        ELSE solicitanteLegacy.IdEmpleadoCj
                    END
                ) detalleEmpleado
                LEFT JOIN dbo.EmpleadoCj responsable
                    ON responsable.IdEmpleado = detalleEmpleado.IdResponsableCj
                LEFT JOIN dbo.EmpleadoCj segundo
                    ON segundo.IdEmpleado = detalleEmpleado.IdSegundoVacaciones
                LEFT JOIN dbo.EmpleadoCj tercero
                    ON tercero.IdEmpleado = detalleEmpleado.IdTerceroVacaciones
                WHERE cab.IdOc IN (SELECT TRY_CONVERT(int, ids.value) FROM STRING_SPLIT(@IdsOcCsv, ',') ids);
                """,
                new { IdsOcCsv = string.Join(',', idsOc) },
                cancellationToken: cancellationToken,
                commandTimeout: 120));

        // Una misma OC puede tener más de una relación histórica en Empleado.
        // Los datos de cabecera son los mismos para cada una, por lo que se
        // consolida por OC antes de enriquecer el resultado del SP.
        var validadoresPorOc = validadores
            .GroupBy(item => item.IdOc)
            .ToDictionary(group => group.Key, group => group.First());

        foreach (var cabecera in cabeceras)
        {
            if (!validadoresPorOc.TryGetValue(cabecera.IdOc, out var validadoresEmpleado))
                continue;

            if (!string.IsNullOrWhiteSpace(validadoresEmpleado.Validador))
                cabecera.Validador = validadoresEmpleado.Validador.Trim();
            if (!string.IsNullOrWhiteSpace(validadoresEmpleado.Validador2))
                cabecera.Validador2 = validadoresEmpleado.Validador2.Trim();
            if (!string.IsNullOrWhiteSpace(validadoresEmpleado.Validador3))
                cabecera.Validador3 = validadoresEmpleado.Validador3.Trim();
            if (!string.IsNullOrWhiteSpace(validadoresEmpleado.SolicitanteCabecera))
                cabecera.SolicitanteCabecera = validadoresEmpleado.SolicitanteCabecera.Trim();
            if (!string.IsNullOrWhiteSpace(validadoresEmpleado.ValidadorCabecera))
                cabecera.ValidadorCabecera = validadoresEmpleado.ValidadorCabecera.Trim();
        }

        }
        catch (Exception exception)
        {
            _logger.LogWarning(exception,
                "No se pudo enriquecer la bandeja de OC con nombres unificados; se usarán los datos de {StoredProcedure}.",
                BuscarCabeceraSp);
        }

        return cabeceras;
    }

    public async Task<IEnumerable<OrdenCompraDetalleDto>> BuscarDetalleAsync(
        OrdenCompraConsultaRequestDto request,
        CancellationToken cancellationToken = default)
    {
        await using var connection = _sqlCommandFactory.CreateConnection();
        var detalle = (await connection.QueryAsync<OrdenCompraDetalleDto>(
            _sqlCommandFactory.Create(
                BuscarDetalleSp,
                BuildConsultaParameters(request),
                CommandType.StoredProcedure,
                cancellationToken,
                commandTimeout: 120))).ToList();

        // El SP no devuelve DetOrdenCompra.IdEstado: se completa para poder marcar las posiciones rechazadas (6).
        var idsOc = detalle.Select(item => item.IdOc).Where(id => id > 0).Distinct().ToArray();
        if (idsOc.Length > 0)
        {
            try
            {
                var estados = await connection.QueryAsync<(int IdOc, int? Fila, int? IdEstado)>(
                    new CommandDefinition(
                        "SELECT IdOc, Fila, IdEstado FROM dbo.DetOrdenCompra WHERE IdOc IN @IdsOc;",
                        new { IdsOc = idsOc },
                        cancellationToken: cancellationToken,
                        commandTimeout: 60));
                var porClave = estados
                    .Where(e => e.Fila.HasValue)
                    .GroupBy(e => (e.IdOc, e.Fila!.Value))
                    .ToDictionary(g => g.Key, g => g.First().IdEstado);
                foreach (var item in detalle.Where(i => i.Fila.HasValue))
                {
                    if (porClave.TryGetValue((item.IdOc, item.Fila!.Value), out var idEstado))
                    {
                        item.IdEstadoDetalle = idEstado;
                    }
                }
            }
            catch (Exception exception) when (exception is not OperationCanceledException)
            {
                _logger.LogWarning(exception, "No se pudo completar el estado de las posiciones de la OC.");
            }
        }

        return detalle;
    }

    public async Task<OrdenCompraRechazarDetalleResultDto> RechazarDetalleAsync(
        int idOc,
        IReadOnlyCollection<int> filas,
        CancellationToken cancellationToken = default)
    {
        var filasUnicas = filas.Where(f => f >= 0).Distinct().ToArray();
        if (idOc <= 0 || filasUnicas.Length == 0)
        {
            throw new InvalidOperationException("Seleccione al menos una posición para rechazar.");
        }

        await using var connection = _sqlCommandFactory.CreateConnection();
        await connection.OpenAsync(cancellationToken);
        await using var transaction = await connection.BeginTransactionAsync(cancellationToken);

        try
        {
            foreach (var fila in filasUnicas)
            {
                var idEstado = await connection.QuerySingleOrDefaultAsync<int?>(new CommandDefinition(
                    "SELECT TOP 1 ISNULL(IdEstado, 0) FROM dbo.DetOrdenCompra WHERE IdOc = @IdOc AND Fila = @Fila;",
                    new { IdOc = idOc, Fila = fila }, transaction, cancellationToken: cancellationToken));
                if (idEstado is null)
                {
                    throw new InvalidOperationException($"No se encontró la posición {fila} de la orden de compra {idOc}.");
                }

                if (idEstado == 6)
                {
                    throw new InvalidOperationException($"La posición {fila} ya está rechazada.");
                }

                // Mismo criterio que el rechazo de la OC completa: los recibos rechazados (Estado 3) no bloquean.
                var conRecibos = await connection.ExecuteScalarAsync<int>(new CommandDefinition(
                    """
                    SELECT CASE WHEN EXISTS (
                        SELECT 1 FROM dbo.Planilla
                        WHERE TRY_CONVERT(INT, IdOc) = @IdOc AND Fila = @Fila
                          AND ISNULL(TRY_CONVERT(int, Estado), -1) <> 3
                    ) THEN 1 ELSE 0 END;
                    """,
                    new { IdOc = idOc, Fila = fila }, transaction, cancellationToken: cancellationToken));
                if (conRecibos != 0)
                {
                    throw new InvalidOperationException($"No se puede rechazar la posición {fila} porque tiene recibos asociados.");
                }
            }

            await connection.ExecuteAsync(new CommandDefinition(
                "UPDATE dbo.DetOrdenCompra SET IdEstado = 6 WHERE IdOc = @IdOc AND Fila IN @Filas;",
                new { IdOc = idOc, Filas = filasUnicas }, transaction, cancellationToken: cancellationToken));

            var activas = await connection.ExecuteScalarAsync<int>(new CommandDefinition(
                "SELECT COUNT(*) FROM dbo.DetOrdenCompra WHERE IdOc = @IdOc AND ISNULL(IdEstado, 0) <> 6;",
                new { IdOc = idOc }, transaction, cancellationToken: cancellationToken));
            var ocRechazada = activas == 0;
            if (ocRechazada)
            {
                // Sin posiciones vigentes la OC queda rechazada (IdEstado 6 de cabecera, igual que el rechazo completo).
                await connection.ExecuteAsync(new CommandDefinition(
                    "UPDATE dbo.CabOrdenCompra SET IdEstado = 6 WHERE IdOc = @IdOc;",
                    new { IdOc = idOc }, transaction, cancellationToken: cancellationToken));
            }

            var totales = await connection.QuerySingleAsync<TotalesCabecera>(new CommandDefinition(
                RecalcularTotalesCabeceraSql,
                new { IdOc = idOc }, transaction, cancellationToken: cancellationToken));

            await transaction.CommitAsync(cancellationToken);

            return new OrdenCompraRechazarDetalleResultDto
            {
                IdOc = idOc,
                FilasRechazadas = filasUnicas.OrderBy(f => f).ToList(),
                OcRechazada = ocRechazada,
                Subtotal = totales.Subtotal,
                Igv = totales.Igv,
                Total = totales.Total,
            };
        }
        catch
        {
            await transaction.RollbackAsync(CancellationToken.None);
            throw;
        }
    }

    public async Task<int> InsertarAsync(
        OrdenCompraInsertRequestDto request,
        CancellationToken cancellationToken = default)
    {
        await using var connection = _sqlCommandFactory.CreateConnection();

        var detalleJson = JsonSerializer.Serialize(
            request.Detalle.Select(item => new
            {
                item.IdCliente,
                item.IdProyecto,
                item.IdSite,
                item.Correlativo,
                item.TipoTrabajo,
                item.IdTarea,
                item.Ot,
                item.Detalle,
                item.Cantidad,
                item.PrecioUnitario,
                item.IdComprobante,
                item.ImgOc,
                item.ImgPresupuesto,
                item.Peso
            }));

        var parameters = new DynamicParameters();
        parameters.Add("@IdSolicitante", request.IdSolicitante, DbType.Int32);
        parameters.Add("@IdResponsable", request.IdResponsable, DbType.Int32);
        parameters.Add("@FechaOrden", request.FechaOrden.Date, DbType.Date);
        parameters.Add("@Observacion", NullIfWhiteSpace(request.Observacion), DbType.String);
        parameters.Add("@UsuarioCreacion", NullIfWhiteSpace(request.UsuarioCreacion), DbType.String);
        parameters.Add("@FechaCreacion", request.FechaCreacion.Date, DbType.Date);
        parameters.Add("@HoraCreacion", request.HoraCreacion, DbType.Time);
        parameters.Add("@IdMoneda", request.IdMoneda, DbType.Int32);
        parameters.Add("@IdComprobante", request.IdComprobante, DbType.Int32);
        parameters.Add("@IdEstado", request.IdEstado, DbType.Int32);
        parameters.Add("@IdValidador", request.IdValidador, DbType.Int32);
        parameters.Add("@IdGestor", request.IdGestor, DbType.Int32);
        parameters.Add("@IdFormaPago", request.IdFormaPago, DbType.Int32);
        parameters.Add("@DiasPago", request.DiasPago, DbType.Int32);
        parameters.Add("@Peso", request.Peso, DbType.Decimal);
        parameters.Add("@Detalle", detalleJson, DbType.String);

        var idOc = await connection.ExecuteScalarAsync<int>(
            _sqlCommandFactory.Create(
                InsertarSp,
                parameters,
                CommandType.StoredProcedure,
                cancellationToken,
                commandTimeout: 120));

        if (request.IdWeb > 0 && idOc > 0)
        {
            await connection.ExecuteAsync(
                _sqlCommandFactory.Create(
                    ActualizarIdWebSql,
                    new { IdWeb = request.IdWeb, IdOc = idOc },
                    CommandType.Text,
                    cancellationToken,
                    commandTimeout: 120));
        }

        // El store legado inserta el detalle, pero en algunas versiones no
        // materializa TipoTrabajo ni IdTarea recibidos en el JSON. Se persisten
        // explícitamente por posición para que la OC pueda reutilizar su filtro
        // operativo al consultarla o editarla.
        if (idOc > 0)
        {
            var datosJson = JsonSerializer.Serialize(
                request.Detalle.Select((item, indice) => new
                {
                    posicion = indice + 1,
                    correlativo = item.Correlativo,
                    tipoTrabajo = NullIfWhiteSpace(item.TipoTrabajo),
                    idTarea = item.IdTarea,
                    ot = NullIfWhiteSpace(item.Ot),
                    idComprobante = item.IdComprobante,
                    idEstadoDetalle = item.IdEstadoDetalle,
                    precioUnitario = item.PrecioUnitario.ToString("0.0000", CultureInfo.InvariantCulture)
                }));

            await connection.ExecuteAsync(
                _sqlCommandFactory.Create(
                    ActualizarDatosOperativosInsertSql,
                    new
                    {
                        IdOc = idOc,
                        DatosJson = datosJson,
                        IdComprobanteCabecera = request.IdComprobante,
                        UsuarioCreacion = NullIfWhiteSpace(request.UsuarioCreacion),
                        FechaCreacion = request.FechaCreacion.Date,
                        HoraCreacion = request.HoraCreacion,
                    },
                    CommandType.Text,
                    cancellationToken,
                    commandTimeout: 120));

            await connection.QuerySingleAsync<TotalesCabecera>(
                _sqlCommandFactory.Create(
                    RecalcularTotalesCabeceraSql,
                    new { IdOc = idOc },
                    CommandType.Text,
                    cancellationToken,
                    commandTimeout: 120));
        }

        return idOc;
    }

    public async Task<OrdenCompraEdicionDto?> ObtenerEdicionAsync(
        int idOc,
        CancellationToken cancellationToken = default)
    {
        await using var connection = _sqlCommandFactory.CreateConnection();
        var cabecera = await connection.QuerySingleOrDefaultAsync<OrdenCompraEdicionDto>(
            _sqlCommandFactory.Create(
                BuscarEdicionCabeceraSql,
                new { IdOc = idOc },
                CommandType.Text,
                cancellationToken,
                commandTimeout: 120));

        if (cabecera is null)
        {
            return null;
        }

        var detalle = await connection.QueryAsync<OrdenCompraDetalleDto>(
            _sqlCommandFactory.Create(
                BuscarEdicionDetalleSql,
                new { IdOc = idOc },
                CommandType.Text,
                cancellationToken,
                commandTimeout: 120));
        cabecera.Detalle = detalle.ToList();
        return cabecera;
    }

    public async Task<OrdenCompraEliminarDetalleResultDto> EliminarDetalleAsync(
        int idOc,
        int fila,
        CancellationToken cancellationToken = default)
    {
        await using var connection = _sqlCommandFactory.CreateConnection();
        await connection.OpenAsync(cancellationToken);
        await using var transaction = await connection.BeginTransactionAsync(cancellationToken);

        try
        {
            var posicion = await connection.QuerySingleOrDefaultAsync<PosicionEliminar>(new CommandDefinition(
                BuscarPosicionEliminarSql,
                new { IdOc = idOc, Fila = fila }, transaction, cancellationToken: cancellationToken));
            if (posicion is null)
            {
                throw new InvalidOperationException($"No se encontró la posición {fila} de la orden de compra {idOc}.");
            }

            var cantidadPosiciones = await connection.ExecuteScalarAsync<int>(new CommandDefinition(
                "SELECT COUNT(*) FROM dbo.DetOrdenCompra WHERE IdOc = @IdOc;",
                new { IdOc = idOc }, transaction, cancellationToken: cancellationToken));
            if (cantidadPosiciones <= 1)
            {
                throw new InvalidOperationException("La orden de compra debe conservar al menos una posición.");
            }

            var tienePlanillaAsociada = await connection.ExecuteScalarAsync<int>(new CommandDefinition(
                ExistePlanillaPosicionSql,
                new { IdOc = idOc, Fila = fila }, transaction, cancellationToken: cancellationToken));
            if (tienePlanillaAsociada != 0)
            {
                throw new InvalidOperationException($"No se puede eliminar la posición {fila} porque tiene recibos asociados.");
            }

            await connection.ExecuteAsync(new CommandDefinition(
                EliminarPosicionSql,
                new { IdOc = idOc, Fila = fila }, transaction, cancellationToken: cancellationToken));

            var totales = await connection.QuerySingleAsync<TotalesCabecera>(new CommandDefinition(
                RecalcularTotalesCabeceraSql,
                new { IdOc = idOc }, transaction, cancellationToken: cancellationToken));

            await transaction.CommitAsync(cancellationToken);

            return new OrdenCompraEliminarDetalleResultDto
            {
                IdOc = idOc,
                Fila = fila,
                IdSite = posicion.IdSite,
                Detalle = posicion.Detalle,
                Cantidad = posicion.Cantidad,
                PrecioUnitario = posicion.PrecioUnitario,
                PosicionesRestantes = cantidadPosiciones - 1,
                Subtotal = totales.Subtotal,
                Igv = totales.Igv,
                Total = totales.Total,
            };
        }
        catch
        {
            await transaction.RollbackAsync(CancellationToken.None);
            throw;
        }
    }

    private sealed class PosicionEliminar
    {
        public string? IdSite { get; set; }
        public string? Detalle { get; set; }
        public decimal Cantidad { get; set; }
        public decimal PrecioUnitario { get; set; }
    }

    private sealed class TotalesCabecera
    {
        public decimal Subtotal { get; set; }
        public decimal Igv { get; set; }
        public decimal Total { get; set; }
    }

    public async Task ActualizarAsync(
        OrdenCompraActualizarRequestDto request,
        CancellationToken cancellationToken = default)
    {
        await using var connection = _sqlCommandFactory.CreateConnection();
        await connection.OpenAsync(cancellationToken);
        await using var transaction = await connection.BeginTransactionAsync(cancellationToken);

        try
        {
            var subtotal = request.Detalle.Sum(item => item.Cantidad * item.PrecioUnitario);
            var igv = request.Detalle.Sum(item =>
                item.Cantidad * item.PrecioUnitario * ObtenerTasaIgv(item.IdComprobante));
            var headerAffected = await connection.ExecuteAsync(new CommandDefinition(
                ActualizarCabeceraEdicionSql,
                new
                {
                    request.IdOc,
                    request.IdSolicitante,
                    request.IdResponsable,
                    FechaOrden = request.FechaOrden.Date,
                    UsuarioCreacion = NullIfWhiteSpace(request.UsuarioCreacion),
                    FechaCreacion = request.FechaCreacion.Date,
                    HoraCreacion = request.HoraCreacion,
                    Observacion = NullIfWhiteSpace(request.Observacion),
                    request.IdMoneda,
                    request.IdComprobante,
                    request.IdValidador,
                    request.IdGestor,
                    request.IdFormaPago,
                    request.DiasPago,
                    request.Peso,
                    Subtotal = subtotal,
                    Igv = igv,
                    Total = subtotal + igv,
                }, transaction, cancellationToken: cancellationToken));

            if (headerAffected == 0)
            {
                throw new InvalidOperationException("No se encontró la orden de compra a actualizar.");
            }

            var nextFila = await connection.ExecuteScalarAsync<int>(new CommandDefinition(
                "SELECT ISNULL(MAX(Fila), 0) FROM dbo.DetOrdenCompra WHERE IdOc = @IdOc;",
                new { request.IdOc }, transaction, cancellationToken: cancellationToken));

            foreach (var item in request.Detalle)
            {
                var parameters = new
                {
                    request.IdOc,
                    Fila = item.Fila.GetValueOrDefault(),
                    item.IdCliente,
                    item.IdProyecto,
                    item.IdSite,
                    item.Correlativo,
                    item.TipoTrabajo,
                    item.IdTarea,
                    item.Ot,
                    item.Detalle,
                    item.Cantidad,
                    item.PrecioUnitario,
                    item.IdComprobante,
                    ImgOc = NullIfWhiteSpace(item.ImgOc),
                    ImgPresupuesto = NullIfWhiteSpace(item.ImgPresupuesto),
                    item.Peso,
                };

                if (item.Fila is >= 0)
                {
                    var updated = await connection.ExecuteAsync(new CommandDefinition(
                        ActualizarDetalleEdicionSql, parameters, transaction, cancellationToken: cancellationToken));
                    if (updated == 0)
                    {
                        throw new InvalidOperationException($"No se encontró la posición {item.Fila} de la OC {request.IdOc}.");
                    }
                }
                else
                {
                    nextFila++;
                    var insertParameters = new
                    {
                        request.IdOc,
                        Fila = nextFila,
                        item.IdCliente,
                        item.IdProyecto,
                        item.IdSite,
                        item.Correlativo,
                        item.TipoTrabajo,
                        item.IdTarea,
                        item.Ot,
                        item.Detalle,
                        item.Cantidad,
                        item.PrecioUnitario,
                        item.IdComprobante,
                        IdComprobanteCabecera = request.IdComprobante,
                        ImgOc = NullIfWhiteSpace(item.ImgOc),
                        ImgPresupuesto = NullIfWhiteSpace(item.ImgPresupuesto),
                        UsuarioCreacion = NullIfWhiteSpace(request.UsuarioCreacion),
                        FechaCreacion = request.FechaCreacion.Date,
                        HoraCreacion = request.HoraCreacion,
                        item.Peso,
                    };
                    await connection.ExecuteAsync(new CommandDefinition(
                        InsertarDetalleEdicionSql, insertParameters, transaction, cancellationToken: cancellationToken));
                }
            }

            await connection.QuerySingleAsync<TotalesCabecera>(new CommandDefinition(
                RecalcularTotalesCabeceraSql,
                new { request.IdOc },
                transaction,
                cancellationToken: cancellationToken));

            await transaction.CommitAsync(cancellationToken);
        }
        catch
        {
            await transaction.RollbackAsync(CancellationToken.None);
            throw;
        }
    }

    public async Task RechazarMasivoAsync(
        OrdenCompraRechazoMasivoRequestDto request,
        CancellationToken cancellationToken = default)
    {
        await using var connection = _sqlCommandFactory.CreateConnection();

        var idsOc = request.IdsOc
            .Where(id => id > 0)
            .Distinct()
            .ToArray();

        var idsOcCsv = string.Join(",", idsOc);

        if (request.SoloSinRecibos && idsOc.Length > 0)
        {
            // Mismo criterio que sp_OrdenCompra_BuscarRecibosAsociados (dbo.Planilla con IdOc = OC), pero los
            // recibos rechazados (Estado 3) no impiden rechazar la OC: basta uno no rechazado para bloquearla.
            var conRecibos = (await connection.QueryAsync<int>(
                new CommandDefinition(
                    """
                    SELECT DISTINCT TRY_CONVERT(int, NULLIF(LTRIM(RTRIM(CONVERT(varchar(50), p.IdOc))), ''))
                    FROM dbo.Planilla p
                    WHERE TRY_CONVERT(int, NULLIF(LTRIM(RTRIM(CONVERT(varchar(50), p.IdOc))), ''))
                          IN (SELECT TRY_CONVERT(int, ids.value) FROM STRING_SPLIT(@IdsOcCsv, ',') ids)
                      AND ISNULL(TRY_CONVERT(int, p.Estado), -1) <> 3;
                    """,
                    new { IdsOcCsv = idsOcCsv },
                    cancellationToken: cancellationToken,
                    commandTimeout: 120))).ToList();

            if (conRecibos.Count > 0)
            {
                throw new InvalidOperationException(
                    $"No se puede rechazar la orden de compra {string.Join(", ", conRecibos)}: tiene recibos asociados que no están rechazados.");
            }
        }

        var parameters = new DynamicParameters();
        parameters.Add("@IdsOc", idsOcCsv, DbType.String);
        parameters.Add("@Observacion", NullIfWhiteSpace(request.Observacion), DbType.String);
        parameters.Add("@IdRechazador", request.IdAprobador, DbType.Int32);

        await connection.ExecuteAsync(
            _sqlCommandFactory.Create(
                RechazarMasivoSp,
                parameters,
                CommandType.StoredProcedure,
                cancellationToken,
                commandTimeout: 120));
    }

    public async Task<IReadOnlyList<OrdenCompraAprobacionResultDto>> AprobarAsync(
        OrdenCompraAprobarRequestDto request,
        CancellationToken cancellationToken = default)
    {
        var idsOc = request.IdsOc
            .Where(id => id > 0)
            .Distinct()
            .ToArray();

        if (idsOc.Length == 0)
        {
            throw new InvalidOperationException("Seleccione al menos una orden de compra para aprobar.");
        }

        if (request.IdAprobador is null or <= 0)
        {
            throw new InvalidOperationException("No se pudo resolver el aprobador.");
        }

        await using var connection = _sqlCommandFactory.CreateConnection();
        await connection.OpenAsync(cancellationToken);
        await using var transaction = await connection.BeginTransactionAsync(cancellationToken);

        try
        {
            var aprobacionDirecta = await EsAprobadorDirectoAsync(connection, transaction, request.CodigosUsuario, cancellationToken);
            var results = new List<OrdenCompraAprobacionResultDto>();
            foreach (var idOc in idsOc)
            {
                var snapshot = await connection.QuerySingleOrDefaultAsync<OrdenCompraAprobacionSnapshot>(
                    new CommandDefinition(
                        BuscarAprobacionSql,
                        new { IdOc = idOc },
                        transaction,
                        cancellationToken: cancellationToken,
                        commandTimeout: 120));

                if (snapshot is null)
                {
                    throw new InvalidOperationException($"No se encontro la orden de compra {idOc}.");
                }

                if (snapshot.IdEstado == 6)
                {
                    throw new InvalidOperationException($"La orden de compra {idOc} esta rechazada y no puede aprobarse.");
                }

                int nivel;
                if (aprobacionDirecta)
                {
                    // Usuario de "permiso_oc": se aprueba como si se presionara Aprobar nivel 3, sin exigir 1er y 2do aprobador.
                    if (snapshot.IdAprobador3 is > 0)
                    {
                        throw new InvalidOperationException($"La orden de compra {idOc} ya tiene los tres niveles aprobados.");
                    }

                    nivel = 3;
                }
                else
                {
                    nivel = request.Nivel is >= 1 and <= 3
                        ? request.Nivel.Value
                        : ResolveNextApprovalLevel(snapshot);

                    ValidateApprovalLevel(snapshot, nivel, idOc);
                }

                var idEstado = nivel == 3 ? 1 : 0;
                var fecha = DateTime.Now;
                var column = $"IdAprobador{nivel}";
                var dateColumn = $"FechaAprobador{nivel}";

                // En aprobación directa los niveles 1 y 2 aún vacíos se completan con el mismo aprobador y fecha
                // (sin esto la OC seguiría figurando como pendiente de 1ra/2da validación).
                var completarNiveles = aprobacionDirecta
                    ? """
                      ,
                          IdAprobador1 = CASE WHEN ISNULL(IdAprobador1, 0) > 0 THEN IdAprobador1 ELSE @IdAprobador END,
                          FechaAprobador1 = CASE WHEN ISNULL(IdAprobador1, 0) > 0 THEN FechaAprobador1 ELSE @Fecha END,
                          IdAprobador2 = CASE WHEN ISNULL(IdAprobador2, 0) > 0 THEN IdAprobador2 ELSE @IdAprobador END,
                          FechaAprobador2 = CASE WHEN ISNULL(IdAprobador2, 0) > 0 THEN FechaAprobador2 ELSE @Fecha END
                      """
                    : string.Empty;

                await connection.ExecuteAsync(
                    new CommandDefinition(
                        $"""
                        UPDATE dbo.CabOrdenCompra
                        SET IdEstado = @IdEstado,
                            {column} = @IdAprobador,
                            {dateColumn} = @Fecha{completarNiveles}
                        WHERE IdOc = @IdOc;
                        """,
                        new { IdOc = idOc, IdEstado = idEstado, IdAprobador = request.IdAprobador.Value, Fecha = fecha },
                        transaction,
                        cancellationToken: cancellationToken,
                        commandTimeout: 120));

                var detalleSet = nivel == 3
                    ? $"{column} = @IdAprobador, {dateColumn} = @Fecha, IdEstado = 1{completarNiveles}"
                    : $"{column} = @IdAprobador, {dateColumn} = @Fecha";

                await connection.ExecuteAsync(
                    new CommandDefinition(
                        $"""
                        UPDATE dbo.DetOrdenCompra
                        SET {detalleSet}
                        WHERE IdOc = @IdOc;
                        """,
                        new { IdOc = idOc, IdAprobador = request.IdAprobador.Value, Fecha = fecha },
                        transaction,
                        cancellationToken: cancellationToken,
                        commandTimeout: 120));

                results.Add(new OrdenCompraAprobacionResultDto
                {
                    IdOc = idOc,
                    Nivel = nivel,
                    IdAprobador = request.IdAprobador.Value
                });
            }

            await transaction.CommitAsync(cancellationToken);
            return results;
        }
        catch
        {
            await transaction.RollbackAsync(cancellationToken);
            throw;
        }
    }

    // Constante "permiso_oc" (sp_Constante_ListarPorCampo): si ValorIni coincide con el código del usuario (IdUsuario o CodEmp),
    // sus aprobaciones son directas. Un fallo de la consulta no bloquea: se aprueba por el flujo normal por niveles.
    private async Task<bool> EsAprobadorDirectoAsync(
        System.Data.Common.DbConnection connection,
        System.Data.Common.DbTransaction transaction,
        IReadOnlyCollection<string> codigosUsuario,
        CancellationToken cancellationToken)
    {
        if (codigosUsuario.Count == 0)
        {
            return false;
        }

        try
        {
            var filas = await connection.QueryAsync(
                new CommandDefinition(
                    "dbo.sp_Constante_ListarPorCampo",
                    new { campo = "permiso_oc" },
                    transaction,
                    commandType: CommandType.StoredProcedure,
                    cancellationToken: cancellationToken,
                    commandTimeout: 30));

            foreach (var fila in filas)
            {
                var datos = (IDictionary<string, object?>)fila;
                var valorIni = datos.FirstOrDefault(par => string.Equals(par.Key, "ValorIni", StringComparison.OrdinalIgnoreCase)).Value?.ToString()?.Trim();
                if (!string.IsNullOrEmpty(valorIni)
                    && codigosUsuario.Any(codigo => string.Equals(codigo, valorIni, StringComparison.OrdinalIgnoreCase)))
                {
                    return true;
                }
            }
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "No se pudo leer la constante permiso_oc; la aprobación sigue el flujo normal por niveles.");
        }

        return false;
    }

    public async Task<IReadOnlyList<OrdenCompraCorreoAprobacionResultDto>> EnviarCorreoAprobacionFinalAsync(
        IEnumerable<int> idsOc,
        CancellationToken cancellationToken = default)
    {
        var ordenes = idsOc.Where(id => id > 0).Distinct().ToArray();
        if (ordenes.Length == 0)
        {
            return [];
        }

        var destinatariosPorParametro = await ObtenerDestinatariosCorreoOcAsync(cancellationToken);

        var results = new List<OrdenCompraCorreoAprobacionResultDto>();
        foreach (var idOc in ordenes)
        {
            IReadOnlyList<string> destinatarios = [];
            try
            {
                destinatarios = await ObtenerDestinatariosCorreoOcAsync(
                    idOc,
                    destinatariosPorParametro,
                    cancellationToken);
                if (destinatarios.Count == 0)
                {
                    _logger.LogWarning(
                        "No se envió correo de aprobación final para la OC {IdOc}: no hay destinatarios configurados ni correo válido del solicitante.",
                        idOc);
                    results.Add(new OrdenCompraCorreoAprobacionResultDto
                    {
                        IdOc = idOc,
                        Mensaje = "No hay destinatarios activos configurados ni correo válido del solicitante."
                    });
                    continue;
                }

                var pdf = await GenerarPdfAsync(idOc, cancellationToken);
                await EnviarCorreoOcAsync(idOc, destinatarios, pdf, cancellationToken);
                results.Add(new OrdenCompraCorreoAprobacionResultDto
                {
                    IdOc = idOc,
                    Enviado = true,
                    Destinatarios = destinatarios.Count,
                    Mensaje = "Correo enviado correctamente."
                });
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "No se pudo enviar el correo de aprobación final para la OC {IdOc}", idOc);
                results.Add(new OrdenCompraCorreoAprobacionResultDto
                {
                    IdOc = idOc,
                    Destinatarios = destinatarios.Count,
                    Mensaje = $"La OC fue aprobada, pero no se pudo enviar el correo: {ex.Message}"
                });
            }
        }

        return results;
    }

    public async Task<OrdenCompraEditarDetalleResultDto> EditarDetalleAsync(
        OrdenCompraEditarDetalleRequestDto request,
        CancellationToken cancellationToken = default)
    {
        if (request.IdOc <= 0 || string.IsNullOrWhiteSpace(request.IdSite))
        {
            throw new InvalidOperationException("Debe indicar OC y Site para actualizar el detalle.");
        }

        if (request.Correlativo is null && request.Fila is null)
        {
            throw new InvalidOperationException("Debe indicar correlativo o fila para actualizar el detalle.");
        }

        var field = ResolveEditableDetailField(request.Campo);

        await using var connection = _sqlCommandFactory.CreateConnection();
        var parameters = new DynamicParameters();
        parameters.Add("@IdOc", request.IdOc, DbType.Int32);
        parameters.Add("@IdSite", NullIfWhiteSpace(request.IdSite), DbType.String);
        parameters.Add("@Correlativo", request.Correlativo, DbType.Int32);
        parameters.Add("@Fila", request.Fila, DbType.Int32);
        parameters.Add("@Valor", request.Valor, DbType.String);

        var snapshot = await connection.QuerySingleOrDefaultAsync<OrdenCompraDetalleEditSnapshot>(
            _sqlCommandFactory.Create(
                string.Format(BuscarDetalleEditarSql, field.SelectExpression),
                parameters,
                CommandType.Text,
                cancellationToken,
                commandTimeout: 120));

        if (snapshot is null)
        {
            throw new InvalidOperationException("No se encontro el detalle de la orden de compra.");
        }

        if (snapshot.IdAprobador3 is > 0)
        {
            throw new InvalidOperationException("Documento ya aprobado, no se puede modificar.");
        }

        await connection.ExecuteAsync(
            _sqlCommandFactory.Create(
                string.Format(ActualizarDetalleSql, field.ColumnName, field.UpdateExpression),
                parameters,
                CommandType.Text,
                cancellationToken,
                commandTimeout: 120));

        return new OrdenCompraEditarDetalleResultDto
        {
            IdOc = request.IdOc,
            IdSite = request.IdSite,
            Correlativo = request.Correlativo,
            Fila = request.Fila,
            Campo = field.ColumnName,
            ValorAnterior = snapshot.ValorAnterior,
            ValorNuevo = request.Valor
        };
    }

    public async Task<IEnumerable<OrdenCompraReciboDto>> BuscarRecibosAsociadosAsync(
        OrdenCompraRecibosRequestDto request,
        CancellationToken cancellationToken = default)
    {
        if (request.IdOc <= 0)
        {
            throw new InvalidOperationException("Debe indicar la OC para consultar recibos asociados.");
        }

        await using var connection = _sqlCommandFactory.CreateConnection();
        return await connection.QueryAsync<OrdenCompraReciboDto>(
            _sqlCommandFactory.Create(
                BuscarRecibosAsociadosSp,
                new { request.IdOc, request.Fila },
                CommandType.StoredProcedure,
                cancellationToken,
                commandTimeout: 120));
    }

    public async Task<IEnumerable<OrdenCompraReciboDto>> BuscarRecibosSinAsociarAsync(
        OrdenCompraRecibosRequestDto request,
        CancellationToken cancellationToken = default)
    {
        if (request.IdOc <= 0)
        {
            throw new InvalidOperationException("Debe indicar la OC para consultar recibos sin asociar.");
        }

        await using var connection = _sqlCommandFactory.CreateConnection();
        return await connection.QueryAsync<OrdenCompraReciboDto>(
            _sqlCommandFactory.Create(
                BuscarRecibosSinAsociarSql,
                new { request.IdOc, request.Fila },
                CommandType.Text,
                cancellationToken,
                commandTimeout: 120));
    }

    public async Task<OrdenCompraAsociarRecibosResultDto> AsociarRecibosAsync(
        OrdenCompraAsociarRecibosRequestDto request,
        CancellationToken cancellationToken = default)
    {
        if (request.IdOc <= 0)
        {
            throw new InvalidOperationException("Debe indicar la OC para asociar recibos.");
        }

        var correlativos = request.Correlativos
            .Where(item => item > 0)
            .Distinct()
            .ToArray();

        if (correlativos.Length == 0)
        {
            throw new InvalidOperationException("Seleccione al menos un recibo para asociar.");
        }

        await using var connection = _sqlCommandFactory.CreateConnection();
        await connection.OpenAsync(cancellationToken);
        await using var transaction = await connection.BeginTransactionAsync(cancellationToken);

        try
        {
            var asociados = 0;
            // VALIDACION INACTIVA (hasta nuevo aviso): si la OC ya paso la 1ra validacion (nivel 2 o 3, o aprobada),
            // solo se asociaban recibos pagados (Estado 4). Para reactivarla, restaurar la linea comentada.
            // var requierePagado = request.Nivel is 2 or 3 ? 1 : 0;
            var requierePagado = 0;

            foreach (var correlativo in correlativos)
            {
                asociados += await connection.ExecuteAsync(
                    new CommandDefinition(
                        AsociarReciboSql,
                        new { request.IdOc, request.Fila, Correlativo = correlativo, RequierePagado = requierePagado },
                        transaction,
                        cancellationToken: cancellationToken,
                        commandTimeout: 120));
            }

            await transaction.CommitAsync(cancellationToken);

            return new OrdenCompraAsociarRecibosResultDto
            {
                IdOc = request.IdOc,
                Solicitados = correlativos.Length,
                Asociados = asociados
            };
        }
        catch
        {
            await transaction.RollbackAsync(cancellationToken);
            throw;
        }
    }

    public async Task<OrdenCompraDesasociarRecibosResultDto> DesasociarRecibosAsync(
        OrdenCompraDesasociarRecibosRequestDto request,
        CancellationToken cancellationToken = default)
    {
        if (request.IdOc <= 0)
        {
            throw new InvalidOperationException("Debe indicar la OC de la que se desasocian los recibos.");
        }

        var correlativos = request.Correlativos
            .Where(item => item > 0)
            .Distinct()
            .ToArray();

        if (correlativos.Length == 0)
        {
            throw new InvalidOperationException("Seleccione al menos un recibo para desasociar.");
        }

        await using var connection = _sqlCommandFactory.CreateConnection();
        await connection.OpenAsync(cancellationToken);
        await using var transaction = await connection.BeginTransactionAsync(cancellationToken);

        try
        {
            var resultado = new OrdenCompraDesasociarRecibosResultDto
            {
                IdOc = request.IdOc,
                Solicitados = correlativos.Length
            };

            foreach (var correlativo in correlativos)
            {
                // Solo se toca si el recibo pertenece a la OC indicada. Fila anterior: para la auditoría
                // (sin OUTPUT: Planilla tiene triggers y OUTPUT directo al cliente no está permitido).
                var filaAnterior = await connection.QuerySingleOrDefaultAsync<DesasociarReciboFila>(
                    new CommandDefinition(
                        """
                        SELECT TOP 1 TRY_CONVERT(int, Fila) AS Fila
                        FROM dbo.Planilla
                        WHERE Correlativo = @Correlativo
                          AND TRY_CONVERT(int, NULLIF(LTRIM(RTRIM(CONVERT(varchar(50), IdOc))), '')) = @IdOc;
                        """,
                        new { Correlativo = correlativo, request.IdOc },
                        transaction,
                        cancellationToken: cancellationToken,
                        commandTimeout: 120));

                if (filaAnterior is null)
                {
                    continue;
                }

                await connection.ExecuteAsync(
                    new CommandDefinition(
                        """
                        UPDATE dbo.Planilla
                        SET IdOc = NULL,
                            Fila = NULL
                        WHERE Correlativo = @Correlativo
                          AND TRY_CONVERT(int, NULLIF(LTRIM(RTRIM(CONVERT(varchar(50), IdOc))), '')) = @IdOc;
                        """,
                        new { Correlativo = correlativo, request.IdOc },
                        transaction,
                        cancellationToken: cancellationToken,
                        commandTimeout: 120));

                resultado.Recibos.Add(new OrdenCompraReciboDesasociadoDto
                {
                    Correlativo = correlativo,
                    Fila = filaAnterior.Fila
                });
            }

            resultado.Desasociados = resultado.Recibos.Count;
            await transaction.CommitAsync(cancellationToken);
            return resultado;
        }
        catch
        {
            await transaction.RollbackAsync(CancellationToken.None);
            throw;
        }
    }

    private sealed class DesasociarReciboFila
    {
        public int? Fila { get; set; }
    }

    public async Task<IEnumerable<OrdenCompraMontoOcDto>> BuscarMontoOcAsync(
        OrdenCompraRecibosRequestDto request,
        CancellationToken cancellationToken = default)
    {
        if (request.IdOc <= 0)
        {
            throw new InvalidOperationException("Debe indicar la OC para consultar el monto OC.");
        }

        await using var connection = _sqlCommandFactory.CreateConnection();
        return await connection.QueryAsync<OrdenCompraMontoOcDto>(
            _sqlCommandFactory.Create(
                BuscarMontoOcSql,
                new { request.IdOc, request.Fila },
                CommandType.Text,
                cancellationToken,
                commandTimeout: 120));
    }

    public async Task<OrdenCompraConsumoDto?> BuscarConsumoAsync(
        OrdenCompraRecibosRequestDto request,
        CancellationToken cancellationToken = default)
    {
        await using var connection = _sqlCommandFactory.CreateConnection();
        return await connection.QueryFirstOrDefaultAsync<OrdenCompraConsumoDto>(
            _sqlCommandFactory.Create(
                BuscarConsumoOcSql,
                new { request.IdOc, request.Fila },
                CommandType.Text,
                cancellationToken,
                commandTimeout: 120));
    }

    public async Task<OrdenCompraGenerarPagoNuevoResultDto> GenerarPagoNuevoAsync(
        OrdenCompraGenerarPagoNuevoRequestDto request,
        string usuarioAccion,
        CancellationToken cancellationToken = default)
    {
        var cronometro = System.Diagnostics.Stopwatch.StartNew();
        await using var connection = _sqlCommandFactory.CreateConnection();
        var origen = await connection.QuerySingleOrDefaultAsync<PagoNuevoOrigen>(
            _sqlCommandFactory.Create(
                BuscarOrigenPagoNuevoSql,
                new { request.IdOc, request.Fila },
                CommandType.Text,
                cancellationToken,
                commandTimeout: 120));

        if (origen is null)
        {
            throw new InvalidOperationException("La fila seleccionada de la OC ya no existe.");
        }

        if (origen.IdTarea != request.IdTarea || origen.IdComprobante != request.IdComprobante)
        {
            throw new InvalidOperationException("Los datos operativos de la OC cambiaron. Actualice la grilla antes de registrar el pago.");
        }

        // El pago nuevo puede generarse antes de aprobar la OC. Los responsables
        // del flujo se toman de la cabecera (gestor y validador), no del primer
        // aprobador registrado por una aprobación ya ejecutada.
        if (origen.IdSolicitante <= 0 || origen.IdResponsable <= 0 || origen.IdGestor <= 0 || origen.IdValidador <= 0 || origen.IdMoneda <= 0 || origen.IdFormaPago <= 0)
        {
            throw new InvalidOperationException("La OC no tiene solicitante, responsable, gestor, validador, moneda o tipo de pago válidos.");
        }

        // sp_Planilla_Insertar registra siempre IdWeb = 1: solicitante, gestor y validador de Planilla se
        // interpretan como EmpleadoCj.IdEmpleado. Una OC con IdWeb nulo o distinto de 1 (sistema antiguo)
        // guarda esos IDs de dbo.Empleado, por lo que se convierten a su equivalente de EmpleadoCj.
        var idSolicitantePlanilla = origen.IdSolicitante;
        var idGestorPlanilla = origen.IdGestor;
        var idValidadorPlanilla = origen.IdValidador;
        if (origen.IdWeb != 1)
        {
            var idsLegacy = new[] { origen.IdSolicitante, origen.IdGestor, origen.IdValidador }.Distinct().ToArray();
            var equivalencias = (await connection.QueryAsync<EmpleadoEquivalenciaCj>(
                _sqlCommandFactory.Create(
                    // Un mismo IdEmpleado puede tener varias filas en dbo.Empleado (distinto cargo): se elige una sola
                    // con el mismo criterio de sp_OrdenCompra_BuscarCabecera (cargo 10, 11, 83 y luego el resto).
                    """
                    SELECT IdEmpleado, IdEmpleadoCj
                    FROM (
                        SELECT e.IdEmpleado, e.IdEmpleadoCj,
                               ROW_NUMBER() OVER (
                                   PARTITION BY e.IdEmpleado
                                   ORDER BY CASE e.IdCargo WHEN 10 THEN 1 WHEN 11 THEN 2 WHEN 83 THEN 3 ELSE 99 END,
                                            e.IdEmpleadoCj) AS rn
                        FROM dbo.Empleado e
                        WHERE e.IdEmpleado IN @Ids AND e.IdEmpleadoCj > 0
                    ) ranked
                    WHERE rn = 1;
                    """,
                    new { Ids = idsLegacy },
                    CommandType.Text,
                    cancellationToken,
                    commandTimeout: 120)))
                .Where(item => item.IdEmpleadoCj is > 0)
                .GroupBy(item => item.IdEmpleado)
                .ToDictionary(group => group.Key, group => group.First().IdEmpleadoCj!.Value);

            int Convertir(int idEmpleado, string rol) =>
                equivalencias.TryGetValue(idEmpleado, out var idEmpleadoCj)
                    ? idEmpleadoCj
                    : throw new InvalidOperationException(
                        $"La OC es del sistema antiguo y el {rol} (Empleado {idEmpleado}) no tiene equivalente en EmpleadoCj. No se generó el pago.");

            idSolicitantePlanilla = Convertir(origen.IdSolicitante, "solicitante");
            idGestorPlanilla = Convertir(origen.IdGestor, "gestor");
            idValidadorPlanilla = Convertir(origen.IdValidador, "validador");
        }

        var idBancoCta = await connection.QuerySingleOrDefaultAsync<int?>(
            _sqlCommandFactory.Create(
                BuscarBancoCuentaPagoNuevoSql,
                new
                {
                    IdResponsable = origen.IdResponsable,
                    Cuenta = (request.Cuenta ?? string.Empty).Trim(),
                    CuentaInter = (request.CuentaInter ?? string.Empty).Trim(),
                    NombreCta = request.NombreCta.Trim()
                },
                CommandType.Text,
                cancellationToken,
                commandTimeout: 120));

        if (idBancoCta is null or <= 0)
        {
            throw new InvalidOperationException("La cuenta seleccionada ya no corresponde al responsable de la OC. Actualice la grilla.");
        }

        var subtotalRegistrado = await connection.ExecuteScalarAsync<decimal>(
            _sqlCommandFactory.Create(
                BuscarSaldoPagoNuevoSql,
                new { request.IdOc, IdOcTexto = request.IdOc.ToString(CultureInfo.InvariantCulture), request.Fila },
                CommandType.Text,
                cancellationToken,
                commandTimeout: 120));
        var tSaldo = cronometro.ElapsedMilliseconds;
        var saldoDisponible = Math.Max(0m, origen.SubtotalOc - subtotalRegistrado);
        if (request.Monto > saldoDisponible)
        {
            throw new InvalidOperationException("El monto solicitado supera el saldo disponible de la OC.");
        }

        var igv = Math.Round(request.Monto * ObtenerTasaIgv(origen.IdComprobante), 2);
        var planillaInsertResult = await _planillaService.InsertarPlanillaAsync(
            new PlanillaInsertRequestDto
            {
                IdProyecto = origen.IdProyecto,
                IdSite = origen.IdSite,
                CorreSite = origen.CorreSite,
                IdTarea = origen.IdTarea,
                Responsable = origen.IdResponsable.ToString(CultureInfo.InvariantCulture),
                IdCliente = origen.IdCliente,
                IdBancoCta = idBancoCta,
                CuentaNumero = (request.Cuenta ?? string.Empty).Trim(),
                CuentaInter = (request.CuentaInter ?? string.Empty).Trim(),
                NombreCta = request.NombreCta.Trim(),
                TipoPago = origen.IdFormaPago.ToString(CultureInfo.InvariantCulture),
                Monto = request.Monto,
                Subtotal = request.Monto,
                Igv = igv,
                Total = request.Monto + igv,
                IdRendicion = 1,
                Detalle = origen.Detalle ?? string.Empty,
                Solicitante = idSolicitantePlanilla.ToString(CultureInfo.InvariantCulture),
                Gestor = idGestorPlanilla.ToString(CultureInfo.InvariantCulture),
                Validador = idValidadorPlanilla.ToString(CultureInfo.InvariantCulture),
                Moneda = origen.IdMoneda.ToString(CultureInfo.InvariantCulture),
                Bien = "1",
                Comprobante = origen.IdComprobante.ToString(CultureInfo.InvariantCulture),
                TipoTrabajo = origen.TipoTrabajo ?? string.Empty,
                SiteNombre = origen.SiteNombre ?? origen.IdSite,
                Usuario = usuarioAccion,
                Ot = origen.Ot ?? string.Empty,
                TipoCambio = 3.80m,
                FechaEmision = DateTime.Today.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture)
            },
            cancellationToken);

        await connection.ExecuteAsync(
            _sqlCommandFactory.Create(
                AsociarPagoNuevoOcSql,
                new { request.IdOc, request.Fila, Correlativo = planillaInsertResult.CorrelativoGenerado },
                CommandType.Text,
                cancellationToken,
                commandTimeout: 120));

        _logger.LogInformation(
            "Pago nuevo OC {IdOc} fila {Fila}: saldo hasta {SaldoMs} ms, total {TotalMs} ms",
            request.IdOc, request.Fila, tSaldo, cronometro.ElapsedMilliseconds);

        return new OrdenCompraGenerarPagoNuevoResultDto
        {
            Correlativo = planillaInsertResult.CorrelativoGenerado,
            IdOc = request.IdOc,
            Fila = request.Fila,
            Subtotal = request.Monto,
            Igv = igv,
            Total = request.Monto + igv
        };
    }

    private async Task<IReadOnlyList<string>> ObtenerDestinatariosCorreoOcAsync(CancellationToken cancellationToken)
    {
        await using var connection = _sqlCommandFactory.CreateConnection();
        var correos = await connection.QueryAsync<string>(
            _sqlCommandFactory.Create(
                BuscarDestinatariosCorreoOcSql,
                commandType: CommandType.Text,
                cancellationToken: cancellationToken,
                commandTimeout: 30));

        return correos
            .Select(correo => correo?.Trim())
            .Where(EsCorreoValido)
            .Select(correo => correo!)
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToArray();
    }

    private async Task<IReadOnlyList<string>> ObtenerDestinatariosCorreoOcAsync(
        int idOc,
        IReadOnlyList<string> destinatariosPorParametro,
        CancellationToken cancellationToken)
    {
        await using var connection = _sqlCommandFactory.CreateConnection();
        var solicitante = await connection.QueryFirstOrDefaultAsync<SolicitanteCorreoOc>(
            _sqlCommandFactory.Create(
                BuscarCorreoSolicitanteOcSql,
                new { IdOc = idOc },
                commandType: CommandType.Text,
                cancellationToken: cancellationToken,
                commandTimeout: 30));

        var destinatarios = new List<string>(destinatariosPorParametro);
        if (solicitante is not null && EsCorreoValido(solicitante.Correo))
        {
            destinatarios.Add(solicitante.Correo!.Trim());
        }

        return destinatarios
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToArray();
    }

    private async Task EnviarCorreoOcAsync(
        int idOc,
        IReadOnlyList<string> destinatarios,
        OrdenCompraPdfResultDto pdf,
        CancellationToken cancellationToken)
    {
        // Microsoft Graph (HTTPS) primero: el SMTP saliente está bloqueado desde el hosting.
        // Si Graph no está configurado o falla, se intenta el SMTP de siempre.
        if (_graphMailSender.EstaConfigurado)
        {
            try
            {
                await _graphMailSender.EnviarAsync(
                    destinatarios,
                    $"Orden de compra aprobada - OC {idOc}",
                    $"La orden de compra OC {idOc} fue aprobada correctamente en los tres niveles. Se adjunta el documento PDF.",
                    pdf.FileName,
                    pdf.Content,
                    "application/pdf",
                    cancellationToken);
                return;
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "Falló el envío de correo de OC {IdOc} por Microsoft Graph; se intenta por SMTP.", idOc);
            }
        }

        if (string.IsNullOrWhiteSpace(_smtpSettings.Host) ||
            string.IsNullOrWhiteSpace(_smtpSettings.UserName) ||
            string.IsNullOrWhiteSpace(_smtpSettings.Password) ||
            string.IsNullOrWhiteSpace(_smtpSettings.From))
        {
            throw new InvalidOperationException("La configuración SMTP no está completa.");
        }

        var message = new MimeMessage();
        message.From.Add(MailboxAddress.Parse(_smtpSettings.From));
        foreach (var destinatario in destinatarios)
        {
            message.To.Add(MailboxAddress.Parse(destinatario));
        }

        message.Subject = $"Orden de compra aprobada - OC {idOc}";
        var body = new BodyBuilder
        {
            TextBody = $"La orden de compra OC {idOc} fue aprobada correctamente en los tres niveles. Se adjunta el documento PDF."
        };
        body.Attachments.Add(pdf.FileName, pdf.Content, ContentType.Parse("application/pdf"));
        message.Body = body.ToMessageBody();

        var attempts = new List<SecureSocketOptions>();
        void AddAttempt(SecureSocketOptions option)
        {
            if (!attempts.Contains(option)) attempts.Add(option);
        }

        if (_smtpSettings.EnableSsl)
        {
            AddAttempt(SecureSocketOptions.StartTls);
            AddAttempt(SecureSocketOptions.Auto);
        }
        else
        {
            AddAttempt(SecureSocketOptions.None);
            AddAttempt(SecureSocketOptions.Auto);
        }

        if (_smtpSettings.AllowInsecureFallback)
        {
            AddAttempt(SecureSocketOptions.None);
        }

        Exception? lastError = null;
        foreach (var socketOptions in attempts)
        {
            try
            {
                using var smtp = new MailKitSmtpClient
                {
                    Timeout = Math.Max(1, _smtpSettings.TimeoutSeconds) * 1000
                };
                if (_smtpSettings.AllowInvalidCertificate)
                {
                    smtp.ServerCertificateValidationCallback = static (_, _, _, _) => true;
                }

                await smtp.ConnectAsync(_smtpSettings.Host, _smtpSettings.Port, socketOptions, cancellationToken);
                await smtp.AuthenticateAsync(_smtpSettings.UserName, _smtpSettings.Password, cancellationToken);
                await smtp.SendAsync(message, cancellationToken);
                await smtp.DisconnectAsync(true, cancellationToken);
                return;
            }
            catch (Exception ex)
            {
                lastError = ex;
                _logger.LogWarning(ex,
                    "Falló el envío de correo de OC {IdOc}. Host={Host}, puerto={Port}, protocolo={SocketOptions}",
                    idOc,
                    _smtpSettings.Host,
                    _smtpSettings.Port,
                    socketOptions);
            }
        }

        throw new InvalidOperationException(
            "No se pudo enviar el correo de la orden de compra por SMTP.",
            lastError);
    }

    private static bool EsCorreoValido(string? correo)
    {
        return !string.IsNullOrWhiteSpace(correo) && MailboxAddress.TryParse(correo, out _);
    }

    public async Task<OrdenCompraPdfResultDto> GenerarPdfAsync(
        int idOc,
        CancellationToken cancellationToken = default)
    {
        if (idOc <= 0)
        {
            throw new InvalidOperationException("Debe indicar una orden de compra valida.");
        }

        var consulta = new OrdenCompraConsultaRequestDto { IdOc = idOc.ToString(CultureInfo.InvariantCulture) };
        var cabecera = (await BuscarCabeceraAsync(consulta, cancellationToken))
            .FirstOrDefault(item => item.IdOc == idOc);

        if (cabecera is null)
        {
            throw new InvalidOperationException($"No se encontro la orden de compra {idOc}.");
        }

        var detalle = (await BuscarDetalleAsync(consulta, cancellationToken))
            .Where(item => item.IdOc == idOc)
            .OrderBy(item => item.Fila ?? int.MaxValue)
            .ThenBy(item => item.IdSite)
            .ThenBy(item => item.Tarea)
            .ToList();

        // Primer, segundo y tercer validador: Nombre1, Nombre2 y Nombre3 que devuelve
        // sp_OrdenCompra_BuscarCabecera (siempre desde EmpleadoCj; por eso, más abajo, en OC con IdWeb 0/NULL
        // se reemplazan por los de dbo.Empleado). Si la cabecera no los trae, se usan los de
        // sp_OrdenCompra_BuscarDetalle (primer valor no vacío entre sus filas).
        static string PrimerNombre(params string?[] nombres) =>
            nombres.Select(nombre => nombre?.Trim()).FirstOrDefault(nombre => !string.IsNullOrWhiteSpace(nombre)) ?? string.Empty;
        cabecera.Validador = PrimerNombre(cabecera.Nombre1, PrimerNombre(detalle.Select(item => item.Nombre1).ToArray()));
        cabecera.Validador2 = PrimerNombre(cabecera.Nombre2, PrimerNombre(detalle.Select(item => item.Nombre2).ToArray()));
        cabecera.Validador3 = PrimerNombre(cabecera.Nombre3, PrimerNombre(detalle.Select(item => item.Nombre3).ToArray()));

        // Los validadores del PDF son los aprobadores registrados en CabOrdenCompra (mismos nombres que ve el reporte).
        try
        {
            var registrados = await BuscarAprobadoresRegistradosPdfAsync(idOc, cancellationToken);
            if (registrados.SoloEmpleado)
            {
                // OC antigua (IdWeb 0 o nulo): solo valen los nombres de dbo.Empleado; no se usan los de EmpleadoCj
                // que trae el SP (en Empleado el mismo ID es otra persona).
                cabecera.Validador = registrados.Validador1;
                cabecera.Validador2 = registrados.Validador2;
                cabecera.Validador3 = registrados.Validador3;
            }
            else
            {
                if (!string.IsNullOrWhiteSpace(registrados.Validador1)) cabecera.Validador = registrados.Validador1;
                if (!string.IsNullOrWhiteSpace(registrados.Validador2)) cabecera.Validador2 = registrados.Validador2;
                if (!string.IsNullOrWhiteSpace(registrados.Validador3)) cabecera.Validador3 = registrados.Validador3;
            }
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "No se pudieron leer los aprobadores registrados de la OC {IdOc} para el PDF", idOc);
        }

        var metadata = await BuscarPdfMetadataAsync(idOc, cancellationToken);
        // Logo corporativo para documentos: fondo blanco, apto para impresión.
        var logoPath = FindProjectFile("cjerp-frontend", "src", "assets", "cj-telecom-logo-white.svg");
        var footerImagePaths = new[]
        {
            FindProjectFile("cjerp-frontend", "src", "assets", "PiePagina.png")
        }
        .Where(path => !string.IsNullOrWhiteSpace(path))
        .Select(path => path!)
        .ToArray();
        var document = new OrdenCompraPdfDocument(cabecera, detalle, metadata, logoPath, footerImagePaths);
        var content = document.GeneratePdf();
        var year = (metadata.FechaOrden ?? cabecera.Fecha ?? DateTime.Today).Year;

        return new OrdenCompraPdfResultDto
        {
            Content = content,
            FileName = $"OC_{cabecera.IdOc}_{year}.pdf"
        };
    }

    private async Task<OrdenCompraPdfMetadataDto> BuscarPdfMetadataAsync(
        int idOc,
        CancellationToken cancellationToken)
    {
        try
        {
            await using var connection = _sqlCommandFactory.CreateConnection();
            var metadata = await connection.QuerySingleOrDefaultAsync<OrdenCompraPdfMetadataDto>(
                _sqlCommandFactory.Create(
                    BuscarPdfMetadataSql,
                    new { IdOc = idOc },
                    CommandType.Text,
                    cancellationToken,
                    commandTimeout: 60));

            return metadata ?? new OrdenCompraPdfMetadataDto();
        }
        catch
        {
            return new OrdenCompraPdfMetadataDto();
        }
    }

    private async Task<AprobadoresRegistradosPdf> BuscarAprobadoresRegistradosPdfAsync(
        int idOc,
        CancellationToken cancellationToken)
    {
        await using var connection = _sqlCommandFactory.CreateConnection();
        var aprobadores = await connection.QuerySingleOrDefaultAsync<AprobadoresRegistradosPdfLookup>(
            _sqlCommandFactory.Create(
                BuscarAprobadoresRegistradosPdfSql,
                new { IdOc = idOc },
                CommandType.Text,
                cancellationToken,
                commandTimeout: 60));

        if (aprobadores is null)
            return new AprobadoresRegistradosPdf();

        var ids = new[] { aprobadores.IdAprobador1, aprobadores.IdAprobador2, aprobadores.IdAprobador3 }
            .Where(id => id is > 0)
            .Select(id => id!.Value)
            .Distinct()
            .ToArray();
        if (ids.Length == 0)
            return new AprobadoresRegistradosPdf();

        async Task<Dictionary<int, string>> BuscarNombresAsync(string tablaEmpleado, int[] idsEmpleado)
        {
            if (idsEmpleado.Length == 0)
                return [];

            return (await connection.QueryAsync<EmpleadoNombreLookup>(
                _sqlCommandFactory.Create(
                    $"SELECT IdEmpleado, NombreEmpleado FROM {tablaEmpleado} WHERE IdEmpleado IN @Ids;",
                    new { Ids = idsEmpleado },
                    CommandType.Text,
                    cancellationToken,
                    commandTimeout: 60)))
                .GroupBy(item => item.IdEmpleado)
                .ToDictionary(group => group.Key, group => group.First().NombreEmpleado?.Trim() ?? string.Empty);
        }

        // Validadores 1, 2 y 3: tabla según el IdWeb de la OC (EmpleadoCj si IdWeb = 1; Empleado si es del sistema antiguo).
        var tablaValidadores = aprobadores.IdWeb == 1 ? "dbo.EmpleadoCj" : "dbo.Empleado";
        var nombres = await BuscarNombresAsync(tablaValidadores, ids);

        string NombreValidador(int? idAprobador) =>
            idAprobador is > 0 && nombres.TryGetValue(idAprobador.Value, out var nombre) ? nombre : string.Empty;

        return new AprobadoresRegistradosPdf
        {
            SoloEmpleado = aprobadores.IdWeb != 1,
            Validador1 = NombreValidador(aprobadores.IdAprobador1),
            Validador2 = NombreValidador(aprobadores.IdAprobador2),
            Validador3 = NombreValidador(aprobadores.IdAprobador3),
        };
    }

    private static string? FindProjectFile(params string[] pathParts)
    {
        var current = new DirectoryInfo(AppContext.BaseDirectory);
        while (current is not null)
        {
            var candidate = Path.Combine(new[] { current.FullName }.Concat(pathParts).ToArray());
            if (File.Exists(candidate))
            {
                return candidate;
            }

            current = current.Parent;
        }

        return null;
    }

    private static DynamicParameters BuildConsultaParameters(OrdenCompraConsultaRequestDto request, bool incluirFechas = false)
    {
        var parameters = new DynamicParameters();
        parameters.Add("@IdCliente", request.IdCliente, DbType.Int32);
        parameters.Add("@IdProyecto", request.IdProyecto, DbType.Int32);
        parameters.Add("@IdSite", NullIfWhiteSpace(request.IdSite), DbType.String);
        parameters.Add("@Correlativo", request.Correlativo, DbType.Int32);
        parameters.Add("@Ot", NullIfWhiteSpace(request.Ot), DbType.String);
        parameters.Add("@TipoTrabajo", NullIfWhiteSpace(request.TipoTrabajo), DbType.String);
        parameters.Add("@IdSolicitante", request.IdSolicitante, DbType.Int32);
        parameters.Add("@IdResponsable", request.IdResponsable, DbType.Int32);
        parameters.Add("@IdOc", NullIfWhiteSpace(request.IdOc), DbType.String);
        if (incluirFechas)
        {
            parameters.Add("@FechaInicio", request.FechaDesde?.Date, DbType.Date);
            parameters.Add("@FechaFin", request.FechaHasta?.Date, DbType.Date);
        }
        return parameters;
    }

    private static string? NullIfWhiteSpace(string? value)
    {
        return string.IsNullOrWhiteSpace(value) ? null : value.Trim();
    }

    private static int ResolveNextApprovalLevel(OrdenCompraAprobacionSnapshot snapshot)
    {
        if (snapshot.IdAprobador1 is null or <= 0) return 1;
        if (snapshot.IdAprobador2 is null or <= 0) return 2;
        if (snapshot.IdAprobador3 is null or <= 0) return 3;
        throw new InvalidOperationException($"La orden de compra {snapshot.IdOc} ya tiene los tres niveles aprobados.");
    }

    private static void ValidateApprovalLevel(OrdenCompraAprobacionSnapshot snapshot, int nivel, int idOc)
    {
        if (nivel == 1 && snapshot.IdAprobador1 is > 0)
        {
            throw new InvalidOperationException($"La orden de compra {idOc} ya tiene 1er aprobador.");
        }

        if (nivel == 2)
        {
            if (snapshot.IdAprobador1 is null or <= 0)
            {
                throw new InvalidOperationException($"La orden de compra {idOc} requiere 1er aprobador antes del 2do.");
            }

            if (snapshot.IdAprobador2 is > 0)
            {
                throw new InvalidOperationException($"La orden de compra {idOc} ya tiene 2do aprobador.");
            }
        }

        if (nivel == 3)
        {
            if (snapshot.IdAprobador1 is null or <= 0 || snapshot.IdAprobador2 is null or <= 0)
            {
                throw new InvalidOperationException($"La orden de compra {idOc} requiere 1er y 2do aprobador antes del 3ero.");
            }

            if (snapshot.IdAprobador3 is > 0)
            {
                throw new InvalidOperationException($"La orden de compra {idOc} ya tiene 3er aprobador.");
            }
        }
    }

    private static EditableDetailField ResolveEditableDetailField(string campo)
    {
        var normalized = (campo ?? string.Empty).Trim().ToLowerInvariant();
        return normalized switch
        {
            "detalle" => new("Detalle", "CONVERT(nvarchar(max), Detalle)", "@Valor"),
            "cantidad" => new("Cantidad", "CONVERT(nvarchar(80), Cantidad)", "TRY_CONVERT(decimal(18, 4), @Valor)"),
            "preciounitario" => new("PrecioUnitario", "CONVERT(nvarchar(80), PrecioUnitario)", "TRY_CONVERT(decimal(18, 4), @Valor)"),
            "ot" => new("Ot", "CONVERT(nvarchar(80), Ot)", "@Valor"),
            "tipotrabajo" => new("TipoTrabajo", "CONVERT(nvarchar(120), TipoTrabajo)", "@Valor"),
            "idtarea" => new("IdTarea", "CONVERT(nvarchar(80), IdTarea)", "TRY_CONVERT(int, @Valor)"),
            "idcomprobante" => new("IdComprobante", "CONVERT(nvarchar(80), IdComprobante)", "TRY_CONVERT(int, @Valor)"),
            "imgoc" => new("ImgOc", "CONVERT(nvarchar(250), ImgOc)", "@Valor"),
            "imgpresupuesto" => new("ImgPresupuesto", "CONVERT(nvarchar(250), ImgPresupuesto)", "@Valor"),
            "peso" => new("Peso", "CONVERT(nvarchar(80), Peso)", "TRY_CONVERT(decimal(18, 4), @Valor)"),
            _ => throw new InvalidOperationException("El campo indicado no esta habilitado para edicion.")
        };
    }

    private sealed class OrdenCompraAprobacionSnapshot
    {
        public int IdOc { get; set; }
        public int? IdAprobador1 { get; set; }
        public int? IdAprobador2 { get; set; }
        public int? IdAprobador3 { get; set; }
        public int? IdEstado { get; set; }
    }

    private sealed class SolicitanteCorreoOc
    {
        public string? Correo { get; set; }
    }

    private sealed class ValidadorOcLookup
    {
        public int IdOc { get; set; }
        public string? Validador { get; set; }
        public string? Validador2 { get; set; }
        public string? Validador3 { get; set; }
        public string? SolicitanteCabecera { get; set; }
        public string? ValidadorCabecera { get; set; }
    }

    private sealed class EstadoAprobacionBandejaLookup
    {
        public int IdOc { get; set; }
        public int? IdAprobador1 { get; set; }
        public int? IdAprobador2 { get; set; }
        public int? IdAprobador3 { get; set; }
        public int? IdEstado { get; set; }
    }

    private sealed class AprobadoresRegistradosPdfLookup
    {
        public int IdWeb { get; set; }
        public int? IdAprobador1 { get; set; }
        public int? IdAprobador2 { get; set; }
        public int? IdAprobador3 { get; set; }
    }

    private sealed class EmpleadoNombreLookup
    {
        public int IdEmpleado { get; set; }
        public string? NombreEmpleado { get; set; }
    }

    private sealed class AprobadoresRegistradosPdf
    {
        /// <summary>OC del sistema antiguo (IdWeb 0 o nulo): los nombres salen solo de dbo.Empleado, sin respaldo de EmpleadoCj.</summary>
        public bool SoloEmpleado { get; set; }
        public string Validador1 { get; set; } = string.Empty;
        public string Validador2 { get; set; } = string.Empty;
        public string Validador3 { get; set; } = string.Empty;
    }

    private sealed class OrdenCompraDetalleEditSnapshot
    {
        public int IdOc { get; set; }
        public string IdSite { get; set; } = string.Empty;
        public int? Correlativo { get; set; }
        public int? Fila { get; set; }
        public int? IdAprobador3 { get; set; }
        public string? ValorAnterior { get; set; }
    }

    private sealed record EditableDetailField(string ColumnName, string SelectExpression, string UpdateExpression);
}


