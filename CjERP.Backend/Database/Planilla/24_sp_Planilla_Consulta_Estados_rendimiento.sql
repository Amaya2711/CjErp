/*
  24_sp_Planilla_Consulta_Estados_rendimiento.sql

  Rendimiento de dbo.sp_Planilla_Consulta_Estados (base: Planilla/23; misma firma, mismas columnas, mismo orden).
  Cambios (solo rendimiento; no cambia reglas, montos ni tipo de cambio):
   1) Detalle y Observacion (VARCHAR(MAX)) ya NO viajan por #B / #R / DISTINCT / UPDATEs: se leen una sola vez
      en el SELECT final (OUTER APPLY por Correlativo). Antes se copiaban 3 veces (Observacion 2) y se
      ordenaban/hasheaban en el DISTINCT (memory grant grande + derrame a tempdb).
   2) Se elimina el SELECT DISTINCT de ~100 columnas. Los joins que multiplicaban filas (Empleado f_emp / o_emp /
      p_emp con varias filas por IdEmpleado, Importar zimp) pasan a OUTER APPLY TOP 1 determinista. Salvaguarda:
      si aun asi quedara mas de una fila por Correlativo, se conserva una (DELETE con ROW_NUMBER).
      OJO: si el SP vigente devolvia filas repetidas de un mismo Correlativo (bug oculto por el DISTINCT con
      nombres distintos), ahora saldra una sola. Validar con el bloque de validacion del final.
   3) Etapa 6 (#PBA): ya no agrupa TODA la tabla Planilla; solo las NroOperacion de los recibos Scotiabank
      presentes en #R (mismo resultado para esas filas, que son las unicas que usan el agrupado).
  Requiere (recomendado): Planilla/25_idx_consulta_estados_joins.sql.
  Antes de ejecutar: comparar con Script as ALTER del SP vigente en JC_Db (no sobrescribir sin comparar).
  Idempotente (CREATE OR ALTER). Ejecutar en JC_Db.
*/
USE [JC_Db]
GO
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE OR ALTER PROCEDURE [dbo].[sp_Planilla_Consulta_Estados]
(
    @IdCargo        INT = NULL,
    @IdEmpleado     INT = NULL,
    @IdValidador    INT = NULL,
    @IdBanco        INT = NULL,
    @Estados        VARCHAR(50) = NULL,
    @OT             VARCHAR(50) = NULL,
    @IdOc           VARCHAR(50) = NULL,
    @Fila           VARCHAR(50) = NULL,
    @IdSite         VARCHAR(50) = NULL,
    @CorSite        VARCHAR(50) = NULL,
    @IdCliente      INT = NULL,
    @IdProyecto     INT = NULL,
    @TipoTrabajo    VARCHAR(150) = NULL,
    @FechaInicio    DATE = NULL,
    @FechaFin       DATE = NULL,
    @FechaDeposito  DATE = NULL,
    @TextoBusqueda  VARCHAR(200) = NULL,
    @Correlativo    INT = NULL,
    @TipoCambioUSD  DECIMAL(18, 6) = NULL,
    @TipoCambioEUR  DECIMAL(18, 6) = NULL,
    @TipoCambioDOP  DECIMAL(18, 6) = NULL,
    @TipoCambioCOP  DECIMAL(18, 6) = NULL,
    @IncluirSumaResp BIT = 0,
    @ModoLiviano     BIT = 0,
    @SoloSumaResp    BIT = 0,
    @IdTarea         INT = NULL,
    @IdResponsable   VARCHAR(MAX) = NULL
)
AS
BEGIN
    SET NOCOUNT ON;

    DECLARE @FiltrarPorSolicitante BIT = CASE WHEN @IdEmpleado IS NULL THEN 0 ELSE 1 END;
    DECLARE @IdEmpleado2 VARCHAR(MAX) = '0';
    DECLARE @IncluyeEstado4 BIT = 0;
    DECLARE @EstadosFiltro TABLE (Estado INT PRIMARY KEY);
    DECLARE @EmpleadosFiltro TABLE (IdEmpleado INT PRIMARY KEY);
    DECLARE @ResponsablesFiltro TABLE (IdResponsable INT PRIMARY KEY);

    -- Tipos de cambio a soles (los de la pantalla; por defecto los de pagos_v2).
    DECLARE @TcUsd DECIMAL(18, 6) = CASE WHEN ISNULL(@TipoCambioUSD, 0) > 0 THEN @TipoCambioUSD ELSE 3.80 END;
    DECLARE @TcEur DECIMAL(18, 6) = CASE WHEN ISNULL(@TipoCambioEUR, 0) > 0 THEN @TipoCambioEUR ELSE 3.80 END;
    DECLARE @TcDop DECIMAL(18, 6) = CASE WHEN ISNULL(@TipoCambioDOP, 0) > 0 THEN @TipoCambioDOP ELSE 0.057 END;
    DECLARE @TcCop DECIMAL(18, 6) = CASE WHEN ISNULL(@TipoCambioCOP, 0) > 0 THEN @TipoCambioCOP ELSE 0.001 END;

    INSERT INTO @EstadosFiltro (Estado)
    SELECT DISTINCT TRY_CAST(LTRIM(RTRIM(value)) AS INT)
    FROM STRING_SPLIT(@Estados, ',')
    WHERE TRY_CAST(LTRIM(RTRIM(value)) AS INT) IS NOT NULL;

    INSERT INTO @ResponsablesFiltro (IdResponsable)
    SELECT DISTINCT TRY_CAST(LTRIM(RTRIM(value)) AS INT)
    FROM STRING_SPLIT(@IdResponsable, ',')
    WHERE TRY_CAST(LTRIM(RTRIM(value)) AS INT) IS NOT NULL;

    IF @IdEmpleado IS NOT NULL
    BEGIN
        SELECT @IdEmpleado2 =
            ISNULL(
                STRING_AGG(CONVERT(VARCHAR(20), b.IdEmpleado), ','),
                '0'
            )
        FROM EmpleadoCj a
        LEFT JOIN Empleado b
            ON a.IdEmpleado = b.IdEmpleadoCj
        WHERE a.IdEmpleado = @IdEmpleado
          AND b.IdEmpleado IS NOT NULL;
    END;

    IF EXISTS (
        SELECT 1
        FROM dbo.Constante
        WHERE Campo = 'PERMISOS'
          AND (
                TRY_CONVERT(INT, Correlativo) = @IdCargo
             OR TRY_CONVERT(INT, ValorIni) = @IdCargo
          )
    )
    BEGIN
        SET @FiltrarPorSolicitante = 0;
    END;

    IF EXISTS (
        SELECT 1
        FROM @EstadosFiltro
        WHERE Estado = 4
    )
    BEGIN
        SET @IncluyeEstado4 = 1;
    END;

    INSERT INTO @EmpleadosFiltro (IdEmpleado)
    SELECT DISTINCT TRY_CAST(LTRIM(RTRIM(value)) AS INT)
    FROM STRING_SPLIT(@IdEmpleado2, ',')
    WHERE TRY_CAST(LTRIM(RTRIM(value)) AS INT) IS NOT NULL;

    IF @SoloSumaResp = 1
    BEGIN
        ;WITH Candidatos AS
        (
            SELECT DISTINCT
                a.IdCliente, a.IdProyecto, a.IdSite, a.CorreSite, a.Tipo_Trabajo, a.IdTarea, a.IdResponsable
            FROM Planilla a
            WHERE (
                    NULLIF(LTRIM(RTRIM(@Estados)), '') IS NULL
                    OR EXISTS (SELECT 1 FROM @EstadosFiltro ef WHERE ef.Estado = a.Estado)
                  )
              AND (
                    @FechaInicio IS NULL
                    OR a.FecIngresoDate >= @FechaInicio
                  )
              AND (
                    @FechaFin IS NULL
                    OR a.FecIngresoDate < DATEADD(DAY, 1, @FechaFin)
                  )
              AND (@IdTarea IS NULL OR a.IdTarea = @IdTarea)
        )
        SELECT
            ISNULL(c.IdCliente, 0) AS IdCliente,
            ISNULL(c.IdProyecto, 0) AS IdProyecto,
            LTRIM(RTRIM(ISNULL(CONVERT(VARCHAR(50), c.IdSite), ''))) AS IdSite,
            ISNULL(c.CorreSite, 0) AS CorreSite,
            LTRIM(RTRIM(ISNULL(c.Tipo_Trabajo, ''))) AS TipoTrabajo,
            ISNULL(c.IdTarea, 0) AS IdTarea,
            ISNULL(c.IdResponsable, 0) AS IdResponsable,
            CAST(SUM(CASE WHEN p.TipoMoneda = 1 THEN ISNULL(p.Subtotal, 0) ELSE 0 END) AS DECIMAL(18, 2)) AS SolesNativo,
            CAST(SUM(CASE WHEN p.TipoMoneda = 2 THEN ISNULL(p.Subtotal, 0) ELSE 0 END) AS DECIMAL(18, 2)) AS UsdNativo,
            CAST(SUM(CASE WHEN p.TipoMoneda = 3 THEN ISNULL(p.Subtotal, 0) ELSE 0 END) AS DECIMAL(18, 2)) AS EurNativo,
            CAST(SUM(CASE WHEN p.TipoMoneda = 4 THEN ISNULL(p.Subtotal, 0) ELSE 0 END) AS DECIMAL(18, 2)) AS DopNativo,
            CAST(SUM(CASE WHEN p.TipoMoneda = 5 THEN ISNULL(p.Subtotal, 0) ELSE 0 END) AS DECIMAL(18, 2)) AS CopNativo,
            COUNT(*) AS CantRecibos
        FROM Candidatos c
        INNER JOIN Planilla p
            ON p.IdCliente = c.IdCliente
           AND p.IdProyecto = c.IdProyecto
           AND p.IdSite = c.IdSite
           AND p.CorreSite = c.CorreSite
           AND p.Tipo_Trabajo = c.Tipo_Trabajo
           AND p.IdTarea = c.IdTarea
           AND p.IdResponsable = c.IdResponsable
        WHERE p.Estado IN (4, 6, 0, 10)
          AND p.TipoMoneda IN (1, 2, 3, 4, 5)
        GROUP BY c.IdCliente, c.IdProyecto, c.IdSite, c.CorreSite, c.Tipo_Trabajo, c.IdTarea, c.IdResponsable
        OPTION (RECOMPILE);

        RETURN;
    END;

    -- Totales por OT / sitio se materializan UNA vez (antes cada CTE se re-evaluaba en cada join y
    -- Planilla/Importar se recorrian varias veces).
    SELECT
            CASE WHEN UPPER(LTRIM(RTRIM(ISNULL(CONVERT(VARCHAR(50), p.OT), '')))) IN ('', '0', 'NULL') THEN '' ELSE LTRIM(RTRIM(CONVERT(VARCHAR(50), p.OT))) END AS OT,
            p.IdCliente, p.IdProyecto,
            LTRIM(RTRIM(ISNULL(CONVERT(VARCHAR(50), p.IdSite), ''))) AS IdSite,
            ISNULL(p.CorreSite, 0) AS CorreSite,
            LTRIM(RTRIM(ISNULL(p.Tipo_Trabajo, ''))) AS TipoTrabajo,
            p.TipoMoneda,
            CAST(SUM(ISNULL(p.Subtotal, 0)) AS DECIMAL(18, 2)) AS TotalSubtotalPorMoneda,
            -- Mismo subtotal convertido a soles con el TC de la pantalla (alimenta TotalPagadoConvertidoSoles).
            CAST(SUM(ISNULL(p.Subtotal, 0) * CASE p.TipoMoneda WHEN 2 THEN @TcUsd WHEN 3 THEN @TcEur WHEN 4 THEN @TcDop WHEN 5 THEN @TcCop ELSE 1 END) AS DECIMAL(18, 2)) AS SubtotalPorMonedaEnSoles
        INTO #PlanillaOT
        FROM dbo.Planilla p
        WHERE @ModoLiviano = 0
          AND p.Estado = 4
          AND (@OT IS NULL OR p.OT = @OT)
          AND (@IdCliente IS NULL OR p.IdCliente = @IdCliente)
          AND (@IdProyecto IS NULL OR p.IdProyecto = @IdProyecto)
          AND (@IdSite IS NULL OR LTRIM(RTRIM(ISNULL(CONVERT(VARCHAR(50), p.IdSite), ''))) = LTRIM(RTRIM(@IdSite)))
          AND (@CorSite IS NULL OR p.CorreSite = TRY_CONVERT(INT, @CorSite))
          AND (@TipoTrabajo IS NULL OR LTRIM(RTRIM(ISNULL(p.Tipo_Trabajo, ''))) = LTRIM(RTRIM(@TipoTrabajo)))
        GROUP BY CASE WHEN UPPER(LTRIM(RTRIM(ISNULL(CONVERT(VARCHAR(50), p.OT), '')))) IN ('', '0', 'NULL') THEN '' ELSE LTRIM(RTRIM(CONVERT(VARCHAR(50), p.OT))) END, p.IdCliente, p.IdProyecto,
            LTRIM(RTRIM(ISNULL(CONVERT(VARCHAR(50), p.IdSite), ''))), ISNULL(p.CorreSite, 0),
            LTRIM(RTRIM(ISNULL(p.Tipo_Trabajo, ''))), p.TipoMoneda
        OPTION (RECOMPILE);

    -- Total pagado (Estado 4) de la OT en SOLES, sumando todas sus monedas con el TC de la pantalla.
        -- Alimenta "Total Gastado", "Sub Ficticio", "% Ficticio" y "Avance ficticio" de pagos_v2.
        SELECT
            OT, IdCliente, IdProyecto, IdSite, CorreSite, TipoTrabajo,
            CAST(SUM(SubtotalPorMonedaEnSoles) AS DECIMAL(18, 2)) AS TotalPagadoConvertidoSoles,
            -- Monedas (TipoMoneda) con pagos en la OT: el frontend decide si hay una sola moneda o varias.
            STRING_AGG(CONVERT(VARCHAR(3), TipoMoneda), ',') AS MonedasPagado
        INTO #PlanillaOTConv
        FROM #PlanillaOT
        GROUP BY OT, IdCliente, IdProyecto, IdSite, CorreSite, TipoTrabajo;

    -- Pagado (Estado 4) del sitio: cliente/proyecto/site/tipo de trabajo SIN mirar la OT. Se usa cuando
        -- el recibo no tiene OT (igual que la pestana Historial Sitio de pagos_v2).
        SELECT
            IdCliente, IdProyecto, IdSite, CorreSite, TipoTrabajo, TipoMoneda,
            CAST(SUM(TotalSubtotalPorMoneda) AS DECIMAL(18, 2)) AS TotalSubtotalPorMoneda,
            CAST(SUM(SubtotalPorMonedaEnSoles) AS DECIMAL(18, 2)) AS SubtotalPorMonedaEnSoles
        INTO #PlanillaSitio
        FROM #PlanillaOT
        GROUP BY IdCliente, IdProyecto, IdSite, CorreSite, TipoTrabajo, TipoMoneda;

    SELECT
            IdCliente, IdProyecto, IdSite, CorreSite, TipoTrabajo,
            CAST(SUM(SubtotalPorMonedaEnSoles) AS DECIMAL(18, 2)) AS TotalPagadoConvertidoSoles,
            STRING_AGG(CONVERT(VARCHAR(3), TipoMoneda), ',') AS MonedasPagado
        INTO #PlanillaSitioConv
        FROM #PlanillaSitio
        GROUP BY IdCliente, IdProyecto, IdSite, CorreSite, TipoTrabajo;

    SELECT
            CASE WHEN UPPER(LTRIM(RTRIM(ISNULL(CONVERT(VARCHAR(50), imp.OT), '')))) IN ('', '0', 'NULL') THEN '' ELSE LTRIM(RTRIM(CONVERT(VARCHAR(50), imp.OT))) END AS OT,
            imp.IdCliente, imp.IdProyecto,
            LTRIM(RTRIM(ISNULL(CONVERT(VARCHAR(50), imp.IdSite), ''))) AS IdSite,
            ISNULL(imp.Correlativo, 0) AS CorreSite,
            LTRIM(RTRIM(ISNULL(imp.TipoTrabajo, ''))) AS TipoTrabajo,
            -- Total Sitio / Total Visible de la OT EN LA MONEDA de Importar (sin convertir), para
            -- cruzarlos con recibos de esa misma moneda: el % Ficticio de un recibo en dolares se
            -- calcula en dolares.
            imp.IdMoneda,
            CAST(SUM(ISNULL(imp.Monto_Bck, 0)) AS DECIMAL(18, 2)) AS TotalMontoBckPorMoneda,
            CAST(SUM(ISNULL(imp.Monto_Visible, 0)) AS DECIMAL(18, 2)) AS TotalMontoVisiblePorMoneda,
            -- Mismo total convertido a soles con el TC de la pantalla (cuando la OT mezcla monedas).
            CAST(SUM(ISNULL(imp.Monto_Bck, 0) * CASE imp.IdMoneda WHEN 2 THEN @TcUsd WHEN 3 THEN @TcEur WHEN 4 THEN @TcDop WHEN 5 THEN @TcCop ELSE 1 END) AS DECIMAL(18, 2)) AS TotalMontoBckEnSoles,
            CAST(SUM(ISNULL(imp.Monto_Visible, 0) * CASE imp.IdMoneda WHEN 2 THEN @TcUsd WHEN 3 THEN @TcEur WHEN 4 THEN @TcDop WHEN 5 THEN @TcCop ELSE 1 END) AS DECIMAL(18, 2)) AS TotalMontoVisibleEnSoles
        INTO #ImpOT
        FROM dbo.Importar imp
        WHERE @ModoLiviano = 0
          AND imp.IdEstado = 1
          AND (@OT IS NULL OR imp.OT = @OT)
          AND (@IdCliente IS NULL OR imp.IdCliente = @IdCliente)
          AND (@IdProyecto IS NULL OR imp.IdProyecto = @IdProyecto)
          AND (@IdSite IS NULL OR LTRIM(RTRIM(ISNULL(CONVERT(VARCHAR(50), imp.IdSite), ''))) = LTRIM(RTRIM(@IdSite)))
          AND (@CorSite IS NULL OR imp.Correlativo = TRY_CONVERT(INT, @CorSite))
          AND (@TipoTrabajo IS NULL OR LTRIM(RTRIM(ISNULL(imp.TipoTrabajo, ''))) = LTRIM(RTRIM(@TipoTrabajo)))
        GROUP BY CASE WHEN UPPER(LTRIM(RTRIM(ISNULL(CONVERT(VARCHAR(50), imp.OT), '')))) IN ('', '0', 'NULL') THEN '' ELSE LTRIM(RTRIM(CONVERT(VARCHAR(50), imp.OT))) END, imp.IdCliente, imp.IdProyecto,
            LTRIM(RTRIM(ISNULL(CONVERT(VARCHAR(50), imp.IdSite), ''))), ISNULL(imp.Correlativo, 0),
            LTRIM(RTRIM(ISNULL(imp.TipoTrabajo, ''))), imp.IdMoneda
        OPTION (RECOMPILE);

    -- Totales de Importar por OT en SOLES y las monedas que intervienen.
        SELECT
            OT, IdCliente, IdProyecto, IdSite, CorreSite, TipoTrabajo,
            CAST(SUM(TotalMontoBckEnSoles) AS DECIMAL(18, 2)) AS TotalMontoBckSoles,
            CAST(SUM(TotalMontoVisibleEnSoles) AS DECIMAL(18, 2)) AS TotalMontoVisibleSoles,
            STRING_AGG(CONVERT(VARCHAR(3), IdMoneda), ',') AS MonedasImportar
        INTO #ImpOTConv
        FROM #ImpOT
        GROUP BY OT, IdCliente, IdProyecto, IdSite, CorreSite, TipoTrabajo;

    -- Importar del sitio (cliente/proyecto/site/tipo) sin mirar la OT: para recibos sin OT.
        SELECT
            IdCliente, IdProyecto, IdSite, CorreSite, TipoTrabajo, IdMoneda,
            CAST(SUM(TotalMontoBckPorMoneda) AS DECIMAL(18, 2)) AS TotalMontoBckPorMoneda,
            CAST(SUM(TotalMontoVisiblePorMoneda) AS DECIMAL(18, 2)) AS TotalMontoVisiblePorMoneda,
            CAST(SUM(TotalMontoBckEnSoles) AS DECIMAL(18, 2)) AS TotalMontoBckEnSoles,
            CAST(SUM(TotalMontoVisibleEnSoles) AS DECIMAL(18, 2)) AS TotalMontoVisibleEnSoles
        INTO #ImpSitio
        FROM #ImpOT
        GROUP BY IdCliente, IdProyecto, IdSite, CorreSite, TipoTrabajo, IdMoneda;

    SELECT
            IdCliente, IdProyecto, IdSite, CorreSite, TipoTrabajo,
            CAST(SUM(TotalMontoBckEnSoles) AS DECIMAL(18, 2)) AS TotalMontoBckSoles,
            CAST(SUM(TotalMontoVisibleEnSoles) AS DECIMAL(18, 2)) AS TotalMontoVisibleSoles,
            STRING_AGG(CONVERT(VARCHAR(3), IdMoneda), ',') AS MonedasImportar
        INTO #ImpSitioConv
        FROM #ImpSitio
        GROUP BY IdCliente, IdProyecto, IdSite, CorreSite, TipoTrabajo;

    -- ================================================================
    -- CONSULTA FINAL POR ETAPAS (antes era UN SELECT de ~40 joins que tardaba 9-18 s SOLO en compilarse
    -- cada vez que el plan se recompilaba; medido con 07_diagnostico). Cada etapa es pequena y compila en ms.
    -- ================================================================

    -- Etapa 1: recibos filtrados (solo filtros que dependen de Planilla; sin joins).
    SELECT
        a.FecIngreso, a.Subtotal, a.Igv, a.Total, a.TipoMoneda, a.Comentario, a.IdWeb,
        a.IdSolicitante, a.IdGestor, a.IdValidador, a.FechaDeposito, a.Estado, a.Correlativo,
        a.IdProyecto, a.IdResponsable, a.IdSite, a.CorreSite, a.Usuario, a.Ot, a.IdCliente, a.IdBien,
        a.IdComprobante, a.IdTipoPago, a.IdRendicion, a.HoraCreacion, a.Responsable, a.IdTipoDoc, a.Fila,
        a.IdTransferencia, a.Tipo_Trabajo, a.IdOc, a.MontoRetencion, a.TotalPagar, a.IdTarea, a.imgFactura,
        a.idprovisional, a.serie, a.NroOperacion, a.IdBanco, a.FechaReaprobador, a.FechaPagoCre, a.FecEmision, a.IdRegularizar,
        a.Cuenta AS CuentaPlanilla,
        -- OT del recibo normalizada; sin OT (vacia, 0 o NULL) los totales se toman del sitio.
        CASE WHEN UPPER(LTRIM(RTRIM(ISNULL(CONVERT(VARCHAR(50), a.OT), '')))) IN ('', '0', 'NULL') THEN '' ELSE LTRIM(RTRIM(CONVERT(VARCHAR(50), a.OT))) END AS OtNorm,
        CASE WHEN UPPER(LTRIM(RTRIM(ISNULL(CONVERT(VARCHAR(50), a.OT), '')))) IN ('', '0', 'NULL') THEN 0 ELSE 1 END AS OtValida
    INTO #B
    FROM Planilla a
    WHERE (
        NULLIF(LTRIM(RTRIM(@Estados)), '') IS NULL
        OR EXISTS (
        SELECT 1
        FROM @EstadosFiltro estadoFiltro
        WHERE estadoFiltro.Estado = a.Estado
        )
    )
    AND (@Correlativo IS NULL OR a.Correlativo = @Correlativo)
    AND (@IdValidador IS NULL OR a.IdValidador = @IdValidador)
    AND (
        @IdBanco IS NULL
        OR a.IdBanco = @IdBanco
    )
    AND (
        NULLIF(LTRIM(RTRIM(@TextoBusqueda)), '') IS NOT NULL
        OR
        @FechaInicio IS NULL
        OR (
            @IncluyeEstado4 = 1
            AND a.FechaDeposito IS NOT NULL
            AND a.FechaDepositoDate >= @FechaInicio
        )
        OR (
            @IncluyeEstado4 = 0
            AND a.FecIngresoDate >= @FechaInicio
        )
    )
    AND (
        NULLIF(LTRIM(RTRIM(@TextoBusqueda)), '') IS NOT NULL
        OR
        @FechaFin IS NULL
        OR (
            @IncluyeEstado4 = 1
            AND a.FechaDeposito IS NOT NULL
            AND a.FechaDepositoDate < DATEADD(DAY, 1, @FechaFin)
        )
        OR (
            @IncluyeEstado4 = 0
            AND a.FecIngresoDate < DATEADD(DAY, 1, @FechaFin)
        )
    )
    AND (
        @FechaDeposito IS NULL
        OR (
            a.FechaDeposito IS NOT NULL
            AND a.FechaDepositoDate >= @FechaDeposito
            AND a.FechaDepositoDate < DATEADD(DAY, 1, @FechaDeposito)
        )
    )
    AND (
        @OT IS NULL
        OR LTRIM(RTRIM(ISNULL(a.Ot, ''))) = LTRIM(RTRIM(@OT))
    )
    AND (
        @IdOc IS NULL
        OR LTRIM(RTRIM(ISNULL(a.IdOc, ''))) = LTRIM(RTRIM(@IdOc))
    )
    AND (
        @Fila IS NULL
        OR LTRIM(RTRIM(ISNULL(CONVERT(VARCHAR(50), a.Fila), ''))) = LTRIM(RTRIM(@Fila))
    )
    AND (
        @IdSite IS NULL
        OR LTRIM(RTRIM(ISNULL(a.IdSite, ''))) = LTRIM(RTRIM(@IdSite))
    )
    AND (
        @IdCliente IS NULL
        OR a.IdCliente = @IdCliente
    )
    AND (
        @IdProyecto IS NULL
        OR a.IdProyecto = @IdProyecto
    )
    AND (
        @TipoTrabajo IS NULL
        OR LTRIM(RTRIM(ISNULL(a.Tipo_Trabajo, ''))) = LTRIM(RTRIM(@TipoTrabajo))
    )
    AND (
        @CorSite IS NULL
        OR a.CorreSite = TRY_CONVERT(INT, @CorSite)
    )
    AND (
        @IdTarea IS NULL
        OR a.IdTarea = @IdTarea
    )
    AND (
        NULLIF(LTRIM(RTRIM(@IdResponsable)), '') IS NULL
        OR EXISTS (
            SELECT 1
            FROM @ResponsablesFiltro rf
            WHERE rf.IdResponsable = a.IdResponsable
        )
    )
    OPTION (RECOMPILE);

    -- Etapa 2: datos descriptivos (catalogos, empleados, sitio, OC, Importar). Las columnas que dependen
    -- de los totales (etapas 3-6) salen en 0/NULL y se completan con UPDATE.
    SELECT
        CONVERT(VARCHAR(10), a.FecIngreso, 103) AS FecIngreso,
        a4.cuenta AS Cuenta,
        a4.cuentainter AS CuentaInter,
        h.ValorIni AS Bien,
        i.ValorIni AS Comprobante,
        ban.ValorIni AS Banco,
        f_emp.NroDocumento AS RUC,
        k.ValorIni AS Moneda,
        CAST(0 AS DECIMAL(18, 2)) AS TotalSubtotalPorMoneda,
        CAST(0 AS DECIMAL(18, 2)) AS TotalMontoBckPorMoneda,
        CAST(0 AS DECIMAL(18, 2)) AS TotalMontoVisiblePorMoneda,
        CAST(0 AS DECIMAL(18, 2)) AS TotalPagadoConvertidoSoles,
        CAST(NULL AS VARCHAR(8000)) AS MonedasPagadoOt,
        CAST(NULL AS VARCHAR(8000)) AS MonedasImportarOt,
        CAST(0 AS DECIMAL(18, 2)) AS TotalMontoBckSoles,
        CAST(0 AS DECIMAL(18, 2)) AS TotalMontoVisibleSoles,
        zimp.Atp AS Atp,
        zimp.Status_Pap AS Status_Pap,
        -- Subtotal / IGV / Total en la MONEDA REAL del recibo (TipoMoneda <> 1 NO se convierte).
        a.Subtotal AS Subtotal,
        a.Igv AS IGV,
        a.Total AS Total,
        -- Equivalente en soles con el tipo de cambio de la pantalla (moneda no soportada: sin conversion).
        CAST(a.Subtotal * CASE a.TipoMoneda WHEN 2 THEN @TcUsd WHEN 3 THEN @TcEur WHEN 4 THEN @TcDop WHEN 5 THEN @TcCop ELSE 1 END AS DECIMAL(18, 2)) AS SubtotalSoles,
        CAST(a.Igv * CASE a.TipoMoneda WHEN 2 THEN @TcUsd WHEN 3 THEN @TcEur WHEN 4 THEN @TcDop WHEN 5 THEN @TcCop ELSE 1 END AS DECIMAL(18, 2)) AS IGVSoles,
        CAST(a.Total * CASE a.TipoMoneda WHEN 2 THEN @TcUsd WHEN 3 THEN @TcEur WHEN 4 THEN @TcDop WHEN 5 THEN @TcCop ELSE 1 END AS DECIMAL(18, 2)) AS TotalSoles,
        a.Comentario,
        -- Solicitante: IdWeb = 1 -> Planilla.IdSolicitante se compara con EmpleadoCj.IdEmpleado; IdWeb <> 1 ->
        -- se busca en Empleado.IdEmpleado y luego Empleado.IdEmpleadoCj contra EmpleadoCj.IdEmpleado. Se muestra
        -- EmpleadoCj.NombreEmpleado (si no hay puente a EmpleadoCj, el nombre de Empleado).
        COALESCE(m_cj.NombreEmpleado, m_emp.NombreEmpleado) AS Solicitante,
        CASE
            WHEN ISNULL(a.IdWeb, 0) = 1 THEN p_cj.NombreEmpleado
            ELSE p_emp.NombreEmpleado
        END AS GEstor,
        CASE
            WHEN ISNULL(a.IdWeb, 0) = 1 THEN o_cj.NombreEmpleado
            ELSE o_emp.NombreEmpleado
        END AS Validador,
        CONVERT(VARCHAR(10), a.FechaDeposito, 103) AS FechaDeposito,
        a.Estado,
        COALESCE(NULLIF(LTRIM(RTRIM(w.ValorIni)), ''), CONVERT(VARCHAR(20), a.Estado)) AS EstadoNombre,
        a.Correlativo AS Corre,
        a.IdProyecto,
        w.Correlativo,
        a.IdResponsable,
        a.IdSite,
        a.Usuario,
        a.Ot,
        a.IdCliente,
        a.IdBien,
        a.IdComprobante,
        a.IdTipoPago,
        a.TipoMoneda,
        a.IdRendicion,
        a.IdSolicitante,
        a.IdValidador,
        a.IdGestor,
        -- Codigos EmpleadoCj de solicitante/gestor/validador: IdWeb=1 ya los guarda asi; en gastos antiguos
        -- se obtienen con el puente Empleado.IdEmpleadoCj (la pantalla los usa para cargar los combos).
        CASE WHEN ISNULL(a.IdWeb, 0) = 1 THEN a.IdSolicitante ELSE m_emp.IdEmpleadoCj END AS IdSolicitanteCj,
        CASE WHEN ISNULL(a.IdWeb, 0) = 1 THEN a.IdGestor ELSE p_emp.IdEmpleadoCj END AS IdGestorCj,
        CASE WHEN ISNULL(a.IdWeb, 0) = 1 THEN a.IdValidador ELSE o_emp.IdEmpleadoCj END AS IdValidadorCj,
        a.HoraCreacion,
        a.Responsable AS NomResponsable,
        a.IdTipoDoc,
        a.Fila,
        a.IdTransferencia,
        b.NombreProyecto,
        c.NombreSite AS Site,
        CASE
            WHEN c.Correlativo IS NULL THEN 1
            ELSE c.Correlativo
        END AS CorSite,
        a.Tipo_Trabajo,
        f_emp.NombreEmpleado AS Responsable,
        g.NombreCliente AS Cliente,
        a.IdOc,
        coc.IdEstado AS IdEstadoOc,
        -- Semaforo de la OC (columna "Est." de pagos_v1/v2): R rechazada | A aprobada |
        -- 3, 2, 1 = en la N-esima aprobacion | P pre-aprobacion (misma regla que sp_IA_Planilla_Buscar v2).
        CASE
            WHEN coc.IdEstado = 6 THEN 'R'
            WHEN ISNULL(coc.IdAprobador3, 0) > 0 THEN 'A'
            WHEN ISNULL(coc.IdAprobador2, 0) > 0 THEN '3'
            WHEN ISNULL(coc.IdAprobador1, 0) > 0 THEN '2'
            WHEN ISNULL(coc.IdGestor, 0) > 0 THEN '1'
            ELSE 'P'
        END AS EstadoOcSemaforo,
        CAST(COALESCE(coc.Subtotal, 0) AS DECIMAL(18, 2)) AS TotalOcConsumo,
        CAST(0 AS DECIMAL(18, 2)) AS PagadoOcConsumo,
        a.MontoRetencion,
        a.TotalPagar AS TotalPagarOriginal,
        a.TotalPagar AS TotalPlanillaBase,
        a.TotalPagar AS TotalPagar,
        a.IdTarea,
        e.ValorIni AS Tarea,
        a.imgFactura,
        a.idprovisional,
        s1.fechaInicio,
        w.ValorIni AS NombreEstado,
        a.serie,
        a.NroOperacion,
        a.FechaReaprobador,
        a.IdRegularizar,
        -- Fecha de vencimiento: Planilla.FechaPagoCre se guarda como texto MM/dd/yyyy (estilo 101); se devuelve
        -- en ISO (yyyy-MM-dd) para que el front no confunda dia y mes. Si el texto no es una fecha valida se
        -- devuelve tal cual.
        COALESCE(
            CONVERT(VARCHAR(10), TRY_CONVERT(DATE, a.FechaPagoCre, 101), 23),
            NULLIF(LTRIM(RTRIM(CONVERT(VARCHAR(30), a.FechaPagoCre))), '')
        ) AS FechaPagoCre,
        -- Fecha de emision: Planilla.FecEmision (texto MM/dd/yyyy) tambien en ISO. NO es FecIngreso (fecha de registro).
        COALESCE(
            CONVERT(VARCHAR(10), TRY_CONVERT(DATE, a.FecEmision, 101), 23),
            NULLIF(LTRIM(RTRIM(CONVERT(VARCHAR(30), a.FecEmision))), '')
        ) AS FecEmision,
        a.Subtotal AS SubtotalOriginal,
        a.Igv AS IgvOriginal,
        a.Total AS TotalOriginal,
        CAST(0 AS DECIMAL(18, 2)) AS SumaEmp,
        CAST(0 AS DECIMAL(18, 2)) AS SumaEmpSolesNativo,
        CAST(0 AS DECIMAL(18, 2)) AS SumaEmpUsdNativo,
        CAST(0 AS DECIMAL(18, 2)) AS SumaEmpEurNativo,
        CAST(0 AS DECIMAL(18, 2)) AS SumaEmpDopNativo,
        CAST(0 AS DECIMAL(18, 2)) AS SumaEmpCopNativo,
        CAST(0 AS INT) AS CantRecibosEmp,
        -- Consumo de la OC por IdOc + Fila (DetOrdenCompra): total de la linea y pagado (Estado 4) de esa fila.
        -- TotalOcFila se calcula aqui; PagadoOcFila se completa en la Etapa 5.
        CAST(ISNULL(det_oc.TotalOcFila, 0) AS DECIMAL(18, 2)) AS TotalOcFila,
        CAST(0 AS DECIMAL(18, 2)) AS PagadoOcFila,
        -- columnas auxiliares para las etapas siguientes (no salen en el resultado final)
        a.OtNorm AS h_OtNorm,
        a.OtValida AS h_OtValida,
        a.CorreSite AS h_CorreSite
    INTO #R
    FROM #B a
    -- Un responsable puede tener varias cuentas (soles/dolares, varios bancos): una sola fila por recibo,
    -- priorizando la cuenta guardada en el recibo (Planilla.Cuenta) y luego la de su banco.
    OUTER APPLY (
        SELECT TOP (1) ce.cuenta, ce.cuentainter
        FROM CuentaEmpleado ce
        WHERE ce.IdEmpleado = a.IdResponsable
        ORDER BY CASE WHEN ce.cuenta = a.CuentaPlanilla THEN 0 ELSE 1 END, ce.cuenta
    ) a4
    LEFT JOIN Constante e
        ON e.Sociedad = 'PE01'
       AND e.Programa = 'PLANTILLA'
       AND e.Campo = 'TAREA'
       AND a.IdTarea = e.Correlativo
    -- Responsable: una sola fila de Empleado (cargo 10, 11 u 83), determinista.
    OUTER APPLY (
        SELECT TOP 1 fe.NroDocumento, fe.NombreEmpleado
        FROM Empleado fe
        WHERE fe.IdEmpleado = a.IdResponsable
          AND fe.IdCargo IN (10, 11, 83)
        ORDER BY CASE fe.IdCargo WHEN 10 THEN 1 WHEN 11 THEN 2 ELSE 3 END, fe.IdEmpleadoCj
    ) f_emp
    LEFT JOIN Cliente g
        ON g.IdCliente = a.IdCliente
    LEFT JOIN dbo.CabOrdenCompra coc
        ON coc.IdOc = TRY_CONVERT(INT, a.IdOc)
    -- Total de la linea de la OC (IdOc + Fila): mismo calculo que OrdenCompraService (SubtotalD).
    OUTER APPLY (
        SELECT SUM(ISNULL(det.Cantidad, 0) * ISNULL(det.PrecioUnitario, 0)) AS TotalOcFila
        FROM dbo.DetOrdenCompra det
        WHERE det.IdOc = TRY_CONVERT(INT, a.IdOc)
          AND det.Fila = a.Fila
    ) det_oc
    LEFT JOIN Constante h
        ON h.Sociedad = 'PE01'
       AND h.Programa = 'PLANTILLA'
       AND h.Campo = 'TIPO_BIEN'
       AND a.IdBien = h.Correlativo
    LEFT JOIN Constante i
        ON i.Sociedad = 'PE01'
       AND i.Programa = 'PLANTILLA'
       AND i.Campo = 'TIPO_COMPROBANTE'
       AND a.IdComprobante = i.Correlativo
    LEFT JOIN Constante ban
        ON ban.Sociedad = 'PE01'
       AND ban.Programa = 'PLANTILLA'
       AND ban.Campo = 'BANCO'
       AND a.IdBanco = ban.Correlativo
    -- ATP y Status PAP: solo AMX (cliente 2) desde Importar, igual que sp_Planilla_ConsultaIni.
    OUTER APPLY (
        SELECT TOP 1 zi.Atp, zi.Status_Pap
        FROM dbo.Importar zi
        WHERE a.IdCliente = 2
          AND zi.IdCliente = a.IdCliente
          AND zi.IdProyecto = a.IdProyecto
          AND zi.IdSite = a.IdSite
          AND zi.Correlativo = a.CorreSite
          AND zi.TipoTrabajo = a.Tipo_Trabajo
          AND zi.OT = a.OT
          AND zi.IdEstado = 1
        ORDER BY zi.Atp, zi.Status_Pap
    ) zimp
    LEFT JOIN Constante k
        ON k.Sociedad = 'PE01'
       AND k.Programa = 'PLANTILLA'
       AND k.Campo = 'TIPO_MONEDA'
       AND a.TipoMoneda = k.Correlativo
    -- Un mismo IdEmpleado puede tener varias filas en Empleado (distinto cargo): se toma una sola, con
    -- puente a EmpleadoCj y prefiriendo cargo 10, 11, 83 (mismo criterio que sp_OrdenCompra_BuscarCabecera).
    OUTER APPLY (
        SELECT TOP 1 e.IdEmpleadoCj, e.NombreEmpleado
        FROM Empleado e
        WHERE e.IdEmpleado = a.IdSolicitante
          AND ISNULL(a.IdWeb, 0) <> 1
        ORDER BY CASE WHEN ISNULL(e.IdEmpleadoCj, 0) > 0 THEN 0 ELSE 1 END,
                 CASE e.IdCargo WHEN 10 THEN 1 WHEN 11 THEN 2 WHEN 83 THEN 3 ELSE 99 END,
                 e.IdEmpleadoCj
    ) m_emp
    LEFT JOIN EmpleadoCj m_cj
        ON m_cj.IdEmpleado = CASE WHEN ISNULL(a.IdWeb, 0) = 1 THEN a.IdSolicitante ELSE m_emp.IdEmpleadoCj END
    OUTER APPLY (
        SELECT TOP 1 ov.IdEmpleadoCj, ov.NombreEmpleado
        FROM Empleado ov
        WHERE ov.IdEmpleado = a.IdValidador
          AND ISNULL(a.IdWeb, 0) <> 1
        ORDER BY CASE WHEN ISNULL(ov.IdEmpleadoCj, 0) > 0 THEN 0 ELSE 1 END,
                 CASE ov.IdCargo WHEN 10 THEN 1 WHEN 11 THEN 2 WHEN 83 THEN 3 ELSE 99 END,
                 ov.IdEmpleadoCj
    ) o_emp
    LEFT JOIN EmpleadoCj o_cj
        ON o_cj.IdEmpleado = a.IdValidador
       AND ISNULL(a.IdWeb, 0) = 1
    OUTER APPLY (
        SELECT TOP 1 pg.IdEmpleadoCj, pg.NombreEmpleado
        FROM Empleado pg
        WHERE pg.IdEmpleado = a.IdGestor
          AND ISNULL(a.IdWeb, 0) <> 1
        ORDER BY CASE WHEN ISNULL(pg.IdEmpleadoCj, 0) > 0 THEN 0 ELSE 1 END,
                 CASE pg.IdCargo WHEN 10 THEN 1 WHEN 11 THEN 2 WHEN 83 THEN 3 ELSE 99 END,
                 pg.IdEmpleadoCj
    ) p_emp
    LEFT JOIN EmpleadoCj p_cj
        ON p_cj.IdEmpleado = a.IdGestor
       AND ISNULL(a.IdWeb, 0) = 1
    LEFT JOIN Constante w
        ON w.Sociedad = 'PE01'
       AND w.Programa = 'MAESTRO'
       AND w.Campo = 'ESTADO'
       AND a.Estado = w.Correlativo
    LEFT JOIN Site c
        ON a.IdSite = c.IdSite
       AND a.CorreSite = c.Correlativo
    LEFT JOIN Suministro_provisional s1
        ON a.idprovisional = s1.idprovisional
    INNER JOIN Proyecto b
        ON a.IdProyecto = b.IdProyecto
    WHERE (
        NULLIF(LTRIM(RTRIM(@TextoBusqueda)), '') IS NULL
        OR CONVERT(VARCHAR(20), a.Correlativo) LIKE '%' + LTRIM(RTRIM(@TextoBusqueda)) + '%'
        OR LTRIM(RTRIM(ISNULL(a.Ot, ''))) LIKE '%' + LTRIM(RTRIM(@TextoBusqueda)) + '%'
        OR LTRIM(RTRIM(ISNULL(a.IdOc, ''))) LIKE '%' + LTRIM(RTRIM(@TextoBusqueda)) + '%'
        OR LTRIM(RTRIM(ISNULL(f_emp.NombreEmpleado, ''))) LIKE '%' + LTRIM(RTRIM(@TextoBusqueda)) + '%'
        OR LTRIM(RTRIM(ISNULL(g.NombreCliente, ''))) LIKE '%' + LTRIM(RTRIM(@TextoBusqueda)) + '%'
        OR LTRIM(RTRIM(ISNULL(b.NombreProyecto, ''))) LIKE '%' + LTRIM(RTRIM(@TextoBusqueda)) + '%'
        OR LTRIM(RTRIM(ISNULL(c.NombreSite, ''))) LIKE '%' + LTRIM(RTRIM(@TextoBusqueda)) + '%'
        OR LTRIM(RTRIM(ISNULL(a.Tipo_Trabajo, ''))) LIKE '%' + LTRIM(RTRIM(@TextoBusqueda)) + '%'
        OR LTRIM(RTRIM(ISNULL(e.ValorIni, ''))) LIKE '%' + LTRIM(RTRIM(@TextoBusqueda)) + '%'
    )
    AND (
        @FiltrarPorSolicitante = 0
        OR (
            ISNULL(a.IdWeb, 0) = 1
            AND EXISTS (
                SELECT 1
                FROM EmpleadoCj z
                WHERE z.IdEmpleado = a.IdSolicitante
                  AND z.IdEmpleado = @IdEmpleado
            )
        )
        OR (
            ISNULL(a.IdWeb, 0) <> 1
            AND EXISTS (
                SELECT 1
                FROM Empleado z1
                WHERE z1.IdEmpleado = a.IdSolicitante
                  AND EXISTS (
                      SELECT 1
                      FROM @EmpleadosFiltro empleadoFiltro
                      WHERE empleadoFiltro.IdEmpleado = z1.IdEmpleado
                  )
            )
        )
    );

    -- Salvaguarda: una sola fila por Correlativo (reemplaza el DISTINCT; barato: ordena solo por la clave int).
    ;WITH dup AS (SELECT ROW_NUMBER() OVER (PARTITION BY Corre ORDER BY (SELECT NULL)) AS rn FROM #R)
    DELETE FROM dup WHERE rn > 1;

    -- Etapa 3: totales pagados (Estado 4) por OT / sitio -> TotalSubtotalPorMoneda, TotalPagadoConvertidoSoles.
    IF @ModoLiviano = 0
    BEGIN
        UPDATE r
        SET TotalSubtotalPorMoneda = CAST(ISNULL(COALESCE(pot.TotalSubtotalPorMoneda, pst.TotalSubtotalPorMoneda), 0) AS DECIMAL(18, 2)),
            TotalPagadoConvertidoSoles = CAST(ISNULL(COALESCE(potc.TotalPagadoConvertidoSoles, pstc.TotalPagadoConvertidoSoles), 0) AS DECIMAL(18, 2)),
            MonedasPagadoOt = COALESCE(potc.MonedasPagado, pstc.MonedasPagado)
        FROM #R r
        LEFT JOIN #PlanillaOT pot
            ON pot.OT = r.h_OtNorm
           AND r.h_OtValida = 1
           AND ISNULL(pot.IdCliente, 0) = ISNULL(r.IdCliente, 0)
           AND ISNULL(pot.IdProyecto, 0) = ISNULL(r.IdProyecto, 0)
           AND pot.IdSite = LTRIM(RTRIM(ISNULL(CONVERT(VARCHAR(50), r.IdSite), '')))
           AND pot.CorreSite = ISNULL(r.h_CorreSite, 0)
           AND pot.TipoTrabajo = LTRIM(RTRIM(ISNULL(r.Tipo_Trabajo, '')))
           AND pot.TipoMoneda = r.TipoMoneda
        LEFT JOIN #PlanillaSitio pst
            ON r.h_OtValida = 0
           AND pst.IdCliente = r.IdCliente
           AND pst.IdProyecto = r.IdProyecto
           AND pst.IdSite = LTRIM(RTRIM(ISNULL(CONVERT(VARCHAR(50), r.IdSite), '')))
           AND pst.CorreSite = ISNULL(r.h_CorreSite, 0)
           AND pst.TipoTrabajo = LTRIM(RTRIM(ISNULL(r.Tipo_Trabajo, '')))
           AND pst.TipoMoneda = r.TipoMoneda
        LEFT JOIN #PlanillaOTConv potc
            ON potc.OT = r.h_OtNorm
           AND r.h_OtValida = 1
           AND ISNULL(potc.IdCliente, 0) = ISNULL(r.IdCliente, 0)
           AND ISNULL(potc.IdProyecto, 0) = ISNULL(r.IdProyecto, 0)
           AND potc.IdSite = LTRIM(RTRIM(ISNULL(CONVERT(VARCHAR(50), r.IdSite), '')))
           AND potc.CorreSite = ISNULL(r.h_CorreSite, 0)
           AND potc.TipoTrabajo = LTRIM(RTRIM(ISNULL(r.Tipo_Trabajo, '')))
        LEFT JOIN #PlanillaSitioConv pstc
            ON r.h_OtValida = 0
           AND pstc.IdCliente = r.IdCliente
           AND pstc.IdProyecto = r.IdProyecto
           AND pstc.IdSite = LTRIM(RTRIM(ISNULL(CONVERT(VARCHAR(50), r.IdSite), '')))
           AND pstc.CorreSite = ISNULL(r.h_CorreSite, 0)
           AND pstc.TipoTrabajo = LTRIM(RTRIM(ISNULL(r.Tipo_Trabajo, '')));

        -- Etapa 4: totales de Importar por OT / sitio.
        UPDATE r
        SET TotalMontoBckPorMoneda = CAST(ISNULL(COALESCE(iot.TotalMontoBckPorMoneda, ist.TotalMontoBckPorMoneda), 0) AS DECIMAL(18, 2)),
            TotalMontoVisiblePorMoneda = CAST(ISNULL(COALESCE(iot.TotalMontoVisiblePorMoneda, ist.TotalMontoVisiblePorMoneda), 0) AS DECIMAL(18, 2)),
            MonedasImportarOt = COALESCE(ioc.MonedasImportar, istc.MonedasImportar),
            TotalMontoBckSoles = CAST(ISNULL(COALESCE(ioc.TotalMontoBckSoles, istc.TotalMontoBckSoles), 0) AS DECIMAL(18, 2)),
            TotalMontoVisibleSoles = CAST(ISNULL(COALESCE(ioc.TotalMontoVisibleSoles, istc.TotalMontoVisibleSoles), 0) AS DECIMAL(18, 2))
        FROM #R r
        LEFT JOIN #ImpOT iot
            ON iot.OT = r.h_OtNorm
           AND r.h_OtValida = 1
           AND ISNULL(iot.IdCliente, 0) = ISNULL(r.IdCliente, 0)
           AND ISNULL(iot.IdProyecto, 0) = ISNULL(r.IdProyecto, 0)
           AND iot.IdSite = LTRIM(RTRIM(ISNULL(CONVERT(VARCHAR(50), r.IdSite), '')))
           AND iot.CorreSite = ISNULL(r.h_CorreSite, 0)
           AND iot.TipoTrabajo = LTRIM(RTRIM(ISNULL(r.Tipo_Trabajo, '')))
           AND iot.IdMoneda = r.TipoMoneda
        LEFT JOIN #ImpSitio ist
            ON r.h_OtValida = 0
           AND ist.IdCliente = r.IdCliente
           AND ist.IdProyecto = r.IdProyecto
           AND ist.IdSite = LTRIM(RTRIM(ISNULL(CONVERT(VARCHAR(50), r.IdSite), '')))
           AND ist.CorreSite = ISNULL(r.h_CorreSite, 0)
           AND ist.TipoTrabajo = LTRIM(RTRIM(ISNULL(r.Tipo_Trabajo, '')))
           AND ist.IdMoneda = r.TipoMoneda
        LEFT JOIN #ImpOTConv ioc
            ON ioc.OT = r.h_OtNorm
           AND r.h_OtValida = 1
           AND ISNULL(ioc.IdCliente, 0) = ISNULL(r.IdCliente, 0)
           AND ISNULL(ioc.IdProyecto, 0) = ISNULL(r.IdProyecto, 0)
           AND ioc.IdSite = LTRIM(RTRIM(ISNULL(CONVERT(VARCHAR(50), r.IdSite), '')))
           AND ioc.CorreSite = ISNULL(r.h_CorreSite, 0)
           AND ioc.TipoTrabajo = LTRIM(RTRIM(ISNULL(r.Tipo_Trabajo, '')))
        LEFT JOIN #ImpSitioConv istc
            ON r.h_OtValida = 0
           AND istc.IdCliente = r.IdCliente
           AND istc.IdProyecto = r.IdProyecto
           AND istc.IdSite = LTRIM(RTRIM(ISNULL(CONVERT(VARCHAR(50), r.IdSite), '')))
           AND istc.CorreSite = ISNULL(r.h_CorreSite, 0)
           AND istc.TipoTrabajo = LTRIM(RTRIM(ISNULL(r.Tipo_Trabajo, '')));

        -- Etapa 5: pagado por OC (Planilla.Estado = 4) solo para la OC de ESTA fila (igual que
        -- /facturacionfinanciera/oc/consumo). Requiere IX_Planilla_IdOc_Estado (Planilla/06) para ser rapido.
        UPDATE r
        SET PagadoOcConsumo = CAST(ISNULL(x.PagadoOc, 0) AS DECIMAL(18, 2))
        FROM #R r
        CROSS APPLY
        (
            SELECT SUM(ISNULL(po.Subtotal, 0)) AS PagadoOc
            FROM dbo.Planilla po
            WHERE po.Estado = 4
              AND po.IdOc = r.IdOc
        ) x
        WHERE NULLIF(LTRIM(RTRIM(CONVERT(VARCHAR(50), r.IdOc))), '') IS NOT NULL;

        -- Etapa 5b: pagado (Estado 4) por OC + Fila (DetOrdenCompra.IdOc/Fila) -> PagadoOcFila.
        -- Mismo criterio que BuscarConsumoOcSql de OrdenCompraService con @Fila informado.
        UPDATE r
        SET PagadoOcFila = CAST(ISNULL(x.PagadoOcFila, 0) AS DECIMAL(18, 2))
        FROM #R r
        CROSS APPLY
        (
            SELECT SUM(ISNULL(po.Subtotal, 0)) AS PagadoOcFila
            FROM dbo.Planilla po
            WHERE po.Estado = 4
              AND po.IdOc = r.IdOc
              AND po.Fila = r.Fila
        ) x
        WHERE NULLIF(LTRIM(RTRIM(CONVERT(VARCHAR(50), r.IdOc))), '') IS NOT NULL
          AND r.Fila IS NOT NULL;

        -- Etapa 6: agrupado por banco (Scotiabank / BCP) para TotalPagar y TotalPlanillaBase.
        SELECT
            LTRIM(RTRIM(p.NroOperacion)) AS NroOperacion,
            -SUM(ABS(ISNULL(p.TotalPagar, 0))) AS TotalPagarAgrupado
        INTO #PBA
        FROM Planilla p
        INNER JOIN Constante banAgrupado
            ON banAgrupado.Sociedad = 'PE01'
           AND banAgrupado.Programa = 'PLANTILLA'
           AND banAgrupado.Campo = 'BANCO'
           AND p.IdBanco = banAgrupado.Correlativo
        WHERE (
                UPPER(LTRIM(RTRIM(ISNULL(banAgrupado.ValorIni, '')))) LIKE '%SCOTI%'
             OR UPPER(LTRIM(RTRIM(ISNULL(banAgrupado.ValorIni, '')))) LIKE '%BCP%'
              )
          -- solo las operaciones de los recibos Scotiabank que se devuelven (antes: toda la tabla Planilla)
          AND LTRIM(RTRIM(p.NroOperacion)) IN (
                SELECT LTRIM(RTRIM(r0.NroOperacion))
                FROM #R r0
                WHERE UPPER(LTRIM(RTRIM(ISNULL(r0.Banco, '')))) LIKE '%SCOTI%'
          )
        GROUP BY LTRIM(RTRIM(p.NroOperacion));

        UPDATE r
        SET TotalPlanillaBase = pa.TotalPagarAgrupado,
            TotalPagar = pa.TotalPagarAgrupado
        FROM #R r
        LEFT JOIN #PBA pa
            ON pa.NroOperacion = LTRIM(RTRIM(r.NroOperacion))
        WHERE UPPER(LTRIM(RTRIM(ISNULL(r.Banco, '')))) LIKE '%SCOTI%';
    END;

    -- Etapa 7: "Suma responsable" del legado (SumaEmp): subtotales por moneda de los recibos 4 (pagado),
    -- 6 y 0 del mismo responsable en la misma tarea.
    IF @IncluirSumaResp = 1
    BEGIN
        SELECT
            ISNULL(p.IdCliente, 0) AS IdCliente,
            ISNULL(p.IdProyecto, 0) AS IdProyecto,
            LTRIM(RTRIM(ISNULL(CONVERT(VARCHAR(50), p.IdSite), ''))) AS IdSite,
            ISNULL(p.CorreSite, 0) AS CorreSite,
            LTRIM(RTRIM(ISNULL(p.Tipo_Trabajo, ''))) AS TipoTrabajo,
            ISNULL(p.IdTarea, 0) AS IdTarea,
            ISNULL(p.IdResponsable, 0) AS IdResponsable,
            CAST(SUM(CASE WHEN p.TipoMoneda = 1 THEN ISNULL(p.Subtotal, 0) ELSE 0 END) AS DECIMAL(18, 2)) AS SolesNativo,
            CAST(SUM(CASE WHEN p.TipoMoneda = 2 THEN ISNULL(p.Subtotal, 0) ELSE 0 END) AS DECIMAL(18, 2)) AS UsdNativo,
            CAST(SUM(CASE WHEN p.TipoMoneda = 3 THEN ISNULL(p.Subtotal, 0) ELSE 0 END) AS DECIMAL(18, 2)) AS EurNativo,
            CAST(SUM(CASE WHEN p.TipoMoneda = 4 THEN ISNULL(p.Subtotal, 0) ELSE 0 END) AS DECIMAL(18, 2)) AS DopNativo,
            CAST(SUM(CASE WHEN p.TipoMoneda = 5 THEN ISNULL(p.Subtotal, 0) ELSE 0 END) AS DECIMAL(18, 2)) AS CopNativo,
            COUNT(*) AS CantRecibos
        INTO #PRT
        FROM dbo.Planilla p
        WHERE p.Estado IN (4, 6, 0, 10)
          AND p.TipoMoneda IN (1, 2, 3, 4, 5)
          AND (@IdCliente IS NULL OR p.IdCliente = @IdCliente)
          AND (@IdProyecto IS NULL OR p.IdProyecto = @IdProyecto)
          AND (@IdSite IS NULL OR LTRIM(RTRIM(ISNULL(CONVERT(VARCHAR(50), p.IdSite), ''))) = LTRIM(RTRIM(@IdSite)))
          AND (@CorSite IS NULL OR p.CorreSite = TRY_CONVERT(INT, @CorSite))
          AND (@TipoTrabajo IS NULL OR LTRIM(RTRIM(ISNULL(p.Tipo_Trabajo, ''))) = LTRIM(RTRIM(@TipoTrabajo)))
          AND (@IdTarea IS NULL OR p.IdTarea = @IdTarea)
        GROUP BY ISNULL(p.IdCliente, 0), ISNULL(p.IdProyecto, 0),
            LTRIM(RTRIM(ISNULL(CONVERT(VARCHAR(50), p.IdSite), ''))), ISNULL(p.CorreSite, 0),
            LTRIM(RTRIM(ISNULL(p.Tipo_Trabajo, ''))), ISNULL(p.IdTarea, 0), ISNULL(p.IdResponsable, 0);

        UPDATE r
        SET SumaEmp = CAST(
                ISNULL(prt.SolesNativo, 0)
                + ISNULL(prt.UsdNativo, 0) * @TcUsd
                + ISNULL(prt.EurNativo, 0) * @TcEur
                + ISNULL(prt.DopNativo, 0) * @TcDop
                + ISNULL(prt.CopNativo, 0) * @TcCop
            AS DECIMAL(18, 2)),
            SumaEmpSolesNativo = CAST(ISNULL(prt.SolesNativo, 0) AS DECIMAL(18, 2)),
            SumaEmpUsdNativo = CAST(ISNULL(prt.UsdNativo, 0) AS DECIMAL(18, 2)),
            SumaEmpEurNativo = CAST(ISNULL(prt.EurNativo, 0) AS DECIMAL(18, 2)),
            SumaEmpDopNativo = CAST(ISNULL(prt.DopNativo, 0) AS DECIMAL(18, 2)),
            SumaEmpCopNativo = CAST(ISNULL(prt.CopNativo, 0) AS DECIMAL(18, 2)),
            CantRecibosEmp = ISNULL(prt.CantRecibos, 0)
        FROM #R r
        INNER JOIN #PRT prt
            ON prt.IdCliente = ISNULL(r.IdCliente, 0)
           AND prt.IdProyecto = ISNULL(r.IdProyecto, 0)
           AND prt.IdSite = LTRIM(RTRIM(ISNULL(CONVERT(VARCHAR(50), r.IdSite), '')))
           AND prt.CorreSite = ISNULL(r.h_CorreSite, 0)
           AND prt.TipoTrabajo = LTRIM(RTRIM(ISNULL(r.Tipo_Trabajo, '')))
           AND prt.IdTarea = ISNULL(r.IdTarea, 0)
           AND prt.IdResponsable = ISNULL(r.IdResponsable, 0);
    END;

    -- Resultado (mismo orden de columnas que la version de una sola consulta; las columnas nuevas
    -- IdGestor / IdSolicitanteCj / IdGestorCj / IdValidadorCj van al final; TotalOcFila / PagadoOcFila,
    -- despues de FechaReaprobador; FechaPagoCre al final de todo).
    SELECT
        FecIngreso, Detalle, Cuenta, CuentaInter, Bien, Comprobante, Banco, RUC, Moneda,
        TotalSubtotalPorMoneda, TotalMontoBckPorMoneda, TotalMontoVisiblePorMoneda, TotalPagadoConvertidoSoles,
        MonedasPagadoOt, MonedasImportarOt, TotalMontoBckSoles, TotalMontoVisibleSoles, Atp, Status_Pap,
        Subtotal, IGV, Total, SubtotalSoles, IGVSoles, TotalSoles, Comentario, Solicitante, GEstor, Validador,
        FechaDeposito, Estado, EstadoNombre, Corre, IdProyecto, Correlativo, IdResponsable, IdSite, Usuario, Ot,
        IdCliente, IdBien, IdComprobante, IdTipoPago, TipoMoneda, IdRendicion, IdSolicitante, IdValidador,
        HoraCreacion, NomResponsable, IdTipoDoc, Fila, IdTransferencia, NombreProyecto, Site, CorSite,
        Tipo_Trabajo, Responsable, Cliente, IdOc, IdEstadoOc, EstadoOcSemaforo, TotalOcConsumo, PagadoOcConsumo,
        MontoRetencion, TotalPagarOriginal, TotalPlanillaBase, TotalPagar, IdTarea, Tarea, imgFactura,
        idprovisional, fechaInicio, NombreEstado, serie, NroOperacion, ObservacionPlanilla, Observacion,
        SubtotalOriginal, IgvOriginal, TotalOriginal, SumaEmp, SumaEmpSolesNativo, SumaEmpUsdNativo,
        SumaEmpEurNativo, SumaEmpDopNativo, SumaEmpCopNativo, CantRecibosEmp,
        IdGestor, IdSolicitanteCj, IdGestorCj, IdValidadorCj, FechaReaprobador,
        TotalOcFila, PagadoOcFila, FechaPagoCre, FecEmision, IdRegularizar
    FROM #R r
    OUTER APPLY (
        SELECT TOP 1
            CAST(pl.Detalle AS VARCHAR(MAX)) AS Detalle,
            CAST(pl.Observacion AS VARCHAR(MAX)) AS ObservacionPlanilla,
            CAST(pl.Observacion AS VARCHAR(MAX)) AS Observacion
        FROM dbo.Planilla pl
        WHERE pl.Correlativo = r.Corre
    ) t
    ORDER BY Corre DESC;
END;
GO
