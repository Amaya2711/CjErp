/*
  Logistica de equipos - MAESTRO DE MATERIALES (migracion de «Agregar material» de FrmLogistic_v1, pestaña Insertar).
  PV: NO ejecutado ni probado contra la BD. Validar en BD las columnas de dbo.Material (CodPap, NombreMaterial, CodEstado,
  UnidadMedida, FechaEliminar, UsuarioDel: son las que usa el formulario antiguo). Ejecutar DESPUES del script 24 (auditoria).

  Reglas del sistema antiguo:
    - Alta: solo materiales de CONSUMO (cod. 30...). CodPap = maximo + 1 dentro de 3000000000..3999999999 (primero: 3000000001).
            CodEstado = 1. Unidad de medida = Constante UNIDAD (ValorIni) y 'UND' por defecto.
    - Edicion: nombre y unidad de medida.
    - Eliminacion: logica (CodEstado = 0, FechaEliminar, UsuarioDel); nunca se borra la fila.
  Mejoras sobre el antiguo: nombre obligatorio (MAYUSCULAS, sin espacios dobles), sin duplicar nombre entre materiales activos,
  correlativo tomado con bloqueo, edicion auditada (AuditoriaCambios, Modulo LOGISTICA) y no se elimina un material con stock.
  Errores propios: 51450..51455.

  sp_Logistica_Material_Guardar   @CodPap NULL = alta; con valor = edicion (solo nombre/unidad).
  sp_Logistica_Material_Eliminar  baja logica.
*/
SET NOCOUNT ON;
GO

CREATE OR ALTER PROCEDURE dbo.sp_Logistica_Material_Guardar
  @CodPap         nvarchar(20)  = NULL,
  @NombreMaterial nvarchar(200),
  @UnidadMedida   nvarchar(20)  = NULL,
  @Usuario        nvarchar(50)  = NULL
AS
BEGIN
  SET NOCOUNT ON;
  SET XACT_ABORT ON;

  SET @NombreMaterial = LTRIM(RTRIM(@NombreMaterial));
  WHILE CHARINDEX(N'  ', @NombreMaterial) > 0 SET @NombreMaterial = REPLACE(@NombreMaterial, N'  ', N' ');
  SET @NombreMaterial = UPPER(@NombreMaterial);
  SET @UnidadMedida = ISNULL(NULLIF(LTRIM(RTRIM(@UnidadMedida)), N''), N'UND');
  SET @CodPap = NULLIF(LTRIM(RTRIM(@CodPap)), N'');
  SET @Usuario = ISNULL(NULLIF(LTRIM(RTRIM(@Usuario)), N''), N'SISTEMA');

  IF @NombreMaterial IS NULL OR LEN(@NombreMaterial) < 3
    THROW 51450, 'Ingrese el nombre del material (minimo 3 caracteres).', 1;

  DECLARE @cod bigint, @nombreAnt nvarchar(200), @umAnt nvarchar(20), @estAnt int;

  BEGIN TRY
    BEGIN TRANSACTION;

    IF @CodPap IS NULL
    BEGIN
      IF EXISTS (SELECT 1 FROM dbo.Material WITH (UPDLOCK, HOLDLOCK)
                 WHERE CodEstado = 1 AND UPPER(LTRIM(RTRIM(NombreMaterial))) = @NombreMaterial)
        THROW 51451, 'Ya existe un material activo con ese nombre.', 1;

      SELECT @cod = ISNULL(MAX(TRY_CAST(CodPap AS bigint)), 3000000000) + 1
      FROM dbo.Material WITH (UPDLOCK, HOLDLOCK)
      WHERE TRY_CAST(CodPap AS bigint) BETWEEN 3000000000 AND 3999999999;

      IF @cod > 3999999999
        THROW 51452, 'Se agotaron los codigos de materiales de consumo (30...).', 1;

      INSERT dbo.Material (CodPap, NombreMaterial, CodEstado, UnidadMedida)
      VALUES (CAST(@cod AS nvarchar(20)), @NombreMaterial, 1, @UnidadMedida);
    END
    ELSE
    BEGIN
      SELECT @nombreAnt = NombreMaterial, @umAnt = UnidadMedida, @estAnt = CodEstado
      FROM dbo.Material WITH (UPDLOCK, HOLDLOCK) WHERE CodPap = @CodPap;

      IF @@ROWCOUNT = 0 THROW 51453, 'El material no existe.', 1;
      IF ISNULL(@estAnt, 0) <> 1 THROW 51454, 'El material esta eliminado y no se puede modificar.', 1;
      IF EXISTS (SELECT 1 FROM dbo.Material WHERE CodEstado = 1 AND CodPap <> @CodPap
                 AND UPPER(LTRIM(RTRIM(NombreMaterial))) = @NombreMaterial)
        THROW 51451, 'Ya existe un material activo con ese nombre.', 1;

      UPDATE dbo.Material SET NombreMaterial = @NombreMaterial, UnidadMedida = @UnidadMedida WHERE CodPap = @CodPap;
      SET @cod = TRY_CAST(@CodPap AS bigint);

      CREATE TABLE #Aud (Entidad nvarchar(100), IdRegistro nvarchar(100), Seccion nvarchar(100) NULL, Campo nvarchar(100),
                         ValorAnterior nvarchar(max) NULL, ValorNuevo nvarchar(max) NULL);
      INSERT #Aud VALUES (N'Material', @CodPap, N'MATERIALES', N'NombreMaterial', @nombreAnt, @NombreMaterial),
                         (N'Material', @CodPap, N'MATERIALES', N'UnidadMedida', @umAnt, @UnidadMedida);
      EXEC dbo.sp_Logistica_Auditar @Usuario = @Usuario;
    END;

    COMMIT TRANSACTION;
  END TRY
  BEGIN CATCH
    IF XACT_STATE() <> 0 ROLLBACK TRANSACTION;
    THROW;
  END CATCH;

  SELECT m.CodPap, m.NombreMaterial, m.UnidadMedida, m.CodEstado
  FROM dbo.Material m WHERE TRY_CAST(m.CodPap AS bigint) = @cod;
