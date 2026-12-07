-- Registra en el menu la pagina /planta/principal (Planta: solicitud y seguimiento de materiales de planta), si aun no existe.
-- La ruta ya estaba en el router (pagina vacia); si el menu ya la tiene este script no hace nada. Permisos: Seguridad / Menu.
-- Se registra bajo el mismo padre que /planta/epps. PV: no ejecutado en la BD real.
SET XACT_ABORT ON;
BEGIN TRANSACTION;

DECLARE @Padre INT = (SELECT TOP (1) IdMenuPadre FROM dbo.SegMenu WHERE Ruta='/planta/epps' AND EsActivo=1 ORDER BY IdMenu);
IF @Padre IS NULL
    THROW 50001, 'No se encontro el menu de referencia /planta/epps. Registre la pagina bajo Planta desde Seguridad / Menu.', 1;

IF NOT EXISTS (SELECT 1 FROM dbo.SegMenu WITH (UPDLOCK, HOLDLOCK) WHERE Ruta='/planta/principal')
    INSERT dbo.SegMenu
        (IdMenuPadre, NombreMenu, Ruta, Icono, OrdenMenu, NivelMenu, EsVisible, EsActivo, EsNodoPrincipal, CodigoMenu, UsuarioCreacion, FechaCreacion)
    VALUES
        (@Padre, N'Planta', '/planta/principal', 'Factory',
         (SELECT ISNULL(MAX(OrdenMenu),0)+1 FROM dbo.SegMenu WHERE IdMenuPadre=@Padre),
         3, 1, 1, 0, 'PLANTA_PRINCIPAL', 'MIGRACION', GETDATE());

COMMIT;
