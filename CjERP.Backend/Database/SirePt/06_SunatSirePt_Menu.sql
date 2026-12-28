-- Registra en el menu la pagina /mantenimiento/sistemas/sire_pt (SIRE de la empresa reservada PT = T&S).
-- PV: NO ejecutado en la BD real. SIN permisos por defecto: asignar SOLO a quien deba verla desde Seguridad / Menu
-- (el backend de esa pantalla exige tener esta ruta en el menu del usuario; no hay acceso por rol administrativo).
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

IF NOT EXISTS (SELECT 1 FROM dbo.SegMenu WITH (UPDLOCK, HOLDLOCK) WHERE Ruta='/mantenimiento/sistemas/sire_pt')
    INSERT dbo.SegMenu
        (IdMenuPadre, NombreMenu, Ruta, Icono, OrdenMenu, NivelMenu, EsVisible, EsActivo, EsNodoPrincipal, CodigoMenu, UsuarioCreacion, FechaCreacion)
    VALUES
        (@Padre, N'SIRE PT', '/mantenimiento/sistemas/sire_pt', 'Download',
         (SELECT ISNULL(MAX(OrdenMenu),0)+1 FROM dbo.SegMenu WHERE IdMenuPadre=@Padre),
         3, 1, 1, 0, 'MAN_SIRE_PT', 'MIGRACION', GETDATE());

COMMIT;
