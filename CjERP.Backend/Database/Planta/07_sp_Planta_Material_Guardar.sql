/* ------------------------------------------------------------------------------------------------
   Planta - crear o modificar un material (panel "Grabar material" de la pestana Solicitud). Reemplaza AgregarMaterial del VB.
   PV: NO ejecutado ni probado contra la BD. Idempotente (CREATE OR ALTER).

   Sin @CodPap: crea el material con el siguiente codigo del rango 5000000000-5999999999 (el VB calculaba el maximo + 1 sin bloqueo;
   aqui con UPDLOCK/HOLDLOCK) y estado activo. Con @CodPap: actualiza nombre y unidad (solo materiales de planta, rango 50).
   Rechaza nombres repetidos (sin importar mayusculas) entre materiales activos de planta. Auditoria en la modificacion.
   Devuelve una fila: CodPap, Creado (1 = nuevo, 0 = actualizado).
------------------------------------------------------------------------------------------------ */
SET NOCOUNT ON;
GO
CREATE OR ALTER PROCEDURE dbo.sp_Planta_Material_Guardar
  @CodPap         nvarchar(50)  = NULL,
  @NombreMaterial nvarchar(300),
  @UnidadMedida   nvarchar(50)  = N'UND',
  @Usuario        nvarchar(50)
AS
BEGIN
  SET NOCOUNT ON;
  SET XACT_ABORT ON;

  SET @NombreMaterial = LTRIM(RTRIM(@NombreMaterial));
  SET @UnidadMedida   = ISNULL(NULLIF(LTRIM(RTRIM(@UnidadMedida)), N''), N'UND');
  SET @CodPap         = NULLIF(LTRIM(RTRIM(@CodPap)), N'');
  IF ISNULL(@NombreMaterial, N'') = N'' THROW 52500, 'Ingrese el nombre del material.', 1;

  DECLARE @nuevo bigint, @creado bit = 0, @antNombre nvarchar(300), @antUnidad nvarchar(50);

  BEGIN TRY
    BEGIN TRANSACTION;

    IF EXISTS (SELECT 1 FROM dbo.Material WITH (UPDLOCK, HOLDLOCK)
               WHERE CodEstado = 1 AND LEFT(CAST(CodPap AS varchar(20)), 2) = '50' AND NombreMaterial = @NombreMaterial
                 AND (@CodPap IS NULL OR CAST(CodPap AS nvarchar(50)) <> @CodPap))
      THROW 52501, 'Ya existe un material activo con ese nombre.', 1;

    IF @CodPap IS NULL
    BEGIN
      SELECT @nuevo = ISNULL(MAX(CAST(CodPap AS bigint)), 5000000000) + 1
      FROM dbo.Material WITH (UPDLOCK, HOLDLOCK)
      WHERE TRY_CAST(CodPap AS bigint) BETWEEN 5000000000 AND 5999999999;
      IF @nuevo > 5999999999 THROW 52502, 'Se agoto el rango de codigos de planta.', 1;

      INSERT INTO dbo.Material (CodPap, NombreMaterial, CodEstado, UnidadMedida)
      VALUES (CAST(@nuevo AS nvarchar(50)), @NombreMaterial, 1, @UnidadMedida);
      SET @CodPap = CAST(@nuevo AS nvarchar(50));
      SET @creado = 1;
    END
    ELSE
    BEGIN
      IF LEFT(@CodPap, 2) <> '50' THROW 52503, 'Solo se pueden modificar materiales de planta (codigo 50...).', 1;
      SELECT @antNombre = CAST(NombreMaterial AS nvarchar(300)), @antUnidad = CAST(UnidadMedida AS nvarchar(50))
      FROM dbo.Material WHERE CAST(CodPap AS nvarchar(50)) = @CodPap;
      IF @antNombre IS NULL THROW 52504, 'El material no existe.', 1;

      UPDATE dbo.Material SET NombreMaterial = @NombreMaterial, UnidadMedida = @UnidadMedida WHERE CAST(CodPap AS nvarchar(50)) = @CodPap;

      IF OBJECT_ID(N'dbo.sp_AuditoriaCambios_Registrar', N'P') IS NOT NULL
      BEGIN
        IF ISNULL(@antNombre, N'') <> @NombreMaterial
          EXEC dbo.sp_AuditoriaCambios_Registrar @Modulo = N'PLANTA', @Entidad = N'Material', @IdRegistro = @CodPap, @Accion = N'UPDATE',
               @Seccion = N'SOLICITUD', @Campo = N'NombreMaterial', @ValorAnterior = @antNombre, @ValorNuevo = @NombreMaterial,
               @UsuarioAccion = @Usuario, @Observacion = NULL;
        IF ISNULL(@antUnidad, N'') <> @UnidadMedida
          EXEC dbo.sp_AuditoriaCambios_Registrar @Modulo = N'PLANTA', @Entidad = N'Material', @IdRegistro = @CodPap, @Accion = N'UPDATE',
               @Seccion = N'SOLICITUD', @Campo = N'UnidadMedida', @ValorAnterior = @antUnidad, @ValorNuevo = @UnidadMedida,
               @UsuarioAccion = @Usuario, @Observacion = NULL;
      END;
    END;

    COMMIT;
  END TRY
  BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK;
    THROW;
  END CATCH;

  SELECT @CodPap AS CodPap, @creado AS Creado;
END;
GO
