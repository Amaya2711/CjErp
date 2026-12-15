/*
  SCTR - Paso 2: tablas del módulo (idempotente: solo crea lo que no existe; no toca datos).

  ESTADO: NO EJECUTADO (PV). Requiere revisión y autorización antes de correr en JC_Db.
  Orden de ejecución: 13 -> 14 -> 15 -> 16 -> 17 (18 = validación de solo lectura).

  Reglas de diseño:
    * El maestro de personas es dbo.EmpleadoCj. NO hay tabla de personas del módulo.
      Todas las tablas se relacionan con EmpleadoCj.IdEmpleado (INT NOT NULL, único: UQ_EmpleadoCj_IdEmpleado).
    * Las tablas transaccionales guardan los datos HISTÓRICOS de cada operación (cargo, tipo de personal,
      empresa, contratista) para que el historial SCTR no cambie si cambia la clasificación actual.
    * Documentos: el archivo vive en SharePoint (sitio CJ-PROYECTOS, ruta APLICATIVOS EXTERNOS/SCTR);
      SQL solo guarda metadatos y referencias.
    * Renovación = solicitud Tipo='RENOVACION' con IdSctrSolicitudOrigen (no hay tablas de renovación aparte).
    * Usuario/fecha de auditoría de registro en cada tabla; la auditoría de UPDATE de negocio la registra el
      backend con IAuditoriaCambiosService (sp_AuditoriaCambios_Registrar).
    * Montos (SctrDescuento) en la moneda real; no se convierten.
    * TipoPersonal: PROPIO (IdCargo 50), EXTERNO (51), CONTRATA (52).

  Tablas (12): SctrEmpleadoContrata, SctrDocumento, SctrEmpleadoDocumento, SctrSolicitud, SctrSolicitudDetalle,
               SctrPoliza, SctrPolizaEmpleado, SctrPolizaEmpleadoDocumento, SctrLoteBroker,
               SctrLoteBrokerDetalle, SctrDescuento, SctrIncidencia.
*/

SET NOCOUNT ON;

IF OBJECT_ID(N'dbo.EmpleadoCj', N'U') IS NULL
BEGIN
    RAISERROR('No existe dbo.EmpleadoCj. Script cancelado.', 16, 1);
    SET NOEXEC ON;
END;
GO

