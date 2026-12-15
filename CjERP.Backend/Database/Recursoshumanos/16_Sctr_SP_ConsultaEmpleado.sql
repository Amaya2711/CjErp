/*
  SCTR - Paso 4: procedimientos de CONSULTA sobre el personal (solo lectura; CREATE OR ALTER).

  ESTADO: NO EJECUTADO (PV). Requiere 14 y 15.

    dbo.sp_Sctr_Empleado_BuscarDocumento       busca el documento en TODA EmpleadoCj y resuelve la identidad
    dbo.sp_Sctr_Empleado_Listar                lista (Todos / PROPIO / EXTERNO / CONTRATA)
    dbo.sp_Sctr_Empleado_Obtener               ficha base de un empleado
    dbo.sp_Sctr_Empleado_ConsultarDuplicados   documentos repetidos que involucran cargos 50/51/52
    dbo.sp_Sctr_Empleado_ConsultarHistorial    solicitudes, pólizas y pendientes (con clasificación histórica)
    dbo.sp_Sctr_Empleado_ConsultarCobertura    cobertura SALUD/PENSION de un periodo
    dbo.sp_Sctr_Empleado_ConsultarDocumentos   documentos de identidad y de póliza (metadatos SharePoint)
    dbo.sp_Sctr_Empleado_ConsultarAsignaciones asignaciones (detalle laboral) y contratistas

  Regla de resolución de identidad por documento (decisión 2026-12-14):
    * Normalización: UPPER(LTRIM(RTRIM(NroDocumento))) tratado como TEXTO (conserva ceros iniciales y alfanuméricos).
    * Vigente = IdActivo = 1. Se mira TODA EmpleadoCj (cualquier cargo, estado o IdActivo).
    * Entre los cargos 50/51/52:
        1 vigente            -> ENCONTRADO (IdEmpleadoResuelto)
        >1 vigentes          -> MULTIPLES_VIGENTES (bloquear: regularizar)
        0 vigentes, hay histórico 50/51/52 -> SOLO_HISTORICO (no crear: reactivar/regularizar con RRHH)
        solo otros cargos (18, 19, 20, 30...) -> SOLO_OTRO_CARGO (informativo; no crear: regularizar con RRHH)
        sin filas            -> NO_EXISTE (se puede registrar contrata)
    * Los cargos fuera de 50/51/52 se informan pero NO cuentan como vigentes SCTR.
  Códigos de error de negocio: THROW 53xxx.
*/

CREATE OR ALTER PROCEDURE dbo.sp_Sctr_Empleado_BuscarDocumento
    @NroDocumento NVARCHAR(22)
