-- Menu de la app movil de logistica para X ENVIAR (CodigoMenu = MOB_LOG_ENVIOS) (solo el menu).
-- Mismo patron que 00_menu_mobile_despachos.sql + 01_permiso_rol_despachador_movil.sql, en un solo script.
-- EsVisible = 0: no aparece en el menu del ERP web; solo lo consume la app movil (por eso no sale en Seguridad / Menu).
-- Solo crea el menu. Los permisos (Ver + Editar) se dan en 03_rol_enviador_movil.sql. Idempotente.
SET XACT_ABORT ON;
BEGIN TRANSACTION;

DECLARE @Padre INT = (
    SELECT TOP (1) IdMenu FROM dbo.SegMenu
    WHERE CodigoMenu = 'LOG_GESTION EQUIPOS' AND EsActivo = 1
    ORDER BY IdMenu
);
IF @Padre IS NULL
    THROW 50001, 'No se encontro el menu padre LOG_GESTION EQUIPOS.', 1;

IF NOT EXISTS (SELECT 1 FROM dbo.SegMenu WITH (UPDLOCK, HOLDLOCK) WHERE CodigoMenu = 'MOB_LOG_ENVIOS')
    INSERT dbo.SegMenu
        (IdMenuPadre, NombreMenu, Ruta, Icono, OrdenMenu, NivelMenu, EsVisible, EsActivo, EsNodoPrincipal, CodigoMenu, UsuarioCreacion, FechaCreacion)
    VALUES
        (@Padre, N'Envíos de logística (móvil)', '/mobile/logistica/envios', 'Smartphone',
         (SELECT ISNULL(MAX(OrdenMenu), 0) + 1 FROM dbo.SegMenu WHERE IdMenuPadre = @Padre),
         (SELECT ISNULL(NivelMenu, 2) + 1 FROM dbo.SegMenu WHERE IdMenu = @Padre), 0, 1, 0, 'MOB_LOG_ENVIOS', 'MIGRACION', GETDATE());

-- Los permisos NO se dan aqui: van al rol propio ENVIADOR MOVIL (03_rol_enviador_movil.sql), para separar despachar de enviar.

COMMIT;

SELECT IdMenu, CodigoMenu, NombreMenu, EsActivo FROM dbo.SegMenu WHERE CodigoMenu = 'MOB_LOG_ENVIOS';
