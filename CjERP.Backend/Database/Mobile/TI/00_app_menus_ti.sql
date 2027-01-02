-- App movil TI (MOB_TI): aplicacion, rol/perfil de pertenencia y menu de inicio.
-- PV: NO ejecutado en la BD real. Revisar antes de correr. Idempotente. Requiere Database/Seguridad/02_SegApp_SegRolApp.sql.
--
-- Login: el unico del sistema (POST /api/auth/login con app = MOB_TI): usuario y clave de dbo.Usuario.
-- El rol "TI MOVIL" da PERTENENCIA a la app; la opcion MOB_TI_INICIO se da por PERMISO INDIVIDUAL por empleado
-- (Seguridad / Permisos de acciones: tipo "menu", clave = CodigoMenu, Ver). Cargo permitido: 50 (empleados).
--
-- Dar acceso a un usuario: 1) asignarle el perfil "TI MOVIL" en Seguridad / usuario-perfil-rol (agrega, no reemplaza el rol web);
-- 2) darle el menu MOB_TI_INICIO (Ver) en Seguridad / Permisos de acciones.
SET XACT_ABORT ON;
BEGIN TRANSACTION;

IF OBJECT_ID(N'dbo.SegApp', N'U') IS NULL OR OBJECT_ID(N'dbo.SegRolApp', N'U') IS NULL
    THROW 50040, 'Faltan SegApp / SegRolApp: ejecute primero Database/Seguridad/02_SegApp_SegRolApp.sql.', 1;

IF NOT EXISTS (SELECT 1 FROM dbo.SegApp WITH (UPDLOCK, HOLDLOCK) WHERE CodigoApp = 'MOB_TI')
    INSERT dbo.SegApp (CodigoApp, Nombre, CargosPermitidos) VALUES ('MOB_TI', N'TI (Tecnologias de la Informacion)', '50');
ELSE
    UPDATE dbo.SegApp SET EsActivo = 1 WHERE CodigoApp = 'MOB_TI';

IF NOT EXISTS (SELECT 1 FROM dbo.SegRol WITH (UPDLOCK, HOLDLOCK) WHERE NombreRol = N'TI MOVIL')
    INSERT dbo.SegRol (NombreRol, Descripcion, EsActivo, UsuarioCreacion, FechaCreacion)
    VALUES (N'TI MOVIL', N'pertenencia a la app movil TI (las opciones se dan por permiso individual)', 1, N'MIGRACION', GETDATE());
DECLARE @IdRol INT = (SELECT TOP (1) IdRol FROM dbo.SegRol WHERE NombreRol = N'TI MOVIL' ORDER BY IdRol);

IF NOT EXISTS (SELECT 1 FROM dbo.SegRolApp WHERE IdRol = @IdRol AND CodigoApp = 'MOB_TI')
    INSERT dbo.SegRolApp (IdRol, CodigoApp, EsActivo, FechaCreacion) VALUES (@IdRol, 'MOB_TI', 1, GETDATE());
ELSE
    UPDATE dbo.SegRolApp SET EsActivo = 1 WHERE IdRol = @IdRol AND CodigoApp = 'MOB_TI';

IF NOT EXISTS (SELECT 1 FROM dbo.SegPerfil WITH (UPDLOCK, HOLDLOCK) WHERE NombrePerfil = N'TI MOVIL')
    INSERT dbo.SegPerfil (NombrePerfil, Descripcion, EsActivo, UsuarioCreacion, FechaCreacion)
    VALUES (N'TI MOVIL', N'Perfil para entrar a la app movil TI', 1, N'MIGRACION', GETDATE());
DECLARE @IdPerfil INT = (SELECT TOP (1) IdPerfil FROM dbo.SegPerfil WHERE NombrePerfil = N'TI MOVIL' ORDER BY IdPerfil);

IF NOT EXISTS (SELECT 1 FROM dbo.SegPerfilRol WHERE IdPerfil = @IdPerfil AND IdRol = @IdRol)
    INSERT dbo.SegPerfilRol (IdPerfil, IdRol, EsActivo, UsuarioCreacion, FechaCreacion) VALUES (@IdPerfil, @IdRol, 1, N'MIGRACION', GETDATE());
ELSE
    UPDATE dbo.SegPerfilRol SET EsActivo = 1 WHERE IdPerfil = @IdPerfil AND IdRol = @IdRol;

-- Menu (padre de referencia: Mantenimiento / Sistemas, como rptwup)
DECLARE @Padre INT = (
    SELECT TOP (1) IdMenuPadre FROM dbo.SegMenu
    WHERE Ruta = '/mantenimiento/sistemas/rptwup' AND EsActivo = 1
    ORDER BY IdMenu
);
IF @Padre IS NULL
    THROW 50041, 'No se encontro el menu de referencia rptwup (padre Mantenimiento / Sistemas).', 1;

IF NOT EXISTS (SELECT 1 FROM dbo.SegMenu WITH (UPDLOCK, HOLDLOCK) WHERE CodigoMenu = 'MOB_TI_INICIO')
    INSERT dbo.SegMenu
        (IdMenuPadre, NombreMenu, Ruta, Icono, OrdenMenu, NivelMenu, EsVisible, EsActivo, EsNodoPrincipal, CodigoMenu, UsuarioCreacion, FechaCreacion)
    VALUES
        (@Padre, N'TI: inicio (móvil)', '/mobile/ti/inicio', 'Smartphone',
         (SELECT ISNULL(MAX(OrdenMenu), 0) + 1 FROM dbo.SegMenu WHERE IdMenuPadre = @Padre),
         (SELECT ISNULL(NivelMenu, 2) + 1 FROM dbo.SegMenu WHERE IdMenu = @Padre), 0, 1, 0, 'MOB_TI_INICIO', 'MIGRACION', GETDATE());

COMMIT;

SELECT CodigoApp, Nombre, CargosPermitidos, EsActivo FROM dbo.SegApp WHERE CodigoApp = 'MOB_TI';
SELECT IdMenu, CodigoMenu, NombreMenu, EsVisible, EsActivo FROM dbo.SegMenu WHERE CodigoMenu = 'MOB_TI_INICIO';
