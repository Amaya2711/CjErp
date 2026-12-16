/*
  26_Cxp_Documentos_Declaracion.sql
  Control de DECLARACION ante SUNAT de las compras (dbo.CxpDocumentos).
  - Declarada: 0 = pendiente de declarar, 1 = ya declarada ante SUNAT.
  - PeriodoDeclaracion (yyyyMM): mes-año en que se declaro el documento (obligatorio cuando Declarada = 1).
  - FechaDeclaracion / UsuarioDeclaracion: cuando y quien la marco en el sistema.
  Volver a descargar la propuesta SIRE NO modifica estos campos (solo se insertan los registros nuevos).
  Idempotente. PV: NO ejecutado automaticamente; requiere el script 25. Revisar y ejecutar manualmente.
*/
IF OBJECT_ID(N'dbo.CxpDocumentos', N'U') IS NULL
    THROW 51600, 'Falta la tabla dbo.CxpDocumentos (script Database/Finanzas/25).', 1;
GO

IF COL_LENGTH(N'dbo.CxpDocumentos', N'Declarada') IS NULL
    ALTER TABLE dbo.CxpDocumentos ADD Declarada BIT NOT NULL CONSTRAINT DF_CxpDoc_Declarada DEFAULT 0;
GO
IF COL_LENGTH(N'dbo.CxpDocumentos', N'PeriodoDeclaracion') IS NULL
    ALTER TABLE dbo.CxpDocumentos ADD PeriodoDeclaracion CHAR(6) NULL;
GO
IF COL_LENGTH(N'dbo.CxpDocumentos', N'FechaDeclaracion') IS NULL
    ALTER TABLE dbo.CxpDocumentos ADD FechaDeclaracion DATETIME2(0) NULL;
GO
IF COL_LENGTH(N'dbo.CxpDocumentos', N'UsuarioDeclaracion') IS NULL
    ALTER TABLE dbo.CxpDocumentos ADD UsuarioDeclaracion VARCHAR(100) NULL;
GO

IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = N'CK_CxpDoc_Declaracion' AND parent_object_id = OBJECT_ID(N'dbo.CxpDocumentos'))
    ALTER TABLE dbo.CxpDocumentos ADD CONSTRAINT CK_CxpDoc_Declaracion
        CHECK (Declarada = 0 OR (PeriodoDeclaracion IS NOT NULL AND PeriodoDeclaracion LIKE '[0-9][0-9][0-9][0-9][0-1][0-9]'));
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_CxpDocumentos_Declaracion' AND object_id = OBJECT_ID(N'dbo.CxpDocumentos'))
    CREATE INDEX IX_CxpDocumentos_Declaracion ON dbo.CxpDocumentos (Periodo, Declarada, RucComprador);
GO
