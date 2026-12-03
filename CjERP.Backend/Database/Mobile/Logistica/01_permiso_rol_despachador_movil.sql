-- Da al rol DESPACHADOR MOVIL (IdRol 9) el menu MOB_LOG_DESPACHOS con Ver + Editar + Aprobar.
-- Por que por script: el menu es EsVisible = 0 y no aparece en el arbol de Seguridad / Menu.
-- El filtro [RequiereMenu] lee sp_SegRolMenuPermiso_ListarPorRol, que parte de SegRolMenu (rol-menu) y une SegRolMenuPermiso (acciones);
-- al 2026-11-30 ambas tablas estaban vacias, asi que hace falta una fila en cada una. No toca SegPerfilRolMenu (arbol de la web).
-- Idempotente. PV: no ejecutado. Tablas respaldadas antes: bkp SegRolMenuPermiso_20261127_0926.
SET XACT_ABORT ON;
BEGIN TRANSACTION;

DECLARE @IdRol  INT = (SELECT TOP (1) IdRol FROM dbo.SegRol WHERE NombreRol = N'DESPACHADOR MOVIL' ORDER BY IdRol);
DECLARE @IdMenu INT = (SELECT TOP (1) IdMenu FROM dbo.SegMenu WHERE CodigoMenu = 'MOB_LOG_DESPACHOS' AND EsActivo = 1 ORDER BY IdMenu);

IF @IdRol  IS NULL THROW 50010, 'No existe el rol DESPACHADOR MOVIL en SegRol.', 1;
IF @IdMenu IS NULL THROW 50011, 'No existe el menu MOB_LOG_DESPACHOS (ejecutar 00_menu_mobile_despachos.sql).', 1;

IF NOT EXISTS (SELECT 1 FROM dbo.SegRolMenu WITH (UPDLOCK, HOLDLOCK) WHERE IdRol = @IdRol AND IdMenu = @IdMenu)
    INSERT dbo.SegRolMenu (IdRol, IdMenu, Estado, UsuarioCreacion, FechaCreacion)
    VALUES (@IdRol, @IdMenu, 1, 'MIGRACION', GETDATE());
ELSE
    UPDATE dbo.SegRolMenu SET Estado = 1, UsuarioActualizacion = 'MIGRACION', FechaActualizacion = GETDATE()
    WHERE IdRol = @IdRol AND IdMenu = @IdMenu;

-- Mismo procedimiento que usa la pantalla de Seguridad: Ver, Crear, Editar, Eliminar, Aprobar, Exportar
EXEC dbo.sp_SegRolMenuPermiso_Guardar
     @IdRol = @IdRol, @IdMenu = @IdMenu,
     @PuedeVer = 1, @PuedeCrear = 0, @PuedeEditar = 1, @PuedeEliminar = 0, @PuedeAprobar = 1, @PuedeExportar = 0,
     @Usuario = N'MIGRACION';

COMMIT;

-- Verificacion: debe devolver 1 fila con PuedeVer=1, PuedeEditar=1, PuedeAprobar=1
-- (no usar sp_SegRolMenuPermiso_ListarPorRol: esta roto en la BD, referencia SegMenu.Orden/Estado que no existen)
SELECT rm.IdRol, m.CodigoMenu, p.PuedeVer, p.PuedeCrear, p.PuedeEditar, p.PuedeEliminar, p.PuedeAprobar, p.PuedeExportar, rm.Estado AS EstadoRolMenu, p.Estado AS EstadoPermiso
FROM dbo.SegRolMenu rm
JOIN dbo.SegMenu m ON m.IdMenu = rm.IdMenu
LEFT JOIN dbo.SegRolMenuPermiso p ON p.IdRol = rm.IdRol AND p.IdMenu = rm.IdMenu
WHERE rm.IdRol = 9;
