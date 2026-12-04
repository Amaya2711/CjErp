-- Elimina el rol ENVIADOR MOVIL creado por 03_rol_enviador_movil.sql (decision del usuario 2026-12-04: no se quiere un rol por opcion).
-- Verificado en solo lectura antes de escribirlo: ningun perfil lo usa (SegPerfilRol = 0) ni tiene acciones (SegRolMenuAccion = 0).
-- Tambien quita el perfil ENVIADOR MOVIL que creo el script 05 (IdPerfil 16, sin usuarios, verificado 2026-12-04 12:10) y su enlace SegPerfilRol.
-- Filas propias en SegRolApp, SegRolMenu y SegRolMenuPermiso, que se borran primero (FK_SegRolMenuPermiso_SegRol, FK_SegPerfilRol_Rol, FK_SegRolMenuAccion_Rol).
-- Se niega a borrar si algun usuario tiene ese perfil/rol. Idempotente. PV: NO ejecutado.
-- Despues, MOB_LOG_ENVIOS se concede por permiso individual de empleado (Seguridad / Permisos de acciones), que la app ya respeta.
SET XACT_ABORT ON;
BEGIN TRANSACTION;

DECLARE @IdRol INT = (SELECT TOP (1) IdRol FROM dbo.SegRol WHERE NombreRol = N'ENVIADOR MOVIL' ORDER BY IdRol);

IF @IdRol IS NOT NULL
BEGIN
    -- El script 05 creo el perfil ENVIADOR MOVIL y lo ligo al rol (SegPerfilRol). Se quita SOLO si nadie lo usa:
    -- sin usuarios asignados (SegUsuarioPerfilRol), sin menus propios (SegPerfilRolMenu) y sin otros roles en ese perfil.
    IF EXISTS (SELECT 1 FROM dbo.SegUsuarioPerfilRol upr JOIN dbo.SegPerfilRol pr ON pr.IdPerfilRol = upr.IdPerfilRol WHERE pr.IdRol = @IdRol)
        THROW 50020, 'Hay usuarios con el perfil/rol ENVIADOR MOVIL (SegUsuarioPerfilRol): quiteselo antes de eliminarlo.', 1;
    IF EXISTS (SELECT 1 FROM dbo.SegPerfilRolMenu WHERE IdRol = @IdRol)
        THROW 50022, 'El rol ENVIADOR MOVIL tiene menus en SegPerfilRolMenu: revise antes de eliminarlo.', 1;
    IF EXISTS (SELECT 1 FROM dbo.SegRolMenuAccion WHERE IdRol = @IdRol)
        THROW 50021, 'El rol ENVIADOR MOVIL tiene acciones en SegRolMenuAccion: revise antes de eliminarlo.', 1;

    DECLARE @Perfiles TABLE (IdPerfil INT PRIMARY KEY);
    INSERT @Perfiles SELECT DISTINCT IdPerfil FROM dbo.SegPerfilRol WHERE IdRol = @IdRol;

    DELETE FROM dbo.SegPerfilRol WHERE IdRol = @IdRol;

    -- Perfil ENVIADOR MOVIL: solo se borra si quedo sin roles (no se tocan perfiles como ADMIN)
    DELETE p FROM dbo.SegPerfil p
    WHERE p.NombrePerfil = N'ENVIADOR MOVIL'
      AND p.IdPerfil IN (SELECT IdPerfil FROM @Perfiles)
      AND NOT EXISTS (SELECT 1 FROM dbo.SegPerfilRol x WHERE x.IdPerfil = p.IdPerfil);

    DELETE FROM dbo.SegRolMenuPermiso WHERE IdRol = @IdRol;
    DELETE FROM dbo.SegRolMenu        WHERE IdRol = @IdRol;
    DELETE FROM dbo.SegRolApp         WHERE IdRol = @IdRol;
    DELETE FROM dbo.SegRol            WHERE IdRol = @IdRol;
END;

COMMIT;

-- Verificacion: ya no debe aparecer ENVIADOR MOVIL
SELECT r.NombreRol, m.CodigoMenu, rm.Estado AS EstadoRolMenu, p.PuedeVer, p.PuedeEditar
FROM dbo.SegRolMenu rm
JOIN dbo.SegRol r ON r.IdRol = rm.IdRol
JOIN dbo.SegMenu m ON m.IdMenu = rm.IdMenu
LEFT JOIN dbo.SegRolMenuPermiso p ON p.IdRol = rm.IdRol AND p.IdMenu = rm.IdMenu
WHERE m.CodigoMenu LIKE 'MOB_LOG%' ORDER BY r.NombreRol, m.CodigoMenu;
