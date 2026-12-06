-- App movil GERENCIA (MOB_GERENCIA): aplicacion, rol de pertenencia y menus APROBAR / RE-APROBAR.
-- PV: NO ejecutado en la BD real. Revisar antes de correr. Idempotente.
--
-- Modelo de permisos (igual que logistica):
--   * El ROL "GERENCIA MOVIL" solo da PERTENENCIA a la app (SegRolApp). No concede opciones.
--   * Cada opcion (MOB_GER_APROBAR, MOB_GER_REAPROBAR) se da por PERMISO INDIVIDUAL por empleado
--     (Seguridad / Permisos de acciones: tipo "menu", clave = CodigoMenu): Ver = entrar y consultar;
--     Ejecutar = aprobar / re-aprobar / rechazar / observar. NO todos los usuarios de la app tienen todas las opciones.
--   * EsVisible = 0: los menus no aparecen en el ERP web; solo los consume la app movil.
--
-- Pasos para dar acceso a un usuario:
--   1) Asignarle el perfil "GERENCIA MOVIL" (este script lo crea) en Seguridad / usuario-perfil-rol (AGREGA, no reemplaza el rol de la web).
--   2) En Seguridad / Permisos de acciones, darle al empleado el menu MOB_GER_APROBAR y/o MOB_GER_REAPROBAR (Ver y, si debe actuar, Ejecutar).
--   (El cargo permitido se valida en el login: SegApp.CargosPermitidos = '50' -> solo empleados, no externos.)
SET XACT_ABORT ON;
BEGIN TRANSACTION;

-- 1) Aplicacion (requiere Database/Seguridad/02_SegApp_SegRolApp.sql)
IF OBJECT_ID(N'dbo.SegApp', N'U') IS NULL OR OBJECT_ID(N'dbo.SegRolApp', N'U') IS NULL
    THROW 50040, 'Faltan SegApp / SegRolApp: ejecute primero Database/Seguridad/02_SegApp_SegRolApp.sql.', 1;

IF NOT EXISTS (SELECT 1 FROM dbo.SegApp WITH (UPDLOCK, HOLDLOCK) WHERE CodigoApp = 'MOB_GERENCIA')
    INSERT dbo.SegApp (CodigoApp, Nombre, CargosPermitidos) VALUES ('MOB_GERENCIA', N'Gerencia (aprobacion de pagos)', '50');
ELSE
    UPDATE dbo.SegApp SET EsActivo = 1 WHERE CodigoApp = 'MOB_GERENCIA';

-- 2) Rol de pertenencia a la app
IF NOT EXISTS (SELECT 1 FROM dbo.SegRol WITH (UPDLOCK, HOLDLOCK) WHERE NombreRol = N'GERENCIA MOVIL')
    INSERT dbo.SegRol (NombreRol, Descripcion, EsActivo, UsuarioCreacion, FechaCreacion)
    VALUES (N'GERENCIA MOVIL', N'pertenencia a la app movil Gerencia (las opciones se dan por permiso individual)', 1, N'MIGRACION', GETDATE());
DECLARE @IdRol INT = (SELECT TOP (1) IdRol FROM dbo.SegRol WHERE NombreRol = N'GERENCIA MOVIL' ORDER BY IdRol);

IF NOT EXISTS (SELECT 1 FROM dbo.SegRolApp WHERE IdRol = @IdRol AND CodigoApp = 'MOB_GERENCIA')
    INSERT dbo.SegRolApp (IdRol, CodigoApp, EsActivo, FechaCreacion) VALUES (@IdRol, 'MOB_GERENCIA', 1, GETDATE());
ELSE
    UPDATE dbo.SegRolApp SET EsActivo = 1 WHERE IdRol = @IdRol AND CodigoApp = 'MOB_GERENCIA';

-- 3) Perfil asignable a usuarios, ligado al rol
IF NOT EXISTS (SELECT 1 FROM dbo.SegPerfil WITH (UPDLOCK, HOLDLOCK) WHERE NombrePerfil = N'GERENCIA MOVIL')
    INSERT dbo.SegPerfil (NombrePerfil, Descripcion, EsActivo, UsuarioCreacion, FechaCreacion)
    VALUES (N'GERENCIA MOVIL', N'Perfil para entrar a la app movil Gerencia (aprobar pagos)', 1, N'MIGRACION', GETDATE());
DECLARE @IdPerfil INT = (SELECT TOP (1) IdPerfil FROM dbo.SegPerfil WHERE NombrePerfil = N'GERENCIA MOVIL' ORDER BY IdPerfil);

IF NOT EXISTS (SELECT 1 FROM dbo.SegPerfilRol WHERE IdPerfil = @IdPerfil AND IdRol = @IdRol)
    INSERT dbo.SegPerfilRol (IdPerfil, IdRol, EsActivo, UsuarioCreacion, FechaCreacion) VALUES (@IdPerfil, @IdRol, 1, N'MIGRACION', GETDATE());
