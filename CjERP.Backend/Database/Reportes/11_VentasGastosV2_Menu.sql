-- Registra en el menu la pagina /reportes/gerencial/ventasgastos_v2 (Ventas vs Gastos vs Compras SIRE).
-- PV: NO ejecutado en la BD real. La asignacion a perfiles y roles se hace desde Seguridad / Menu (este script no otorga permisos).
-- Idempotente: no duplica si la ruta ya existe. Usa como referencia el menu de /reportes/gerencial/ventasgastos.
SET XACT_ABORT ON;
BEGIN TRANSACTION;

DECLARE @Padre INT = (
    SELECT TOP (1) IdMenuPadre FROM dbo.SegMenu
    WHERE Ruta='/reportes/gerencial/ventasgastos' AND EsActivo=1
    ORDER BY IdMenu
);
IF @Padre IS NULL
    THROW 50001, 'No se encontro el menu de referencia ventasgastos. Registre la pagina desde Seguridad / Menu.', 1;

IF NOT EXISTS (SELECT 1 FROM dbo.SegMenu WITH (UPDLOCK, HOLDLOCK) WHERE Ruta='/reportes/gerencial/ventasgastos_v2')
    INSERT dbo.SegMenu
        (IdMenuPadre, NombreMenu, Ruta, Icono, OrdenMenu, NivelMenu, EsVisible, EsActivo, EsNodoPrincipal, CodigoMenu, UsuarioCreacion, FechaCreacion)
    VALUES
        (@Padre, N'Ventas vs Gastos vs Compras', '/reportes/gerencial/ventasgastos_v2', 'BarChart',
         (SELECT ISNULL(MAX(OrdenMenu),0)+1 FROM dbo.SegMenu WHERE IdMenuPadre=@Padre),
         3, 1, 1, 0, 'REP_VENTASGASTOS_V2', 'MIGRACION', GETDATE());

COMMIT;
