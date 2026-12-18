-- Registra en el menu la pagina /logistica/gestionequipos/guiaremision (Guia de Remision Electronica, SUNAT).
-- La asignacion a perfiles y roles se realiza desde Seguridad / Menu (este script no otorga permisos).
-- Idempotente. NO NECESARIO en JC_Db: el 2026-12-17 se creo a mano el menu IdMenu 256 'Guia Remision' (padre 117), por lo que este script no inserta nada.
-- Padre: el de cualquier pagina activa de /logistica/gestionequipos/ (en JC_Db el menu 'recojo' ya no esta activo).
SET XACT_ABORT ON;
BEGIN TRANSACTION;

DECLARE @Padre INT = (
    SELECT TOP (1) IdMenuPadre FROM dbo.SegMenu
    WHERE Ruta LIKE '/logistica/gestionequipos/%' AND EsActivo=1 AND IdMenuPadre IS NOT NULL
    ORDER BY IdMenu
);
IF @Padre IS NULL
    THROW 50001, 'No se encontro ninguna pagina activa bajo /logistica/gestionequipos/. Registre la pagina bajo Logistica desde Seguridad / Menu.', 1;

IF NOT EXISTS (SELECT 1 FROM dbo.SegMenu WITH (UPDLOCK, HOLDLOCK) WHERE Ruta='/logistica/gestionequipos/guiaremision')
    INSERT dbo.SegMenu
        (IdMenuPadre, NombreMenu, Ruta, Icono, OrdenMenu, NivelMenu, EsVisible, EsActivo, EsNodoPrincipal, CodigoMenu, UsuarioCreacion, FechaCreacion)
    VALUES
        (@Padre, N'Guia de remision electronica', '/logistica/gestionequipos/guiaremision', 'FileText',
         (SELECT ISNULL(MAX(OrdenMenu),0)+1 FROM dbo.SegMenu WHERE IdMenuPadre=@Padre),
         3, 1, 1, 0, 'LOG_EQUIPOS_GRE', 'MIGRACION', GETDATE());

COMMIT;
