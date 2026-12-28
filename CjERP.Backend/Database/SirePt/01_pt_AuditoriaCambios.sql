/* 01_pt_AuditoriaCambios.sql (T&S): tabla y SP de auditoria de cambios. Idempotente. */
IF OBJECT_ID(N'dbo.pt_AuditoriaCambios', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.pt_AuditoriaCambios
    (
        IdAuditoria   BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT PK_pt_AuditoriaCambios PRIMARY KEY,
        Modulo        VARCHAR(60)   NOT NULL,
        Entidad       VARCHAR(100)  NOT NULL,
        IdRegistro    VARCHAR(200)  NOT NULL,
        Accion        VARCHAR(30)   NOT NULL,
        Seccion       VARCHAR(100)  NULL,
        Campo         VARCHAR(100)  NOT NULL,
        ValorAnterior NVARCHAR(MAX) NULL,
        ValorNuevo    NVARCHAR(MAX) NULL,
        UsuarioAccion VARCHAR(100)  NOT NULL,
        FechaAccion   DATETIME2(0)  NOT NULL CONSTRAINT DF_pt_AuditoriaCambios_Fecha DEFAULT (SYSDATETIME()),
        Observacion   NVARCHAR(500) NULL
    );
    CREATE INDEX IX_pt_AuditoriaCambios_Entidad ON dbo.pt_AuditoriaCambios (Modulo, Entidad, IdRegistro);
END;
GO
CREATE OR ALTER PROCEDURE dbo.sp_pt_AuditoriaCambios_Registrar
    @Modulo VARCHAR(60), @Entidad VARCHAR(100), @IdRegistro VARCHAR(200), @Accion VARCHAR(30),
    @Seccion VARCHAR(100) = NULL, @Campo VARCHAR(100), @ValorAnterior NVARCHAR(MAX) = NULL,
    @ValorNuevo NVARCHAR(MAX) = NULL, @UsuarioAccion VARCHAR(100), @Observacion NVARCHAR(500) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    INSERT INTO dbo.pt_AuditoriaCambios (Modulo, Entidad, IdRegistro, Accion, Seccion, Campo, ValorAnterior, ValorNuevo, UsuarioAccion, Observacion)
    VALUES (@Modulo, @Entidad, @IdRegistro, @Accion, @Seccion, @Campo, @ValorAnterior, @ValorNuevo, @UsuarioAccion, @Observacion);
END;
GO
