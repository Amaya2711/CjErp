/*
  SCTR - Paso 5: adaptador de alta de personal de CONTRATA (IdCargo 52) y su relación con la contratista.

  ESTADO: NO EJECUTADO (PV). Requiere 13 (cargo 52 + catálogo CONTRATISTA_SCTR cargado), 14 y 15.

  Por qué un adaptador y no reutilizar el alta existente:
    El alta actual de empleados/externos (SQL inline en MantenimientoEmpleados/ExternosController) crea, además de
    EmpleadoCj, un registro en dbo.Empleado (IdCargo 10) y un usuario con clave inicial, y sigue el flujo de
    aprobación 9 -> 1. Eso NO corresponde al personal de contrata. Este adaptador NO modifica ningún
    procedimiento ni controller existente.

  Qué hace sp_Sctr_EmpleadoContrata_Registrar (una transacción):
    1. Serializa por documento (sp_getapplock) y vuelve a buscar el documento en TODA EmpleadoCj
       (cualquier cargo/estado). Si existe, NO crea nada (THROW 53011).
    2. Inserta UNA fila en EmpleadoCj con IdCargo = 52, IdEstado = 1, IdActivo = 1 (decisión 2026-12-14),
       con el mismo patrón de IdEmpleado (MAX+1 con UPDLOCK,HOLDLOCK) que usa el alta existente.
       IdAptobeneficio = 2 (no apto): excluye a la contrata de adelantos/préstamos.
       IdEmpRel = 0: sin registro en dbo.Empleado. No crea usuario.
    3. Si se indica @IdEmpresaCj, inserta una fila mínima en EmpleadoCjDetalle (solo la empresa).
    4. Registra la contratista vigente en SctrEmpleadoContrata.
  La auditoría (alta) no se registra aquí: la regla del ERP audita solo modificaciones.

  Requiere: fecha de nacimiento (SCTR la necesita para el broker) y contratista existente en
  Constante Campo = 'CONTRATISTA_SCTR'. El tipo de documento debe existir en Constante TIPO_DOC.
  Códigos de error de negocio: THROW 53xxx.
*/