/* 1. Relación empleado (IdCargo 52) - contratista, con historial ------------------------------------ */
IF OBJECT_ID(N'dbo.SctrEmpleadoContrata', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.SctrEmpleadoContrata
    (
        IdSctrEmpleadoContrata INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_SctrEmpleadoContrata PRIMARY KEY,
        IdEmpleado             INT NOT NULL CONSTRAINT FK_SctrEmpleadoContrata_Empleado REFERENCES dbo.EmpleadoCj (IdEmpleado),
        IdContratista          INT NOT NULL,                       -- Constante.Campo = 'CONTRATISTA_SCTR' (Correlativo)
        FechaInicio            DATE NOT NULL,
        FechaFin               DATE NULL,
        Estado                 BIT NOT NULL CONSTRAINT DF_SctrEmpleadoContrata_Estado DEFAULT (1),
        IdUsuarioRegistro      NVARCHAR(50) NOT NULL,
        FechaRegistro          DATETIME2(0) NOT NULL CONSTRAINT DF_SctrEmpleadoContrata_Fec DEFAULT (SYSDATETIME()),
        CONSTRAINT CK_SctrEmpleadoContrata_Fechas CHECK (FechaFin IS NULL OR FechaFin >= FechaInicio)
    );
    -- Una sola contratista vigente por empleado.
    CREATE UNIQUE INDEX UX_SctrEmpleadoContrata_Vigente ON dbo.SctrEmpleadoContrata (IdEmpleado)
        WHERE Estado = 1 AND FechaFin IS NULL;
    CREATE INDEX IX_SctrEmpleadoContrata_Contratista ON dbo.SctrEmpleadoContrata (IdContratista, Estado);
END;
GO

/* 2. Documentos (metadatos; el archivo está en SharePoint) -------------------------------------------- */
IF OBJECT_ID(N'dbo.SctrDocumento', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.SctrDocumento
    (
        IdSctrDocumento  INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_SctrDocumento PRIMARY KEY,
        TipoDocumento    VARCHAR(30) NOT NULL,
        NombreArchivo    NVARCHAR(260) NOT NULL,
        RutaSharePoint   NVARCHAR(1000) NOT NULL,                  -- ruta/URL relativa en CJ-PROYECTOS
        SharePointItemId NVARCHAR(100) NULL,
        ContentType      NVARCHAR(100) NULL,
        TamanoBytes      BIGINT NULL,
        HashSha256       CHAR(64) NULL,
        VigenteDesde     DATE NULL,
        VigenteHasta     DATE NULL,
        Estado           BIT NOT NULL CONSTRAINT DF_SctrDocumento_Estado DEFAULT (1),
        UsuarioCre       NVARCHAR(50) NOT NULL,
        FechaCre         DATETIME2(0) NOT NULL CONSTRAINT DF_SctrDocumento_Fec DEFAULT (SYSDATETIME()),
        CONSTRAINT CK_SctrDocumento_Tipo CHECK (TipoDocumento IN
            ('DNI_FRONTAL','DNI_POSTERIOR','OTRO_IDENTIDAD','POLIZA_SALUD','POLIZA_PENSION',
             'CONSTANCIA_SALUD','CONSTANCIA_PENSION','LIQUIDACION','ENDOSO','OTRO')),
        CONSTRAINT CK_SctrDocumento_Vigencia CHECK (VigenteHasta IS NULL OR VigenteDesde IS NULL OR VigenteHasta >= VigenteDesde)
    );
    CREATE INDEX IX_SctrDocumento_Hash ON dbo.SctrDocumento (HashSha256) WHERE HashSha256 IS NOT NULL;
END;
GO

/* 3. Documentos de identidad por empleado (una vigente por tipo: no se duplica el DNI cada mes) ------- */
IF OBJECT_ID(N'dbo.SctrEmpleadoDocumento', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.SctrEmpleadoDocumento
    (
        IdSctrEmpleadoDocumento INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_SctrEmpleadoDocumento PRIMARY KEY,
        IdEmpleado      INT NOT NULL CONSTRAINT FK_SctrEmpleadoDocumento_Empleado REFERENCES dbo.EmpleadoCj (IdEmpleado),
        IdSctrDocumento INT NOT NULL CONSTRAINT FK_SctrEmpleadoDocumento_Doc REFERENCES dbo.SctrDocumento (IdSctrDocumento),
        TipoDocumento   VARCHAR(30) NOT NULL,
        VigenteDesde    DATE NOT NULL CONSTRAINT DF_SctrEmpleadoDocumento_Desde DEFAULT (CAST(SYSDATETIME() AS DATE)),
        VigenteHasta    DATE NULL,
        Estado          BIT NOT NULL CONSTRAINT DF_SctrEmpleadoDocumento_Estado DEFAULT (1),
        UsuarioCre      NVARCHAR(50) NOT NULL,
        FechaCre        DATETIME2(0) NOT NULL CONSTRAINT DF_SctrEmpleadoDocumento_Fec DEFAULT (SYSDATETIME()),
        CONSTRAINT CK_SctrEmpleadoDocumento_Tipo CHECK (TipoDocumento IN ('DNI_FRONTAL','DNI_POSTERIOR','OTRO_IDENTIDAD'))
    );
    CREATE UNIQUE INDEX UX_SctrEmpleadoDocumento_Vigente ON dbo.SctrEmpleadoDocumento (IdEmpleado, TipoDocumento)
        WHERE Estado = 1 AND VigenteHasta IS NULL AND TipoDocumento <> 'OTRO_IDENTIDAD';
    CREATE INDEX IX_SctrEmpleadoDocumento_Empleado ON dbo.SctrEmpleadoDocumento (IdEmpleado);
END;
GO

/* 4. Solicitudes (ALTA / RENOVACION) ------------------------------------------------------------------ */
IF OBJECT_ID(N'dbo.SctrSolicitud', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.SctrSolicitud
    (
        IdSctrSolicitud       INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_SctrSolicitud PRIMARY KEY,
        Tipo                  VARCHAR(12) NOT NULL,
        IdSctrSolicitudOrigen INT NULL CONSTRAINT FK_SctrSolicitud_Origen REFERENCES dbo.SctrSolicitud (IdSctrSolicitud),
        PeriodoDesde          DATE NOT NULL,
        PeriodoHasta          DATE NOT NULL,
        IdClienteCj           INT NULL,                              -- Constante CLIENTE_CJ
        Proyecto              NVARCHAR(200) NULL,
        Site                  NVARCHAR(200) NULL,
        Actividad             NVARCHAR(300) NULL,
        IdResponsableEconomico INT NULL CONSTRAINT FK_SctrSolicitud_Responsable REFERENCES dbo.EmpleadoCj (IdEmpleado),
        Estado                VARCHAR(15) NOT NULL CONSTRAINT DF_SctrSolicitud_Estado DEFAULT ('BORRADOR'),
        Observacion           NVARCHAR(500) NULL,
        UsuarioCre            NVARCHAR(50) NOT NULL,
        FechaCre              DATETIME2(0) NOT NULL CONSTRAINT DF_SctrSolicitud_Fec DEFAULT (SYSDATETIME()),
        UsuarioMod            NVARCHAR(50) NULL,
        FechaMod              DATETIME2(0) NULL,
        CONSTRAINT CK_SctrSolicitud_Tipo CHECK (Tipo IN ('ALTA','RENOVACION')),
        CONSTRAINT CK_SctrSolicitud_Estado CHECK (Estado IN ('BORRADOR','ENVIADA','EN_BROKER','EMITIDA','OBSERVADA','ANULADA')),
        CONSTRAINT CK_SctrSolicitud_Periodo CHECK (PeriodoHasta >= PeriodoDesde)
    );
    CREATE INDEX IX_SctrSolicitud_Estado ON dbo.SctrSolicitud (Estado, PeriodoDesde);
END;
GO

IF OBJECT_ID(N'dbo.SctrSolicitudDetalle', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.SctrSolicitudDetalle
    (
        IdSctrSolicitudDetalle INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_SctrSolicitudDetalle PRIMARY KEY,
        IdSctrSolicitud        INT NOT NULL CONSTRAINT FK_SctrSolicitudDetalle_Sol REFERENCES dbo.SctrSolicitud (IdSctrSolicitud),
        IdEmpleado             INT NOT NULL CONSTRAINT FK_SctrSolicitudDetalle_Empleado REFERENCES dbo.EmpleadoCj (IdEmpleado),
        -- Clasificación HISTÓRICA al momento de la solicitud (no cambia si cambia EmpleadoCj.IdCargo)
        IdCargoHist            INT NOT NULL,
        TipoPersonalHist       VARCHAR(10) NOT NULL,
        IdEmpresaCjHist        INT NULL,
        IdContratistaHist      INT NULL,
        IdSctrSolicitudDetalleOrigen INT NULL CONSTRAINT FK_SctrSolicitudDetalle_Origen REFERENCES dbo.SctrSolicitudDetalle (IdSctrSolicitudDetalle),
        EstadoDetalle          VARCHAR(15) NOT NULL CONSTRAINT DF_SctrSolicitudDetalle_Estado DEFAULT ('PENDIENTE'),
        Observacion            NVARCHAR(300) NULL,
        CONSTRAINT UQ_SctrSolicitudDetalle UNIQUE (IdSctrSolicitud, IdEmpleado),
        CONSTRAINT CK_SctrSolicitudDetalle_Tipo CHECK (TipoPersonalHist IN ('PROPIO','EXTERNO','CONTRATA')),
        CONSTRAINT CK_SctrSolicitudDetalle_Estado CHECK (EstadoDetalle IN ('PENDIENTE','ENVIADO','EMITIDO','OBSERVADO','ANULADO'))
    );
    CREATE INDEX IX_SctrSolicitudDetalle_Empleado ON dbo.SctrSolicitudDetalle (IdEmpleado);
END;
GO

/* 5. Pólizas y cobertura por empleado ----------------------------------------------------------------- */
IF OBJECT_ID(N'dbo.SctrPoliza', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.SctrPoliza
    (
        IdSctrPoliza    INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_SctrPoliza PRIMARY KEY,
        TipoCobertura   VARCHAR(7) NOT NULL,
        Aseguradora     NVARCHAR(150) NOT NULL,
        NroPoliza       NVARCHAR(50) NOT NULL,
        IdEmpresaCj     INT NULL,                                    -- empresa del grupo tomadora (Constante EMPRESA_CJ)
        VigenciaDesde   DATE NOT NULL,
        VigenciaHasta   DATE NOT NULL,
        IdSctrDocumento INT NULL CONSTRAINT FK_SctrPoliza_Doc REFERENCES dbo.SctrDocumento (IdSctrDocumento), -- un solo archivo por póliza
        Estado          VARCHAR(10) NOT NULL CONSTRAINT DF_SctrPoliza_Estado DEFAULT ('VIGENTE'),
        UsuarioCre      NVARCHAR(50) NOT NULL,
        FechaCre        DATETIME2(0) NOT NULL CONSTRAINT DF_SctrPoliza_Fec DEFAULT (SYSDATETIME()),
        CONSTRAINT UQ_SctrPoliza UNIQUE (TipoCobertura, Aseguradora, NroPoliza, VigenciaDesde),
        CONSTRAINT CK_SctrPoliza_Tipo CHECK (TipoCobertura IN ('SALUD','PENSION')),
        CONSTRAINT CK_SctrPoliza_Estado CHECK (Estado IN ('VIGENTE','VENCIDA','ANULADA')),
        CONSTRAINT CK_SctrPoliza_Vigencia CHECK (VigenciaHasta >= VigenciaDesde)
    );
END;
GO

IF OBJECT_ID(N'dbo.SctrPolizaEmpleado', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.SctrPolizaEmpleado
    (
        IdSctrPolizaEmpleado   INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_SctrPolizaEmpleado PRIMARY KEY,
        IdSctrPoliza           INT NOT NULL CONSTRAINT FK_SctrPolizaEmpleado_Poliza REFERENCES dbo.SctrPoliza (IdSctrPoliza),
        IdEmpleado             INT NOT NULL CONSTRAINT FK_SctrPolizaEmpleado_Empleado REFERENCES dbo.EmpleadoCj (IdEmpleado),
        IdSctrSolicitudDetalle INT NULL CONSTRAINT FK_SctrPolizaEmpleado_SolDet REFERENCES dbo.SctrSolicitudDetalle (IdSctrSolicitudDetalle),
        VigenciaDesde          DATE NOT NULL,
        VigenciaHasta          DATE NOT NULL,
        IdCargoHist            INT NOT NULL,
        TipoPersonalHist       VARCHAR(10) NOT NULL,
        IdContratistaHist      INT NULL,
        Estado                 VARCHAR(10) NOT NULL CONSTRAINT DF_SctrPolizaEmpleado_Estado DEFAULT ('VIGENTE'),
        UsuarioCre             NVARCHAR(50) NOT NULL,
        FechaCre               DATETIME2(0) NOT NULL CONSTRAINT DF_SctrPolizaEmpleado_Fec DEFAULT (SYSDATETIME()),
        CONSTRAINT UQ_SctrPolizaEmpleado UNIQUE (IdSctrPoliza, IdEmpleado),
        CONSTRAINT CK_SctrPolizaEmpleado_Tipo CHECK (TipoPersonalHist IN ('PROPIO','EXTERNO','CONTRATA')),
        CONSTRAINT CK_SctrPolizaEmpleado_Estado CHECK (Estado IN ('VIGENTE','VENCIDA','ANULADA')),
        CONSTRAINT CK_SctrPolizaEmpleado_Vigencia CHECK (VigenciaHasta >= VigenciaDesde)
    );
    CREATE INDEX IX_SctrPolizaEmpleado_Empleado ON dbo.SctrPolizaEmpleado (IdEmpleado, VigenciaDesde, VigenciaHasta);
END;
GO

IF OBJECT_ID(N'dbo.SctrPolizaEmpleadoDocumento', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.SctrPolizaEmpleadoDocumento
    (
        IdSctrPolizaEmpleadoDocumento INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_SctrPolizaEmpleadoDocumento PRIMARY KEY,
        IdSctrPolizaEmpleado INT NOT NULL CONSTRAINT FK_SctrPolizaEmpleadoDoc_PE REFERENCES dbo.SctrPolizaEmpleado (IdSctrPolizaEmpleado),
        IdSctrDocumento      INT NOT NULL CONSTRAINT FK_SctrPolizaEmpleadoDoc_Doc REFERENCES dbo.SctrDocumento (IdSctrDocumento),
        TipoDocumento        VARCHAR(30) NOT NULL,
        UsuarioCre           NVARCHAR(50) NOT NULL,
        FechaCre             DATETIME2(0) NOT NULL CONSTRAINT DF_SctrPolizaEmpleadoDoc_Fec DEFAULT (SYSDATETIME()),
        CONSTRAINT UQ_SctrPolizaEmpleadoDoc UNIQUE (IdSctrPolizaEmpleado, IdSctrDocumento),
        CONSTRAINT CK_SctrPolizaEmpleadoDoc_Tipo CHECK (TipoDocumento IN
            ('CONSTANCIA_SALUD','CONSTANCIA_PENSION','LIQUIDACION','ENDOSO','OTRO'))
    );
END;
GO

/* 6. Lotes al broker ---------------------------------------------------------------------------------- */
IF OBJECT_ID(N'dbo.SctrLoteBroker', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.SctrLoteBroker
    (
        IdSctrLoteBroker INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_SctrLoteBroker PRIMARY KEY,
        Broker           NVARCHAR(150) NOT NULL,
        FechaEnvio       DATETIME2(0) NULL,
        Estado           VARCHAR(10) NOT NULL CONSTRAINT DF_SctrLoteBroker_Estado DEFAULT ('ARMADO'),
        Observacion      NVARCHAR(500) NULL,
        UsuarioCre       NVARCHAR(50) NOT NULL,
        FechaCre         DATETIME2(0) NOT NULL CONSTRAINT DF_SctrLoteBroker_Fec DEFAULT (SYSDATETIME()),
        CONSTRAINT CK_SctrLoteBroker_Estado CHECK (Estado IN ('ARMADO','ENVIADO','RESPONDIDO','ANULADO'))
    );
END;
GO

IF OBJECT_ID(N'dbo.SctrLoteBrokerDetalle', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.SctrLoteBrokerDetalle
    (
        IdSctrLoteBrokerDetalle INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_SctrLoteBrokerDetalle PRIMARY KEY,
        IdSctrLoteBroker        INT NOT NULL CONSTRAINT FK_SctrLoteBrokerDetalle_Lote REFERENCES dbo.SctrLoteBroker (IdSctrLoteBroker),
        IdSctrSolicitudDetalle  INT NOT NULL CONSTRAINT FK_SctrLoteBrokerDetalle_SolDet REFERENCES dbo.SctrSolicitudDetalle (IdSctrSolicitudDetalle),
        IdEmpleado              INT NOT NULL CONSTRAINT FK_SctrLoteBrokerDetalle_Empleado REFERENCES dbo.EmpleadoCj (IdEmpleado),
        EstadoDetalle           VARCHAR(10) NOT NULL CONSTRAINT DF_SctrLoteBrokerDetalle_Estado DEFAULT ('ENVIADO'),
        RespuestaBroker         NVARCHAR(500) NULL,
        CONSTRAINT UQ_SctrLoteBrokerDetalle UNIQUE (IdSctrLoteBroker, IdSctrSolicitudDetalle),
        CONSTRAINT CK_SctrLoteBrokerDetalle_Estado CHECK (EstadoDetalle IN ('ENVIADO','EMITIDO','OBSERVADO','RECHAZADO'))
    );
END;
GO

/* 7. Descuentos e incidencias ------------------------------------------------------------------------- */
IF OBJECT_ID(N'dbo.SctrDescuento', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.SctrDescuento
    (
        IdSctrDescuento      INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_SctrDescuento PRIMARY KEY,
        IdEmpleado           INT NOT NULL CONSTRAINT FK_SctrDescuento_Empleado REFERENCES dbo.EmpleadoCj (IdEmpleado),
        IdSctrPolizaEmpleado INT NULL CONSTRAINT FK_SctrDescuento_PE REFERENCES dbo.SctrPolizaEmpleado (IdSctrPolizaEmpleado),
        Periodo              CHAR(6) NOT NULL,                        -- AAAAMM
        TipoMoneda           INT NOT NULL CONSTRAINT DF_SctrDescuento_Moneda DEFAULT (1),  -- Constante PLANTILLA/TIPO_MONEDA; moneda real
        Monto                DECIMAL(18,2) NOT NULL,
        TipoPersonalHist     VARCHAR(10) NOT NULL,
        Estado               VARCHAR(10) NOT NULL CONSTRAINT DF_SctrDescuento_Estado DEFAULT ('PENDIENTE'),
        UsuarioCre           NVARCHAR(50) NOT NULL,
        FechaCre             DATETIME2(0) NOT NULL CONSTRAINT DF_SctrDescuento_Fec DEFAULT (SYSDATETIME()),
        CONSTRAINT CK_SctrDescuento_Tipo CHECK (TipoPersonalHist IN ('PROPIO','EXTERNO','CONTRATA')),
        CONSTRAINT CK_SctrDescuento_Estado CHECK (Estado IN ('PENDIENTE','APLICADO','ANULADO')),
        CONSTRAINT CK_SctrDescuento_Monto CHECK (Monto >= 0)
    );
    CREATE INDEX IX_SctrDescuento_Empleado ON dbo.SctrDescuento (IdEmpleado, Periodo);
END;
GO

IF OBJECT_ID(N'dbo.SctrIncidencia', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.SctrIncidencia
    (
        IdSctrIncidencia       INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_SctrIncidencia PRIMARY KEY,
        IdEmpleado             INT NOT NULL CONSTRAINT FK_SctrIncidencia_Empleado REFERENCES dbo.EmpleadoCj (IdEmpleado),
        IdSctrSolicitudDetalle INT NULL CONSTRAINT FK_SctrIncidencia_SolDet REFERENCES dbo.SctrSolicitudDetalle (IdSctrSolicitudDetalle),
        TipoIncidencia         VARCHAR(30) NOT NULL,
        Descripcion            NVARCHAR(500) NULL,
        Estado                 VARCHAR(10) NOT NULL CONSTRAINT DF_SctrIncidencia_Estado DEFAULT ('ABIERTA'),
        FechaDetectada         DATETIME2(0) NOT NULL CONSTRAINT DF_SctrIncidencia_Fec DEFAULT (SYSDATETIME()),
        FechaResolucion        DATETIME2(0) NULL,
        UsuarioCre             NVARCHAR(50) NOT NULL,
        CONSTRAINT CK_SctrIncidencia_Estado CHECK (Estado IN ('ABIERTA','RESUELTA','DESCARTADA'))
    );
    CREATE INDEX IX_SctrIncidencia_Empleado ON dbo.SctrIncidencia (IdEmpleado, Estado);
END;
GO

SET NOEXEC OFF;
GO
SELECT name AS tabla_sctr, create_date FROM sys.tables WHERE name LIKE 'Sctr%' ORDER BY name;
