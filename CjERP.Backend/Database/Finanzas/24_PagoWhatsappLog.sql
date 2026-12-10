/*
  Aviso de pago realizado por WhatsApp (Meta, plantilla "pago_realizado"). PV: NO ejecutado en BD.
  Un registro por intento de envio. El indice unico filtrado impide avisar dos veces el mismo recibo (solo una fila ENVIADO por Correlativo);
  los intentos con ERROR o SIN_TELEFONO quedan en el log y se pueden reintentar.
  Estados: ENVIADO | ERROR | SIN_TELEFONO.
*/
SET NOCOUNT ON;
GO

IF OBJECT_ID(N'dbo.PagoWhatsappLog', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.PagoWhatsappLog (
    Id            bigint IDENTITY(1,1) NOT NULL CONSTRAINT PK_PagoWhatsappLog PRIMARY KEY,
    Correlativo   int            NOT NULL,           -- Planilla.Correlativo
    IdSolicitante int            NULL,
    Telefono      nvarchar(30)   NULL,
    Estado        varchar(20)    NOT NULL,
    Mensaje       nvarchar(1000) NULL,               -- error o resumen de la respuesta de Meta
    Plantilla     nvarchar(100)  NULL,
    FechaCreacion datetime       NOT NULL CONSTRAINT DF_PagoWhatsappLog_Fecha DEFAULT (GETDATE())
  );
END;
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'UX_PagoWhatsappLog_Enviado' AND object_id = OBJECT_ID(N'dbo.PagoWhatsappLog'))
  CREATE UNIQUE INDEX UX_PagoWhatsappLog_Enviado ON dbo.PagoWhatsappLog (Correlativo) WHERE Estado = 'ENVIADO';
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_PagoWhatsappLog_Correlativo' AND object_id = OBJECT_ID(N'dbo.PagoWhatsappLog'))
  CREATE INDEX IX_PagoWhatsappLog_Correlativo ON dbo.PagoWhatsappLog (Correlativo, Id DESC);
GO
