-- Menu de la app movil de logistica para EXCEDENTE (CodigoMenu = MOB_LOG_EXCEDENTES). Solo crea el menu.
-- El permiso se da por EMPLEADO en Seguridad / Permisos de acciones (tipo menu, accion MOB_LOG_EXCEDENTES, Ver + Ejecutar): la app y el servidor
-- usan solo el permiso individual para los menus MOB_LOG_*. EsVisible = 0: no aparece en el menu del ERP web. Idempotente. PV: no ejecutado.
SET XACT_ABORT ON;
BEGIN TRANSACTION;

DECLARE @Padre INT = (
    SELECT TOP (1) IdMenu FROM dbo.SegMenu
    WHERE CodigoMenu = 'LOG_GESTION EQUIPOS' AND EsActivo = 1
    ORDER BY IdMenu
);
IF @Padre IS NULL
    THROW 50001, 'No se encontro el menu padre LOG_GESTION EQUIPOS.', 1;

IF NOT EXISTS (SELECT 1 FROM dbo.SegMenu WITH (UPDLOCK, HOLDLOCK) WHERE CodigoMenu = 'MOB_LOG_EXCEDENTES')
    INSERT dbo.SegMenu
        (IdMenuPadre, NombreMenu, Ruta, Icono, OrdenMenu, NivelMenu, EsVisible, EsActivo, EsNodoPrincipal, CodigoMenu, UsuarioCreacion, FechaCreacion)
    VALUES
        (@Padre, N'Excedentes de logística (móvil)', '/mobile/logistica/excedentes', 'Smartphone',
         (SELECT ISNULL(MAX(OrdenMenu), 0) + 1 FROM dbo.SegMenu WHERE IdMenuPadre = @Padre),
         (SELECT ISNULL(NivelMenu, 2) + 1 FROM dbo.SegMenu WHERE IdMenu = @Padre), 0, 1, 0, 'MOB_LOG_EXCEDENTES', 'MIGRACION', GETDATE());

COMMIT;

SELECT IdMenu, CodigoMenu, NombreMenu, EsActivo FROM dbo.SegMenu WHERE CodigoMenu = 'MOB_LOG_EXCEDENTES';
