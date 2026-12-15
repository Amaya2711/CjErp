/*
 EmpleadoCj.DniImg - ruta(s) de la imagen del DNI en SharePoint (CJ-PROYECTOS / APLICATIVOS EXTERNOS / DNI).
 Aplica a cualquier EmpleadoCj (cargo 50 propio, 51 externo, 52 contrata y demas): la imagen cuelga del empleado.
 Formato de DniImg: rutas separadas por ';' (maximo 2). El lado se reconoce por el sufijo del nombre del archivo:
   <IdEmpleado>_<NroDocumento>_F_<yyyyMMddHHmmss>.<ext>  = frente   |   ..._R_...  = reverso.
 Ejemplo: APLICATIVOS EXTERNOS/DNI/1160_12345678_F_20261214101500.jpg;APLICATIVOS EXTERNOS/DNI/1160_12345678_R_20261214101530.jpg
 Idempotente. Los SP existentes (sp_EmpleadoCj_*) NO se modifican: agregar una columna nullable no los afecta.
 SP nuevos: sp_EmpleadoCj_DniImg_Obtener / sp_EmpleadoCj_DniImg_Actualizar. THROW 53050-53052.
 PV: no ejecutado en BD real.
*/
IF COL_LENGTH('dbo.EmpleadoCj', 'DniImg') IS NULL
    ALTER TABLE dbo.EmpleadoCj ADD DniImg NVARCHAR(1000) NULL;
GO

CREATE OR ALTER PROCEDURE dbo.sp_EmpleadoCj_DniImg_Obtener
    @IdEmpleado INT
AS
BEGIN
    SET NOCOUNT ON;
    SELECT IdEmpleado, NombreEmpleado, NroDocumento, IdCargo, DniImg
    FROM dbo.EmpleadoCj
    WHERE IdEmpleado = @IdEmpleado;
END;
GO

CREATE OR ALTER PROCEDURE dbo.sp_EmpleadoCj_DniImg_Actualizar
    @IdEmpleado INT,
    @DniImg     NVARCHAR(1000) = NULL   -- valor completo ya armado ('ruta1;ruta2'); NULL o vacio = sin imagen
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    IF NOT EXISTS (SELECT 1 FROM dbo.EmpleadoCj WHERE IdEmpleado = @IdEmpleado)
        THROW 53050, 'El empleado no existe.', 1;
    IF LEN(ISNULL(@DniImg, '')) > 1000
        THROW 53051, 'Las rutas del DNI superan los 1000 caracteres.', 1;

    DECLARE @Anterior NVARCHAR(1000);
    SELECT @Anterior = DniImg FROM dbo.EmpleadoCj WHERE IdEmpleado = @IdEmpleado;

    UPDATE dbo.EmpleadoCj SET DniImg = NULLIF(LTRIM(RTRIM(@DniImg)), '') WHERE IdEmpleado = @IdEmpleado;

    SELECT @IdEmpleado AS IdEmpleado, @Anterior AS DniImgAnterior, NULLIF(LTRIM(RTRIM(@DniImg)), '') AS DniImg;
END;
GO
