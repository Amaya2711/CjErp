-- App movil GERENCIA: menus HORMIGA y % FICTICIO > 70 (se suman a MOB_GER_APROBAR y MOB_GER_REAPROBAR de 00_app_menus_gerencia.sql).
-- PV: NO ejecutado en la BD real. Revisar antes de correr. Idempotente. Requiere haber corrido 00_app_menus_gerencia.sql.
-- Igual que las demas opciones: NO otorga permisos. Cada opcion se da por PERMISO INDIVIDUAL por empleado
-- (Seguridad / Permisos de acciones, tipo "menu", clave = CodigoMenu): Ver = entrar y consultar; Ejecutar = aprobar / rechazar / observar / regularizar.
SET XACT_ABORT ON;
BEGIN TRANSACTION;

DECLARE @Padre INT = (SELECT TOP (1) IdMenuPadre FROM dbo.SegMenu WHERE CodigoMenu = 'MOB_GER_APROBAR' AND EsActivo = 1 ORDER BY IdMenu);
IF @Padre IS NULL
    THROW 50042, 'No existe el menu MOB_GER_APROBAR: ejecute primero 00_app_menus_gerencia.sql.', 1;

IF NOT EXISTS (SELECT 1 FROM dbo.SegMenu WITH (UPDLOCK, HOLDLOCK) WHERE CodigoMenu = 'MOB_GER_HORMIGA')
    INSERT dbo.SegMenu
        (IdMenuPadre, NombreMenu, Ruta, Icono, OrdenMenu, NivelMenu, EsVisible, EsActivo, EsNodoPrincipal, CodigoMenu, UsuarioCreacion, FechaCreacion)
    VALUES
        (@Padre, N'Gerencia: hormiga (móvil)', '/mobile/gerencia/hormiga', 'Smartphone',
         (SELECT ISNULL(MAX(OrdenMenu), 0) + 1 FROM dbo.SegMenu WHERE IdMenuPadre = @Padre),
         (SELECT ISNULL(NivelMenu, 2) + 1 FROM dbo.SegMenu WHERE IdMenu = @Padre), 0, 1, 0, 'MOB_GER_HORMIGA', 'MIGRACION', GETDATE());

IF NOT EXISTS (SELECT 1 FROM dbo.SegMenu WITH (UPDLOCK, HOLDLOCK) WHERE CodigoMenu = 'MOB_GER_FICTICIO')
    INSERT dbo.SegMenu
        (IdMenuPadre, NombreMenu, Ruta, Icono, OrdenMenu, NivelMenu, EsVisible, EsActivo, EsNodoPrincipal, CodigoMenu, UsuarioCreacion, FechaCreacion)
    VALUES
        (@Padre, N'Gerencia: % Ficticio > 70 (móvil)', '/mobile/gerencia/ficticio', 'Smartphone',
         (SELECT ISNULL(MAX(OrdenMenu), 0) + 1 FROM dbo.SegMenu WHERE IdMenuPadre = @Padre),
         (SELECT ISNULL(NivelMenu, 2) + 1 FROM dbo.SegMenu WHERE IdMenu = @Padre), 0, 1, 0, 'MOB_GER_FICTICIO', 'MIGRACION', GETDATE());

COMMIT;

-- Verificacion
SELECT IdMenu, CodigoMenu, NombreMenu, EsVisible, EsActivo FROM dbo.SegMenu WHERE CodigoMenu LIKE 'MOB_GER_%' ORDER BY IdMenu;
