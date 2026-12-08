-- Control de pagos bancarios leidos desde correo (Gmail por IMAP): Scotiabank y BCP (BBVA e Interbank: fase 2).
-- PV: NO ejecutado en la BD real. Idempotente. Las tablas NO se autocrean desde el backend: ejecutar este script
-- antes de usar la pantalla / el job. Sin tabla de conciliacion: solo registro y consulta de gastos.
--
-- Tablas:
--   BancoCorreoPagosJobConfig : programacion del job diario (nace INACTIVO hasta cargar las credenciales de Gmail).
--   BancoCorreoPagosLog       : una fila por corrida (diaria, manual o reproceso) con sus conteos.
--   BancoCorreoConfig         : por banco, como se reconoce el correo (asunto o cuerpo contiene un texto).
--   BancoCorreoLectura        : un correo leido (MessageId unico) y su resultado; guarda el cuerpo para reprocesar.
--   BancoPago                 : el pago interpretado. Montos en la MONEDA REAL del recibo (nunca convertidos a soles).
SET XACT_ABORT ON;
BEGIN TRANSACTION;

IF OBJECT_ID(N'dbo.BancoCorreoPagosJobConfig', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.BancoCorreoPagosJobConfig
    (
        Id INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_BancoCorreoPagosJobConfig PRIMARY KEY,
        CodigoJob VARCHAR(100) NOT NULL CONSTRAINT UQ_BancoCorreoPagosJobConfig_Codigo UNIQUE,
        Activo BIT NOT NULL CONSTRAINT DF_BancoCorreoPagosJobConfig_Activo DEFAULT (0),
        HoraEjecucion VARCHAR(5) NOT NULL CONSTRAINT DF_BancoCorreoPagosJobConfig_Hora DEFAULT ('06:00'),
        CronExpression VARCHAR(100) NOT NULL CONSTRAINT DF_BancoCorreoPagosJobConfig_Cron DEFAULT ('0 6 * * *'),
        TimeZone VARCHAR(100) NOT NULL CONSTRAINT DF_BancoCorreoPagosJobConfig_TimeZone DEFAULT ('SA Pacific Standard Time'),
        -- Dias hacia atras que se leen cuando aun no hay una corrida correcta previa.
        DiasIniciales INT NOT NULL CONSTRAINT DF_BancoCorreoPagosJobConfig_Dias DEFAULT (30),
        UsuarioModificacion VARCHAR(200) NULL,
        FechaModificacion DATETIME2(0) NOT NULL CONSTRAINT DF_BancoCorreoPagosJobConfig_Fecha DEFAULT (SYSUTCDATETIME())
    );
END;

IF NOT EXISTS (SELECT 1 FROM dbo.BancoCorreoPagosJobConfig WHERE CodigoJob = 'BANCO_CORREO_PAGOS')
    INSERT INTO dbo.BancoCorreoPagosJobConfig (CodigoJob, Activo, HoraEjecucion, CronExpression, TimeZone, DiasIniciales)
    VALUES ('BANCO_CORREO_PAGOS', 0, '06:00', '0 6 * * *', 'SA Pacific Standard Time', 30);

IF OBJECT_ID(N'dbo.BancoCorreoPagosLog', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.BancoCorreoPagosLog
    (
        Id BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT PK_BancoCorreoPagosLog PRIMARY KEY,
        TipoEjecucion VARCHAR(20) NOT NULL,              -- AUTOMATICO | MANUAL | REPROCESO
        Estado VARCHAR(20) NOT NULL,                     -- INICIADO | COMPLETADO | ERROR
        DesdeFecha DATE NULL,                            -- ventana leida (correos entregados desde esta fecha)
        CorreosLeidos INT NOT NULL CONSTRAINT DF_BancoCorreoPagosLog_Leidos DEFAULT (0),
        PagosNuevos INT NOT NULL CONSTRAINT DF_BancoCorreoPagosLog_Nuevos DEFAULT (0),
        Duplicados INT NOT NULL CONSTRAINT DF_BancoCorreoPagosLog_Dup DEFAULT (0),
        NoReconocidos INT NOT NULL CONSTRAINT DF_BancoCorreoPagosLog_NoRec DEFAULT (0),
        FechaInicioEjecucion DATETIMEOFFSET(0) NOT NULL,
        FechaFinEjecucion DATETIMEOFFSET(0) NULL,
        DuracionSegundos INT NOT NULL CONSTRAINT DF_BancoCorreoPagosLog_Duracion DEFAULT (0),
        Usuario VARCHAR(200) NULL,
        Mensaje NVARCHAR(1000) NULL,
        DetalleError NVARCHAR(MAX) NULL
    );
END;

IF OBJECT_ID(N'dbo.BancoCorreoConfig', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.BancoCorreoConfig
    (
        Id INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_BancoCorreoConfig PRIMARY KEY,
        Banco VARCHAR(30) NOT NULL,                      -- SCOTIABANK | BCP | (BBVA, Interbank: fase 2)
        Activo BIT NOT NULL CONSTRAINT DF_BancoCorreoConfig_Activo DEFAULT (1),
        DondeBuscar VARCHAR(10) NOT NULL,                -- ASUNTO | CUERPO
        Patron NVARCHAR(200) NOT NULL,                   -- el correo es del banco si el asunto/cuerpo contiene este texto
        CONSTRAINT CK_BancoCorreoConfig_Donde CHECK (DondeBuscar IN ('ASUNTO', 'CUERPO')),
        CONSTRAINT UQ_BancoCorreoConfig UNIQUE (Banco, DondeBuscar, Patron)
    );
END;

-- Mismas reglas del flujo n8n (nodos "Si" y "Si1"): Scotiabank por asunto, BCP por texto del cuerpo. 
IF NOT EXISTS (SELECT 1 FROM dbo.BancoCorreoConfig WHERE Banco = 'SCOTIABANK' AND DondeBuscar = 'ASUNTO')
    INSERT INTO dbo.BancoCorreoConfig (Banco, DondeBuscar, Patron)
    VALUES ('SCOTIABANK', 'ASUNTO', N'Constancia de operación - Transferencia');
IF NOT EXISTS (SELECT 1 FROM dbo.BancoCorreoConfig WHERE Banco = 'BCP' AND DondeBuscar = 'CUERPO')
    INSERT INTO dbo.BancoCorreoConfig (Banco, DondeBuscar, Patron)
    VALUES ('BCP', 'CUERPO', N'Transferencia a terceros BCP');

IF OBJECT_ID(N'dbo.BancoCorreoLectura', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.BancoCorreoLectura
    (
        Id BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT PK_BancoCorreoLectura PRIMARY KEY,
        MessageId NVARCHAR(400) NOT NULL,                -- cabecera Message-ID: evita leer dos veces el mismo correo
        Banco VARCHAR(30) NOT NULL,
        FechaCorreo DATETIME2(0) NOT NULL,               -- hora de Lima
        Asunto NVARCHAR(500) NULL,
        Estado VARCHAR(20) NOT NULL,                     -- PROCESADO | DUPLICADO | NO_RECONOCIDO
        Detalle NVARCHAR(1000) NULL,
        CuerpoTexto NVARCHAR(MAX) NULL,
        CuerpoHtml NVARCHAR(MAX) NULL,
        IdLog BIGINT NULL,
        FechaLectura DATETIME2(0) NOT NULL CONSTRAINT DF_BancoCorreoLectura_Fecha DEFAULT (SYSUTCDATETIME()),
        CONSTRAINT UQ_BancoCorreoLectura_MessageId UNIQUE (MessageId)
    );
    CREATE INDEX IX_BancoCorreoLectura_Estado ON dbo.BancoCorreoLectura (Estado, FechaCorreo);
END;

IF OBJECT_ID(N'dbo.BancoPago', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.BancoPago
    (
        Id BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT PK_BancoPago PRIMARY KEY,
        IdLectura BIGINT NOT NULL CONSTRAINT FK_BancoPago_Lectura REFERENCES dbo.BancoCorreoLectura (Id),
        Banco VARCHAR(30) NOT NULL,
        FechaCorreo DATETIME2(0) NOT NULL,               -- siempre llena (cabecera Date del correo, hora de Lima)
        FechaOperacion DATETIME2(0) NULL,                -- la del recibo, si el cuerpo la trae
        -- Fecha que muestra la grilla y usan los filtros: la de la operacion y, si no hay, la del correo.
        FechaPago AS (ISNULL(FechaOperacion, FechaCorreo)) PERSISTED,
        NroOperacion NVARCHAR(50) NULL,                  -- BCP lo trae; Scotiabank no
        TipoOperacion NVARCHAR(200) NULL,
        TipoMoneda INT NULL,                             -- Constante PLANTILLA/TIPO_MONEDA: 1 soles, 2 dolares, 3 euros
        Moneda NVARCHAR(30) NULL,
        Monto DECIMAL(18,2) NOT NULL,                    -- moneda REAL del recibo; nunca convertido a soles
        Comision DECIMAL(18,2) NULL,
        Itf DECIMAL(18,2) NULL,                          -- BBVA lo informa aparte (impuesto a las transacciones financieras)
        TotalCargado DECIMAL(18,2) NULL,
        CuentaOrigenTipo NVARCHAR(100) NULL,
        CuentaOrigenNumero NVARCHAR(100) NULL,
        DestinoNombre NVARCHAR(300) NULL,
        DestinoCuenta NVARCHAR(100) NULL,
        BeneficiarioNombre NVARCHAR(300) NULL,
        BeneficiarioTelefono NVARCHAR(50) NULL,
        Canal NVARCHAR(100) NULL,
        Concepto NVARCHAR(500) NULL,
        FechaRegistro DATETIME2(0) NOT NULL CONSTRAINT DF_BancoPago_FechaRegistro DEFAULT (SYSUTCDATETIME())
    );
    -- BCP trae numero de operacion: es unico por banco. Scotiabank se identifica solo por su correo (MessageId).
    CREATE UNIQUE INDEX UX_BancoPago_Banco_NroOperacion ON dbo.BancoPago (Banco, NroOperacion) WHERE NroOperacion IS NOT NULL;
    CREATE INDEX IX_BancoPago_FechaPago ON dbo.BancoPago (FechaPago DESC) INCLUDE (Banco, TipoMoneda, Monto);
END;

-- BBVA: fase 2. El lector existe (BbvaCorreoParser) pero sus reglas nacen INACTIVAS: no se lee ningun correo de BBVA hasta
-- activarlas (UPDATE dbo.BancoCorreoConfig SET Activo = 1 WHERE Banco = 'BBVA'). Los avisos de consumo con tarjeta son gastos
-- con tarjeta, no transferencias: decidir aparte si entran al control.
IF NOT EXISTS (SELECT 1 FROM dbo.BancoCorreoConfig WHERE Banco = 'BBVA' AND DondeBuscar = 'ASUNTO' AND Patron = N'Constancia Transf. Interbancaria')
    INSERT INTO dbo.BancoCorreoConfig (Banco, Activo, DondeBuscar, Patron)
    VALUES ('BBVA', 0, 'ASUNTO', N'Constancia Transf. Interbancaria');
IF NOT EXISTS (SELECT 1 FROM dbo.BancoCorreoConfig WHERE Banco = 'BBVA' AND DondeBuscar = 'ASUNTO' AND Patron = N'Has realizado un consumo con tu tarjeta')
    INSERT INTO dbo.BancoCorreoConfig (Banco, Activo, DondeBuscar, Patron)
    VALUES ('BBVA', 0, 'ASUNTO', N'Has realizado un consumo con tu tarjeta');

COMMIT;
