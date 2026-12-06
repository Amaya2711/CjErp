-- Registra en el menu la pagina /finanzas/tesoreria/pagosbanco (pagos bancarios leidos desde correo).
-- PV: NO ejecutado en la BD real. La asignacion a perfiles y roles se hace desde Seguridad / Menu (este script no otorga permisos).
-- Idempotente: no duplica si la ruta ya existe.
SET XACT_ABORT ON;
BEGIN TRANSACTION;

DECLARE @Padre INT = (
    SELECT TOP (1) IdMenuPadre FROM dbo.SegMenu
    WHERE Ruta='/finanzas/tesoreria/pagos_v1' AND EsActivo=1
    ORDER BY IdMenu
);
IF @Padre IS NULL
    THROW 50001, 'No se encontro el menu de referencia pagos_v1. Registre la pagina bajo Finanzas / Tesoreria desde Seguridad / Menu.', 1;

IF NOT EXISTS (SELECT 1 FROM dbo.SegMenu WITH (UPDLOCK, HOLDLOCK) WHERE Ruta='/finanzas/tesoreria/pagosbanco')
    INSERT dbo.SegMenu
        (IdMenuPadre, NombreMenu, Ruta, Icono, OrdenMenu, NivelMenu, EsVisible, EsActivo, EsNodoPrincipal, CodigoMenu, UsuarioCreacion, FechaCreacion)
    VALUES
        (@Padre, N'Pagos bancarios (correo)', '/finanzas/tesoreria/pagosbanco', 'Mail',
         (SELECT ISNULL(MAX(OrdenMenu),0)+1 FROM dbo.SegMenu WHERE IdMenuPadre=@Padre),
         3, 1, 1, 0, 'TES_PAGOS_BANCO', 'MIGRACION', GETDATE());

COMMIT;
