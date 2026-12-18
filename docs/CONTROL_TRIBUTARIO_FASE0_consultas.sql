/* CONTROL TRIBUTARIO - FASE 0A-bis: consultas de SOLO LECTURA (propuestas, NO ejecutadas).
   Ejecutar por bloques y por el usuario. Bloque 1 = metadatos (bajo impacto).
   Bloques 2-3 = datos: ejecutar en ventana de baja carga (el log de JC_Db estuvo al 99,8 % el 2026-11-01).
   Sin escrituras, sin SELECT * sobre tablas grandes, sin NOLOCK indiscriminado. */

/* ===== BLOQUE 1: METADATOS ===== */

-- 1.1 Existencia y volumen aproximado (sin contar filas)
SELECT t.name AS Tabla, SUM(p.rows) AS FilasAprox
FROM sys.tables t JOIN sys.partitions p ON p.object_id=t.object_id AND p.index_id IN (0,1)
WHERE t.name IN ('CxpDocumentos','CxcDocumentos','VentasSunat','Planilla','CabOrdenCompra','DetOrdenCompra',
  'CuentaEmpleado','Empleado','EmpleadoCj','EmpleadoCjDetalle','AuditoriaCambios','BancoPago','BancoCuentaConfig',
  'SunatSireJobConfig','SunatSireJobLog','MovEstadosPagos','LogPlanilla','Constante','SegMenu','SegPermisoAccion')
GROUP BY t.name ORDER BY t.name;

-- 1.2 Objetos que podrian ser maestro de proveedores
SELECT name, type_desc FROM sys.objects
WHERE name LIKE '%Proveed%' OR name LIKE '%Tercero%' OR name LIKE '%Homolog%' OR name LIKE 'Trib%';

-- 1.3 Columnas de las tablas clave
SELECT c.TABLE_NAME, c.ORDINAL_POSITION, c.COLUMN_NAME, c.DATA_TYPE, c.CHARACTER_MAXIMUM_LENGTH, c.NUMERIC_PRECISION, c.NUMERIC_SCALE, c.IS_NULLABLE
FROM INFORMATION_SCHEMA.COLUMNS c
WHERE c.TABLE_NAME IN ('Planilla','CabOrdenCompra','DetOrdenCompra','CuentaEmpleado','Empleado','CxpDocumentos','CxcDocumentos','AuditoriaCambios','BancoPago')
ORDER BY c.TABLE_NAME, c.ORDINAL_POSITION;

-- 1.4 PK, UNIQUE y FK
SELECT OBJECT_NAME(i.object_id) AS Tabla, i.name AS Indice, i.is_primary_key, i.is_unique, i.has_filter,
       STUFF((SELECT ',' + c.name FROM sys.index_columns ic JOIN sys.columns c ON c.object_id=ic.object_id AND c.column_id=ic.column_id
              WHERE ic.object_id=i.object_id AND ic.index_id=i.index_id AND ic.is_included_column=0 ORDER BY ic.key_ordinal FOR XML PATH('')),1,1,'') AS Columnas
FROM sys.indexes i
WHERE OBJECT_NAME(i.object_id) IN ('Planilla','CabOrdenCompra','DetOrdenCompra','CuentaEmpleado','Empleado','CxpDocumentos','CxcDocumentos','AuditoriaCambios','BancoPago')
  AND i.index_id > 0;

SELECT fk.name AS FK, OBJECT_NAME(fk.parent_object_id) AS Tabla, OBJECT_NAME(fk.referenced_object_id) AS Referencia
FROM sys.foreign_keys fk
WHERE OBJECT_NAME(fk.parent_object_id) IN ('Planilla','CabOrdenCompra','DetOrdenCompra','CuentaEmpleado','CxpDocumentos','CxcDocumentos');

