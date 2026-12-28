/* 01_pt_Constante.sql (T&S): catalogo generico minimo. SIRE usa Campo='EMPRESA_cj' (Adicional = RUC, ValorIni = nombre de la empresa). Idempotente. */
IF OBJECT_ID(N'dbo.pt_Constante', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.pt_Constante
    (
        IdConstante INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_pt_Constante PRIMARY KEY,
        Campo       VARCHAR(60)   NOT NULL,
        Correlativo INT           NOT NULL CONSTRAINT DF_pt_Constante_Corr DEFAULT (0),
        ValorIni    NVARCHAR(250) NULL,
        ValorFin    NVARCHAR(250) NULL,
        Adicional   NVARCHAR(250) NULL,
        EsActivo    BIT           NOT NULL CONSTRAINT DF_pt_Constante_Activo DEFAULT (1),
        FechaCreacion DATETIME2(0) NOT NULL CONSTRAINT DF_pt_Constante_Fecha DEFAULT (SYSDATETIME())
    );
    CREATE UNIQUE INDEX UX_pt_Constante_Campo_Corr ON dbo.pt_Constante (Campo, Correlativo);
END;
GO
