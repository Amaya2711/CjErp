/*
  01_pt_Cxc_Cxp_Documentos.sql  (T&S)
  pt_CxcDocumentos: ventas (RVIE, API SIRE). pt_CxpDocumentos: compras (RCE) con columnas de declaracion y ObservacionDeclaracion.
  Montos en moneda real; unico por CarSunat (ventas) y RucComprador+CarSunat (compras). Idempotente.
*/
SET QUOTED_IDENTIFIER ON;
GO
IF OBJECT_ID(N'dbo.pt_CxcDocumentos', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.pt_CxcDocumentos
    (
        IdDocumento                  INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_pt_CxcDocumentos PRIMARY KEY,
        CarSunat                     VARCHAR(40)   NOT NULL,
        RucEmisor                    VARCHAR(15)   NULL,
        RazonSocialEmisor            NVARCHAR(200) NULL,
        Periodo                      CHAR(6)       NULL,
        FechaEmision                 DATE          NULL,
        FechaVencimiento             DATE          NULL,
        TipoCp                       VARCHAR(5)    NULL,
        SerieCp                      VARCHAR(10)   NULL,
        NroCp                        VARCHAR(20)   NULL,
        NroFinalRango                VARCHAR(20)   NULL,
        TipoDocIdentidad             VARCHAR(5)    NULL,
        NroDocIdentidad              VARCHAR(20)   NULL,
        RazonSocialCliente           NVARCHAR(250) NULL,
        ValorFacturadoExportacion    DECIMAL(18,2) NOT NULL CONSTRAINT DF_pt_CxcDoc_VFE DEFAULT 0,
        BiGravada                    DECIMAL(18,2) NOT NULL CONSTRAINT DF_pt_CxcDoc_BI  DEFAULT 0,
        DsctoBi                      DECIMAL(18,2) NOT NULL CONSTRAINT DF_pt_CxcDoc_DBI DEFAULT 0,
        Igv                          DECIMAL(18,2) NOT NULL CONSTRAINT DF_pt_CxcDoc_IGV DEFAULT 0,
        DsctoIgv                     DECIMAL(18,2) NOT NULL CONSTRAINT DF_pt_CxcDoc_DIG DEFAULT 0,
        MtoExonerado                 DECIMAL(18,2) NOT NULL CONSTRAINT DF_pt_CxcDoc_EXO DEFAULT 0,
        MtoInafecto                  DECIMAL(18,2) NOT NULL CONSTRAINT DF_pt_CxcDoc_INA DEFAULT 0,
        Isc                          DECIMAL(18,2) NOT NULL CONSTRAINT DF_pt_CxcDoc_ISC DEFAULT 0,
        BiGravIvap                   DECIMAL(18,2) NOT NULL CONSTRAINT DF_pt_CxcDoc_BIV DEFAULT 0,
        Ivap                         DECIMAL(18,2) NOT NULL CONSTRAINT DF_pt_CxcDoc_IVP DEFAULT 0,
        Icbper                       DECIMAL(18,2) NOT NULL CONSTRAINT DF_pt_CxcDoc_ICB DEFAULT 0,
        OtrosTributos                DECIMAL(18,2) NOT NULL CONSTRAINT DF_pt_CxcDoc_OTR DEFAULT 0,
        TotalCp                      DECIMAL(18,2) NOT NULL,
        Moneda                       VARCHAR(5)    NULL,
        TipoCambio                   DECIMAL(10,3) NULL,
        FechaEmisionDocModificado    DATE          NULL,
        TipoCpModificado             VARCHAR(5)    NULL,
        SerieCpModificado            VARCHAR(10)   NULL,
        NroCpModificado              VARCHAR(20)   NULL,
        IdProyectoOperadores         VARCHAR(50)   NULL,
        TipoNota                     VARCHAR(5)    NULL,
        EstadoComprobante            VARCHAR(5)    NULL,
        ValorFobEmbarcado            DECIMAL(18,2) NULL,
        ValorOpGratuitas             DECIMAL(18,2) NULL,
        TipoOperacion                VARCHAR(10)   NULL,
        DamCp                        VARCHAR(30)   NULL,
        Clu                          VARCHAR(30)   NULL,
        ArchivoOrigen                NVARCHAR(260) NULL,
        FechaCarga                   DATETIME2(0)  NOT NULL CONSTRAINT DF_pt_CxcDoc_FC DEFAULT SYSDATETIME(),
        UsuarioCarga                 VARCHAR(100)  NULL,
        IdActivo                     BIT           NOT NULL CONSTRAINT DF_pt_CxcDoc_Act DEFAULT 1
    );

    CREATE UNIQUE INDEX UX_pt_CxcDocumentos_CarSunat ON dbo.pt_CxcDocumentos (CarSunat);
    CREATE INDEX IX_pt_CxcDocumentos_Cliente ON dbo.pt_CxcDocumentos (NroDocIdentidad, FechaEmision);
    CREATE INDEX IX_pt_CxcDocumentos_Periodo ON dbo.pt_CxcDocumentos (Periodo);
END
GO
IF OBJECT_ID(N'dbo.pt_CxpDocumentos', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.pt_CxpDocumentos
    (
        IdDocumento                INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_pt_CxpDocumentos PRIMARY KEY,
        CarSunat                   VARCHAR(40)   NOT NULL,
        RucComprador               VARCHAR(15)   NOT NULL,
        RazonSocialComprador       NVARCHAR(250) NULL,
        Periodo                    CHAR(6)       NULL,
        FechaEmision               DATE          NULL,
        FechaVencimiento           DATE          NULL,
        TipoCp                     VARCHAR(5)    NULL,
        SerieCp                    VARCHAR(10)   NULL,
        AnioDua                    VARCHAR(6)    NULL,
        NroCp                      VARCHAR(20)   NULL,
        NroFinalRango              VARCHAR(20)   NULL,
        TipoDocIdentidad           VARCHAR(5)    NULL,
        NroDocProveedor            VARCHAR(20)   NULL,
        RazonSocialProveedor       NVARCHAR(250) NULL,
        BiGravadaDg                DECIMAL(18,2) NOT NULL CONSTRAINT DF_pt_CxpDoc_BIDG  DEFAULT 0,
        IgvDg                      DECIMAL(18,2) NOT NULL CONSTRAINT DF_pt_CxpDoc_IGDG  DEFAULT 0,
        BiGravadaDgng              DECIMAL(18,2) NOT NULL CONSTRAINT DF_pt_CxpDoc_BIDGN DEFAULT 0,
        IgvDgng                    DECIMAL(18,2) NOT NULL CONSTRAINT DF_pt_CxpDoc_IGDGN DEFAULT 0,
        BiGravadaDng               DECIMAL(18,2) NOT NULL CONSTRAINT DF_pt_CxpDoc_BIDNG DEFAULT 0,
        IgvDng                     DECIMAL(18,2) NOT NULL CONSTRAINT DF_pt_CxpDoc_IGDNG DEFAULT 0,
        ValorAdqNg                 DECIMAL(18,2) NOT NULL CONSTRAINT DF_pt_CxpDoc_VANG  DEFAULT 0,
        Isc                        DECIMAL(18,2) NOT NULL CONSTRAINT DF_pt_CxpDoc_ISC   DEFAULT 0,
        Icbper                     DECIMAL(18,2) NOT NULL CONSTRAINT DF_pt_CxpDoc_ICB   DEFAULT 0,
        OtrosTributos              DECIMAL(18,2) NOT NULL CONSTRAINT DF_pt_CxpDoc_OTR   DEFAULT 0,
        TotalCp                    DECIMAL(18,2) NOT NULL,
        Moneda                     VARCHAR(5)    NULL,
        TipoCambio                 DECIMAL(10,3) NULL,
        FechaEmisionDocModificado  DATE          NULL,
        TipoCpModificado           VARCHAR(5)    NULL,
        SerieCpModificado          VARCHAR(10)   NULL,
        CodDamDsi                  VARCHAR(30)   NULL,
        NroCpModificado            VARCHAR(20)   NULL,
        ClasifBienesServicios      VARCHAR(10)   NULL,
        IdProyectoOperadores       VARCHAR(50)   NULL,
        PorcParticipacion          DECIMAL(9,4)  NULL,
        Imb                        VARCHAR(10)   NULL,
        CarOrigen                  VARCHAR(40)   NULL,
        Detraccion                 VARCHAR(10)   NULL,
        TipoNota                   VARCHAR(5)    NULL,
        EstadoComprobante          VARCHAR(5)    NULL,
        Incal                      VARCHAR(10)   NULL,
        ArchivoOrigen              NVARCHAR(260) NULL,
        FechaCarga                 DATETIME2(0)  NOT NULL CONSTRAINT DF_pt_CxpDoc_FC DEFAULT SYSDATETIME(),
        UsuarioCarga               VARCHAR(100)  NULL,
        IdActivo                   BIT           NOT NULL CONSTRAINT DF_pt_CxpDoc_Act DEFAULT 1
    );

    CREATE UNIQUE INDEX UX_pt_CxpDocumentos_Car ON dbo.pt_CxpDocumentos (RucComprador, CarSunat);
    CREATE INDEX IX_pt_CxpDocumentos_Proveedor ON dbo.pt_CxpDocumentos (NroDocProveedor, FechaEmision);
    CREATE INDEX IX_pt_CxpDocumentos_Periodo ON dbo.pt_CxpDocumentos (Periodo, RucComprador);
END
GO
IF COL_LENGTH(N'dbo.pt_CxpDocumentos', N'Declarada') IS NULL
    ALTER TABLE dbo.pt_CxpDocumentos ADD Declarada BIT NOT NULL CONSTRAINT DF_pt_CxpDoc_Declarada DEFAULT 0;
GO
IF COL_LENGTH(N'dbo.pt_CxpDocumentos', N'PeriodoDeclaracion') IS NULL
    ALTER TABLE dbo.pt_CxpDocumentos ADD PeriodoDeclaracion CHAR(6) NULL;
GO
IF COL_LENGTH(N'dbo.pt_CxpDocumentos', N'FechaDeclaracion') IS NULL
    ALTER TABLE dbo.pt_CxpDocumentos ADD FechaDeclaracion DATETIME2(0) NULL;
GO
IF COL_LENGTH(N'dbo.pt_CxpDocumentos', N'UsuarioDeclaracion') IS NULL
    ALTER TABLE dbo.pt_CxpDocumentos ADD UsuarioDeclaracion VARCHAR(100) NULL;
GO
IF COL_LENGTH(N'dbo.pt_CxpDocumentos', N'ObservacionDeclaracion') IS NULL
    ALTER TABLE dbo.pt_CxpDocumentos ADD ObservacionDeclaracion NVARCHAR(200) NULL;
GO
IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = N'CK_pt_CxpDoc_Declaracion' AND parent_object_id = OBJECT_ID(N'dbo.pt_CxpDocumentos'))
    ALTER TABLE dbo.pt_CxpDocumentos ADD CONSTRAINT CK_pt_CxpDoc_Declaracion
        CHECK (Declarada = 0 OR (PeriodoDeclaracion IS NOT NULL AND PeriodoDeclaracion LIKE '[0-9][0-9][0-9][0-9][0-1][0-9]'));
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_pt_CxpDocumentos_Declaracion' AND object_id = OBJECT_ID(N'dbo.pt_CxpDocumentos'))
    CREATE INDEX IX_pt_CxpDocumentos_Declaracion ON dbo.pt_CxpDocumentos (Periodo, Declarada, RucComprador);
GO
