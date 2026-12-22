/*
  25_idx_consulta_estados_joins.sql

  Indices de apoyo para los joins de sp_Planilla_Consulta_Estados (Planilla/24). Cada uno se crea solo si NO
  existe ya un indice con ese nombre; ANTES de ejecutar revisar en JC_Db si la tabla ya tiene un indice con la
  misma clave inicial (sp_helpindex 'dbo.<Tabla>') para no duplicar. Crearlos fuera de horario (bloquean la tabla
  si la edicion no soporta ONLINE). Solo agregan indices: no cambian datos ni el comportamiento. Ejecutar en JC_Db.
*/
USE [JC_Db]
GO
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO

-- Empleado: puente por IdEmpleado (solicitante / gestor / validador / responsable).
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Empleado_IdEmpleado_Cons' AND object_id = OBJECT_ID('dbo.Empleado'))
    CREATE NONCLUSTERED INDEX IX_Empleado_IdEmpleado_Cons
        ON dbo.Empleado (IdEmpleado)
        INCLUDE (IdEmpleadoCj, IdCargo, NombreEmpleado, NroDocumento);
GO

-- Cuentas bancarias del responsable.
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_CuentaEmpleado_IdEmpleado_Cons' AND object_id = OBJECT_ID('dbo.CuentaEmpleado'))
    CREATE NONCLUSTERED INDEX IX_CuentaEmpleado_IdEmpleado_Cons
        ON dbo.CuentaEmpleado (IdEmpleado)
        INCLUDE (cuenta, cuentainter);
GO

-- Total de la linea de la OC (IdOc + Fila).
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_DetOrdenCompra_IdOc_Fila_Cons' AND object_id = OBJECT_ID('dbo.DetOrdenCompra'))
    CREATE NONCLUSTERED INDEX IX_DetOrdenCompra_IdOc_Fila_Cons
        ON dbo.DetOrdenCompra (IdOc, Fila)
        INCLUDE (Cantidad, PrecioUnitario);
GO

-- ATP / Status PAP (solo AMX, IdEstado = 1).
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Importar_Sitio_Cons' AND object_id = OBJECT_ID('dbo.Importar'))
    CREATE NONCLUSTERED INDEX IX_Importar_Sitio_Cons
        ON dbo.Importar (IdCliente, IdProyecto, IdSite, Correlativo, TipoTrabajo, OT)
        INCLUDE (Atp, Status_Pap)
        WHERE IdEstado = 1;
GO

/* ===== VALIDACION (solo lectura; ejecutar ANTES y DESPUES de desplegar Planilla/24) =====
   Guardar el resultado del SP vigente y del nuevo con los mismos parametros y comparar:

   -- 1) Con el SP vigente (23 / el de la BD):
   CREATE TABLE #A (...);   -- o: SELECT * INTO #A FROM OPENROWSET(...) / INSERT ... EXEC dbo.sp_Planilla_Consulta_Estados @Estados='0', ...
   -- 2) Tras ejecutar Planilla/24, repetir en #B.
   SELECT (SELECT COUNT(*) FROM #A) AS FilasAntes, (SELECT COUNT(*) FROM #B) AS FilasDespues,
          (SELECT COUNT(DISTINCT Corre) FROM #A) AS CorreDistintosAntes;
   SELECT * FROM #A EXCEPT SELECT * FROM #B;   -- debe quedar vacio (salvo repetidos de un mismo Corre)
   SELECT * FROM #B EXCEPT SELECT * FROM #A;   -- debe quedar vacio
*/
