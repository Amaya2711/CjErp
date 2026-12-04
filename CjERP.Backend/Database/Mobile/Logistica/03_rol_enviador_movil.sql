-- Separa los permisos de la app movil de logistica: DESPACHAR y ENVIAR ya no comparten rol.
--   DESPACHADOR MOVIL (IdRol 9) -> solo MOB_LOG_DESPACHOS.
--   ENVIADOR MOVIL    (nuevo)   -> solo MOB_LOG_ENVIOS (Ver + Editar), ligado a la app MOB_LOGISTICA.
-- Un usuario que deba hacer ambas cosas recibe los dos roles (la app y el servidor suman los permisos de todos sus roles de la app).
-- Para las opciones futuras: crear el SegMenu (MOB_LOG_xxx) y un rol propio con este mismo patron.
-- Requiere 02_menu_mobile_envios.sql (el menu MOB_LOG_ENVIOS). Idempotente. PV: NO ejecutado.
-- Efecto: quien tenia solo el rol DESPACHADOR MOVIL deja de ver X ENVIAR (cambia en menos de 60 s, cache del servidor).
SET XACT_ABORT ON;
BEGIN TRANSACTION;

DECLARE @IdMenu INT = (SELECT TOP (1) IdMenu FROM dbo.SegMenu WHERE CodigoMenu = 'MOB_LOG_ENVIOS' AND EsActivo = 1 ORDER BY IdMenu);
IF @IdMenu IS NULL THROW 50011, 'No existe el menu MOB_LOG_ENVIOS: ejecute primero 02_menu_mobile_envios.sql.', 1;

-- 1) Rol ENVIADOR MOVIL
IF NOT EXISTS (SELECT 1 FROM dbo.SegRol WITH (UPDLOCK, HOLDLOCK) WHERE NombreRol = N'ENVIADOR MOVIL')
    INSERT dbo.SegRol (NombreRol, Descripcion, EsActivo, UsuarioCreacion, FechaCreacion)
    VALUES (N'ENVIADOR MOVIL', N'perfil de envios (guia de remision) para app movil de logistica', 1, N'MIGRACION', GETDATE());
DECLARE @IdEnviador INT = (SELECT TOP (1) IdRol FROM dbo.SegRol WHERE NombreRol = N'ENVIADOR MOVIL' ORDER BY IdRol);

-- 2) Ligado a la app movil
IF NOT EXISTS (SELECT 1 FROM dbo.SegRolApp WHERE IdRol = @IdEnviador AND CodigoApp = 'MOB_LOGISTICA')
    INSERT dbo.SegRolApp (IdRol, CodigoApp, EsActivo, FechaCreacion) VALUES (@IdEnviador, 'MOB_LOGISTICA', 1, GETDATE());
ELSE
    UPDATE dbo.SegRolApp SET EsActivo = 1 WHERE IdRol = @IdEnviador AND CodigoApp = 'MOB_LOGISTICA';

-- 3) Permisos del nuevo rol sobre MOB_LOG_ENVIOS: Ver (consultar, ver fotos, agencias) + Editar (registrar el envio, subir fotos)
IF NOT EXISTS (SELECT 1 FROM dbo.SegRolMenu WHERE IdRol = @IdEnviador AND IdMenu = @IdMenu)
    INSERT dbo.SegRolMenu (IdRol, IdMenu, Estado, UsuarioCreacion, FechaCreacion) VALUES (@IdEnviador, @IdMenu, 1, 'MIGRACION', GETDATE());
ELSE
    UPDATE dbo.SegRolMenu SET Estado = 1, UsuarioActualizacion = 'MIGRACION', FechaActualizacion = GETDATE() WHERE IdRol = @IdEnviador AND IdMenu = @IdMenu;
EXEC dbo.sp_SegRolMenuPermiso_Guardar @IdRol = @IdEnviador, @IdMenu = @IdMenu,
     @PuedeVer = 1, @PuedeCrear = 0, @PuedeEditar = 1, @PuedeEliminar = 0, @PuedeAprobar = 0, @PuedeExportar = 0, @Usuario = N'MIGRACION';

-- 4) Se retira MOB_LOG_ENVIOS del rol DESPACHADOR MOVIL
DECLARE @IdDespachador INT = (SELECT TOP (1) IdRol FROM dbo.SegRol WHERE NombreRol = N'DESPACHADOR MOVIL' ORDER BY IdRol);
IF @IdDespachador IS NOT NULL AND EXISTS (SELECT 1 FROM dbo.SegRolMenu WHERE IdRol = @IdDespachador AND IdMenu = @IdMenu)
BEGIN
    EXEC dbo.sp_SegRolMenuPermiso_Guardar @IdRol = @IdDespachador, @IdMenu = @IdMenu,
         @PuedeVer = 0, @PuedeCrear = 0, @PuedeEditar = 0, @PuedeEliminar = 0, @PuedeAprobar = 0, @PuedeExportar = 0, @Usuario = N'MIGRACION';
    UPDATE dbo.SegRolMenu SET Estado = 0, UsuarioActualizacion = 'MIGRACION', FechaActualizacion = GETDATE()
    WHERE IdRol = @IdDespachador AND IdMenu = @IdMenu;
END;

COMMIT;

-- Verificacion
SELECT r.NombreRol, m.CodigoMenu, rm.Estado AS EstadoRolMenu, p.PuedeVer, p.PuedeEditar
FROM dbo.SegRolMenu rm
JOIN dbo.SegRol r ON r.IdRol = rm.IdRol
JOIN dbo.SegMenu m ON m.IdMenu = rm.IdMenu
LEFT JOIN dbo.SegRolMenuPermiso p ON p.IdRol = rm.IdRol AND p.IdMenu = rm.IdMenu
WHERE m.CodigoMenu LIKE 'MOB_LOG%' ORDER BY r.NombreRol, m.CodigoMenu;
