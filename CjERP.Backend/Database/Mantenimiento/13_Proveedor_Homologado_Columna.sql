/*
  13_Proveedor_Homologado_Columna.sql
  Marca si un proveedor está homologado. Proveedor = dbo.Empleado con IdCargo = 10 (activo: IdEstado = 1).
  - Columna dbo.Empleado.Homologado (bit, NOT NULL, DEFAULT 0): 0 = no homologado / sin evaluar, 1 = homologado.
    Aplica solo a IdCargo = 10; en el resto de cargos queda en 0 y no se usa.
  - Idempotente. NO modifica SP ni datos existentes. PV: no ejecutado en BD real; ejecutar primero en ambiente de pruebas.
  - La columna con DEFAULT no rompe los INSERT existentes de dbo.Empleado (toman 0).
*/
SET NOCOUNT ON;

IF OBJECT_ID('dbo.Empleado', 'U') IS NULL
    THROW 51001, 'No existe dbo.Empleado.', 1;

IF COL_LENGTH('dbo.Empleado', 'Homologado') IS NULL
BEGIN
    ALTER TABLE dbo.Empleado
        ADD Homologado bit NOT NULL
            CONSTRAINT DF_Empleado_Homologado DEFAULT (0);
    PRINT 'Columna dbo.Empleado.Homologado creada.';
END
ELSE
    PRINT 'dbo.Empleado.Homologado ya existe.';
GO

-- Verificación
SELECT COUNT(*) AS Proveedores_IdCargo10,
       SUM(CASE WHEN IdEstado = 1 THEN 1 ELSE 0 END) AS Activos,
       SUM(CASE WHEN IdCargo = 10 AND Homologado = 1 THEN 1 ELSE 0 END) AS Homologados
FROM dbo.Empleado
WHERE IdCargo = 10;
