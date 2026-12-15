/*
  RRHH - Reporte de antigüedad, hitos y saldo de vacaciones.

  Crea (CREATE OR ALTER, idempotente, no toca datos):
    dbo.sp_RRHH_Antiguedad_Consultar   -> una fila por empleado
    dbo.sp_RRHH_Antiguedad_Historial   -> detalle de un empleado (contratos + registros previos)

  Reglas:
    * Antigüedad = desde el inicio del último contrato firmado DENTRO DE LA MISMA EMPRESA hasta
      @FechaCorte (hoy por defecto; si el empleado tiene FechaBaja, hasta la baja).
      Inicio = EmpleadoCj.FechaIniLaboral (las renovaciones en la misma empresa no cortan la cuenta).
      Si la empresa (Detalle.Empresa) del empleado CAMBIÓ, se considera otro contrato: se ignora la
      fecha anterior y el inicio pasa a ser la primera fecha de inicio del historial laboral
      posterior al cambio (o la fecha del cambio si no hay). Los cambios de empresa se leen de
      dbo.AuditoriaCambios (Entidad='EmpleadoCj', Campo='Empresa'); solo existen los hechos desde
      que se audita en la web.
    * Hitos VARIABLES: @Hitos = lista de años separada por coma, p. ej. '1,3,5,10' o '3,5,7'.
    * Aviso "venía de otra empresa": otros registros de EmpleadoCj con el mismo NroDocumento y
      FechaIniLaboral anterior. Se informa si la empresa (EMPRESA_CJ) es distinta o la misma.
      La antigüedad NO los suma; se muestra PrimerIngresoHistorico aparte.
    * El listado solo incluye EmpleadoCj con IdCargo = 50 y excluye IdEmpleado 1242 y 1160.
    * Solo se considera dbo.EmpleadoCj con IdActivo = 1 (en el listado, en registros previos y en el
      historial). No se usa la tabla dbo.Empleado.
    * Vacaciones: mismo SaldoVacaciones que sp_EmpleadoOtros_ListarVacaciones (días ganados desde
      EmpleadoCj.FechaVacaciones según EMPRESA_CJ.ValorFin + DiasVacMype, menos días tomados).

  Requiere SQL Server 2016+ (STRING_SPLIT).
  Ejemplos:
    EXEC dbo.sp_RRHH_Antiguedad_Consultar;
    EXEC dbo.sp_RRHH_Antiguedad_Consultar @Hitos = '3,5', @DiasAnticipacion = 120;
    EXEC dbo.sp_RRHH_Antiguedad_Historial @IdEmpleado = 123;
*/

CREATE OR ALTER PROCEDURE dbo.sp_RRHH_Antiguedad_Consultar
    @Hitos            NVARCHAR(200) = N'1,3,5',
    @DiasAnticipacion INT           = 90,
    @IdEmpleado       INT           = NULL,
    @FechaCorte       DATE          = NULL
