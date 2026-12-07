/* ------------------------------------------------------------------------------------------------
   Planta - resumen para la pestana Dashboard (reemplaza el dashboard DevExpress DshPlanta.xml del VB).
   PV: NO ejecutado ni probado contra la BD. Idempotente (CREATE OR ALTER).

   Un solo resultset (Dimension, Etiqueta, Orden, Lineas, Unidades, Vencidas):
     KPI      Etiqueta = TOTAL | ABIERTAS | VENCIDAS | CERRADAS | RECHAZADAS
     ESTADO   lineas por IdEstado (nombre de Constante estado_planta); Orden = IdEstado
     TRABAJO  lineas abiertas por tipo de trabajo
     CLIENTE  lineas abiertas por cliente
   Una linea es una fila de DetPlanta, sin las "padre" de compra (IdEstado 7, IdSub 1, sin OC). Abierta = estado entre 1 y 13;
   cerrada = 14; rechazada = 99; vencida = abierta con FechaEntrega anterior a hoy.
   @Desde/@Hasta filtran por FechaSolicitud (por defecto, ultimos @Dias dias; 365 si no se indica).
------------------------------------------------------------------------------------------------ */
SET NOCOUNT ON;
GO
CREATE OR ALTER PROCEDURE dbo.sp_Planta_Dashboard_Resumen
  @Desde date = NULL,
  @Hasta date = NULL,
  @Dias  int  = 365
AS
BEGIN
  SET NOCOUNT ON;
  IF @Desde IS NULL SET @Desde = DATEADD(DAY, -ISNULL(NULLIF(@Dias, 0), 365), CAST(GETDATE() AS date));
  DECLARE @hoy date = CAST(GETDATE() AS date);

  SELECT a.NroSolicitud, a.Posicion, a.IdEstado, a.CantSap, a.TipoTrabajo, a.IdCliente, a.FechaEntrega,
         CASE WHEN a.IdEstado BETWEEN 1 AND 13 AND a.FechaEntrega < @hoy THEN 1 ELSE 0 END AS Vencida
  INTO #D
  FROM dbo.DetPlanta a
  WHERE a.IdEstado > 0
    AND NOT (a.IdEstado = 7 AND a.IdSub = 1 AND NULLIF(LTRIM(RTRIM(CAST(a.IdOcRel AS nvarchar(50)))), N'') IS NULL)
    AND a.FechaSolicitud >= @Desde AND (@Hasta IS NULL OR a.FechaSolicitud < DATEADD(DAY, 1, @Hasta));

  SELECT N'KPI' AS Dimension, k.Etiqueta, k.Orden, COUNT(d.IdEstado) AS Lineas, ISNULL(SUM(d.CantSap), 0) AS Unidades,
         ISNULL(SUM(d.Vencida), 0) AS Vencidas
  FROM (VALUES (N'TOTAL', 1), (N'ABIERTAS', 2), (N'VENCIDAS', 3), (N'CERRADAS', 4), (N'RECHAZADAS', 5)) k (Etiqueta, Orden)
  LEFT JOIN #D d ON (k.Etiqueta = N'TOTAL')
                 OR (k.Etiqueta = N'ABIERTAS'   AND d.IdEstado BETWEEN 1 AND 13)
                 OR (k.Etiqueta = N'VENCIDAS'   AND d.Vencida = 1)
                 OR (k.Etiqueta = N'CERRADAS'   AND d.IdEstado = 14)
                 OR (k.Etiqueta = N'RECHAZADAS' AND d.IdEstado = 99)
  GROUP BY k.Etiqueta, k.Orden

  UNION ALL
  SELECT N'ESTADO', ISNULL(CAST(j.ValorIni AS nvarchar(200)), CAST(d.IdEstado AS nvarchar(20))), d.IdEstado, COUNT(*), SUM(d.CantSap), SUM(d.Vencida)
  FROM #D d LEFT JOIN dbo.Constante j ON j.Campo = 'estado_planta' AND j.Correlativo = d.IdEstado
  GROUP BY d.IdEstado, j.ValorIni

  UNION ALL
  SELECT N'TRABAJO', ISNULL(NULLIF(d.TipoTrabajo, N''), N'(sin tipo)'), 0, COUNT(*), SUM(d.CantSap), SUM(d.Vencida)
  FROM #D d WHERE d.IdEstado BETWEEN 1 AND 13 GROUP BY d.TipoTrabajo

  UNION ALL
  SELECT N'CLIENTE', ISNULL(c.NombreCliente, N'(sin cliente)'), 0, COUNT(*), SUM(d.CantSap), SUM(d.Vencida)
  FROM #D d LEFT JOIN dbo.Cliente c ON c.IdCliente = d.IdCliente WHERE d.IdEstado BETWEEN 1 AND 13 GROUP BY c.NombreCliente

  ORDER BY 1, 3, 2;
END;
GO