ELSE
    UPDATE dbo.SegPerfilRol SET EsActivo = 1 WHERE IdPerfil = @IdPerfil AND IdRol = @IdRol;

-- 4) Menus (mismo padre que pagos_v1 / pagos_v2: Finanzas / Tesoreria)
DECLARE @Padre INT = (
    SELECT TOP (1) IdMenuPadre FROM dbo.SegMenu
    WHERE Ruta = '/finanzas/tesoreria/pagos_v1' AND EsActivo = 1
    ORDER BY IdMenu
);
IF @Padre IS NULL
    THROW 50041, 'No se encontro el menu de referencia pagos_v1 (padre Finanzas / Tesoreria).', 1;

IF NOT EXISTS (SELECT 1 FROM dbo.SegMenu WITH (UPDLOCK, HOLDLOCK) WHERE CodigoMenu = 'MOB_GER_APROBAR')
    INSERT dbo.SegMenu
        (IdMenuPadre, NombreMenu, Ruta, Icono, OrdenMenu, NivelMenu, EsVisible, EsActivo, EsNodoPrincipal, CodigoMenu, UsuarioCreacion, FechaCreacion)
    VALUES
        (@Padre, N'Gerencia: aprobar pagos (móvil)', '/mobile/gerencia/aprobar', 'Smartphone',
         (SELECT ISNULL(MAX(OrdenMenu), 0) + 1 FROM dbo.SegMenu WHERE IdMenuPadre = @Padre),
         (SELECT ISNULL(NivelMenu, 2) + 1 FROM dbo.SegMenu WHERE IdMenu = @Padre), 0, 1, 0, 'MOB_GER_APROBAR', 'MIGRACION', GETDATE());

IF NOT EXISTS (SELECT 1 FROM dbo.SegMenu WITH (UPDLOCK, HOLDLOCK) WHERE CodigoMenu = 'MOB_GER_REAPROBAR')
    INSERT dbo.SegMenu
        (IdMenuPadre, NombreMenu, Ruta, Icono, OrdenMenu, NivelMenu, EsVisible, EsActivo, EsNodoPrincipal, CodigoMenu, UsuarioCreacion, FechaCreacion)
    VALUES
        (@Padre, N'Gerencia: re-aprobar pagos (móvil)', '/mobile/gerencia/reaprobar', 'Smartphone',
         (SELECT ISNULL(MAX(OrdenMenu), 0) + 1 FROM dbo.SegMenu WHERE IdMenuPadre = @Padre),
         (SELECT ISNULL(NivelMenu, 2) + 1 FROM dbo.SegMenu WHERE IdMenu = @Padre), 0, 1, 0, 'MOB_GER_REAPROBAR', 'MIGRACION', GETDATE());

COMMIT;

-- Verificacion
SELECT CodigoApp, Nombre, CargosPermitidos, EsActivo FROM dbo.SegApp WHERE CodigoApp = 'MOB_GERENCIA';
SELECT r.IdRol, r.NombreRol, ra.CodigoApp, ra.EsActivo FROM dbo.SegRolApp ra JOIN dbo.SegRol r ON r.IdRol = ra.IdRol WHERE ra.CodigoApp = 'MOB_GERENCIA';
SELECT IdMenu, CodigoMenu, NombreMenu, EsVisible, EsActivo FROM dbo.SegMenu WHERE CodigoMenu LIKE 'MOB_GER_%';

-- Para dar el perfil a un usuario (reemplace XXXX por el IdUsuario, en mayusculas como en Usuario.IdUsuario):
/*
DECLARE @IdPerfilRol INT = (SELECT pr.IdPerfilRol FROM dbo.SegPerfilRol pr
    JOIN dbo.SegPerfil p ON p.IdPerfil = pr.IdPerfil AND p.NombrePerfil = N'GERENCIA MOVIL'
    JOIN dbo.SegRol r ON r.IdRol = pr.IdRol AND r.NombreRol = N'GERENCIA MOVIL');
IF NOT EXISTS (SELECT 1 FROM dbo.SegUsuarioPerfilRol WHERE IdUsuario = N'XXXX' AND IdPerfilRol = @IdPerfilRol)
    INSERT dbo.SegUsuarioPerfilRol (IdUsuario, IdPerfilRol, EsActivo, UsuarioCreacion, FechaCreacion) VALUES (N'XXXX', @IdPerfilRol, 1, N'MIGRACION', GETDATE());
ELSE UPDATE dbo.SegUsuarioPerfilRol SET EsActivo = 1 WHERE IdUsuario = N'XXXX' AND IdPerfilRol = @IdPerfilRol;
*/