CREATE OR ALTER PROCEDURE dbo.sp_Sctr_EmpleadoContrata_Registrar
    @NombreEmpleado NVARCHAR(500),
    @IdDocumento    INT,
    @NroDocumento   NVARCHAR(22),
    @FechaNacimiento DATE,
    @IdContratista  INT,
    @UsuarioAccion  NVARCHAR(50),
    @IdSexo         INT = NULL,
    @Telefono       NVARCHAR(100) = NULL,
    @Correo         NVARCHAR(400) = NULL,
    @Direccion      NVARCHAR(1000) = NULL,
    @FechaInicio    DATE = NULL,
    @IdEmpresaCj    INT = NULL
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    DECLARE @Doc NVARCHAR(22) = UPPER(LTRIM(RTRIM(ISNULL(@NroDocumento, N''))));
    DECLARE @Nombre NVARCHAR(500) = LTRIM(RTRIM(ISNULL(@NombreEmpleado, N'')));
    DECLARE @Usuario NVARCHAR(50) = NULLIF(LTRIM(RTRIM(ISNULL(@UsuarioAccion, N''))), N'');
    DECLARE @Inicio DATE = ISNULL(@FechaInicio, CAST(GETDATE() AS DATE));

    IF @Nombre = N'' THROW 53005, 'Debe indicar el nombre.', 1;
    IF @Doc = N'' THROW 53001, 'Debe indicar el número de documento.', 1;
    IF @Usuario IS NULL THROW 53006, 'Debe indicar el usuario que registra.', 1;
    IF @FechaNacimiento IS NULL OR @FechaNacimiento > CAST(GETDATE() AS DATE)
        THROW 53007, 'Debe indicar una fecha de nacimiento válida.', 1;
    IF NOT EXISTS (SELECT 1 FROM dbo.Constante WHERE Campo = 'TIPO_DOC' AND Correlativo = @IdDocumento)
        THROW 53013, 'El tipo de documento no existe en el catálogo (Constante TIPO_DOC).', 1;
    IF NOT EXISTS (SELECT 1 FROM dbo.Constante WHERE Campo = 'CONTRATISTA_SCTR' AND Correlativo = @IdContratista)
        THROW 53012, 'La contratista no existe en el catálogo (Constante CONTRATISTA_SCTR).', 1;
    IF @IdEmpresaCj IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dbo.Constante WHERE Campo = 'EMPRESA_CJ' AND Correlativo = @IdEmpresaCj)
        THROW 53014, 'La empresa no existe en el catálogo (Constante EMPRESA_CJ).', 1;
    IF NOT EXISTS (SELECT 1 FROM dbo.Constante WHERE Campo = 'CARGO' AND Programa = 'ASIGNACIONES' AND Correlativo = 52)
        THROW 53015, 'El cargo 52 (CONTRATA_CJ) no está registrado. Ejecute el script 13.', 1;

    DECLARE @IdEmpleado INT, @IdContrata INT, @Resource NVARCHAR(255) = N'SCTR_DOC_' + @Doc, @Lock INT;

    BEGIN TRY
        BEGIN TRANSACTION;

        EXEC @Lock = sp_getapplock @Resource = @Resource, @LockMode = 'Exclusive', @LockOwner = 'Transaction', @LockTimeout = 10000;
        IF @Lock < 0 THROW 53010, 'No se pudo obtener el bloqueo del documento. Intente nuevamente.', 1;

        /* Duplicados: TODA la tabla, cualquier cargo/estado/activo */
        DECLARE @Existentes INT = (SELECT COUNT(*) FROM dbo.EmpleadoCj WHERE UPPER(LTRIM(RTRIM(NroDocumento))) = @Doc);
        IF @Existentes > 0
            THROW 53011, 'El documento ya existe en EmpleadoCj. No se crea otro registro: use sp_Sctr_Empleado_BuscarDocumento y regularice con RRHH.', 1;

        SELECT @IdEmpleado = ISNULL(MAX(IdEmpleado), 0) + 1 FROM dbo.EmpleadoCj WITH (UPDLOCK, HOLDLOCK);

        INSERT INTO dbo.EmpleadoCj
        (
            IdEmpleado, NombreEmpleado, InicialesEmpleado, IdCargo, IdDocumento, IdSexo, NroDocumento,
            Telefono, Correo, UsuarioCre, FechaCreacion, IdEstado, Direccion,
            FechaIniLaboral, IdActivo, IdAptobeneficio, IdEmpRel, IdEstable, IdEmpleadoAnt, fecnacimiento
        )
        VALUES
        (
            @IdEmpleado, @Nombre, N'', 52, @IdDocumento, @IdSexo, @Doc,
            NULLIF(LTRIM(RTRIM(ISNULL(@Telefono, N''))), N''), NULLIF(LTRIM(RTRIM(ISNULL(@Correo, N''))), N''),
            @Usuario, SYSDATETIME(), 1, NULLIF(LTRIM(RTRIM(ISNULL(@Direccion, N''))), N''),
            @Inicio, 1, 2, 0, 0, 0, @FechaNacimiento
        );

        IF @IdEmpresaCj IS NOT NULL
            INSERT INTO dbo.EmpleadoCjDetalle (IdEmpleadoCj, IdEmpresaCj) VALUES (@IdEmpleado, @IdEmpresaCj);

        INSERT INTO dbo.SctrEmpleadoContrata (IdEmpleado, IdContratista, FechaInicio, Estado, IdUsuarioRegistro)
        VALUES (@IdEmpleado, @IdContratista, @Inicio, 1, @Usuario);
        SET @IdContrata = SCOPE_IDENTITY();

        COMMIT TRANSACTION;

        SELECT @IdEmpleado AS IdEmpleado, @IdContrata AS IdSctrEmpleadoContrata, 52 AS IdCargo, 'CONTRATA' AS TipoPersonal;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
        THROW;
    END CATCH;
END;
GO

