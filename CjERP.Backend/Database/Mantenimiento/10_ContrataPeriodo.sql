/*
  Contratas - registro mensual (pantalla /mantenimiento/contrata).
  ESTADO: NO EJECUTADO (PV). Requiere autorización antes de correr en JC_Db. Idempotente.

  Diseño: la PERSONA vive en dbo.EmpleadoCj (IdCargo = 52, alta una sola vez, ver
  MantenimientoExternosController ruta "contratas"). Lo que cambia cada mes (contratista, cliente,
  proyecto, sitio) se guarda aquí: una fila por persona y periodo (yyyyMM).
  PV: dbo.SctrEmpleadoContrata (script Recursoshumanos/14) guarda la contratista vigente para SCTR; este
  registro mensual puede discrepar de esa relación. Decidir cuál manda antes de cruzarlos.
*/
SET NOCOUNT ON;

IF OBJECT_ID(N'dbo.EmpleadoCj', N'U') IS NULL
BEGIN
    RAISERROR('No existe dbo.EmpleadoCj. Script cancelado.', 16, 1);
    SET NOEXEC ON;
END;
GO

IF OBJECT_ID(N'dbo.ContrataPeriodo', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.ContrataPeriodo
    (
        IdContrataPeriodo INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_ContrataPeriodo PRIMARY KEY,
        IdEmpleado        INT NOT NULL CONSTRAINT FK_ContrataPeriodo_Empleado REFERENCES dbo.EmpleadoCj (IdEmpleado),
        Periodo           INT NOT NULL,                  -- yyyyMM
        IdContratista     INT NULL,                      -- Constante.Campo = 'CONTRATISTA_SCTR' (Correlativo)
        IdClienteCj       INT NULL,                      -- Constante CLIENTE_CJ
        Proyecto          NVARCHAR(200) NULL,
        Site              NVARCHAR(200) NULL,
        Observacion       NVARCHAR(500) NULL,
        UsuarioCre        NVARCHAR(50) NOT NULL,
        FechaCre          DATETIME2(0) NOT NULL CONSTRAINT DF_ContrataPeriodo_FecCre DEFAULT (SYSDATETIME()),
        UsuarioMod        NVARCHAR(50) NULL,
        FechaMod          DATETIME2(0) NULL,
        CONSTRAINT CK_ContrataPeriodo_Periodo CHECK (Periodo BETWEEN 200001 AND 209912 AND Periodo % 100 BETWEEN 1 AND 12),
        CONSTRAINT UQ_ContrataPeriodo UNIQUE (IdEmpleado, Periodo)
    );
    CREATE INDEX IX_ContrataPeriodo_Periodo ON dbo.ContrataPeriodo (Periodo, IdContratista);
END;
GO
