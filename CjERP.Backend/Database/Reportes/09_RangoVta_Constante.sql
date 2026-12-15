/*
  Clasificacion de ventas por EMPRESA del grupo segun el RANGO DE NUMERACION del comprobante (NroCp), por AÑO.
  Constante Campo = 'RANGO_VTA':
      Correlativo = n (1..4 en 2026; para otro año usar numeros distintos)
      ValorIni    = Empresa
      ValorFin    = 'desde-hasta' (numero de comprobante, sin serie). 'desde-' = sin tope (abierto).
      Detalle     = año (yyyy)
  ESTADO: NO EJECUTADO (PV). Idempotente. Para otro año, agregar sus filas con otro Detalle/Correlativo.
  Sin fila que cubra el NroCp, el reporte muestra 'SIN CLASIFICAR'.
*/
SET NOCOUNT ON;

DECLARE @Sociedad NVARCHAR(10) = N'PE01', @Anio INT = 2026;

BEGIN
    DECLARE @r TABLE (N INT, Empresa NVARCHAR(60), Rango NVARCHAR(40));
    INSERT INTO @r VALUES
        (1, N'MCJ PYDEX',    N'568-1210'),
        (2, N'JC INMUEBLES', N'1211-1462'),
        (3, N'GROUP',        N'1463-8229'),
        (4, N'TELECOM',      N'8230-');

    INSERT INTO dbo.Constante (Sociedad, Programa, Campo, Correlativo, ValorIni, ValorFin, Detalle, Adicional)
    SELECT @Sociedad, N'VENTAS', 'RANGO_VTA', r.N, r.Empresa, r.Rango, CAST(@Anio AS NVARCHAR(4)), N''
    FROM @r r
    WHERE NOT EXISTS (SELECT 1 FROM dbo.Constante c WHERE c.Campo = 'RANGO_VTA' AND c.Detalle = CAST(@Anio AS NVARCHAR(4)) AND c.ValorIni = r.Empresa);

    PRINT 'Filas RANGO_VTA insertadas: ' + CAST(@@ROWCOUNT AS VARCHAR(10));
END;

SELECT Programa, Campo, Correlativo, ValorIni AS Empresa, ValorFin AS Rango, Detalle AS Anio
FROM dbo.Constante WHERE Campo = 'RANGO_VTA' ORDER BY Correlativo;