CREATE OR ALTER PROCEDURE dbo.sp_Sctr_EmpleadoContrata_RegistrarAsignacion
    @IdEmpleado    INT,
    @IdContratista INT,
    @UsuarioAccion NVARCHAR(50),
    @FechaInicio   DATE = NULL
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    DECLARE @Usuario NVARCHAR(50) = NULLIF(LTRIM(RTRIM(ISNULL(@UsuarioAccion, N''))), N'');
    DECLARE @Inicio DATE = ISNULL(@FechaInicio, CAST(GETDATE() AS DATE));
    IF @Usuario IS NULL THROW 53006, 'Debe indicar el usuario que registra.', 1;

    IF NOT EXISTS (SELECT 1 FROM dbo.EmpleadoCj WHERE IdEmpleado = @IdEmpleado AND IdCargo = 52 AND IdActivo = 1)
        THROW 53020, 'El empleado no existe, no está vigente o no es personal de contrata (cargo 52).', 1;
    IF NOT EXISTS (SELECT 1 FROM dbo.Constante WHERE Campo = 'CONTRATISTA_SCTR' AND Correlativo = @IdContratista)
        THROW 53012, 'La contratista no existe en el catálogo (Constante CONTRATISTA_SCTR).', 1;

    BEGIN TRY
        BEGIN TRANSACTION;

        DECLARE @IdActual INT, @ContratistaActual INT, @InicioActual DATE;
        SELECT TOP (1) @IdActual = IdSctrEmpleadoContrata, @ContratistaActual = IdContratista, @InicioActual = FechaInicio
        FROM dbo.SctrEmpleadoContrata WITH (UPDLOCK, HOLDLOCK)
        WHERE IdEmpleado = @IdEmpleado AND Estado = 1 AND FechaFin IS NULL;

        IF @IdActual IS NOT NULL AND @ContratistaActual = @IdContratista
            THROW 53021, 'El empleado ya está asignado a esa contratista.', 1;
        IF @IdActual IS NOT NULL AND @Inicio <= @InicioActual
            THROW 53022, 'La fecha de inicio debe ser posterior al inicio de la asignación vigente.', 1;

        IF @IdActual IS NOT NULL
            UPDATE dbo.SctrEmpleadoContrata SET FechaFin = DATEADD(DAY, -1, @Inicio) WHERE IdSctrEmpleadoContrata = @IdActual;

        INSERT INTO dbo.SctrEmpleadoContrata (IdEmpleado, IdContratista, FechaInicio, Estado, IdUsuarioRegistro)
        VALUES (@IdEmpleado, @IdContratista, @Inicio, 1, @Usuario);

        COMMIT TRANSACTION;

        SELECT SCOPE_IDENTITY() AS IdSctrEmpleadoContrata, @IdActual AS IdAsignacionCerrada;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
        THROW;
    END CATCH;
END;
GO

CREATE OR ALTER PROCEDURE dbo.sp_Sctr_EmpleadoContrata_FinalizarAsignacion
    @IdEmpleado INT,
    @FechaFin   DATE = NULL
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Fin DATE = ISNULL(@FechaFin, CAST(GETDATE() AS DATE));

    DECLARE @Id INT, @Inicio DATE;
    SELECT TOP (1) @Id = IdSctrEmpleadoContrata, @Inicio = FechaInicio
    FROM dbo.SctrEmpleadoContrata
    WHERE IdEmpleado = @IdEmpleado AND Estado = 1 AND FechaFin IS NULL;

    IF @Id IS NULL THROW 53023, 'El empleado no tiene una asignación vigente.', 1;
    IF @Fin < @Inicio THROW 53024, 'La fecha fin no puede ser anterior al inicio de la asignación.', 1;

    UPDATE dbo.SctrEmpleadoContrata SET FechaFin = @Fin WHERE IdSctrEmpleadoContrata = @Id;
    SELECT @Id AS IdSctrEmpleadoContrata, @Fin AS FechaFin;
END;
GO

CREATE OR ALTER PROCEDURE dbo.sp_Sctr_EmpleadoContrata_ListarAsignaciones
    @IdEmpleado    INT = NULL,
    @IdContratista INT = NULL,
    @SoloVigentes  BIT = 1
AS
BEGIN
    SET NOCOUNT ON;

    SELECT c.IdSctrEmpleadoContrata, c.IdEmpleado, e.NombreEmpleado, e.NroDocumento, e.IdCargo,
           c.IdContratista, k.ValorIni AS Contratista, k.ValorFin AS Ruc,
           c.FechaInicio, c.FechaFin, c.Estado,
           CAST(CASE WHEN c.Estado = 1 AND c.FechaFin IS NULL THEN 1 ELSE 0 END AS bit) AS EsVigente
    FROM dbo.SctrEmpleadoContrata c
    JOIN dbo.EmpleadoCj e ON e.IdEmpleado = c.IdEmpleado
    OUTER APPLY (SELECT TOP (1) x.ValorIni, x.ValorFin FROM dbo.Constante x WHERE x.Campo = 'CONTRATISTA_SCTR' AND x.Correlativo = c.IdContratista ORDER BY x.Correlativo) k
    WHERE (@IdEmpleado IS NULL OR c.IdEmpleado = @IdEmpleado)
      AND (@IdContratista IS NULL OR c.IdContratista = @IdContratista)
      AND (ISNULL(@SoloVigentes, 1) = 0 OR (c.Estado = 1 AND c.FechaFin IS NULL))
    ORDER BY e.NombreEmpleado, c.FechaInicio DESC;
END;
GO