-- 1.5 Procedimientos desplegados relevantes
SELECT name, modify_date FROM sys.procedures
WHERE name IN ('sp_AuditoriaCambios_Registrar','sp_Planilla_Insertar','sp_Planilla_Consulta_Estados','sp_OrdenCompra_Insertar',
  'sp_OrdenCompra_BuscarCabecera','sp_OrdenCompra_BuscarDetalle','sp_Planilla_ContabilidadMasivo','sp_Planilla_PasarAdministrativoMasivo');

-- 1.6 Menu: padre de Tesoreria y hermanos
SELECT m.IdMenu, m.IdMenuPadre, m.NombreMenu, m.Ruta, m.NivelMenu, m.OrdenMenu, m.CodigoMenu, m.EsActivo
FROM dbo.SegMenu m
WHERE m.Ruta LIKE '/finanzas/tesoreria%'
   OR m.IdMenu IN (SELECT IdMenuPadre FROM dbo.SegMenu WHERE Ruta='/finanzas/tesoreria/pagos_v1')
ORDER BY m.IdMenuPadre, m.OrdenMenu;

-- 1.7 Catalogos en Constante (pocas filas)
SELECT Programa, Campo, Correlativo, ValorIni, ValorFin, Adicional
FROM dbo.Constante
WHERE (Programa='PLANTILLA' AND Campo IN ('TIPO_COMPROBANTE','DETRACCION','TIPO_MONEDA'))
   OR Campo IN ('EMPRESA_cj','BANCO_EMP','permiso_oc','estado_log')
ORDER BY Campo, Correlativo;
-- NOTA: no incluir en el resultado compartido ninguna constante que guarde tokens.

-- 1.8 Jobs: configuracion (sin credenciales)
SELECT * FROM dbo.SunatSireJobConfig;

-- 1.9 SQL Server: tamano, modelo de recuperacion, log y respaldos
SELECT name, recovery_model_desc FROM sys.databases WHERE name = DB_NAME();
SELECT name, type_desc, size*8/1024 AS MB FROM sys.database_files;
DBCC SQLPERF(LOGSPACE);
SELECT TOP (10) backup_finish_date, type FROM msdb.dbo.backupset WHERE database_name = DB_NAME() ORDER BY backup_finish_date DESC;

/* ===== BLOQUE 2: DISTRIBUCIONES (impacto bajo-medio) ===== */

-- 2.1 Comprobantes de compra por empresa, periodo y estado SUNAT
SELECT RucComprador, LEFT(CONVERT(varchar(8),Periodo),6) AS Periodo, EstadoComprobante, COUNT(*) AS Docs
FROM dbo.CxpDocumentos GROUP BY RucComprador, LEFT(CONVERT(varchar(8),Periodo),6), EstadoComprobante
ORDER BY RucComprador, Periodo;

-- 2.2 Valores distintos de EstadoComprobante en ventas y compras
SELECT 'CXP' AS Origen, EstadoComprobante, COUNT(*) AS N FROM dbo.CxpDocumentos GROUP BY EstadoComprobante
UNION ALL SELECT 'CXC', EstadoComprobante, COUNT(*) FROM dbo.CxcDocumentos GROUP BY EstadoComprobante;

-- 2.3 Planilla: calidad de RUC (solo conteos)
SELECT CASE WHEN Ruc IS NULL OR LTRIM(RTRIM(Ruc))='' THEN 'VACIO'
            WHEN LEN(LTRIM(RTRIM(Ruc)))<>11 OR Ruc LIKE '%[^0-9]%' THEN 'INVALIDO'
            ELSE 'RUC_11' END AS Tipo, TipoMoneda, COUNT(*) AS Recibos, SUM(Total) AS MontoMonedaReal
FROM dbo.Planilla WHERE Estado <> 3 GROUP BY CASE WHEN Ruc IS NULL OR LTRIM(RTRIM(Ruc))='' THEN 'VACIO'
            WHEN LEN(LTRIM(RTRIM(Ruc)))<>11 OR Ruc LIKE '%[^0-9]%' THEN 'INVALIDO' ELSE 'RUC_11' END, TipoMoneda;
