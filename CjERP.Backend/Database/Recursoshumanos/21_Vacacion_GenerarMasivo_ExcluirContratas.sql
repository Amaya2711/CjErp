/*
  Excluye a las contratas (EmpleadoCj.IdCargo = 52) de sp_Vacacion_Periodo_GenerarMasivo.
  ESTADO: NO EJECUTADO (PV). Idempotente.

  No reescribe el SP: toma la definición VIGENTE en la BD (el SP puede diferir del script 03) y le agrega
  el filtro de cargo a la condición de activos. Si la definición vigente no tiene el patrón esperado, aborta
  sin cambiar nada: en ese caso agregar a mano "AND ISNULL(e.IdCargo, 0) <> 52" al SELECT de #Empleados.
*/
SET NOCOUNT ON;

DECLARE @def NVARCHAR(MAX) = OBJECT_DEFINITION(OBJECT_ID(N'dbo.sp_Vacacion_Periodo_GenerarMasivo'));
IF @def IS NULL THROW 50001, 'No existe dbo.sp_Vacacion_Periodo_GenerarMasivo.', 1;

IF CHARINDEX(N'IdCargo, 0) <> 52', @def) > 0
BEGIN
    PRINT 'Ya excluye contratas. Sin cambios.';
    RETURN;
END;

DECLARE @patron NVARCHAR(100) = N'AND ISNULL(e.IdActivo, 1) = 1';
IF CHARINDEX(@patron, @def) = 0
    THROW 50002, 'Definición vigente distinta a la esperada: agregar el filtro a mano.', 1;

SET @def = REPLACE(@def, @patron, @patron + N' AND ISNULL(e.IdCargo, 0) <> 52');

DECLARE @pos INT = PATINDEX(N'%CREATE%PROC%', @def);
IF @pos = 0 THROW 50003, 'No se pudo ubicar CREATE PROCEDURE en la definición.', 1;
SET @def = STUFF(@def, @pos, LEN(N'CREATE'), N'CREATE OR ALTER');
-- Si ya decía CREATE OR ALTER, evitar duplicar.
SET @def = REPLACE(@def, N'CREATE OR ALTER OR ALTER', N'CREATE OR ALTER');

EXEC sys.sp_executesql @def;
PRINT 'sp_Vacacion_Periodo_GenerarMasivo actualizado: excluye IdCargo = 52.';
