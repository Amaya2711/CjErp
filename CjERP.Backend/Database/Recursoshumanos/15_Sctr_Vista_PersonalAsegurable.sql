/*
  SCTR - Paso 3: vista dbo.vw_Sctr_PersonalAsegurable (no almacena datos; CREATE OR ALTER).

  ESTADO: NO EJECUTADO (PV). Requiere 14 (usa dbo.SctrEmpleadoContrata).

  * Fuente única: dbo.EmpleadoCj (+ EmpleadoCjDetalle y Constante para descripciones).
  * Una fila por empleado: EmpleadoCjDetalle no tiene PK ni unicidad, por eso se toma UNA fila de
    detalle con OUTER APPLY TOP 1 (hoy ningún empleado 50/51 tiene más de una; verificado 2026-12-14).
    Si hay varias asignaciones, se consultan con sp_Sctr_Empleado_ConsultarAsignaciones.
  * IdCargo: 50 PROPIO, 51 EXTERNO, 52 CONTRATA. Incluye inactivos: el consumidor filtra con EsVigente.
  * Vigente = IdActivo = 1 (decisión del usuario 2026-12-14). IdEstado se expone sin filtrar
    (9 = pendiente de aprobación, 0 = baja, 1 = alta): sirve de alerta en pantalla.
  * No existen en el maestro columnas de Proyecto ni Site: se registran por solicitud (SctrSolicitud).
  * Columnas reales usadas: IdDocumento (tipo de documento, Constante TIPO_DOC), fecnacimiento.
*/

CREATE OR ALTER VIEW dbo.vw_Sctr_PersonalAsegurable
AS
SELECT
    e.IdEmpleado,
    e.NombreEmpleado,
    e.IdDocumento                         AS IdTipoDocumento,
    tdoc.ValorIni                         AS TipoDocumento,
    e.NroDocumento,
    e.fecnacimiento                       AS FechaNacimiento,
    e.IdCargo,
    CASE e.IdCargo WHEN 50 THEN 'PROPIO' WHEN 51 THEN 'EXTERNO' WHEN 52 THEN 'CONTRATA' END AS TipoPersonal,
    e.IdActivo,
    CASE WHEN e.IdActivo = 1 THEN CAST(1 AS bit) ELSE CAST(0 AS bit) END AS EsVigente,
    e.IdEstado,
    e.FechaIniLaboral,
    e.FechaFinlaboral                     AS FechaFinLaboral,
    d.IdEmpresaCj,
    emp.ValorIni                          AS Empresa,
    ctr.IdSctrEmpleadoContrata,
    ctr.IdContratista,
    con.ValorIni                          AS Contratista,
    con.ValorFin                          AS RucContratista,
    d.IdClienteCj,
    cli.ValorIni                          AS Cliente,
    d.IdAreaCj,
    area.ValorIni                         AS Area,
    d.IdUbicacionCj,
    ubi.ValorIni                          AS Ubicacion,
    d.IdResponsableCj,
    resp.NombreEmpleado                   AS Responsable,
    -- Datos adicionales requeridos por SSOMA
    e.IdSexo,
    e.Telefono,
    e.Correo,
    e.Direccion
FROM dbo.EmpleadoCj e
OUTER APPLY (SELECT TOP (1) x.*
             FROM dbo.EmpleadoCjDetalle x
             WHERE x.IdEmpleadoCj = e.IdEmpleado
             ORDER BY x.IdEmpresaCj, x.IdClienteCj, x.IdAreaCj, x.IdUbicacionCj, x.IdResponsableCj) d
OUTER APPLY (SELECT TOP (1) c.IdSctrEmpleadoContrata, c.IdContratista
             FROM dbo.SctrEmpleadoContrata c
             WHERE c.IdEmpleado = e.IdEmpleado AND c.Estado = 1 AND c.FechaFin IS NULL
             ORDER BY c.FechaInicio DESC, c.IdSctrEmpleadoContrata DESC) ctr
OUTER APPLY (SELECT TOP (1) k.ValorIni FROM dbo.Constante k WHERE k.Campo = 'TIPO_DOC'          AND k.Correlativo = e.IdDocumento     ORDER BY k.Correlativo) tdoc
OUTER APPLY (SELECT TOP (1) k.ValorIni FROM dbo.Constante k WHERE k.Campo = 'EMPRESA_CJ'        AND k.Correlativo = d.IdEmpresaCj     ORDER BY k.Correlativo) emp
OUTER APPLY (SELECT TOP (1) k.ValorIni FROM dbo.Constante k WHERE k.Campo = 'CLIENTE_CJ'        AND k.Correlativo = d.IdClienteCj     ORDER BY k.Correlativo) cli
OUTER APPLY (SELECT TOP (1) k.ValorIni FROM dbo.Constante k WHERE k.Campo = 'AREA_CJ'           AND k.Correlativo = d.IdAreaCj        ORDER BY k.Correlativo) area
OUTER APPLY (SELECT TOP (1) k.ValorIni FROM dbo.Constante k WHERE k.Campo = 'UBICACION_CJ'      AND k.Correlativo = d.IdUbicacionCj   ORDER BY k.Correlativo) ubi
OUTER APPLY (SELECT TOP (1) k.ValorIni, k.ValorFin FROM dbo.Constante k WHERE k.Campo = 'CONTRATISTA_SCTR' AND k.Correlativo = ctr.IdContratista ORDER BY k.Correlativo) con
LEFT JOIN dbo.EmpleadoCj resp ON resp.IdEmpleado = d.IdResponsableCj
WHERE e.IdCargo IN (50, 51, 52);