-- Nota: montos por moneda real, nunca sumar monedas distintas.

-- 2.4 Planilla por tipo de comprobante y adjunto de factura
SELECT IdComprobante, TipoMoneda, COUNT(*) AS Recibos,
       SUM(CASE WHEN ImgFactura IS NULL OR ImgFactura='' THEN 1 ELSE 0 END) AS SinAdjunto
FROM dbo.Planilla WHERE Estado <> 3 GROUP BY IdComprobante, TipoMoneda;

-- 2.5 Proveedores (Empleado cargo 10): totales y solapamiento con otros cargos
SELECT COUNT(*) AS Responsables,
       SUM(CASE WHEN NroDocumento IS NULL OR LTRIM(RTRIM(NroDocumento))='' THEN 1 ELSE 0 END) AS SinDocumento,
       SUM(CASE WHEN LEN(LTRIM(RTRIM(NroDocumento)))=11 THEN 1 ELSE 0 END) AS Con11Digitos
FROM dbo.Empleado WHERE IdCargo = 10 AND IdEstado = 1;

SELECT COUNT(DISTINCT r.NroDocumento) AS DocsCompartidosConPersonal
FROM dbo.Empleado r JOIN dbo.Empleado e ON e.NroDocumento = r.NroDocumento AND e.IdCargo <> 10
WHERE r.IdCargo = 10;

-- 2.6 Cuentas bancarias por proveedor (cargo 10)
SELECT COUNT(*) AS Cuentas, COUNT(DISTINCT IdEmpleado) AS Proveedores
FROM dbo.CuentaEmpleado WHERE IdCargo = 10;

-- 2.7 Cobertura OC: asociacion y numerica de Planilla.IdOc
SELECT SUM(CASE WHEN IdOc IS NULL OR IdOc='' THEN 1 ELSE 0 END) AS SinOc,
       SUM(CASE WHEN IdOc<>'' AND TRY_CONVERT(int,IdOc) IS NULL THEN 1 ELSE 0 END) AS IdOcNoNumerico
FROM dbo.Planilla WHERE Estado <> 3;

/* ===== BLOQUE 3: CRUCES (pesados; ventana segura; limitar a un periodo) ===== */

-- 3.1 Proveedores SIRE vs RUC de Planilla (un periodo; ajustar @desde/@hasta)
DECLARE @periodo int = 202611; -- AJUSTAR
SELECT COUNT(*) AS DocsSire,
       SUM(CASE WHEN EXISTS (SELECT 1 FROM dbo.Planilla p WHERE p.Ruc = d.NroDocProveedor AND p.Estado <> 3) THEN 1 ELSE 0 END) AS ConRucEnPlanilla
FROM dbo.CxpDocumentos d WHERE d.Periodo = @periodo;

-- 3.2 Planilla pagada con RUC sin comprobante SIRE del mismo RUC (referencia de brecha)
SELECT TOP (200) p.Ruc, COUNT(*) AS Recibos
FROM dbo.Planilla p
WHERE p.Estado = 4 AND p.Ruc IS NOT NULL AND p.Ruc <> ''
  AND NOT EXISTS (SELECT 1 FROM dbo.CxpDocumentos d WHERE d.NroDocProveedor = p.Ruc)
GROUP BY p.Ruc ORDER BY COUNT(*) DESC;

-- 3.3 Pagos bancarios leidos vs Planilla (solo si existe BancoPago)
SELECT COUNT(*) AS Pagos, SUM(CASE WHEN EXISTS (SELECT 1 FROM dbo.Planilla p WHERE p.NroOperacion = b.NroOperacion) THEN 1 ELSE 0 END) AS ConRecibo
FROM dbo.BancoPago b;

-- 3.4 Auditoria: volumen y rango (solo conteo por modulo)
SELECT Modulo, COUNT(*) AS Filas FROM dbo.AuditoriaCambios GROUP BY Modulo;
