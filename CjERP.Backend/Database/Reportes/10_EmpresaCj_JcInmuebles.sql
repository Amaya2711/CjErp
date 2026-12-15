/*
  Empresa del grupo para SUNAT SIRE: JC INMUEBLES SAC (RUC 20605116834).
  Constante Campo = 'EMPRESA_cj':  ValorIni = nombre de la empresa, Adicional = RUC, Correlativo = IdEmpresa (siguiente libre).
  Sirve para mostrar el nombre en /mantenimiento/sistemas/rptsunat y para asignar Empresa/IdEmpresa en Ventas SUNAT.
  ESTADO: NO EJECUTADO (PV). Idempotente (no inserta si ya hay una fila con ese RUC).
  Antes de ejecutar: revisar el SELECT inicial (filas actuales de EMPRESA_cj) y, si las columnas Sociedad/Programa de esas
  filas difieren, se copian de la primera fila existente.
*/
SET NOCOUNT ON;

DECLARE @Ruc NVARCHAR(20) = N'20605116834', @Nombre NVARCHAR(150) = N'JC INMUEBLES SAC';

SELECT * FROM dbo.Constante WHERE Campo = 'EMPRESA_cj' ORDER BY TRY_CONVERT(int, Correlativo);

IF EXISTS (SELECT 1 FROM dbo.Constante WHERE Campo = 'EMPRESA_cj' AND LTRIM(RTRIM(Adicional)) = @Ruc)
    PRINT 'Ya existe una fila EMPRESA_cj con el RUC ' + @Ruc + ': no se inserta nada.';
ELSE
BEGIN
    DECLARE @Sociedad NVARCHAR(10), @Programa NVARCHAR(50);
    SELECT TOP (1) @Sociedad = Sociedad, @Programa = Programa
    FROM dbo.Constante WHERE Campo = 'EMPRESA_cj' ORDER BY TRY_CONVERT(int, Correlativo);

    DECLARE @Corr INT = ISNULL((SELECT MAX(TRY_CONVERT(int, Correlativo)) FROM dbo.Constante WHERE Campo = 'EMPRESA_cj'), 0) + 1;

    INSERT INTO dbo.Constante (Sociedad, Programa, Campo, Correlativo, ValorIni, ValorFin, Detalle, Adicional)
    VALUES (ISNULL(@Sociedad, N'PE01'), ISNULL(@Programa, N'VENTAS'), 'EMPRESA_cj', @Corr, @Nombre, N'', N'', @Ruc);

    PRINT 'Fila EMPRESA_cj insertada. Correlativo = ' + CAST(@Corr AS VARCHAR(10));
END;

SELECT * FROM dbo.Constante WHERE Campo = 'EMPRESA_cj' ORDER BY TRY_CONVERT(int, Correlativo);
