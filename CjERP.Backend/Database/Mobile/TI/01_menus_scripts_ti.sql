-- App movil TI: opciones de soporte (estados de Planilla, tareas, montos de Planilla). Requiere 00_app_menus_ti.sql.
-- Idempotente. Cada opcion se da por PERMISO INDIVIDUAL por empleado (Seguridad / Permisos de acciones, tipo "menu"):
--   Ver = consultar; Ejecutar = modificar. El rol "TI MOVIL" solo da pertenencia a la app.
SET XACT_ABORT ON;
BEGIN TRANSACTION;

DECLARE @Padre INT = (SELECT TOP (1) IdMenuPadre FROM dbo.SegMenu WHERE CodigoMenu = 'MOB_TI_INICIO');
IF @Padre IS NULL THROW 50060, 'Falta el menu MOB_TI_INICIO: ejecute primero 00_app_menus_ti.sql.', 1;

DECLARE @Menus TABLE (Codigo NVARCHAR(50), Nombre NVARCHAR(200), Ruta NVARCHAR(200));
INSERT @Menus VALUES
 ('MOB_TI_ESTADOS', N'TI: cambiar estado de planillas (móvil)', '/mobile/ti/estados'),
 ('MOB_TI_TAREAS',  N'TI: crear tareas (móvil)',                 '/mobile/ti/tareas'),
 ('MOB_TI_MONTOS',  N'TI: corregir montos de planillas (móvil)', '/mobile/ti/montos');

INSERT dbo.SegMenu (IdMenuPadre, NombreMenu, Ruta, Icono, OrdenMenu, NivelMenu, EsVisible, EsActivo, EsNodoPrincipal, CodigoMenu, UsuarioCreacion, FechaCreacion)
SELECT @Padre, m.Nombre, m.Ruta, 'Smartphone',
       (SELECT ISNULL(MAX(OrdenMenu), 0) + 1 FROM dbo.SegMenu WHERE IdMenuPadre = @Padre),
       (SELECT ISNULL(NivelMenu, 2) FROM dbo.SegMenu WHERE CodigoMenu = 'MOB_TI_INICIO'), 0, 1, 0, m.Codigo, 'MIGRACION', GETDATE()
FROM @Menus m
WHERE NOT EXISTS (SELECT 1 FROM dbo.SegMenu s WHERE s.CodigoMenu = m.Codigo);

COMMIT;

SELECT IdMenu, CodigoMenu, Ruta, EsActivo FROM dbo.SegMenu WHERE CodigoMenu LIKE 'MOB_TI_%';

-- Dar las opciones a un usuario (reemplace XXXX por su IdUsuario; Ver + Ejecutar):
/*
DECLARE @IdEmp INT = (SELECT ec.IdEmpleado FROM dbo.Usuario u JOIN dbo.Empleado e ON e.IdEmpleado = u.IdEmpleado
    JOIN dbo.EmpleadoCj ec ON ec.IdEmpleado = e.IdEmpleadoCj WHERE u.IdUsuario = N'XXXX');
INSERT dbo.SegPermisoAccion (RutaPagina, ClaveAccion, Etiqueta, TipoElemento, IdRol, IdEmpleado, PuedeVer, PuedeEjecutar, EsActivo, UsuarioCreacion)
SELECT s.Ruta, s.CodigoMenu, s.NombreMenu, N'menu', NULL, @IdEmp, 1, 1, 1, N'XXXX' FROM dbo.SegMenu s
WHERE s.CodigoMenu IN ('MOB_TI_ESTADOS','MOB_TI_TAREAS','MOB_TI_MONTOS')
  AND NOT EXISTS (SELECT 1 FROM dbo.SegPermisoAccion p WHERE p.ClaveAccion = s.CodigoMenu AND p.TipoElemento = N'menu' AND p.IdEmpleado = @IdEmp);
*/
