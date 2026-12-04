-- Perfil ENVIADOR MOVIL: asocia el rol ENVIADOR MOVIL (solo MOB_LOG_ENVIOS: Ver + Editar) a un perfil asignable a usuarios.
-- Los usuarios reciben el perfil por SegUsuarioPerfilRol (pantalla de seguridad del ERP, o el bloque comentado del final).
-- NO se agrega el rol al perfil ADMIN (IdPerfil 8): ese perfil lo tienen 5 usuarios y todos pasarian a ver X ENVIAR.
-- Tambien borra la fila sobrante DESPACHADOR MOVIL | MOB_LOG_ENVIOS (quedo en Estado 0 tras 03; ya no concede nada).
-- Requiere 03_rol_enviador_movil.sql. Idempotente. PV: NO ejecutado.
SET XACT_ABORT ON;
BEGIN TRANSACTION;

DECLARE @IdRol INT = (SELECT TOP (1) IdRol FROM dbo.SegRol WHERE NombreRol = N'ENVIADOR MOVIL' ORDER BY IdRol);
IF @IdRol IS NULL THROW 50030, 'No existe el rol ENVIADOR MOVIL: ejecute primero 03_rol_enviador_movil.sql.', 1;

-- 1) Perfil
IF NOT EXISTS (SELECT 1 FROM dbo.SegPerfil WITH (UPDLOCK, HOLDLOCK) WHERE NombrePerfil = N'ENVIADOR MOVIL')
    INSERT dbo.SegPerfil (NombrePerfil, Descripcion, EsActivo, UsuarioCreacion, FechaCreacion)
    VALUES (N'ENVIADOR MOVIL', N'Perfil para registrar envios (guia de remision) en la app movil de logistica', 1, N'MIGRACION', GETDATE());
DECLARE @IdPerfil INT = (SELECT TOP (1) IdPerfil FROM dbo.SegPerfil WHERE NombrePerfil = N'ENVIADOR MOVIL' ORDER BY IdPerfil);

-- 2) Perfil <-> rol
IF NOT EXISTS (SELECT 1 FROM dbo.SegPerfilRol WHERE IdPerfil = @IdPerfil AND IdRol = @IdRol)
    INSERT dbo.SegPerfilRol (IdPerfil, IdRol, EsActivo, UsuarioCreacion, FechaCreacion) VALUES (@IdPerfil, @IdRol, 1, N'MIGRACION', GETDATE());
ELSE
    UPDATE dbo.SegPerfilRol SET EsActivo = 1 WHERE IdPerfil = @IdPerfil AND IdRol = @IdRol;

-- 3) Limpieza: permiso sobrante del rol DESPACHADOR MOVIL sobre MOB_LOG_ENVIOS
DECLARE @IdDespachador INT = (SELECT TOP (1) IdRol FROM dbo.SegRol WHERE NombreRol = N'DESPACHADOR MOVIL' ORDER BY IdRol);
DECLARE @IdMenuEnvios  INT = (SELECT TOP (1) IdMenu FROM dbo.SegMenu WHERE CodigoMenu = 'MOB_LOG_ENVIOS' AND EsActivo = 1 ORDER BY IdMenu);
IF @IdDespachador IS NOT NULL AND @IdMenuEnvios IS NOT NULL
BEGIN
    DELETE FROM dbo.SegRolMenuPermiso WHERE IdRol = @IdDespachador AND IdMenu = @IdMenuEnvios;
    DELETE FROM dbo.SegRolMenu        WHERE IdRol = @IdDespachador AND IdMenu = @IdMenuEnvios;
END;

COMMIT;

-- Para dar el perfil a un usuario (reemplace XXXX por el IdUsuario, en mayusculas como en Usuario.IdUsuario):
/*
DECLARE @IdPerfilRol INT = (SELECT pr.IdPerfilRol FROM dbo.SegPerfilRol pr
    JOIN dbo.SegPerfil p ON p.IdPerfil = pr.IdPerfil AND p.NombrePerfil = N'ENVIADOR MOVIL'
    JOIN dbo.SegRol r ON r.IdRol = pr.IdRol AND r.NombreRol = N'ENVIADOR MOVIL');
IF NOT EXISTS (SELECT 1 FROM dbo.SegUsuarioPerfilRol WHERE IdUsuario = N'XXXX' AND IdPerfilRol = @IdPerfilRol)
    INSERT dbo.SegUsuarioPerfilRol (IdUsuario, IdPerfilRol, EsActivo, UsuarioCreacion, FechaCreacion) VALUES (N'XXXX', @IdPerfilRol, 1, N'MIGRACION', GETDATE());
ELSE UPDATE dbo.SegUsuarioPerfilRol SET EsActivo = 1 WHERE IdUsuario = N'XXXX' AND IdPerfilRol = @IdPerfilRol;
*/

-- Verificacion: roles por perfil y permisos moviles
SELECT p.NombrePerfil, r.NombreRol, pr.EsActivo FROM dbo.SegPerfilRol pr
JOIN dbo.SegPerfil p ON p.IdPerfil = pr.IdPerfil JOIN dbo.SegRol r ON r.IdRol = pr.IdRol
WHERE r.NombreRol IN (N'ENVIADOR MOVIL', N'DESPACHADOR MOVIL');
SELECT r.NombreRol, m.CodigoMenu, rm.Estado, p.PuedeVer, p.PuedeEditar FROM dbo.SegRolMenu rm
JOIN dbo.SegRol r ON r.IdRol = rm.IdRol JOIN dbo.SegMenu m ON m.IdMenu = rm.IdMenu
LEFT JOIN dbo.SegRolMenuPermiso p ON p.IdRol = rm.IdRol AND p.IdMenu = rm.IdMenu
WHERE m.CodigoMenu LIKE 'MOB_LOG%' ORDER BY r.NombreRol, m.CodigoMenu;
