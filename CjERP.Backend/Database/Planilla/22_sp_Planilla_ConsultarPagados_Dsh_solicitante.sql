-- Agrega NombreSolicitante (y IdSolicitante / IdWeb) a sp_Planilla_ConsultarPagados_Dsh para el recorrido de Costos
-- en /reportes/gerencial/ventasgastos (cliente > proyecto > site > tipo trabajo > tarea > solicitante > responsable).
-- Regla IdWeb: 1 -> dbo.EmpleadoCj, 0 -> dbo.Empleado. Solo se AGREGAN columnas; el resto del SP queda igual.
-- PV: NO ejecutado en la BD real.
USE [JC_Db]
GO
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO

ALTER PROCEDURE [dbo].[sp_Planilla_ConsultarPagados_Dsh]
(
    @IdCliente      INT          = NULL,
    @IdProyecto     INT          = NULL,
    @IdSite         INT          = NULL,
    @CorreSite      INT          = NULL,
    @IdTipoTrabajo  INT          = NULL,
    @TipoTrabajo    VARCHAR(200) = NULL,
    @TipoMoneda     INT          = NULL,
    @IdTarea        INT          = NULL,
    @FechaInicio    DATE         = NULL,
    @FechaFin       DATE         = NULL
)
AS
BEGIN
    SET NOCOUNT ON;

    SELECT
        a.Correlativo,
        b.NombreCliente,
        c.NombreProyecto,
        d.IdSite,
        d.NombreSite,
        a.Tipo_Trabajo,
        a.FechaDeposito,
        a.Subtotal,
        a.Igv,
        a.Total,
        a.TotalPagar,
        e.ValorIni AS Moneda,
        f.ValorIni AS Tarea,

        -- Responsable
        a.IdResponsable,
        g.NombreEmpleado AS NombreResponsable,

        -- Solicitante (IdWeb = 1 -> EmpleadoCj; si no -> Empleado)
        a.IdSolicitante,
        a.IdWeb,
        CASE WHEN a.IdWeb = 1 THEN s2.NombreEmpleado ELSE s1.NombreEmpleado END AS NombreSolicitante,

        -- Códigos para filtros o edición
        a.IdCliente,
        a.IdProyecto,
        a.CorreSite,
        a.IdTipoTrabajo,
        a.TipoMoneda,
        a.IdTarea,
        a.Estado

    FROM dbo.Planilla AS a
    LEFT OUTER JOIN dbo.Cliente AS b ON a.IdCliente = b.IdCliente
    LEFT OUTER JOIN dbo.Proyecto AS c ON a.IdProyecto = c.IdProyecto
    LEFT OUTER JOIN dbo.Site AS d ON a.IdSite = d.IdSite AND a.CorreSite = d.Correlativo
    LEFT OUTER JOIN dbo.Constante AS e ON e.Campo = 'TIPO_MONEDA' AND e.Correlativo = a.TipoMoneda
    LEFT OUTER JOIN dbo.Constante AS f ON f.Campo = 'TAREA' AND f.Correlativo = a.IdTarea
    LEFT OUTER JOIN dbo.Empleado AS g ON a.IdResponsable = g.IdEmpleado
    LEFT OUTER JOIN dbo.Empleado AS s1 ON s1.IdEmpleado = a.IdSolicitante
    LEFT OUTER JOIN dbo.EmpleadoCj AS s2 ON s2.IdEmpleado = a.IdSolicitante

    WHERE a.Estado = 4
      AND (@IdCliente IS NULL OR a.IdCliente = @IdCliente)
      AND (@IdProyecto IS NULL OR a.IdProyecto = @IdProyecto)
      AND (@IdSite IS NULL OR a.IdSite = @IdSite)
      AND (@CorreSite IS NULL OR a.CorreSite = @CorreSite)
      AND (@IdTipoTrabajo IS NULL OR a.IdTipoTrabajo = @IdTipoTrabajo)
      AND (@TipoTrabajo IS NULL OR LTRIM(RTRIM(@TipoTrabajo)) = '' OR a.Tipo_Trabajo LIKE '%' + LTRIM(RTRIM(@TipoTrabajo)) + '%')
      AND (@TipoMoneda IS NULL OR a.TipoMoneda = @TipoMoneda)
      AND (@IdTarea IS NULL OR a.IdTarea = @IdTarea)
      AND (@FechaInicio IS NULL OR COALESCE(
                TRY_CONVERT(DATE, NULLIF(LTRIM(RTRIM(a.FechaDeposito)), ''), 101),
                TRY_CONVERT(DATE, NULLIF(LTRIM(RTRIM(a.FechaDeposito)), ''), 103),
                TRY_CONVERT(DATE, NULLIF(LTRIM(RTRIM(a.FechaDeposito)), ''), 23)) >= @FechaInicio)
      AND (@FechaFin IS NULL OR COALESCE(
                TRY_CONVERT(DATE, NULLIF(LTRIM(RTRIM(a.FechaDeposito)), ''), 101),
                TRY_CONVERT(DATE, NULLIF(LTRIM(RTRIM(a.FechaDeposito)), ''), 103),
                TRY_CONVERT(DATE, NULLIF(LTRIM(RTRIM(a.FechaDeposito)), ''), 23)) <= @FechaFin)

    ORDER BY
        COALESCE(
            TRY_CONVERT(DATE, NULLIF(LTRIM(RTRIM(a.FechaDeposito)), ''), 101),
            TRY_CONVERT(DATE, NULLIF(LTRIM(RTRIM(a.FechaDeposito)), ''), 103),
            TRY_CONVERT(DATE, NULLIF(LTRIM(RTRIM(a.FechaDeposito)), ''), 23)
        ) DESC,
        b.NombreCliente,
        c.NombreProyecto,
        d.NombreSite;
END;
GO
