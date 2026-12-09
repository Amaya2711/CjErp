-- Registra en el menu la pagina /mantenimiento/sistemas/rptsunat (descarga automatica SIRE de SUNAT).
-- PV: NO ejecutado en la BD real. La asignacion a perfiles y roles se hace desde Seguridad / Menu (este script no otorga permisos).
-- Idempotente: no duplica si la ruta ya existe.
SET XACT_ABORT ON;
BEGIN TRANSACTION;

DECLARE @Padre INT = (
    SELECT TOP (1) IdMenuPadre FROM dbo.SegMenu
    WHERE Ruta='/mantenimiento/sistemas/rptwup_v1' AND EsActivo=1
    ORDER BY IdMenu
);
IF @Padre IS NULL
    THROW 50001, 'No se encontro el menu de referencia rptwup_v1. Registre la pagina bajo Mantenimiento / Sistemas desde Seguridad / Menu.', 1;

IF NOT EXISTS (SELECT 1 FROM dbo.SegMenu WITH (UPDLOCK, HOLDLOCK) WHERE Ruta='/mantenimiento/sistemas/rptsunat')
    INSERT dbo.SegMenu
        (IdMenuPadre, NombreMenu, Ruta, Icono, OrdenMenu, NivelMenu, EsVisible, EsActivo, EsNodoPrincipal, CodigoMenu, UsuarioCreacion, FechaCreacion)
    VALUES
        (@Padre, N'SUNAT (SIRE) automatico', '/mantenimiento/sistemas/rptsunat', 'Download',
         (SELECT ISNULL(MAX(OrdenMenu),0)+1 FROM dbo.SegMenu WHERE IdMenuPadre=@Padre),
         3, 1, 1, 0, 'MAN_RPTSUNAT', 'MIGRACION', GETDATE());

COMMIT;
