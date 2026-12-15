-- Registra en el menú la página /mantenimiento/contrata (CRUD de contratas, EmpleadoCj.IdCargo = 52).
-- ESTADO: NO EJECUTADO (PV). Los permisos a perfiles/roles se asignan desde Seguridad / Menú.
-- Idempotente. Se registra bajo el mismo padre que /mantenimiento/externo.
SET XACT_ABORT ON;
BEGIN TRANSACTION;

DECLARE @Padre INT = (
    SELECT TOP (1) IdMenuPadre FROM dbo.SegMenu
    WHERE Ruta='/mantenimiento/externo' AND EsActivo=1
    ORDER BY IdMenu
);
IF @Padre IS NULL
    THROW 50001, 'No se encontró el menú de referencia /mantenimiento/externo. Registre la página desde Seguridad / Menú.', 1;

IF NOT EXISTS (SELECT 1 FROM dbo.SegMenu WITH (UPDLOCK, HOLDLOCK) WHERE Ruta='/mantenimiento/contrata')
    INSERT dbo.SegMenu
        (IdMenuPadre, NombreMenu, Ruta, Icono, OrdenMenu, NivelMenu, EsVisible, EsActivo, EsNodoPrincipal, CodigoMenu, UsuarioCreacion, FechaCreacion)
    VALUES
        (@Padre, N'Contrata', '/mantenimiento/contrata', 'Users',
         (SELECT ISNULL(MAX(OrdenMenu),0)+1 FROM dbo.SegMenu WHERE IdMenuPadre=@Padre),
         3, 1, 1, 0, 'MANT_CONTRATA', 'MIGRACION', GETDATE());

COMMIT;
