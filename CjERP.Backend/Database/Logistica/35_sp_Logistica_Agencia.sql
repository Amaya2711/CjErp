/*
  Logistica - AGENCIAS de envio (Constante, Campo = 'AGENCIA') para la guia de remision de X ENVIAR en la app movil.
  PV: NO ejecutado ni probado contra la BD.

  Formato de la tabla (verificado 2026-12-04): Sociedad 'PE01', Programa 'MAESTRO', Campo 'AGENCIA', Correlativo int (SIN identity; 0..167 al 2026-12-04),
  ValorIni = nombre de la agencia, ValorFin = RUC (o 'DEL' cuando esta ELIMINADA), Detalle y Adicional vacios. 166 vigentes.

  sp_Logistica_Agencia_Listar : agencias vigentes (ValorFin <> 'DEL') con nombre, ordenadas por nombre. Es la consulta que usa el VB para el combo
                                (select * from constante where campo = 'AGENCIA' and valorfin not in ('DEL')), sin las de nombre vacio.
  sp_Logistica_Agencia_Crear  : alta de una agencia nueva (boton «nueva agencia» del VB: Correlativo = maximo + 1). Validaciones que el VB no tenia:
                                nombre obligatorio (se guarda en MAYUSCULAS, sin espacios dobles), RUC OBLIGATORIO de 11 digitos (2026-12-04),
                                sin duplicar nombre ni RUC entre las vigentes. El numero se toma bloqueando la tabla para que dos altas simultaneas
                                no obtengan el mismo correlativo.
  Errores propios: 51440..51443.
*/
SET NOCOUNT ON;
GO

CREATE OR ALTER PROCEDURE dbo.sp_Logistica_Agencia_Listar
AS
BEGIN
  SET NOCOUNT ON;

  SELECT c.Correlativo AS IdAgencia,
         LTRIM(RTRIM(c.ValorIni)) AS Nombre,
         NULLIF(LTRIM(RTRIM(c.ValorFin)), N'') AS Ruc
  FROM dbo.Constante c
  WHERE c.Campo = 'AGENCIA'
    AND ISNULL(c.ValorFin, N'') <> N'DEL'
    AND LEN(LTRIM(RTRIM(ISNULL(c.ValorIni, N'')))) > 0     -- hay agencias vigentes sin nombre (ids 141, 144 y 155 al 2026-12-04): no sirven en un combo
  ORDER BY c.ValorIni, c.Correlativo;
END;
GO

CREATE OR ALTER PROCEDURE dbo.sp_Logistica_Agencia_Crear
  @Nombre nvarchar(100),
  @Ruc    nvarchar(100) = NULL,
  @Usuario nvarchar(50) = NULL    -- solo informativo (Constante no guarda quien la crea)
AS
BEGIN
  SET NOCOUNT ON;
  SET XACT_ABORT ON;

  -- Nombre: sin espacios sobrantes (tambien los dobles), en mayusculas como las demas agencias.
  SET @Nombre = LTRIM(RTRIM(@Nombre));
  WHILE CHARINDEX(N'  ', @Nombre) > 0 SET @Nombre = REPLACE(@Nombre, N'  ', N' ');
  SET @Nombre = UPPER(@Nombre);
  SET @Ruc = NULLIF(LTRIM(RTRIM(@Ruc)), N'');

  IF @Nombre IS NULL OR LEN(@Nombre) < 3
    THROW 51440, 'Ingrese el nombre de la agencia (minimo 3 caracteres).', 1;
  -- 'DEL' en ValorFin marca una agencia eliminada: nunca puede ser un RUC.
  IF @Ruc IS NULL OR LEN(@Ruc) <> 11 OR @Ruc LIKE N'%[^0-9]%'
    THROW 51441, 'El RUC es obligatorio y debe tener 11 digitos.', 1;

  DECLARE @n int;

  BEGIN TRY
    BEGIN TRANSACTION;

    -- Se bloquea el rango de AGENCIA hasta confirmar: evita duplicados y correlativos repetidos.
    IF EXISTS (SELECT 1 FROM dbo.Constante WITH (UPDLOCK, HOLDLOCK)
               WHERE Campo = 'AGENCIA' AND ISNULL(ValorFin, N'') <> N'DEL' AND UPPER(LTRIM(RTRIM(ValorIni))) = @Nombre)
      THROW 51442, 'Ya existe una agencia con ese nombre.', 1;
    DECLARE @existente nvarchar(100), @msg nvarchar(400);
    SELECT TOP (1) @existente = LTRIM(RTRIM(ValorIni)) FROM dbo.Constante WITH (UPDLOCK, HOLDLOCK)
    WHERE Campo = 'AGENCIA' AND ISNULL(ValorFin, N'') <> N'DEL' AND LTRIM(RTRIM(ValorFin)) = @Ruc
    ORDER BY Correlativo;
    IF @existente IS NOT NULL
    BEGIN
      SET @msg = CONCAT(N'Ya existe una agencia con ese RUC: ', @existente, N'.');
      THROW 51443, @msg, 1;
    END;

    SELECT @n = ISNULL(MAX(Correlativo), -1) + 1 FROM dbo.Constante WITH (UPDLOCK, HOLDLOCK) WHERE Campo = 'AGENCIA';

    INSERT dbo.Constante (Sociedad, Programa, Campo, Correlativo, ValorIni, ValorFin, Detalle, Adicional)
    VALUES ('PE01', 'MAESTRO', 'AGENCIA', @n, @Nombre, ISNULL(@Ruc, N''), N'', N'');

    COMMIT TRANSACTION;
  END TRY
  BEGIN CATCH
    IF XACT_STATE() <> 0 ROLLBACK TRANSACTION;
    THROW;
  END CATCH;

  SELECT @n AS IdAgencia, @Nombre AS Nombre, @Ruc AS Ruc;
END;
GO
