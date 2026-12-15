/*
  SCTR - pestaña Pólizas: cobertura de empleados, externos Y contratas, y lista general de asegurables.
  ESTADO: NO EJECUTADO (PV). Idempotente. Requiere: 14 (tablas SCTR), 20 (EmpleadoCj.DniImg) y Mantenimiento/12 (ContrataPersona).

  1. dbo.ContrataPersona.DniImg: rutas del DNI (mismo formato que EmpleadoCj.DniImg: 'ruta;ruta', _F_ frente / _R_ reverso).
  2. dbo.SctrPolizaEmpleado: la cobertura puede ser de un EmpleadoCj (IdEmpleado) o de una contrata (IdContrata), uno solo de los dos
     (CHECK). El UNIQUE (IdSctrPoliza, IdEmpleado) pasa a dos índices únicos filtrados. Solo se toca esta tabla; el resto de tablas SCTR
     (solicitudes, descuentos, incidencias, lotes) se adaptará cuando se construyan sus pestañas.
  3. dbo.vw_Sctr_Asegurables: lista general (cargos 50/51/52 de EmpleadoCj + ContrataPersona) con banderas de activo y DNI frente/reverso.
     Regla de negocio: solo se asegura a quien esté ACTIVO y tenga el DNI (frente y reverso) cargado.
*/
SET NOCOUNT ON;

IF COL_LENGTH(N'dbo.EmpleadoCj', N'DniImg') IS NULL
   OR OBJECT_ID(N'dbo.ContrataPersona', N'U') IS NULL
   OR OBJECT_ID(N'dbo.SctrPolizaEmpleado', N'U') IS NULL
BEGIN
    RAISERROR('Faltan prerequisitos: ejecute Recursoshumanos/14 y 20 y Mantenimiento/12 antes de este script.', 16, 1);
    SET NOEXEC ON;
END;
GO

/* 1. DNI de contratas -------------------------------------------------------------------------------- */
IF COL_LENGTH(N'dbo.ContrataPersona', N'DniImg') IS NULL
    ALTER TABLE dbo.ContrataPersona ADD DniImg NVARCHAR(1000) NULL;
GO

/* 2. SctrPolizaEmpleado: IdEmpleado o IdContrata --------------------------------------------------- */
IF COL_LENGTH(N'dbo.SctrPolizaEmpleado', N'IdContrata') IS NULL
BEGIN
    IF EXISTS (SELECT 1 FROM sys.indexes WHERE object_id = OBJECT_ID(N'dbo.SctrPolizaEmpleado') AND name = N'IX_SctrPolizaEmpleado_Empleado')
        DROP INDEX IX_SctrPolizaEmpleado_Empleado ON dbo.SctrPolizaEmpleado;
    IF EXISTS (SELECT 1 FROM sys.key_constraints WHERE parent_object_id = OBJECT_ID(N'dbo.SctrPolizaEmpleado') AND name = N'UQ_SctrPolizaEmpleado')
        ALTER TABLE dbo.SctrPolizaEmpleado DROP CONSTRAINT UQ_SctrPolizaEmpleado;
    IF EXISTS (SELECT 1 FROM sys.foreign_keys WHERE parent_object_id = OBJECT_ID(N'dbo.SctrPolizaEmpleado') AND name = N'FK_SctrPolizaEmpleado_Empleado')
        ALTER TABLE dbo.SctrPolizaEmpleado DROP CONSTRAINT FK_SctrPolizaEmpleado_Empleado;

    ALTER TABLE dbo.SctrPolizaEmpleado ALTER COLUMN IdEmpleado INT NULL;
    ALTER TABLE dbo.SctrPolizaEmpleado ADD IdContrata INT NULL;
    -- Contratista histórica de una contrata (dbo.ContrataContratista). IdContratistaHist sigue siendo el catálogo CONTRATISTA_SCTR (Constante).
    ALTER TABLE dbo.SctrPolizaEmpleado ADD IdContrataContratistaHist INT NULL;
END;
GO

