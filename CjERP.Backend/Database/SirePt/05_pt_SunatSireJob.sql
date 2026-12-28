/* 01_pt_SunatSireJob.sql (T&S): configuracion e historial del job SIRE. Nace INACTIVO. Idempotente. */
IF OBJECT_ID(N'dbo.pt_SunatSireJobConfig', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.pt_SunatSireJobConfig
    (
        Id INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_pt_SunatSireJobConfig PRIMARY KEY,
        CodigoJob VARCHAR(100) NOT NULL CONSTRAINT UQ_pt_SunatSireJobConfig_Codigo UNIQUE,
        Activo BIT NOT NULL CONSTRAINT DF_pt_SunatSireJobConfig_Activo DEFAULT (0),
        HoraEjecucion VARCHAR(5) NOT NULL CONSTRAINT DF_pt_SunatSireJobConfig_Hora DEFAULT ('06:00'),
        CronExpression VARCHAR(100) NOT NULL CONSTRAINT DF_pt_SunatSireJobConfig_Cron DEFAULT ('0 6 * * *'),
        TimeZone VARCHAR(100) NOT NULL CONSTRAINT DF_pt_SunatSireJobConfig_TimeZone DEFAULT ('SA Pacific Standard Time'),
        UsuarioModificacion VARCHAR(200) NULL,
        FechaModificacion DATETIME2(0) NOT NULL CONSTRAINT DF_pt_SunatSireJobConfig_Fecha DEFAULT (SYSUTCDATETIME())
    );
END;
GO
IF NOT EXISTS (SELECT 1 FROM dbo.pt_SunatSireJobConfig WHERE CodigoJob = 'SUNAT_SIRE_VENTAS')
    INSERT INTO dbo.pt_SunatSireJobConfig (CodigoJob, Activo, HoraEjecucion, CronExpression, TimeZone)
    VALUES ('SUNAT_SIRE_VENTAS', 0, '06:00', '0 6 * * *', 'SA Pacific Standard Time');
GO
IF OBJECT_ID(N'dbo.pt_SunatSireJobLog', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.pt_SunatSireJobLog
    (
        Id BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT PK_pt_SunatSireJobLog PRIMARY KEY,
        TipoEjecucion VARCHAR(20) NOT NULL,
        Periodos VARCHAR(100) NOT NULL CONSTRAINT DF_pt_SunatSireJobLog_Per DEFAULT (''),
        CantidadRegistros INT NOT NULL CONSTRAINT DF_pt_SunatSireJobLog_Cant DEFAULT (0),
        CantidadNuevos INT NOT NULL CONSTRAINT DF_pt_SunatSireJobLog_Nue DEFAULT (0),
        CantidadExistentes INT NOT NULL CONSTRAINT DF_pt_SunatSireJobLog_Exi DEFAULT (0),
        CantidadInvalidos INT NOT NULL CONSTRAINT DF_pt_SunatSireJobLog_Inv DEFAULT (0),
        Estado VARCHAR(20) NOT NULL,
        FechaInicioEjecucion DATETIMEOFFSET(0) NOT NULL,
        FechaFinEjecucion DATETIMEOFFSET(0) NULL,
        DuracionSegundos INT NOT NULL CONSTRAINT DF_pt_SunatSireJobLog_Dur DEFAULT (0),
        Usuario VARCHAR(200) NULL,
        Mensaje NVARCHAR(1000) NULL,
        DetalleError NVARCHAR(MAX) NULL
    );
END;
GO
