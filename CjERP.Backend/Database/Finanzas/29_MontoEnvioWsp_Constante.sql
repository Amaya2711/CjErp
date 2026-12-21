/*
  Resumen diario de pagos por WhatsApp. Constante Campo = 'monto_envio wsp' (PV: NO ejecutado en BD).
  UMBRAL POR MONEDA: Correlativo = TipoMoneda (1 SOLES, 2 DOLARES, 3 EUROS, 4 PESO DOMINICANO, 5 PESO COLOMBIANO),
  ValorIni = monto minimo, en la moneda real del recibo (sin convertir), desde el cual el recibo SI se avisa al instante
  (TotalPagar >= ValorIni). Los de menor monto, y los de una moneda sin fila, salen en el resumen diario del dia siguiente.
  Solo aplica con MetaWhatsAppSettings:PagoResumenActivo = true. Sin filas, con el resumen activo ningun recibo se avisa al instante.
  Valores iniciales: S/ 5000 y US$ 1300 (aprox. el mismo monto en soles; AJUSTAR). Euros/DOP/COP sin fila = solo resumen.
  Cambiar: UPDATE dbo.Constante SET ValorIni = N'8000' WHERE Campo = 'monto_envio wsp' AND Correlativo = 1.
  Idempotente (inserta solo la moneda que falte).
*/
SET NOCOUNT ON;

SELECT * FROM dbo.Constante WHERE Campo = 'monto_envio wsp' ORDER BY TRY_CONVERT(int, Correlativo);

IF NOT EXISTS (SELECT 1 FROM dbo.Constante WHERE Campo = 'monto_envio wsp' AND TRY_CONVERT(int, Correlativo) = 1)
    INSERT INTO dbo.Constante (Sociedad, Programa, Campo, Correlativo, ValorIni, ValorFin, Detalle, Adicional)
    VALUES (N'PE01', N'PLANTILLA', 'monto_envio wsp', 1, N'5000', N'', N'SOLES: monto desde el cual el recibo se avisa al instante por WhatsApp', N'');

IF NOT EXISTS (SELECT 1 FROM dbo.Constante WHERE Campo = 'monto_envio wsp' AND TRY_CONVERT(int, Correlativo) = 2)
    INSERT INTO dbo.Constante (Sociedad, Programa, Campo, Correlativo, ValorIni, ValorFin, Detalle, Adicional)
    VALUES (N'PE01', N'PLANTILLA', 'monto_envio wsp', 2, N'1300', N'', N'DOLARES: monto desde el cual el recibo se avisa al instante por WhatsApp', N'');

SELECT * FROM dbo.Constante WHERE Campo = 'monto_envio wsp' ORDER BY TRY_CONVERT(int, Correlativo);
