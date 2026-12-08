-- Pagos bancarios por correo, fase 2: BBVA, Interbank, pago de servicios de Scotiabank, y clasificacion de cada pago por
-- MEDIO (transferencia, pago de servicio, tarjeta de credito/debito) y AMBITO (empresa/personal).
-- PV: NO ejecutado en la BD real. Idempotente. Requiere haber ejecutado 20. EJECUTAR ANTES de desplegar el backend nuevo:
-- el insert y el listado de BancoPago ya usan las columnas MedioPago/Ambito y la tabla BancoCuentaConfig.
--
--   BancoPago.MedioPago / Ambito : valor por defecto que deduce el lector del correo.
--   BancoCuentaConfig            : reglas por cuenta o tarjeta de ORIGEN (ultimos digitos). Si existe, manda sobre el valor
--                                  del correo y se aplica al consultar (sin reprocesar). Sirve para decir que la tarjeta *7437
--                                  de BBVA es de credito, o que una cuenta es de la empresa.
SET XACT_ABORT ON;
BEGIN TRANSACTION;

IF COL_LENGTH('dbo.BancoPago', 'MedioPago') IS NULL
    ALTER TABLE dbo.BancoPago ADD MedioPago VARCHAR(20) NULL;   -- TRANSFERENCIA | PAGO_SERVICIO | TARJETA_CREDITO | TARJETA_DEBITO | TARJETA
IF COL_LENGTH('dbo.BancoPago', 'Ambito') IS NULL
    ALTER TABLE dbo.BancoPago ADD Ambito VARCHAR(10) NULL;      -- EMPRESA | PERSONAL

IF OBJECT_ID(N'dbo.BancoCuentaConfig', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.BancoCuentaConfig
    (
        Id INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_BancoCuentaConfig PRIMARY KEY,
        Banco VARCHAR(30) NOT NULL,
        Referencia NVARCHAR(30) NOT NULL,        -- ultimos digitos de la cuenta/tarjeta de origen (ej. 7437, 6618, 3659)
        Medio VARCHAR(20) NULL,                  -- si es NULL se deja el que deduce el correo
        Ambito VARCHAR(10) NULL,                 -- si es NULL se deja el que deduce el correo
        Descripcion NVARCHAR(200) NULL,
        Activo BIT NOT NULL CONSTRAINT DF_BancoCuentaConfig_Activo DEFAULT (1),
        CONSTRAINT CK_BancoCuentaConfig_Medio CHECK (Medio IS NULL OR Medio IN ('TRANSFERENCIA','PAGO_SERVICIO','TARJETA_CREDITO','TARJETA_DEBITO','TARJETA')),
        CONSTRAINT CK_BancoCuentaConfig_Ambito CHECK (Ambito IS NULL OR Ambito IN ('EMPRESA','PERSONAL')),
        CONSTRAINT UQ_BancoCuentaConfig UNIQUE (Banco, Referencia)
    );
END;

-- Pagos ya cargados antes de este script (solo Scotiabank y BCP, transferencias personales).
-- EXEC: las columnas se crean en este mismo lote y SQL Server las validaria antes de ejecutar el ALTER (error 207).
EXEC (N'UPDATE dbo.BancoPago SET MedioPago = ''TRANSFERENCIA'' WHERE MedioPago IS NULL;');
EXEC (N'UPDATE dbo.BancoPago SET Ambito = ''PERSONAL'' WHERE Ambito IS NULL;');

-- Reglas de reconocimiento nuevas.
-- Scotiabank "pago de servicio": el asunto es solo "Constancia de operación" (igual que otros avisos que NO son pagos),
-- por eso se reconoce por el texto del cuerpo.
IF NOT EXISTS (SELECT 1 FROM dbo.BancoCorreoConfig WHERE Banco = 'SCOTIABANK' AND DondeBuscar = 'CUERPO' AND Patron = N'constancia de tu pago de servicio')
    INSERT INTO dbo.BancoCorreoConfig (Banco, Activo, DondeBuscar, Patron)
    VALUES ('SCOTIABANK', 1, 'CUERPO', N'constancia de tu pago de servicio');
-- Interbank Empresas: "Constancia de Transferencia a terceros" (el asunto tambien lo usa BCP; el cuerpo es distinto).
IF NOT EXISTS (SELECT 1 FROM dbo.BancoCorreoConfig WHERE Banco = 'INTERBANK' AND DondeBuscar = 'CUERPO' AND Patron = N'Constancia de solicitud')
    INSERT INTO dbo.BancoCorreoConfig (Banco, Activo, DondeBuscar, Patron)
    VALUES ('INTERBANK', 1, 'CUERPO', N'Constancia de solicitud');
-- BBVA: transferencia interbancaria y consumo con tarjeta pasan a ACTIVAS.
UPDATE dbo.BancoCorreoConfig SET Activo = 1 WHERE Banco = 'BBVA';

COMMIT;

-- Ejemplos (ajustar y ejecutar a mano segun lo que confirme el usuario):
-- INSERT INTO dbo.BancoCuentaConfig (Banco, Referencia, Medio, Ambito, Descripcion) VALUES ('BBVA', N'7437', 'TARJETA_CREDITO', 'PERSONAL', N'Tarjeta BBVA terminada en 7437');
-- INSERT INTO dbo.BancoCuentaConfig (Banco, Referencia, Medio, Ambito, Descripcion) VALUES ('INTERBANK', N'3659', NULL, 'EMPRESA', N'Cuenta corriente T&S Corporation');
