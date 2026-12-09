/*
  Job diario SIRE de SUNAT (ventas / RVIE): configuracion e historial.
  Pagina: /mantenimiento/sistemas/rptsunat. Graba en dbo.CxcDocumentos (Finanzas/08) con la misma carga que la pantalla manual de SIRE.
  Las tablas tambien se crean solas desde SunatSireJobRepository.EnsureSchemaAsync; este script es la version versionada (debe coincidir).
  Idempotente. El job nace INACTIVO. PV: no ejecutado en la BD real.
*/
SET NOCOUNT ON;
GO

IF OBJECT_ID(N'dbo.SunatSireJobConfig', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.SunatSireJobConfig
    (
        Id INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_SunatSireJobConfig PRIMARY KEY,
        CodigoJob VARCHAR(100) NOT NULL CONSTRAINT UQ_SunatSireJobConfig_Codigo UNIQUE,
        Activo BIT NOT NULL CONSTRAINT DF_SunatSireJobConfig_Activo DEFAULT (0),
        HoraEjecucion VARCHAR(5) NOT NULL CONSTRAINT DF_SunatSireJobConfig_Hora DEFAULT ('06:00'),
        CronExpression VARCHAR(100) NOT NULL CONSTRAINT DF_SunatSireJobConfig_Cron DEFAULT ('0 6 * * *'),
        TimeZone VARCHAR(100) NOT NULL CONSTRAINT DF_SunatSireJobConfig_TimeZone DEFAULT ('SA Pacific Standard Time'),
        UsuarioModificacion VARCHAR(200) NULL,
        FechaModificacion DATETIME2(0) NOT NULL CONSTRAINT DF_SunatSireJobConfig_Fecha DEFAULT (SYSUTCDATETIME())
    );
END;
GO

IF NOT EXISTS (SELECT 1 FROM dbo.SunatSireJobConfig WHERE CodigoJob = 'SUNAT_SIRE_VENTAS')
    INSERT INTO dbo.SunatSireJobConfig (CodigoJob, Activo, HoraEjecucion, CronExpression, TimeZone)
    VALUES ('SUNAT_SIRE_VENTAS', 0, '06:00', '0 6 * * *', 'SA Pacific Standard Time');
GO

IF OBJECT_ID(N'dbo.SunatSireJobLog', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.SunatSireJobLog
    (
        Id BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT PK_SunatSireJobLog PRIMARY KEY,
        TipoEjecucion VARCHAR(20) NOT NULL,
        Periodos VARCHAR(100) NOT NULL CONSTRAINT DF_SunatSireJobLog_Per DEFAULT (''),
        CantidadRegistros INT NOT NULL CONSTRAINT DF_SunatSireJobLog_Cant DEFAULT (0),
        CantidadNuevos INT NOT NULL CONSTRAINT DF_SunatSireJobLog_Nue DEFAULT (0),
        CantidadExistentes INT NOT NULL CONSTRAINT DF_SunatSireJobLog_Exi DEFAULT (0),
        CantidadInvalidos INT NOT NULL CONSTRAINT DF_SunatSireJobLog_Inv DEFAULT (0),
        Estado VARCHAR(20) NOT NULL,
        FechaInicioEjecucion DATETIMEOFFSET(0) NOT NULL,
        FechaFinEjecucion DATETIMEOFFSET(0) NULL,
        DuracionSegundos INT NOT NULL CONSTRAINT DF_SunatSireJobLog_Dur DEFAULT (0),
        Usuario VARCHAR(200) NULL,
        Mensaje NVARCHAR(1000) NULL,
        DetalleError NVARCHAR(MAX) NULL
    );
END;
GO
