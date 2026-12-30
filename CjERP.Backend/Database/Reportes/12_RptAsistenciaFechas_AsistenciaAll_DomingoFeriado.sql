/*
  RptAsistenciaFechas · empleados de Constante ASISTENCIA_ALL
  ----------------------------------------------------------------------------
  Antes: todo empleado de ASISTENCIA_ALL salia PRESENTE cualquier dia (salvo
  IdEstado 2 = FALTA y 9 = COMPENSACION), incluso domingos y feriados.
  Ahora: PRESENTE todos los dias, EXCEPTO
    - FERIADO (Constante ESTADO_ASISTENCIA ValorIni = 'FERIADO'): sale FERIADO.
    - DOMINGO (Constante ESTADO_ASISTENCIA ValorIni = 'DOMINGO', IdEstado 13) sin
      marcacion de ingreso ni salida: sale DOMINGO. Si ese domingo tiene marcacion
      se mantiene PRESENTE.
  Solo cambia la etiqueta EstadoMarcacionTexto; horas, DiferenciaHoras y
  EstadoValidacionHoras (PermisoTotal) no se tocan.

  Base: definicion vigente en JC_Db al 30/12/2026 (bloque activo; se omiten las
  versiones antiguas comentadas). PV: comparar con el SP vigente (Script as ALTER)
  antes de ejecutar. Consumidores: rptasistencia, PDF/WhatsApp (ReporteRepository).
*/
USE [JC_Db]
GO
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO

CREATE OR ALTER PROCEDURE [dbo].[RptAsistenciaFechas]
(
    @FechaInicio VARCHAR(10) = NULL,
    @FechaFin    VARCHAR(10) = NULL
)
AS
BEGIN
    SET NOCOUNT ON;

    DECLARE @FechaInicioDate DATE;
    DECLARE @FechaFinDate DATE;

    IF @FechaInicio IS NULL OR LTRIM(RTRIM(@FechaInicio)) = ''
        SET @FechaInicioDate = DATEFROMPARTS(YEAR(GETDATE()), MONTH(GETDATE()), 1);
    ELSE
        SET @FechaInicioDate = TRY_CONVERT(DATE, @FechaInicio, 103);

    IF @FechaFin IS NULL OR LTRIM(RTRIM(@FechaFin)) = ''
        SET @FechaFinDate = CONVERT(DATE, GETDATE());
    ELSE
        SET @FechaFinDate = TRY_CONVERT(DATE, @FechaFin, 103);

    IF @FechaInicioDate IS NULL
    BEGIN
        RAISERROR('FechaInicio inválida. Use DD/MM/YYYY.',16,1);
        RETURN;
    END;

    IF @FechaFinDate IS NULL
    BEGIN
        RAISERROR('FechaFin inválida. Use DD/MM/YYYY.',16,1);
        RETURN;
    END;

    IF @FechaInicioDate > @FechaFinDate
    BEGIN
        RAISERROR('FechaInicio no puede ser mayor a FechaFin.',16,1);
        RETURN;
    END;

    DECLARE @HorasPorDia DECIMAL(10,2) = 9.60;
    DECLARE @TotalHorasLaborales DECIMAL(12,2);

    ;WITH Calendario AS
    (
        SELECT @FechaInicioDate AS Fecha
        UNION ALL
        SELECT DATEADD(DAY,1,Fecha)
        FROM Calendario
        WHERE Fecha < @FechaFinDate
    ),
    DiasRango AS
    (
        SELECT
            Fecha,
            CASE
                WHEN (((DATEPART(WEEKDAY, Fecha) + @@DATEFIRST - 2) % 7) + 1) BETWEEN 1 AND 5
                    THEN 1
                ELSE 0
            END AS EsDiaHabil
        FROM Calendario
    ),
    Feriados AS
    (
        SELECT DISTINCT
            TRY_CONVERT(DATE, ValorIni, 103) AS FechaFeriado
        FROM Constante
        WHERE Campo = 'FERIADOS'
          AND TRY_CONVERT(DATE, ValorIni, 103) BETWEEN @FechaInicioDate AND @FechaFinDate
    ),
    FeriadosValidos AS
    (
        SELECT f.FechaFeriado
        FROM Feriados f
        INNER JOIN DiasRango d
            ON d.Fecha = f.FechaFeriado
        WHERE d.EsDiaHabil = 1
    )
    SELECT
        @TotalHorasLaborales =
        CAST
        (
            (
                SUM(d.EsDiaHabil)
                -
                (
                    SELECT COUNT(*)
                    FROM FeriadosValidos
                )
            ) * @HorasPorDia
            AS DECIMAL(12,2)
        )
    FROM DiasRango d
    OPTION (MAXRECURSION 1000);

    ;WITH ReporteBase AS
    (
        SELECT
            CONVERT(date, a.fechaasistencia) AS Fecha,
            a.hora,
            a.hora AS HoraEntrada,
            b.nombreempleado,
            a.IdEmpleado,
            a.IdEstado,
            c.Correlativo AS CorrelativoEstado,

            CASE
                WHEN c.valorini = 'OTROS' THEN 'INACTIVO'
                WHEN c.valorini = 'NO LLENADO' THEN 'NO LLENADO'
                ELSE c.ValorIni
            END AS Estado,

            a.Comentario,
            a.Observacion AS Observacion,
            d.valorini AS empresa,
            f.valorini AS Cliente,
            g.valorini AS Area,
            h.valorini AS Ubicacion,

            CASE
                WHEN b.idactivo = 0 THEN 'BAJA'
                ELSE 'ACTIVO'
            END AS EstadoAct,

            CONCAT
            (
                'Cliente:', h.ValorIni,
                ' ,Empleado:', b.nombreempleado,
                ' ,Estado: ', c.valorini
            ) AS Concate,

            i.ValorIni AS Sexo,
            CONVERT(time, a.fechaasistencia) AS HoraMarcacion,
            b.FechaIniLaboral,
            b.fechaeliminar AS FechaFinlaboral,
            a.HoraSalida AS Salida,

            CASE
                WHEN a.IdEstado in(2)
                    THEN 'FALTA'
                WHEN a.IdEstado in(9)
                    THEN 'COMPENSACION'
                -- ASISTENCIA_ALL: PRESENTE todos los dias, menos FERIADO y DOMINGO (sin marcacion)
                WHEN j.ValorIni IS NOT NULL
                 AND c.ValorIni = 'FERIADO'
                    THEN 'FERIADO'
                WHEN j.ValorIni IS NOT NULL
                 AND c.ValorIni = 'DOMINGO'
                 AND (a.hora IS NULL OR TRY_CONVERT(datetime, a.hora) = '1900-01-01')
                 AND (a.HoraSalida IS NULL OR TRY_CONVERT(datetime, a.HoraSalida) = '1900-01-01')
                    THEN 'DOMINGO'
                WHEN j.ValorIni IS NOT NULL
                    THEN 'PRESENTE'
                WHEN a.idestado = 22
                    THEN 'RECHAZADO'
                WHEN c.ValorIni = 'LICENCIA PATERNIDAD' THEN 'LICENCIA PATERNIDAD'
                WHEN c.ValorIni = 'LICENCIA MATERNIDAD' THEN 'LICENCIA MATERNIDAD'
                WHEN c.ValorIni = 'DESCANSO MEDICO' THEN 'DESCANSO MEDICO'
                WHEN c.ValorIni = 'REMOTO' THEN 'REMOTO'
                WHEN c.ValorIni = 'FERIADO' THEN 'FERIADO'
                WHEN c.ValorIni = 'VACACIONES' THEN 'VACACIONES'
                WHEN c.ValorIni = 'COMPENSACION' THEN 'COMPENSACION'
                WHEN c.ValorIni = 'INACTIVO' THEN 'INACTIVO'

                WHEN a.EstadoMarcacion = 9
                  OR a.EstadoSalida = 9
                    THEN 'FALTA APROBAR'

                 WHEN a.IdEstado in(1)  and ((a.hora IS NULL or TRY_CONVERT(datetime, a.hora) = '1900-01-01') and (a.HoraSalida IS NULL or TRY_CONVERT(datetime, a.HoraSalida) = '1900-01-01'))
                    THEN 'PRESENTE'

                WHEN (((DATEPART(WEEKDAY, a.fechaasistencia) + @@DATEFIRST - 2) % 7) + 1) = 7
                    AND (a.hora IS NULL
                    OR TRY_CONVERT(datetime, a.hora) = '1900-01-01')
                    AND (a.HoraSalida IS NULL
                    OR TRY_CONVERT(datetime, a.HoraSalida) = '1900-01-01')
                THEN 'DOMINGO'

                WHEN (((DATEPART(WEEKDAY, a.fechaasistencia) + @@DATEFIRST - 2) % 7) + 1) = 6
                 AND (a.hora IS NULL OR TRY_CONVERT(datetime, a.hora) = '1900-01-01')
                 AND (a.HoraSalida IS NULL OR TRY_CONVERT(datetime, a.HoraSalida) = '1900-01-01')
                    THEN 'SABADO'

                WHEN ((a.hora IS NULL OR TRY_CONVERT(datetime, a.hora) = '1900-01-01')
                 AND (a.HoraSalida IS NULL OR TRY_CONVERT(datetime, a.HoraSalida) = '1900-01-01')) and e.IdUbicacionCj =3
                    THEN 'FALTA'

                WHEN (a.hora IS NULL OR TRY_CONVERT(datetime, a.hora) = '1900-01-01')
                    THEN 'FALTA'--'INCOMPLETO'--03.06.2026

                WHEN (a.HoraSalida IS NULL OR TRY_CONVERT(datetime, a.HoraSalida) = '1900-01-01')
                    THEN 'FALTA'--'INCOMPLETO'--03.06.2026

                WHEN
                (
                    a.hora IS NOT NULL
                    AND a.HoraSalida IS NOT NULL
                    AND TRY_CONVERT(time, a.hora) = TRY_CONVERT(time, a.HoraSalida)
                )
                    THEN 'FALTA'--'INCOMPLETO'--03.06.2026

                ELSE 'PRESENTE'
            END AS EstadoMarcacionTexto,

            CASE
                WHEN a.EstadoMarcacion = 9
                 AND a.EstadoSalida = 9
                    THEN 'AMBOS'

                WHEN a.EstadoMarcacion = 9
                    THEN 'INGRESO'

                WHEN a.EstadoSalida = 9
                    THEN 'SALIDA'

                ELSE 'APROBADO'
            END AS TipoAprobacion,

            CASE
                WHEN ISNULL(c.Correlativo,0) IN (4,5,7,8,9,11,12)
                    THEN CONVERT(bigint, @HorasPorDia * 3600)
                WHEN WorkCalc.SegundosTotales IS NULL THEN 0
                WHEN WorkCalc.SegundosTotales = -1 THEN 0
                WHEN WorkCalc.SegundosTotales <= 0 THEN 0

                ELSE CONVERT(bigint, WorkCalc.SegundosTotales)
            END AS TiempoTrabajado,

            CAST
            (
                CASE
                     WHEN ISNULL(c.Correlativo,0) IN (0,2)--si es falta entonces sele pone 9.60
                        THEN 9.60
                    WHEN e.IdUbicacionCj = 3 and a.IdEstado in(1)  and ((a.EstadoMarcacion=1 and a.EstadoSalida=1))
                                  THEN (WorkCalc.SegundosTotales - 3600) / 3600.0
                    WHEN e.IdUbicacionCj = 3 and a.IdEstado in(1)  and ((a.EstadoMarcacion=0 or a.EstadoSalida=0))
                                  THEN  @HorasPorDia
                    WHEN j.ValorIni IS NOT NULL AND c.ValorIni NOT IN ('SABADO', 'DOMINGO')--marcacion de los jefes
                          THEN @HorasPorDia
                    WHEN ISNULL(c.Correlativo,0) IN (4,5,7,8,9,11,12)
                        THEN @HorasPorDia

                    WHEN WorkCalc.SegundosTotales IS NULL THEN 0
                    WHEN WorkCalc.SegundosTotales <= 0 THEN 0

                    WHEN c.ValorIni IN ('SABADO', 'DOMINGO')
                         AND WorkCalc.SegundosTotales > 28800
                        THEN (WorkCalc.SegundosTotales - 3600) / 3600.0

                    WHEN c.ValorIni IN ('SABADO', 'DOMINGO')
                         AND WorkCalc.SegundosTotales <= 28800
                        THEN WorkCalc.SegundosTotales / 3600.0

                    WHEN WorkCalc.SegundosTotales <= 28800
                        THEN WorkCalc.SegundosTotales / 3600.0

                    ELSE (WorkCalc.SegundosTotales - 3600) / 3600.0
                END
            AS DECIMAL(12,2)) AS TotalHoras,

            CAST
            (
                CASE
                    WHEN a.EstadoMarcacion = 9
                      OR a.EstadoSalida = 9
                    THEN
                        CASE
                            WHEN ISNULL(c.Correlativo,0) IN (4,5,7,8,9,11,12)
                                THEN @HorasPorDia

                            WHEN WorkCalc.SegundosTotales IS NULL THEN 0
                            WHEN WorkCalc.SegundosTotales <= 0 THEN 0

                            WHEN c.ValorIni IN ('SABADO', 'DOMINGO')
                                 AND WorkCalc.SegundosTotales > 28800
                                THEN (WorkCalc.SegundosTotales - 3600) / 3600.0

                            WHEN c.ValorIni IN ('SABADO', 'DOMINGO')
                                 AND WorkCalc.SegundosTotales <= 28800
                                THEN WorkCalc.SegundosTotales / 3600.0

                            WHEN WorkCalc.SegundosTotales <= 28800
                                THEN WorkCalc.SegundosTotales / 3600.0

                            ELSE (WorkCalc.SegundosTotales - 3600) / 3600.0
                        END
                    ELSE 0
                END
            AS DECIMAL(12,2)) AS HrsOtros,

            CASE
                WHEN ISNULL(a.Latitud, 0) <> 0
                  OR ISNULL(a.LatitudSalida, 0) <> 0
                    THEN 'APP MOVIL'

                WHEN (a.Hora IS NOT NULL AND CONVERT(date, a.Hora) <> '1900-01-01')
                  OR (a.HoraSalida IS NOT NULL AND CONVERT(date, a.HoraSalida) <> '1900-01-01')
                    THEN 'ESCRITORIO'

                WHEN (a.Hora IS NULL OR a.Hora = '1900-01-01')
                  AND (a.HoraSalida IS NULL OR a.HoraSalida = '1900-01-01')
                    THEN 'SIN MARCAR'

                ELSE 'MARCADOR'
            END AS OrigenMarcacion,

            j.ValorIni AS PermisoTotal,
            e.IdResponsableCj,
            k.NombreEmpleado AS Responsable,
            b.telefono,
            b.Correo as CorreoEmpleado,
            k.correo as CorreoResponsable
        FROM ASISTENCIA a

        INNER JOIN empleadocj b
            ON a.idempleado = b.idempleado

        LEFT JOIN constante c
            ON c.campo = 'ESTADO_ASISTENCIA'
           AND a.idestado = c.correlativo

        LEFT JOIN empleadocjdetalle e
            ON b.idempleado = e.idempleadocj

        LEFT JOIN constante d
            ON d.campo = 'EMPRESA_CJ'
           AND d.correlativo = e.idempresacj

        LEFT JOIN constante f
            ON f.campo = 'CLIENTE_CJ'
           AND f.correlativo = e.idclientecj

        LEFT JOIN constante g
            ON g.campo = 'AREA_CJ'
           AND g.correlativo = e.idareacj

        LEFT JOIN constante h
            ON h.campo = 'UBICACION_CJ'
           AND h.correlativo = e.idubicacioncj

        LEFT JOIN constante i
            ON i.campo = 'SEXO'
           AND i.Correlativo = b.idsexo

        LEFT JOIN constante j
            ON UPPER(j.campo) LIKE '%ASISTENCIA_ALL%'
           AND TRY_CONVERT(INT, j.ValorIni) = b.IdEmpleado

        LEFT JOIN empleadocj k
           ON k.IdEmpleado = e.IdResponsableCj

        CROSS APPLY
        (
            SELECT
                FechaWork = CONVERT(date, a.fechaasistencia),
                HoraIn =
                    CASE
                        WHEN a.hora IS NULL THEN NULL
                        WHEN TRY_CONVERT(datetime, a.hora) = '1900-01-01' THEN NULL
                        ELSE TRY_CONVERT(time(0), a.hora)
                    END,
                HoraOut =
                    CASE
                        WHEN a.HoraSalida IS NULL THEN NULL
                        WHEN TRY_CONVERT(datetime, a.HoraSalida) = '1900-01-01' THEN NULL
                        ELSE TRY_CONVERT(time(0), a.HoraSalida)
                    END
        ) BaseTime

        CROSS APPLY
        (
            SELECT
                DTIn =
                    CASE
                        WHEN BaseTime.HoraIn IS NULL THEN NULL
                        ELSE DATEADD
                        (
                            SECOND,
                            DATEDIFF(SECOND, '00:00:00', BaseTime.HoraIn),
                            CAST(BaseTime.FechaWork AS datetime2(0))
                        )
                    END,

                DTOut =
                    CASE
                        WHEN BaseTime.HoraOut IS NULL THEN NULL
                        ELSE DATEADD
                        (
                            SECOND,
                            DATEDIFF(SECOND, '00:00:00', BaseTime.HoraOut),
                            CAST(BaseTime.FechaWork AS datetime2(0))
                        )
                    END
        ) Calc

        CROSS APPLY
        (
            SELECT
                SegundosTotales =
                    CASE
                        WHEN Calc.DTIn IS NULL OR Calc.DTOut IS NULL THEN 0
                        WHEN Calc.DTOut < Calc.DTIn THEN 0
                        ELSE DATEDIFF_BIG(SECOND, Calc.DTIn, Calc.DTOut)
                    END
        ) WorkCalc

        WHERE
            a.fechaasistencia >= @FechaInicioDate
            AND a.fechaasistencia < DATEADD(DAY, 1, @FechaFinDate)
            AND b.IdActivo = 1
            AND b.IdEmpleado NOT IN (1175)
    ),

    ReporteFinal AS
    (
        SELECT
            rb.*,

            @TotalHorasLaborales AS TotalHorasLaborales,

            CAST
            (
                SUM
                (
                    CASE
                        WHEN rb.EstadoMarcacionTexto = 'FALTA APROBAR'
                            THEN 0
                        ELSE rb.TotalHoras
                    END
                )
                OVER (PARTITION BY rb.IdEmpleado)
                AS DECIMAL(12,2)
            ) AS TotalHorasEmpleado,

            CAST
            (
                SUM
                (
                    CASE
                        WHEN rb.EstadoMarcacionTexto = 'FALTA APROBAR'
                            THEN rb.TotalHoras
                        ELSE 0
                    END
                )
                OVER (PARTITION BY rb.IdEmpleado)
                AS DECIMAL(12,2)
            ) AS HrsOtrosEmpleado,

            CAST
            (
                SUM
                (
                    CASE
                        WHEN rb.EstadoMarcacionTexto = 'FALTA APROBAR'
                            THEN rb.TotalHoras
                        ELSE 0
                    END
                )
                OVER (PARTITION BY rb.IdEmpleado)
                AS DECIMAL(12,2)
            ) AS TotalHorasFaltaAprobar,

            CAST
            (
                SUM
                (
                    CASE
                        WHEN rb.EstadoMarcacionTexto IN ('FALTA', 'INCOMPLETO')
                            THEN 1
                        ELSE 0
                    END
                )
                OVER (PARTITION BY rb.IdEmpleado) * @HorasPorDia
                AS DECIMAL(12,2)
            ) AS ValorNuevoEstado

        FROM ReporteBase rb
    )

    SELECT
        rf.*,

       CASE

            WHEN rf.PermisoTotal IS NOT NULL
                THEN
                    CAST (rf.TotalHorasLaborales  AS DECIMAL(12,2))
                ELSE
                    CAST
                    (
                        (
                            rf.TotalHorasEmpleado
                            + rf.TotalHorasFaltaAprobar
                            + rf.ValorNuevoEstado
                        )
                        - rf.TotalHorasLaborales
                        AS DECIMAL(12,2))
            END AS DiferenciaHoras,

        CASE

            WHEN rf.PermisoTotal IS NOT NULL
                THEN 'CORRECTO'

            WHEN
            (
                rf.TotalHorasEmpleado
                + rf.TotalHorasFaltaAprobar
                + rf.ValorNuevoEstado
            )
            - rf.TotalHorasLaborales >= 0
                THEN 'CORRECTO'

            ELSE 'REVISAR'

        END AS EstadoValidacionHoras

    FROM ReporteFinal rf

    ORDER BY
        rf.nombreempleado,
        rf.Fecha;

END
GO
