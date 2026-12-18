/*
  44_GuiaRemision.sql
  Guia de Remision Electronica (GRE) remitente, tipo 09, emitida por la API de SUNAT desde /logistica/gestionequipos/guiaremision.
  Tablas: GreSerie (correlativo por RUC + serie), GreGuia (cabecera, XML firmado, ticket y CDR), GreGuiaDetalle (bienes).
  Idempotente. PV: NO ejecutado en la BD real.
  Nota: la serie EG07 del PDF de ejemplo la genera el portal SOL; por API se usa una serie propia (T001...) con su propio correlativo.
  El numero se asigna al EMITIR (el borrador no consume correlativo).
*/
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON; -- requerido por el indice filtrado

IF OBJECT_ID(N'dbo.GreSerie', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.GreSerie
    (
        Ruc          VARCHAR(11) NOT NULL,
        Serie        VARCHAR(4)  NOT NULL,
        Ultimo       INT         NOT NULL CONSTRAINT DF_GreSerie_Ultimo DEFAULT (0),
        Activo       BIT         NOT NULL CONSTRAINT DF_GreSerie_Activo DEFAULT (1),
        CONSTRAINT PK_GreSerie PRIMARY KEY (Ruc, Serie)
    );
END;

IF OBJECT_ID(N'dbo.GreGuia', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.GreGuia
    (
        IdGuia                  INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_GreGuia PRIMARY KEY,
        RucEmisor               VARCHAR(11)   NOT NULL,
        RazonSocialEmisor       NVARCHAR(200) NOT NULL,
        Serie                   VARCHAR(4)    NOT NULL,
        Numero                  INT           NULL,            -- NULL mientras es borrador
        FechaEmision            DATETIME      NULL,            -- se fija al emitir (hora de Lima)
        FechaTraslado           DATE          NOT NULL,        -- entrega de bienes al transportista
        MotivoCodigo            VARCHAR(2)    NOT NULL CONSTRAINT DF_GreGuia_Motivo DEFAULT ('13'), -- catalogo 20 (13 = otros)
        MotivoDescripcion       NVARCHAR(250) NULL,
        ModalidadCodigo         VARCHAR(2)    NOT NULL CONSTRAINT DF_GreGuia_Modalidad DEFAULT ('01'), -- catalogo 18 (01 publico)
        PesoBrutoTotal          DECIMAL(14,3) NOT NULL,
        UnidadPeso              VARCHAR(3)    NOT NULL CONSTRAINT DF_GreGuia_UndPeso DEFAULT ('KGM'),
        DestinatarioTipoDoc     VARCHAR(1)    NOT NULL,        -- catalogo 06: 1 DNI, 6 RUC, 4 CE, 7 pasaporte
        DestinatarioNroDoc      VARCHAR(15)   NOT NULL,
        DestinatarioNombre      NVARCHAR(200) NOT NULL,
        PartidaUbigeo           VARCHAR(6)    NOT NULL,
        PartidaDireccion        NVARCHAR(250) NOT NULL,
        LlegadaUbigeo           VARCHAR(6)    NOT NULL,
        LlegadaDireccion        NVARCHAR(250) NOT NULL,
        TransportistaRuc        VARCHAR(11)   NULL,
        TransportistaNombre     NVARCHAR(200) NULL,
        TransportistaMtc        VARCHAR(20)   NULL,
        Observaciones           NVARCHAR(500) NULL,
        NroSolicitud            INT           NULL,            -- vinculo opcional con CabSolicitud (sin FK: tabla sin DDL en el repo)
        Estado                  VARCHAR(20)   NOT NULL CONSTRAINT DF_GreGuia_Estado DEFAULT ('BORRADOR'),
                                                               -- BORRADOR | FIRMADA | ENVIADA | ACEPTADA | RECHAZADA | ERROR | ANULADA
        Ambiente                VARCHAR(12)   NULL,            -- PRUEBA | PRODUCCION (segun SunatGre:EnvioHabilitado al emitir)
        Ticket                  VARCHAR(60)   NULL,
        CodRespuesta            VARCHAR(10)   NULL,
        MensajeSunat            NVARCHAR(1000) NULL,
        HashZip                 VARCHAR(64)   NULL,
        XmlFirmado              NVARCHAR(MAX) NULL,
        CdrBase64               NVARCHAR(MAX) NULL,
        CertificadoInfo         NVARCHAR(300) NULL,            -- sujeto/vigencia del certificado usado (diagnostico; AUTOFIRMADO = solo pruebas)
        UsuarioCreacion         VARCHAR(30)   NULL,
        FechaCreacion           DATETIME      NOT NULL CONSTRAINT DF_GreGuia_FecCrea DEFAULT (GETDATE()),
        UsuarioModificacion     VARCHAR(30)   NULL,
        FechaModificacion       DATETIME      NULL
    );
END;

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'UX_GreGuia_Numero' AND object_id = OBJECT_ID(N'dbo.GreGuia'))
    CREATE UNIQUE INDEX UX_GreGuia_Numero ON dbo.GreGuia (RucEmisor, Serie, Numero) WHERE Numero IS NOT NULL;
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_GreGuia_Estado_Fecha' AND object_id = OBJECT_ID(N'dbo.GreGuia'))
    CREATE INDEX IX_GreGuia_Estado_Fecha ON dbo.GreGuia (Estado, FechaCreacion DESC);

IF OBJECT_ID(N'dbo.GreGuiaDetalle', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.GreGuiaDetalle
    (
        IdDetalle     INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_GreGuiaDetalle PRIMARY KEY,
        IdGuia        INT           NOT NULL CONSTRAINT FK_GreGuiaDetalle_Guia REFERENCES dbo.GreGuia (IdGuia),
        Item          INT           NOT NULL,
        Cantidad      DECIMAL(14,3) NOT NULL,
        UnidadCodigo  VARCHAR(5)    NOT NULL CONSTRAINT DF_GreDet_Und DEFAULT ('NIU'),  -- catalogo 03 (NIU = unidad)
        Descripcion   NVARCHAR(500) NOT NULL,
        CodigoBien    NVARCHAR(50)  NULL,
        CodPap        NVARCHAR(30)  NULL,   -- vinculo opcional con material de logistica
        Posicion      INT           NULL
    );
END;

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_GreGuiaDetalle_Guia' AND object_id = OBJECT_ID(N'dbo.GreGuiaDetalle'))
    CREATE INDEX IX_GreGuiaDetalle_Guia ON dbo.GreGuiaDetalle (IdGuia);

-- Serie inicial de prueba para el RUC de CJ Telecom (no sobrescribe si ya existe). Cambiar por la serie autorizada.
IF NOT EXISTS (SELECT 1 FROM dbo.GreSerie WHERE Ruc = '20505958111' AND Serie = 'T001')
    INSERT dbo.GreSerie (Ruc, Serie, Ultimo, Activo) VALUES ('20505958111', 'T001', 0, 1);
