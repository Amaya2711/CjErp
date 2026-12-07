-- Cambio de clave del propio usuario (dashboard > Cambio de contrasena).
-- PV: NO ejecutado en la BD real. Revisar antes de correr. Idempotente (CREATE OR ALTER).
-- Devuelve una fila con Resultado: 1 = cambiada, 0 = clave anterior incorrecta, -1 = usuario no existe.
-- La clave sigue en texto plano NVARCHAR(10), igual que sp_ValidarUsuario.
CREATE OR ALTER PROCEDURE dbo.sp_Usuario_CambiarClave
    @pIdUsuario  NVARCHAR(50),
    @pClaveActual NVARCHAR(10),
    @pClaveNueva  NVARCHAR(10)
AS
BEGIN
    SET NOCOUNT ON;

    IF NOT EXISTS (SELECT 1 FROM dbo.Usuario WHERE IdUsuario = @pIdUsuario)
    BEGIN
        SELECT CAST(-1 AS INT) AS Resultado;
        RETURN;
    END;

    UPDATE dbo.Usuario
       SET Clave = @pClaveNueva
     WHERE IdUsuario = @pIdUsuario
       AND Clave = @pClaveActual;

    SELECT CASE WHEN @@ROWCOUNT > 0 THEN 1 ELSE 0 END AS Resultado;
END;
GO
