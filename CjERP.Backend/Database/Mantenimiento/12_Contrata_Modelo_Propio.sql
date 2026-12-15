/* /*
  Contratas - modelo propio (reemplaza el diseño del script 10).
  ESTADO: NO EJECUTADO (PV). Idempotente. Requiere que el script 10 ya esté ejecutado (o no): ambos casos se manejan.

  Decisión (2026-12-14): las personas contrata y las contratistas NO van en dbo.Constante ni en dbo.EmpleadoCj
  porque cambian cada mes. Cada una tiene su tabla; lo mensual se registra en ContrataPeriodo.
    dbo.ContrataContratista : empresa/persona que provee a las contratas (catálogo propio).
    dbo.ContrataPersona     : personas contrata. IdEmpleadoCj queda NULL hasta que alguien reciba acceso
                              (marcación, app móvil); en ese momento se crea su fila en EmpleadoCj y se enlaza aquí.
    dbo.ContrataPeriodo     : una fila por persona y mes (yyyyMM): contratista, cliente, proyecto y site.

  ContrataPeriodo del script 10 apuntaba a EmpleadoCj: se recrea SOLO si está vacía. Si tiene filas el script
  aborta sin tocar nada (migrar a mano esas filas).
*/
SET NOCOUNT ON;
SET XACT_ABORT ON;

IF OBJECT_ID(N'dbo.ContrataPeriodo', N'U') IS NOT NULL
   AND COL_LENGTH(N'dbo.ContrataPeriodo', N'IdContrata') IS NULL
   AND EXISTS (SELECT 1 FROM dbo.ContrataPeriodo)
BEGIN
    RAISERROR('ContrataPeriodo (diseño anterior) tiene filas: migrarlas manualmente antes de ejecutar este script.', 16, 1);
    SET NOEXEC ON;
END;
GO

IF OBJECT_ID(N'dbo.ContrataContratista', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.ContrataContratista
    (
        IdContratista INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_ContrataContratista PRIMARY KEY,
        Nombre        NVARCHAR(200) NOT NULL,
        NroDocumento  VARCHAR(20) NULL,                   -- RUC o DNI
        Telefono      VARCHAR(30) NULL,
        Correo        NVARCHAR(150) NULL,
        Estado        BIT NOT NULL CONSTRAINT DF_ContrataContratista_Estado DEFAULT (1),
        UsuarioCre    NVARCHAR(50) NOT NULL,
        FechaCre      DATETIME2(0) NOT NULL CONSTRAINT DF_ContrataContratista_FecCre DEFAULT (SYSDATETIME()),
        UsuarioMod    NVARCHAR(50) NULL,
        FechaMod      DATETIME2(0) NULL
    );
    CREATE UNIQUE INDEX UX_ContrataContratista_Nombre ON dbo.ContrataContratista (Nombre);
    CREATE UNIQUE INDEX UX_ContrataContratista_Doc ON dbo.ContrataContratista (NroDocumento) WHERE NroDocumento IS NOT NULL;
END;
GO

IF OBJECT_ID(N'dbo.ContrataPersona', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.ContrataPersona
    (
        IdContrata     INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_ContrataPersona PRIMARY KEY,
        NombreContrata NVARCHAR(200) NOT NULL,
        IdDocumento    INT NULL,                          -- Constante TIPO_DOC (Correlativo)
        NroDocumento   VARCHAR(20) NOT NULL,
        Telefono       VARCHAR(30) NULL,
        Correo         NVARCHAR(150) NULL,
        Direccion      NVARCHAR(250) NULL,
        IdEmpleadoCj   INT NULL CONSTRAINT FK_ContrataPersona_EmpleadoCj REFERENCES dbo.EmpleadoCj (IdEmpleado),
        Estado         BIT NOT NULL CONSTRAINT DF_ContrataPersona_Estado DEFAULT (1),
        UsuarioCre     NVARCHAR(50) NOT NULL,
        FechaCre       DATETIME2(0) NOT NULL CONSTRAINT DF_ContrataPersona_FecCre DEFAULT (SYSDATETIME()),
        UsuarioMod     NVARCHAR(50) NULL,
        FechaMod       DATETIME2(0) NULL
    );
    CREATE UNIQUE INDEX UX_ContrataPersona_Doc ON dbo.ContrataPersona (NroDocumento);
END;
GO

IF OBJECT_ID(N'dbo.ContrataPeriodo', N'U') IS NOT NULL AND COL_LENGTH(N'dbo.ContrataPeriodo', N'IdContrata') IS NULL
    DROP TABLE dbo.ContrataPeriodo;   -- diseño anterior (vacía: validado arriba)
GO

IF OBJECT_ID(N'dbo.ContrataPeriodo', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.ContrataPeriodo
    (
        IdContrataPeriodo INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_ContrataPeriodo PRIMARY KEY,
        IdContrata        INT NOT NULL CONSTRAINT FK_ContrataPeriodo_Persona REFERENCES dbo.ContrataPersona (IdContrata),
        Periodo           INT NOT NULL,                  -- yyyyMM
        IdContratista     INT NULL CONSTRAINT FK_ContrataPeriodo_Contratista REFERENCES dbo.ContrataContratista (IdContratista),
        IdClienteCj       INT NULL,                      -- Constante CLIENTE_CJ
        Proyecto          NVARCHAR(200) NULL,
        Site              NVARCHAR(200) NULL,
        Observacion       NVARCHAR(500) NULL,
        UsuarioCre        NVARCHAR(50) NOT NULL,
        FechaCre          DATETIME2(0) NOT NULL CONSTRAINT DF_ContrataPeriodo_FecCre DEFAULT (SYSDATETIME()),
        UsuarioMod        NVARCHAR(50) NULL,
        FechaMod          DATETIME2(0) NULL,
        CONSTRAINT CK_ContrataPeriodo_Periodo CHECK (Periodo BETWEEN 200001 AND 209912 AND Periodo % 100 BETWEEN 1 AND 12),
        CONSTRAINT UQ_ContrataPeriodo UNIQUE (IdContrata, Periodo)
    );
    CREATE INDEX IX_ContrataPeriodo_Periodo ON dbo.ContrataPeriodo (Periodo, IdContratista);
END;
GO
SET NOEXEC OFF;
 */