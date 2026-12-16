/*
  25_Cxp_Documentos_Compras_Sire.sql
  Registro de COMPRAS (RCE) de la propuesta SIRE/SUNAT. Tabla propia, independiente de las ventas (dbo.CxcDocumentos).
  - Empresa compradora = RUC de la primera columna del archivo (RucComprador); proveedor = Tipo/Nro Doc Identidad.
  - Unico por (RucComprador, CarSunat): impide duplicar al volver a cargar un txt.
  - Montos en la moneda REAL del comprobante (Moneda). TipoCambio es el del registro; el equivalente en soles
    se calcula al consultar, en columnas aparte (nunca se sobrescriben los montos originales).
  - Notas de credito (TipoCp 07) vienen con montos negativos: se guardan tal cual.
  NO ejecutado automaticamente: revisar y ejecutar manualmente.
*/
IF OBJECT_ID(N'dbo.CxpDocumentos', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.CxpDocumentos
    (
        IdDocumento                INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_CxpDocumentos PRIMARY KEY,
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
        BiGravadaDg                DECIMAL(18,2) NOT NULL CONSTRAINT DF_CxpDoc_BIDG  DEFAULT 0,
        IgvDg                      DECIMAL(18,2) NOT NULL CONSTRAINT DF_CxpDoc_IGDG  DEFAULT 0,
        BiGravadaDgng              DECIMAL(18,2) NOT NULL CONSTRAINT DF_CxpDoc_BIDGN DEFAULT 0,
        IgvDgng                    DECIMAL(18,2) NOT NULL CONSTRAINT DF_CxpDoc_IGDGN DEFAULT 0,
        BiGravadaDng               DECIMAL(18,2) NOT NULL CONSTRAINT DF_CxpDoc_BIDNG DEFAULT 0,
        IgvDng                     DECIMAL(18,2) NOT NULL CONSTRAINT DF_CxpDoc_IGDNG DEFAULT 0,
        ValorAdqNg                 DECIMAL(18,2) NOT NULL CONSTRAINT DF_CxpDoc_VANG  DEFAULT 0,
        Isc                        DECIMAL(18,2) NOT NULL CONSTRAINT DF_CxpDoc_ISC   DEFAULT 0,
        Icbper                     DECIMAL(18,2) NOT NULL CONSTRAINT DF_CxpDoc_ICB   DEFAULT 0,
        OtrosTributos              DECIMAL(18,2) NOT NULL CONSTRAINT DF_CxpDoc_OTR   DEFAULT 0,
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
        FechaCarga                 DATETIME2(0)  NOT NULL CONSTRAINT DF_CxpDoc_FC DEFAULT SYSDATETIME(),
        UsuarioCarga               VARCHAR(100)  NULL,
        IdActivo                   BIT           NOT NULL CONSTRAINT DF_CxpDoc_Act DEFAULT 1
    );

    CREATE UNIQUE INDEX UX_CxpDocumentos_Car ON dbo.CxpDocumentos (RucComprador, CarSunat);
    CREATE INDEX IX_CxpDocumentos_Proveedor ON dbo.CxpDocumentos (NroDocProveedor, FechaEmision);
    CREATE INDEX IX_CxpDocumentos_Periodo ON dbo.CxpDocumentos (Periodo, RucComprador);
END
GO