AS
BEGIN
    SET NOCOUNT ON;

    DECLARE @Doc NVARCHAR(22) = UPPER(LTRIM(RTRIM(ISNULL(@NroDocumento, N''))));
    IF @Doc = N'' THROW 53001, 'Debe indicar el número de documento.', 1;

    CREATE TABLE #M
    (
        IdEmpleado INT PRIMARY KEY, IdCargo INT, IdActivo BIT, IdEstado INT
    );

    INSERT INTO #M (IdEmpleado, IdCargo, IdActivo, IdEstado)
    SELECT e.IdEmpleado, e.IdCargo, e.IdActivo, e.IdEstado
    FROM dbo.EmpleadoCj e
    WHERE UPPER(LTRIM(RTRIM(e.NroDocumento))) = @Doc;

    /* 1) Todas las filas encontradas (sin filtro de cargo/estado/activo) */
    SELECT
        e.IdEmpleado, e.NombreEmpleado, e.IdCargo,
        CASE e.IdCargo WHEN 50 THEN 'PROPIO' WHEN 51 THEN 'EXTERNO' WHEN 52 THEN 'CONTRATA' ELSE 'OTRO' END AS TipoPersonal,
        k.ValorIni AS CargoDescripcion,
        e.IdDocumento AS IdTipoDocumento, e.NroDocumento,
        e.IdActivo, e.IdEstado, e.FechaIniLaboral, e.FechaFinlaboral AS FechaFinLaboral,
        emp.ValorIni AS Empresa
    FROM #M m
    JOIN dbo.EmpleadoCj e ON e.IdEmpleado = m.IdEmpleado
    OUTER APPLY (SELECT TOP (1) x.IdEmpresaCj FROM dbo.EmpleadoCjDetalle x WHERE x.IdEmpleadoCj = e.IdEmpleado ORDER BY x.IdEmpresaCj) d
    OUTER APPLY (SELECT TOP (1) c.ValorIni FROM dbo.Constante c WHERE c.Campo = 'EMPRESA_CJ' AND c.Correlativo = d.IdEmpresaCj ORDER BY c.Correlativo) emp
    OUTER APPLY (SELECT TOP (1) c.ValorIni FROM dbo.Constante c WHERE c.Campo = 'CARGO' AND c.Programa = 'ASIGNACIONES' AND c.Correlativo = e.IdCargo ORDER BY c.Correlativo) k
    ORDER BY e.IdActivo DESC, e.IdEmpleado;

    /* 2) Resolución */
    DECLARE @Total INT = (SELECT COUNT(*) FROM #M);
    DECLARE @Vigentes INT = (SELECT COUNT(*) FROM #M WHERE IdCargo IN (50,51,52) AND IdActivo = 1);
    DECLARE @Historicos INT = (SELECT COUNT(*) FROM #M WHERE IdCargo IN (50,51,52) AND ISNULL(IdActivo,0) <> 1);
    DECLARE @Otros INT = (SELECT COUNT(*) FROM #M WHERE IdCargo NOT IN (50,51,52));
    DECLARE @IdResuelto INT = CASE WHEN @Vigentes = 1 THEN (SELECT TOP (1) IdEmpleado FROM #M WHERE IdCargo IN (50,51,52) AND IdActivo = 1) END;

    SELECT
        @Doc AS NroDocumentoNormalizado,
        CASE
            WHEN @Total = 0 THEN 'NO_EXISTE'
            WHEN @Vigentes = 1 THEN 'ENCONTRADO'
            WHEN @Vigentes > 1 THEN 'MULTIPLES_VIGENTES'
            WHEN @Historicos > 0 THEN 'SOLO_HISTORICO'
            ELSE 'SOLO_OTRO_CARGO'
        END AS Resultado,
        @IdResuelto AS IdEmpleadoResuelto,
        @Total AS TotalFilas, @Vigentes AS VigentesSctr, @Historicos AS HistoricosSctr, @Otros AS OtrosCargos,
        CAST(CASE WHEN @Total = 0 THEN 1 ELSE 0 END AS bit) AS PuedeRegistrarContrata,
        CASE
            WHEN @Total = 0 THEN N'El documento no existe en EmpleadoCj: se puede registrar como personal de contrata.'
            WHEN @Vigentes = 1 THEN N'Persona identificada; no se crea otro registro.'
            WHEN @Vigentes > 1 THEN N'Inconsistencia: más de un registro vigente con el mismo documento. Solicitar regularización a RRHH.'
            WHEN @Historicos > 0 THEN N'Solo hay registros inactivos (cargo 50/51/52). No se crea otro: solicitar reactivación o regularización a RRHH.'
            ELSE N'El documento existe con otro cargo fuera de SCTR. No se crea otro registro: solicitar regularización a RRHH.'
        END AS Mensaje;
END;
GO

CREATE OR ALTER PROCEDURE dbo.sp_Sctr_Empleado_Listar
    @TipoPersonal VARCHAR(10)   = NULL,   -- NULL = todos | PROPIO | EXTERNO | CONTRATA
    @SoloVigentes BIT           = 1,
    @Busqueda     NVARCHAR(100) = NULL    -- nombre o documento
AS
BEGIN
    SET NOCOUNT ON;

    SET @TipoPersonal = NULLIF(UPPER(LTRIM(RTRIM(ISNULL(@TipoPersonal, '')))), '');
    IF @TipoPersonal IS NOT NULL AND @TipoPersonal NOT IN ('PROPIO','EXTERNO','CONTRATA')
        THROW 53003, 'TipoPersonal inválido. Use PROPIO, EXTERNO o CONTRATA.', 1;

    DECLARE @Q NVARCHAR(100) = NULLIF(LTRIM(RTRIM(ISNULL(@Busqueda, N''))), N'');

    SELECT v.*
    FROM dbo.vw_Sctr_PersonalAsegurable v
    WHERE (@TipoPersonal IS NULL OR v.TipoPersonal = @TipoPersonal)
      AND (ISNULL(@SoloVigentes, 1) = 0 OR v.IdActivo = 1)
      AND (@Q IS NULL OR v.NombreEmpleado LIKE N'%' + @Q + N'%' OR UPPER(LTRIM(RTRIM(v.NroDocumento))) = UPPER(@Q))
    ORDER BY v.NombreEmpleado, v.IdEmpleado;
END;
GO

CREATE OR ALTER PROCEDURE dbo.sp_Sctr_Empleado_Obtener
    @IdEmpleado INT
AS
BEGIN
    SET NOCOUNT ON;
    IF NOT EXISTS (SELECT 1 FROM dbo.vw_Sctr_PersonalAsegurable WHERE IdEmpleado = @IdEmpleado)
        THROW 53002, 'El empleado no existe o no pertenece a los cargos SCTR (50, 51, 52).', 1;

    SELECT v.* FROM dbo.vw_Sctr_PersonalAsegurable v WHERE v.IdEmpleado = @IdEmpleado;
END;
GO

CREATE OR ALTER PROCEDURE dbo.sp_Sctr_Empleado_ConsultarDuplicados
    @NroDocumento NVARCHAR(22) = NULL      -- NULL = todo el maestro
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Doc NVARCHAR(22) = NULLIF(UPPER(LTRIM(RTRIM(ISNULL(@NroDocumento, N'')))), N'');

    ;WITH G AS
    (
        SELECT UPPER(LTRIM(RTRIM(e.NroDocumento))) AS Doc
        FROM dbo.EmpleadoCj e
        WHERE NULLIF(LTRIM(RTRIM(e.NroDocumento)), N'') IS NOT NULL
          AND (@Doc IS NULL OR UPPER(LTRIM(RTRIM(e.NroDocumento))) = @Doc)
        GROUP BY UPPER(LTRIM(RTRIM(e.NroDocumento)))
        HAVING COUNT(*) > 1 AND SUM(CASE WHEN e.IdCargo IN (50,51,52) THEN 1 ELSE 0 END) > 0
    )
    SELECT
        g.Doc AS NroDocumentoNormalizado,
        e.IdEmpleado, e.NombreEmpleado, e.IdCargo,
        CASE e.IdCargo WHEN 50 THEN 'PROPIO' WHEN 51 THEN 'EXTERNO' WHEN 52 THEN 'CONTRATA' ELSE 'OTRO' END AS TipoPersonal,
        e.IdActivo, e.IdEstado,
        SUM(CASE WHEN e.IdCargo IN (50,51,52) AND e.IdActivo = 1 THEN 1 ELSE 0 END) OVER (PARTITION BY g.Doc) AS VigentesSctr,
        COUNT(*) OVER (PARTITION BY g.Doc) AS FilasDelDocumento
    FROM G g
    JOIN dbo.EmpleadoCj e ON UPPER(LTRIM(RTRIM(e.NroDocumento))) = g.Doc
    ORDER BY g.Doc, e.IdActivo DESC, e.IdEmpleado;
END;
GO

CREATE OR ALTER PROCEDURE dbo.sp_Sctr_Empleado_ConsultarHistorial
    @IdEmpleado INT
AS
BEGIN
    SET NOCOUNT ON;

    /* 1) Solicitudes con la clasificación HISTÓRICA del momento */
    SELECT
        s.IdSctrSolicitud, s.Tipo, s.IdSctrSolicitudOrigen, s.PeriodoDesde, s.PeriodoHasta, s.Estado AS EstadoSolicitud,
        sd.IdSctrSolicitudDetalle, sd.EstadoDetalle, sd.IdCargoHist, sd.TipoPersonalHist,
        sd.IdEmpresaCjHist, sd.IdContratistaHist, s.Proyecto, s.Site, s.Actividad,
        CAST(CASE WHEN s.Estado IN ('BORRADOR','ENVIADA','EN_BROKER','OBSERVADA') THEN 1 ELSE 0 END AS bit) AS EsPendiente
    FROM dbo.SctrSolicitudDetalle sd
    JOIN dbo.SctrSolicitud s ON s.IdSctrSolicitud = sd.IdSctrSolicitud
    WHERE sd.IdEmpleado = @IdEmpleado
    ORDER BY s.PeriodoDesde DESC, s.IdSctrSolicitud DESC;

    /* 2) Pólizas / coberturas */
    SELECT
        pe.IdSctrPolizaEmpleado, p.IdSctrPoliza, p.TipoCobertura, p.Aseguradora, p.NroPoliza,
        pe.VigenciaDesde, pe.VigenciaHasta, pe.Estado, pe.IdCargoHist, pe.TipoPersonalHist, pe.IdContratistaHist
    FROM dbo.SctrPolizaEmpleado pe
    JOIN dbo.SctrPoliza p ON p.IdSctrPoliza = pe.IdSctrPoliza
    WHERE pe.IdEmpleado = @IdEmpleado
    ORDER BY pe.VigenciaDesde DESC, p.TipoCobertura;

    /* 3) Descuentos */
    SELECT d.IdSctrDescuento, d.Periodo, d.TipoMoneda, d.Monto, d.TipoPersonalHist, d.Estado
    FROM dbo.SctrDescuento d
    WHERE d.IdEmpleado = @IdEmpleado
    ORDER BY d.Periodo DESC;

    /* 4) Incidencias */
    SELECT i.IdSctrIncidencia, i.TipoIncidencia, i.Descripcion, i.Estado, i.FechaDetectada, i.FechaResolucion
    FROM dbo.SctrIncidencia i
    WHERE i.IdEmpleado = @IdEmpleado
    ORDER BY i.FechaDetectada DESC;
END;
GO

CREATE OR ALTER PROCEDURE dbo.sp_Sctr_Empleado_ConsultarCobertura
    @IdEmpleado INT,
    @FechaDesde DATE,
    @FechaHasta DATE
AS
BEGIN
    SET NOCOUNT ON;
    IF @FechaDesde IS NULL OR @FechaHasta IS NULL OR @FechaHasta < @FechaDesde
        THROW 53004, 'Periodo inválido.', 1;

    SELECT
        t.TipoCobertura,
        CAST(CASE WHEN c.IdSctrPolizaEmpleado IS NOT NULL THEN 1 ELSE 0 END AS bit) AS CubreTodoElPeriodo,
        CAST(CASE WHEN p.IdSctrPolizaEmpleado IS NOT NULL THEN 1 ELSE 0 END AS bit) AS CubreParcialmente,
        COALESCE(c.NroPoliza, p.NroPoliza) AS NroPoliza,
        COALESCE(c.Aseguradora, p.Aseguradora) AS Aseguradora,
        COALESCE(c.VigenciaDesde, p.VigenciaDesde) AS VigenciaDesde,
        COALESCE(c.VigenciaHasta, p.VigenciaHasta) AS VigenciaHasta
    FROM (VALUES ('SALUD'), ('PENSION')) AS t (TipoCobertura)
    OUTER APPLY (SELECT TOP (1) pe.IdSctrPolizaEmpleado, po.NroPoliza, po.Aseguradora, pe.VigenciaDesde, pe.VigenciaHasta
                 FROM dbo.SctrPolizaEmpleado pe
                 JOIN dbo.SctrPoliza po ON po.IdSctrPoliza = pe.IdSctrPoliza
                 WHERE pe.IdEmpleado = @IdEmpleado AND po.TipoCobertura = t.TipoCobertura AND pe.Estado <> 'ANULADA'
                   AND pe.VigenciaDesde <= @FechaDesde AND pe.VigenciaHasta >= @FechaHasta
                 ORDER BY pe.VigenciaHasta DESC) c
    OUTER APPLY (SELECT TOP (1) pe.IdSctrPolizaEmpleado, po.NroPoliza, po.Aseguradora, pe.VigenciaDesde, pe.VigenciaHasta
                 FROM dbo.SctrPolizaEmpleado pe
                 JOIN dbo.SctrPoliza po ON po.IdSctrPoliza = pe.IdSctrPoliza
                 WHERE pe.IdEmpleado = @IdEmpleado AND po.TipoCobertura = t.TipoCobertura AND pe.Estado <> 'ANULADA'
                   AND pe.VigenciaDesde <= @FechaHasta AND pe.VigenciaHasta >= @FechaDesde
                 ORDER BY pe.VigenciaHasta DESC) p;
END;
GO

CREATE OR ALTER PROCEDURE dbo.sp_Sctr_Empleado_ConsultarDocumentos
    @IdEmpleado INT
AS
BEGIN
    SET NOCOUNT ON;

    /* 1) Documentos de identidad (vigentes e históricos) */
    SELECT ed.IdSctrEmpleadoDocumento, ed.TipoDocumento, ed.VigenteDesde, ed.VigenteHasta, ed.Estado,
           d.IdSctrDocumento, d.NombreArchivo, d.RutaSharePoint, d.SharePointItemId, d.ContentType, d.TamanoBytes
    FROM dbo.SctrEmpleadoDocumento ed
    JOIN dbo.SctrDocumento d ON d.IdSctrDocumento = ed.IdSctrDocumento
    WHERE ed.IdEmpleado = @IdEmpleado
    ORDER BY ed.TipoDocumento, ed.VigenteDesde DESC;

    /* 2) Documentos de póliza: archivo de la póliza y constancias/liquidaciones/endosos del empleado */
    SELECT pe.IdSctrPolizaEmpleado, p.TipoCobertura, p.NroPoliza, pe.VigenciaDesde, pe.VigenciaHasta,
           'POLIZA' AS Origen, d.IdSctrDocumento, d.TipoDocumento, d.NombreArchivo, d.RutaSharePoint
    FROM dbo.SctrPolizaEmpleado pe
    JOIN dbo.SctrPoliza p ON p.IdSctrPoliza = pe.IdSctrPoliza
    JOIN dbo.SctrDocumento d ON d.IdSctrDocumento = p.IdSctrDocumento
    WHERE pe.IdEmpleado = @IdEmpleado
    UNION ALL
    SELECT pe.IdSctrPolizaEmpleado, p.TipoCobertura, p.NroPoliza, pe.VigenciaDesde, pe.VigenciaHasta,
           'EMPLEADO', d.IdSctrDocumento, pd.TipoDocumento, d.NombreArchivo, d.RutaSharePoint
    FROM dbo.SctrPolizaEmpleado pe
    JOIN dbo.SctrPoliza p ON p.IdSctrPoliza = pe.IdSctrPoliza
    JOIN dbo.SctrPolizaEmpleadoDocumento pd ON pd.IdSctrPolizaEmpleado = pe.IdSctrPolizaEmpleado
    JOIN dbo.SctrDocumento d ON d.IdSctrDocumento = pd.IdSctrDocumento
    WHERE pe.IdEmpleado = @IdEmpleado
    ORDER BY VigenciaDesde DESC, TipoCobertura;
END;
GO

CREATE OR ALTER PROCEDURE dbo.sp_Sctr_Empleado_ConsultarAsignaciones
    @IdEmpleado INT
AS
BEGIN
    SET NOCOUNT ON;

    /* 1) Todas las filas de EmpleadoCjDetalle (preserva la cardinalidad real) */
    SELECT d.IdEmpresaCj, emp.ValorIni AS Empresa, d.IdClienteCj, cli.ValorIni AS Cliente,
           d.IdAreaCj, area.ValorIni AS Area, d.IdUbicacionCj, ubi.ValorIni AS Ubicacion,
           d.IdResponsableCj, resp.NombreEmpleado AS Responsable
    FROM dbo.EmpleadoCjDetalle d
    OUTER APPLY (SELECT TOP (1) k.ValorIni FROM dbo.Constante k WHERE k.Campo = 'EMPRESA_CJ'   AND k.Correlativo = d.IdEmpresaCj ORDER BY k.Correlativo) emp
    OUTER APPLY (SELECT TOP (1) k.ValorIni FROM dbo.Constante k WHERE k.Campo = 'CLIENTE_CJ'   AND k.Correlativo = d.IdClienteCj ORDER BY k.Correlativo) cli
    OUTER APPLY (SELECT TOP (1) k.ValorIni FROM dbo.Constante k WHERE k.Campo = 'AREA_CJ'      AND k.Correlativo = d.IdAreaCj    ORDER BY k.Correlativo) area
    OUTER APPLY (SELECT TOP (1) k.ValorIni FROM dbo.Constante k WHERE k.Campo = 'UBICACION_CJ' AND k.Correlativo = d.IdUbicacionCj ORDER BY k.Correlativo) ubi
    LEFT JOIN dbo.EmpleadoCj resp ON resp.IdEmpleado = d.IdResponsableCj
    WHERE d.IdEmpleadoCj = @IdEmpleado;

    /* 2) Historial de contratistas (cargo 52) */
    SELECT c.IdSctrEmpleadoContrata, c.IdContratista, k.ValorIni AS Contratista, k.ValorFin AS Ruc,
           c.FechaInicio, c.FechaFin, c.Estado,
           CAST(CASE WHEN c.Estado = 1 AND c.FechaFin IS NULL THEN 1 ELSE 0 END AS bit) AS EsVigente
    FROM dbo.SctrEmpleadoContrata c
    OUTER APPLY (SELECT TOP (1) x.ValorIni, x.ValorFin FROM dbo.Constante x WHERE x.Campo = 'CONTRATISTA_SCTR' AND x.Correlativo = c.IdContratista ORDER BY x.Correlativo) k
    WHERE c.IdEmpleado = @IdEmpleado
    ORDER BY c.FechaInicio DESC, c.IdSctrEmpleadoContrata DESC;

    /* 3) Proyecto / site / actividad por solicitud */
    SELECT s.IdSctrSolicitud, s.PeriodoDesde, s.PeriodoHasta, s.Proyecto, s.Site, s.Actividad, s.Estado
    FROM dbo.SctrSolicitudDetalle sd
    JOIN dbo.SctrSolicitud s ON s.IdSctrSolicitud = sd.IdSctrSolicitud
    WHERE sd.IdEmpleado = @IdEmpleado
    ORDER BY s.PeriodoDesde DESC;
END;
GO