END;
GO

CREATE OR ALTER PROCEDURE dbo.sp_Logistica_Material_Eliminar
  @CodPap  nvarchar(20),
  @Usuario nvarchar(50) = NULL
AS
BEGIN
  SET NOCOUNT ON;
  SET XACT_ABORT ON;

  SET @CodPap = NULLIF(LTRIM(RTRIM(@CodPap)), N'');
  SET @Usuario = ISNULL(NULLIF(LTRIM(RTRIM(@Usuario)), N''), N'SISTEMA');
  DECLARE @estAnt int;

  BEGIN TRY
    BEGIN TRANSACTION;

    SELECT @estAnt = CodEstado FROM dbo.Material WITH (UPDLOCK, HOLDLOCK) WHERE CodPap = @CodPap;
    IF @@ROWCOUNT = 0 THROW 51453, 'El material no existe.', 1;
    IF ISNULL(@estAnt, 0) <> 1 THROW 51454, 'El material ya esta eliminado.', 1;

    -- No se da de baja un material con saldo en alguna cola de stock.
    IF OBJECT_ID(N'dbo.MaterialStock', N'U') IS NOT NULL
       AND EXISTS (SELECT 1 FROM dbo.MaterialStock WHERE CodPap = @CodPap AND ISNULL(Stock, 0) <> 0)
      THROW 51455, 'El material tiene stock; no se puede eliminar.', 1;

    UPDATE dbo.Material SET CodEstado = 0, FechaEliminar = GETDATE(), UsuarioDel = @Usuario WHERE CodPap = @CodPap;

    CREATE TABLE #Aud (Entidad nvarchar(100), IdRegistro nvarchar(100), Seccion nvarchar(100) NULL, Campo nvarchar(100),
                       ValorAnterior nvarchar(max) NULL, ValorNuevo nvarchar(max) NULL);
    INSERT #Aud VALUES (N'Material', @CodPap, N'MATERIALES', N'CodEstado', N'1', N'0');
    EXEC dbo.sp_Logistica_Auditar @Usuario = @Usuario;

    COMMIT TRANSACTION;
  END TRY
  BEGIN CATCH
    IF XACT_STATE() <> 0 ROLLBACK TRANSACTION;
    THROW;
  END CATCH;
END;
GO