AS
BEGIN
    SET NOCOUNT ON;

    DECLARE @Corte DATE = ISNULL(@FechaCorte, CAST(GETDATE() AS DATE));
    SET @DiasAnticipacion = ISNULL(@DiasAnticipacion, 90);

    /* Hitos variables */
    CREATE TABLE #Hitos (Anios INT NOT NULL PRIMARY KEY);
    INSERT INTO #Hitos (Anios)
    SELECT DISTINCT TRY_CAST(LTRIM(RTRIM(value)) AS INT)
    FROM STRING_SPLIT(ISNULL(@Hitos, N''), N',')
    WHERE TRY_CAST(LTRIM(RTRIM(value)) AS INT) > 0;

    /* Historial de contratos (renovaciones) */
    CREATE TABLE #Hist (IdEmpleado INT, FechaIni DATE, FechaFin DATE);
    IF OBJECT_ID('dbo.EmpleadoCjHistorialLaboral', 'U') IS NOT NULL
    BEGIN
        INSERT INTO #Hist (IdEmpleado, FechaIni, FechaFin)
        SELECT h.IdEmpleado, h.FechaIniLaboral, h.FechaFinLaboral
        FROM dbo.EmpleadoCjHistorialLaboral h
        WHERE ISNULL(h.IdActivo, 1) = 1;
    END;

    /* Último cambio de empresa del mismo EmpleadoCj (auditoría) */
    CREATE TABLE #Cambio (IdEmpleado INT PRIMARY KEY, FechaCambio DATE, EmpresaAnterior NVARCHAR(200));
    IF OBJECT_ID('dbo.AuditoriaCambios', 'U') IS NOT NULL
    BEGIN
        ;WITH C AS
        (
            SELECT TRY_CAST(a.IdRegistro AS INT) AS IdEmpleado,
                   CAST(a.FechaAccion AS DATE)   AS FechaCambio,
                   a.ValorAnterior,
                   ROW_NUMBER() OVER (PARTITION BY a.IdRegistro ORDER BY a.FechaAccion DESC, a.IdAuditoria DESC) AS rn
            FROM dbo.AuditoriaCambios a
            WHERE a.Entidad = 'EmpleadoCj'
              AND a.Campo = 'Empresa'
              AND UPPER(ISNULL(a.Accion, '')) NOT IN ('INSERT', 'CREAR')
              AND ISNULL(a.ValorAnterior, '') <> ''
              AND ISNULL(a.ValorAnterior, '') <> ISNULL(a.ValorNuevo, '')
              AND TRY_CAST(a.IdRegistro AS INT) IS NOT NULL
        )
        INSERT INTO #Cambio (IdEmpleado, FechaCambio, EmpresaAnterior)
        SELECT IdEmpleado, FechaCambio, ValorAnterior FROM C WHERE rn = 1;
    END;

    /* Saldo de vacaciones: MISMA fórmula que sp_EmpleadoOtros_ListarVacaciones (SaldoVacaciones):
       ROUND(días desde EmpleadoCj.FechaVacaciones / 365 * Constante(EMPRESA_CJ).ValorFin, 2) + DiasVacMype
       menos los días tomados (EmpleadoOtros.IdEstado = 4, una fila por día). */
    CREATE TABLE #Vac (IdEmpleado INT PRIMARY KEY, Saldo DECIMAL(10,2), Periodos INT);
    INSERT INTO #Vac (IdEmpleado, Saldo, Periodos)
    SELECT emp.IdEmpleado,
           CAST(x.DiasCalculados - ISNULL(vt.Tomadas, 0) AS DECIMAL(10,2)),
           NULL
    FROM dbo.EmpleadoCj emp
    LEFT JOIN dbo.EmpleadoCjDetalle det ON det.IdEmpleadoCj = emp.IdEmpleado
    LEFT JOIN dbo.Constante cons ON cons.Campo = 'EMPRESA_CJ' AND cons.Correlativo = det.IdEmpresaCj
    LEFT JOIN (SELECT eo.IdEmpleadoCj, COUNT(*) AS Tomadas
               FROM dbo.EmpleadoOtros eo
               INNER JOIN dbo.EmpleadoCj ei ON ei.IdEmpleado = eo.IdEmpleadoCj
               WHERE eo.IdEstado = 4
                 -- Solo días tomados desde el inicio laboral vigente (igual que sp_EmpleadoOtros_ListarVacaciones)
                 AND (ei.FechaIniLaboral IS NULL
                      OR ei.FechaIniLaboral <= '19000101'
                      OR CAST(eo.Fecha AS DATE) >= CAST(ei.FechaIniLaboral AS DATE))
               GROUP BY eo.IdEmpleadoCj) vt ON vt.IdEmpleadoCj = emp.IdEmpleado
    CROSS APPLY (SELECT CASE
                          WHEN emp.FechaVacaciones IS NULL THEN 0
                          WHEN CAST(emp.FechaVacaciones AS DATE) > CAST(GETDATE() AS DATE) THEN 0
                          ELSE DATEDIFF(DAY, CAST(emp.FechaVacaciones AS DATE), CAST(GETDATE() AS DATE)) + 1
                        END AS Dias) t
    CROSS APPLY (SELECT CASE
                          WHEN emp.FechaVacaciones IS NULL THEN 0
                          WHEN TRY_CONVERT(DECIMAL(10,2), cons.ValorFin) IS NULL THEN 0
                          ELSE ROUND((t.Dias / 365.0) * TRY_CONVERT(DECIMAL(10,2), cons.ValorFin), 2) + ISNULL(emp.DiasVacMype, 0)
                        END AS DiasCalculados) x
    WHERE emp.IdCargo = 50
      AND emp.IdActivo = 1
      AND (@IdEmpleado IS NULL OR emp.IdEmpleado = @IdEmpleado);

    ;WITH Base AS
    (
        SELECT
            e.IdEmpleado,
            ISNULL(e.NombreEmpleado, '') AS NombreEmpleado,
            ISNULL(e.NroDocumento, '')   AS NroDocumento,
            e.IdActivo,
            CAST(CASE
                   WHEN cb.FechaCambio IS NOT NULL AND cb.FechaCambio > e.FechaIniLaboral
                   THEN ISNULL((SELECT MIN(h.FechaIni) FROM #Hist h
                                 WHERE h.IdEmpleado = e.IdEmpleado AND h.FechaIni >= cb.FechaCambio),
                               cb.FechaCambio)
                   ELSE e.FechaIniLaboral
                 END AS DATE)                AS Ini,
            CAST(e.FechaIniLaboral AS DATE)  AS IniRegistro,
            cb.FechaCambio                   AS FechaCambioEmpresa,
            cb.EmpresaAnterior               AS EmpresaCambio,
            e.FechaFinLaboral            AS FinContrato,
            e.FechaBaja,
            CASE WHEN e.FechaBaja IS NOT NULL AND e.FechaBaja < @Corte
                 THEN CAST(e.FechaBaja AS DATE) ELSE @Corte END AS Hasta
        FROM dbo.EmpleadoCj e
        LEFT JOIN #Cambio cb ON cb.IdEmpleado = e.IdEmpleado
        WHERE e.FechaIniLaboral > '19000101'   -- 1900-01-01 es fecha centinela (sin dato)
          AND (@IdEmpleado IS NULL OR e.IdEmpleado = @IdEmpleado)
          AND e.IdActivo = 1
          AND e.IdCargo = 50
          AND e.IdEmpleado NOT IN (1242, 1160)   -- excluidos del reporte
    ),
    A1 AS
    (
        SELECT b.*,
               DATEDIFF(YEAR, b.Ini, b.Hasta)
                 - CASE WHEN DATEADD(YEAR, DATEDIFF(YEAR, b.Ini, b.Hasta), b.Ini) > b.Hasta THEN 1 ELSE 0 END AS Anios
        FROM Base b
    ),
    A2 AS
    (
        SELECT a.*,
               DATEADD(YEAR, a.Anios, a.Ini) AS PostAnios,
               DATEDIFF(MONTH, DATEADD(YEAR, a.Anios, a.Ini), a.Hasta)
                 - CASE WHEN DATEADD(MONTH, DATEDIFF(MONTH, DATEADD(YEAR, a.Anios, a.Ini), a.Hasta), DATEADD(YEAR, a.Anios, a.Ini)) > a.Hasta
                        THEN 1 ELSE 0 END AS Meses
        FROM A1 a
    ),
    A3 AS
    (
        SELECT a.*,
               DATEDIFF(DAY, DATEADD(MONTH, a.Meses, a.PostAnios), a.Hasta) AS Dias
        FROM A2 a
    ),
    Hit AS
    (
        SELECT a.*,
               (SELECT MAX(h.Anios) FROM #Hitos h WHERE h.Anios <= a.Anios) AS HitoCumplido,
               (SELECT MIN(h.Anios) FROM #Hitos h WHERE h.Anios >  a.Anios) AS HitoProximo
        FROM A3 a
    )
    SELECT
        x.IdEmpleado,
        x.NombreEmpleado,
        x.NroDocumento,
        ISNULL(emp.ValorIni, '')  AS Empresa,
        ISNULL(cli.ValorIni, '')  AS Cliente,
        ISNULL(ar.ValorIni, '')   AS Area,
        ISNULL(ubi.ValorIni, '')  AS Ubicacion,
        CAST(ISNULL(x.IdActivo, 1) AS BIT) AS IdActivo,
        CONVERT(VARCHAR(10), x.Ini, 23)         AS FechaIniLaboral,
        CONVERT(VARCHAR(10), x.IniRegistro, 23) AS FechaIniRegistro,
        CAST(CASE WHEN x.Ini <> x.IniRegistro THEN 1 ELSE 0 END AS BIT) AS CambioEmpresa,
        CONVERT(VARCHAR(10), x.FechaCambioEmpresa, 23) AS FechaCambioEmpresa,
        x.EmpresaCambio AS EmpresaPorCambio,
        CONVERT(VARCHAR(10), x.FinContrato, 23) AS FechaFinContrato,
        CONVERT(VARCHAR(10), x.FechaBaja, 23)   AS FechaBaja,
        /* último contrato firmado (renovación más reciente; si no hay, el del registro) */
        CONVERT(VARCHAR(10), ISNULL(lc.FechaIni, x.Ini), 23)        AS UltContratoIni,
        CONVERT(VARCHAR(10), ISNULL(lc.FechaFin, x.FinContrato), 23) AS UltContratoFin,
        ISNULL(lc.NroContratos, 0) + CASE WHEN lc.NroContratos IS NULL THEN 1 ELSE 0 END AS NroContratos,
        x.Anios, x.Meses, x.Dias,
        CONCAT(x.Anios, N' a ', x.Meses, N' m ', x.Dias, N' d') AS AntiguedadTexto,
        DATEDIFF(DAY, x.Ini, x.Hasta) AS AntiguedadDias,
        x.HitoCumplido,
        CONVERT(VARCHAR(10), DATEADD(YEAR, x.HitoCumplido, x.Ini), 23) AS FechaHitoCumplido,
        x.HitoProximo,
        CONVERT(VARCHAR(10), DATEADD(YEAR, x.HitoProximo, x.Ini), 23)  AS FechaHitoProximo,
        DATEDIFF(DAY, @Corte, DATEADD(YEAR, x.HitoProximo, x.Ini))     AS DiasParaHito,
        CASE
            WHEN x.HitoProximo IS NOT NULL
             AND DATEDIFF(DAY, @Corte, DATEADD(YEAR, x.HitoProximo, x.Ini)) <= @DiasAnticipacion THEN 'POR CUMPLIR'
            WHEN x.HitoCumplido IS NOT NULL THEN 'CUMPLIDO'
            ELSE 'EN CURSO'
        END AS EstadoHito,
        /* vacaciones */
        v.Saldo    AS SaldoVacaciones,
        v.Periodos AS PeriodosConSaldo,
        /* aviso: venía trabajando antes (otro registro con el mismo documento) */
        CAST(CASE WHEN pr.Cant > 0 THEN 1 ELSE 0 END AS BIT) AS TieneAntecedentes,
        ISNULL(pr.Cant, 0) AS RegistrosPrevios,
        CONVERT(VARCHAR(10), pr.PrimerIngreso, 23) AS PrimerIngresoHistorico,
        pr.EmpresaPrevia AS EmpresaAnterior,
        CASE
            WHEN x.Ini <> x.IniRegistro THEN
                CONCAT(N'Cambió de empresa (antes: ', x.EmpresaCambio, N') el ', CONVERT(VARCHAR(10), x.FechaCambioEmpresa, 103),
                       N'; la antigüedad cuenta desde el nuevo contrato (', CONVERT(VARCHAR(10), x.Ini, 103), N'). Inicio original: ',
                       CONVERT(VARCHAR(10), x.IniRegistro, 103))
            WHEN ISNULL(pr.Cant, 0) = 0 THEN ''
            WHEN ISNULL(pr.EmpresaPrevia, '') <> '' AND pr.EmpresaPrevia <> ISNULL(emp.ValorIni, '')
                THEN CONCAT(N'Venía trabajando en OTRA EMPRESA (', pr.EmpresaPrevia, N') desde ', CONVERT(VARCHAR(10), pr.PrimerIngreso, 103))
            ELSE CONCAT(N'Tiene registro previo (misma empresa) desde ', CONVERT(VARCHAR(10), pr.PrimerIngreso, 103))
        END AS AvisoAntecedente
    FROM Hit x
    LEFT JOIN dbo.EmpleadoCjDetalle det ON det.IdEmpleadoCj = x.IdEmpleado
    LEFT JOIN dbo.Constante emp ON emp.Campo = 'EMPRESA_CJ'  AND emp.Correlativo = det.IdEmpresaCj
    LEFT JOIN dbo.Constante cli ON cli.Campo = 'CLIENTE_CJ'  AND cli.Correlativo = det.IdClienteCj
    LEFT JOIN dbo.Constante ar  ON ar.Campo  = 'AREA_CJ'     AND ar.Correlativo  = det.IdAreaCj
    LEFT JOIN dbo.Constante ubi ON ubi.Campo = 'UBICACION_CJ' AND ubi.Correlativo = det.IdUbicacionCj
    LEFT JOIN #Vac v ON v.IdEmpleado = x.IdEmpleado
    OUTER APPLY
    (
        SELECT TOP (1) h.FechaIni, h.FechaFin,
               (SELECT COUNT(*) FROM #Hist h2 WHERE h2.IdEmpleado = x.IdEmpleado) AS NroContratos
        FROM #Hist h
        WHERE h.IdEmpleado = x.IdEmpleado
        ORDER BY h.FechaFin DESC, h.FechaIni DESC
    ) lc
    OUTER APPLY
    (
        SELECT COUNT(*) AS Cant,
               MIN(p.FechaIniLaboral) AS PrimerIngreso,
               (SELECT TOP (1) c2.ValorIni
                  FROM dbo.EmpleadoCj p2
                  JOIN dbo.EmpleadoCjDetalle d2 ON d2.IdEmpleadoCj = p2.IdEmpleado
                  JOIN dbo.Constante c2 ON c2.Campo = 'EMPRESA_CJ' AND c2.Correlativo = d2.IdEmpresaCj
                 WHERE p2.NroDocumento = x.NroDocumento
                   AND p2.IdActivo = 1
                   AND p2.FechaIniLaboral > '19000101'
                   AND p2.IdEmpleado <> x.IdEmpleado
                   AND p2.FechaIniLaboral < x.Ini
                 ORDER BY p2.FechaIniLaboral DESC) AS EmpresaPrevia
        FROM dbo.EmpleadoCj p
        WHERE x.NroDocumento <> ''
          AND p.NroDocumento = x.NroDocumento
          AND p.IdActivo = 1
          AND p.FechaIniLaboral > '19000101'
          AND p.IdEmpleado <> x.IdEmpleado
          AND p.FechaIniLaboral < x.Ini
    ) pr
    ORDER BY
        CASE WHEN x.HitoProximo IS NOT NULL
              AND DATEDIFF(DAY, @Corte, DATEADD(YEAR, x.HitoProximo, x.Ini)) <= @DiasAnticipacion THEN 0 ELSE 1 END,
        x.Anios DESC, x.NombreEmpleado;
END;
GO

CREATE OR ALTER PROCEDURE dbo.sp_RRHH_Antiguedad_Historial
    @IdEmpleado INT
AS
BEGIN
    SET NOCOUNT ON;

    IF ISNULL(@IdEmpleado, 0) <= 0
    BEGIN
        RAISERROR('Debe indicar el empleado.', 16, 1);
        RETURN;
    END;

    /* 1) Contratos / renovaciones del empleado */
    IF OBJECT_ID('dbo.EmpleadoCjHistorialLaboral', 'U') IS NOT NULL
    BEGIN
        SELECT
            h.IdHistorialLaboral,
            CONVERT(VARCHAR(10), h.FechaIniLaboral, 23) AS FechaIniLaboral,
            CONVERT(VARCHAR(10), h.FechaFinLaboral, 23) AS FechaFinLaboral,
            ISNULL(h.TipoMovimiento, '')   AS TipoMovimiento,
            ISNULL(h.MotivoMovimiento, '') AS MotivoMovimiento,
            ISNULL(h.Observacion, '')      AS Observacion,
            ISNULL(h.UsuarioCre, '')       AS UsuarioCre,
            CONVERT(VARCHAR(19), h.FechaCreacion, 120) AS FechaCreacion
        FROM dbo.EmpleadoCjHistorialLaboral h
        WHERE h.IdEmpleado = @IdEmpleado
          AND ISNULL(h.IdActivo, 1) = 1
        ORDER BY h.FechaIniLaboral DESC, h.IdHistorialLaboral DESC;
    END
    ELSE
    BEGIN
        SELECT CAST(NULL AS INT) AS IdHistorialLaboral, CAST('' AS VARCHAR(10)) AS FechaIniLaboral,
               CAST('' AS VARCHAR(10)) AS FechaFinLaboral, CAST('' AS NVARCHAR(50)) AS TipoMovimiento,
               CAST('' AS NVARCHAR(100)) AS MotivoMovimiento, CAST('' AS NVARCHAR(500)) AS Observacion,
               CAST('' AS NVARCHAR(50)) AS UsuarioCre, CAST('' AS VARCHAR(19)) AS FechaCreacion
        WHERE 1 = 0;
    END;

    /* 2) Todos los registros de EmpleadoCj con el mismo documento (incluye el propio) */
    SELECT
        p.IdEmpleado,
        ISNULL(p.NombreEmpleado, '') AS NombreEmpleado,
        ISNULL(emp.ValorIni, '')     AS Empresa,
        CONVERT(VARCHAR(10), p.FechaIniLaboral, 23) AS FechaIniLaboral,
        CONVERT(VARCHAR(10), p.FechaFinLaboral, 23) AS FechaFinLaboral,
        CONVERT(VARCHAR(10), p.FechaBaja, 23)       AS FechaBaja,
        CAST(ISNULL(p.IdActivo, 1) AS BIT)          AS IdActivo,
        CAST(CASE WHEN p.IdEmpleado = @IdEmpleado THEN 1 ELSE 0 END AS BIT) AS EsRegistroActual
    FROM dbo.EmpleadoCj me
    JOIN dbo.EmpleadoCj p
      ON ISNULL(me.NroDocumento, '') <> ''
     AND p.NroDocumento = me.NroDocumento
     AND p.IdActivo = 1
    LEFT JOIN dbo.EmpleadoCjDetalle det ON det.IdEmpleadoCj = p.IdEmpleado
    LEFT JOIN dbo.Constante emp ON emp.Campo = 'EMPRESA_CJ' AND emp.Correlativo = det.IdEmpresaCj
    WHERE me.IdEmpleado = @IdEmpleado
    ORDER BY p.FechaIniLaboral DESC, p.IdEmpleado DESC;
END;
GO