IF COL_LENGTH(N'dbo.SctrPolizaEmpleado', N'IdContrata') IS NOT NULL
BEGIN
    IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE parent_object_id = OBJECT_ID(N'dbo.SctrPolizaEmpleado') AND name = N'FK_SctrPolizaEmpleado_Empleado')
        ALTER TABLE dbo.SctrPolizaEmpleado ADD CONSTRAINT FK_SctrPolizaEmpleado_Empleado
            FOREIGN KEY (IdEmpleado) REFERENCES dbo.EmpleadoCj (IdEmpleado);

    IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE parent_object_id = OBJECT_ID(N'dbo.SctrPolizaEmpleado') AND name = N'FK_SctrPolizaEmpleado_Contrata')
        ALTER TABLE dbo.SctrPolizaEmpleado ADD CONSTRAINT FK_SctrPolizaEmpleado_Contrata
            FOREIGN KEY (IdContrata) REFERENCES dbo.ContrataPersona (IdContrata);

    IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE parent_object_id = OBJECT_ID(N'dbo.SctrPolizaEmpleado') AND name = N'FK_SctrPolizaEmpleado_ContrataContratista')
        ALTER TABLE dbo.SctrPolizaEmpleado ADD CONSTRAINT FK_SctrPolizaEmpleado_ContrataContratista
            FOREIGN KEY (IdContrataContratistaHist) REFERENCES dbo.ContrataContratista (IdContratista);

    IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id = OBJECT_ID(N'dbo.SctrPolizaEmpleado') AND name = N'CK_SctrPolizaEmpleado_Persona')
        ALTER TABLE dbo.SctrPolizaEmpleado ADD CONSTRAINT CK_SctrPolizaEmpleado_Persona CHECK
            ((IdEmpleado IS NOT NULL AND IdContrata IS NULL) OR (IdEmpleado IS NULL AND IdContrata IS NOT NULL));

    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id = OBJECT_ID(N'dbo.SctrPolizaEmpleado') AND name = N'UX_SctrPolizaEmpleado_Empleado')
        CREATE UNIQUE INDEX UX_SctrPolizaEmpleado_Empleado ON dbo.SctrPolizaEmpleado (IdSctrPoliza, IdEmpleado) WHERE IdEmpleado IS NOT NULL;

    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id = OBJECT_ID(N'dbo.SctrPolizaEmpleado') AND name = N'UX_SctrPolizaEmpleado_Contrata')
        CREATE UNIQUE INDEX UX_SctrPolizaEmpleado_Contrata ON dbo.SctrPolizaEmpleado (IdSctrPoliza, IdContrata) WHERE IdContrata IS NOT NULL;

    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id = OBJECT_ID(N'dbo.SctrPolizaEmpleado') AND name = N'IX_SctrPolizaEmpleado_Empleado')
        CREATE INDEX IX_SctrPolizaEmpleado_Empleado ON dbo.SctrPolizaEmpleado (IdEmpleado, VigenciaDesde, VigenciaHasta) WHERE IdEmpleado IS NOT NULL;

    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id = OBJECT_ID(N'dbo.SctrPolizaEmpleado') AND name = N'IX_SctrPolizaEmpleado_Contrata')
        CREATE INDEX IX_SctrPolizaEmpleado_Contrata ON dbo.SctrPolizaEmpleado (IdContrata, VigenciaDesde, VigenciaHasta) WHERE IdContrata IS NOT NULL;
END;
GO

/* 3. Lista general de asegurables --------------------------------------------------------------------- */
CREATE OR ALTER VIEW dbo.vw_Sctr_Asegurables
AS
SELECT
    CAST(CASE e.IdCargo WHEN 51 THEN 'EXTERNO' WHEN 52 THEN 'CONTRATA' ELSE 'PROPIO' END AS VARCHAR(10)) AS TipoPersonal,
    e.IdEmpleado,
    CAST(NULL AS INT)                                  AS IdContrata,
    e.IdCargo,
    e.NombreEmpleado                                   AS Nombre,
    e.IdDocumento                                      AS IdTipoDocumento,
    td.ValorIni                                        AS TipoDocumento,
    e.NroDocumento,
    CAST(CASE WHEN e.IdActivo = 1 THEN 1 ELSE 0 END AS bit) AS EsActivo,
    CAST(CASE WHEN e.DniImg LIKE '%\_F\_%' ESCAPE '\' THEN 1 ELSE 0 END AS bit) AS TieneDniFrente,
    CAST(CASE WHEN e.DniImg LIKE '%\_R\_%' ESCAPE '\' THEN 1 ELSE 0 END AS bit) AS TieneDniReverso
FROM dbo.EmpleadoCj e
OUTER APPLY (SELECT TOP (1) k.ValorIni FROM dbo.Constante k WHERE k.Campo = 'TIPO_DOC' AND k.Correlativo = e.IdDocumento ORDER BY k.Correlativo) td
WHERE e.IdCargo IN (50, 51, 52)
UNION ALL
SELECT
    CAST('CONTRATA' AS VARCHAR(10)),
    CAST(NULL AS INT),
    p.IdContrata,
    52,
    p.NombreContrata,
    p.IdDocumento,
    td.ValorIni,
    p.NroDocumento,
    p.Estado,
    CAST(CASE WHEN p.DniImg LIKE '%\_F\_%' ESCAPE '\' THEN 1 ELSE 0 END AS bit),
    CAST(CASE WHEN p.DniImg LIKE '%\_R\_%' ESCAPE '\' THEN 1 ELSE 0 END AS bit)
FROM dbo.ContrataPersona p
OUTER APPLY (SELECT TOP (1) k.ValorIni FROM dbo.Constante k WHERE k.Campo = 'TIPO_DOC' AND k.Correlativo = p.IdDocumento ORDER BY k.Correlativo) td;
GO
SET NOEXEC OFF;
