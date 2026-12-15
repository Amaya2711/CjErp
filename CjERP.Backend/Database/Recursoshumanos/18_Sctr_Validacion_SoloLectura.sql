/*
  SCTR - Validación posterior a ejecutar 13..17. SOLO LECTURA (ningún INSERT/UPDATE/DELETE/DDL).
  Todas las comprobaciones deben dar 'OK'. ESTADO: NO EJECUTADO (PV).
*/
SET NOCOUNT ON;

SELECT 'Cargo 52 registrado en Constante' AS Comprobacion,
       CASE WHEN EXISTS (SELECT 1 FROM dbo.Constante WHERE Campo='CARGO' AND Programa='ASIGNACIONES' AND Correlativo=52 AND ValorIni='CONTRATA_CJ') THEN 'OK' ELSE 'FALLA' END AS Resultado
UNION ALL
SELECT '12 tablas Sctr* creadas',
       CASE WHEN (SELECT COUNT(*) FROM sys.tables WHERE name IN
            ('SctrEmpleadoContrata','SctrDocumento','SctrEmpleadoDocumento','SctrSolicitud','SctrSolicitudDetalle',
             'SctrPoliza','SctrPolizaEmpleado','SctrPolizaEmpleadoDocumento','SctrLoteBroker','SctrLoteBrokerDetalle',
             'SctrDescuento','SctrIncidencia')) = 12 THEN 'OK' ELSE 'FALLA' END
UNION ALL
SELECT 'Vista sin trabajadores duplicados (una fila por IdEmpleado)',
       CASE WHEN (SELECT COUNT(*) FROM dbo.vw_Sctr_PersonalAsegurable) =
                 (SELECT COUNT(DISTINCT IdEmpleado) FROM dbo.vw_Sctr_PersonalAsegurable) THEN 'OK' ELSE 'FALLA' END
UNION ALL
SELECT 'Vista = filas de EmpleadoCj con IdCargo 50/51/52',
       CASE WHEN (SELECT COUNT(*) FROM dbo.vw_Sctr_PersonalAsegurable) =
                 (SELECT COUNT(*) FROM dbo.EmpleadoCj WHERE IdCargo IN (50,51,52)) THEN 'OK' ELSE 'FALLA' END
UNION ALL
SELECT 'Los 12 procedimientos (8 de consulta + 4 de contrata) existen',
       CASE WHEN (SELECT COUNT(*) FROM sys.procedures WHERE name IN
            ('sp_Sctr_Empleado_BuscarDocumento','sp_Sctr_Empleado_Listar','sp_Sctr_Empleado_Obtener',
             'sp_Sctr_Empleado_ConsultarDuplicados','sp_Sctr_Empleado_ConsultarHistorial','sp_Sctr_Empleado_ConsultarCobertura',
             'sp_Sctr_Empleado_ConsultarDocumentos','sp_Sctr_Empleado_ConsultarAsignaciones',
             'sp_Sctr_EmpleadoContrata_Registrar','sp_Sctr_EmpleadoContrata_RegistrarAsignacion',
             'sp_Sctr_EmpleadoContrata_FinalizarAsignacion','sp_Sctr_EmpleadoContrata_ListarAsignaciones')) = 12 THEN 'OK' ELSE 'FALLA' END
UNION ALL
SELECT 'Ninguna fila con cargo 52 sin contratista vigente (o ninguna contrata aún)',
       CASE WHEN NOT EXISTS (SELECT 1 FROM dbo.EmpleadoCj e WHERE e.IdCargo = 52 AND e.IdActivo = 1
                             AND NOT EXISTS (SELECT 1 FROM dbo.SctrEmpleadoContrata c WHERE c.IdEmpleado = e.IdEmpleado AND c.Estado = 1 AND c.FechaFin IS NULL))
            THEN 'OK' ELSE 'REVISAR' END;

/* Informativo */
SELECT TipoPersonal, COUNT(*) AS Total, SUM(CASE WHEN IdActivo = 1 THEN 1 ELSE 0 END) AS Vigentes
FROM dbo.vw_Sctr_PersonalAsegurable GROUP BY TipoPersonal ORDER BY TipoPersonal;

/* Pruebas manuales sugeridas (solo lectura):
     EXEC dbo.sp_Sctr_Empleado_ConsultarDuplicados;                     -- debe listar el caso Id1242/Id1160
     EXEC dbo.sp_Sctr_Empleado_BuscarDocumento @NroDocumento = N'<un DNI de prueba>';
     EXEC dbo.sp_Sctr_Empleado_Listar @TipoPersonal = 'PROPIO';
*/
