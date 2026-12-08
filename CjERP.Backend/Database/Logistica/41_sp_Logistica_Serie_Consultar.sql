/* ------------------------------------------------------------------------------------------------
   Consulta de series (pestana Consulta de Logistica de equipos: despacho). Solo lectura.
   Busca la serie (coincidencia parcial) en DetLogistica (stock fisico) y en DetSolicitud (solicitudes) y dice donde esta:
     - 'En stock'          DetLogistica.IdEstado = 2 (validada y libre).
     - 'En curso'          DetLogistica.IdEstado = 88 (reservada por una solicitud) .
     - 'Por validar'       DetLogistica.IdEstado 0 o 1 (en ingreso, aun no validada).
     - 'Solo en solicitud' figura en DetSolicitud pero no en DetLogistica (PV: dato migrado o serie escrita a mano).
     - 'Otro estado'       cualquier otro IdEstado de DetLogistica (se excluyen las anuladas, 99).
   Ubicacion se decide por DetLogistica (la serie vuelve a 2 al rechazar o al recoger un excedente); la solicitud
   que se muestra es la mas reciente que contiene esa serie para el mismo material (CodPap), con su estado de linea.
------------------------------------------------------------------------------------------------ */
CREATE OR ALTER PROCEDURE dbo.sp_Logistica_Serie_Consultar
  @Serie nvarchar(100)
AS
BEGIN
  SET NOCOUNT ON;
  SET @Serie = NULLIF(LTRIM(RTRIM(@Serie)), N'');
  IF @Serie IS NULL
  BEGIN
    RAISERROR(N'Indique la serie a buscar.', 16, 1);
    RETURN;
  END;

  DECLARE @r TABLE (
    Serie nvarchar(100), CodPap nvarchar(50), EnLogistica bit, IdEstadoSerie int, PedidoSap nvarchar(50), IdSiteStock nvarchar(50),
    NroSolicitud nvarchar(50) NULL, Posicion nvarchar(20) NULL, IdEstadoSolicitud int NULL, FechaSolicitud datetime NULL,
    IdSite nvarchar(50) NULL, CorreSite int NULL);

  -- 1) Series de DetLogistica (stock) con su solicitud mas reciente, si la tienen.
  INSERT INTO @r (Serie, CodPap, EnLogistica, IdEstadoSerie, PedidoSap, IdSiteStock, NroSolicitud, Posicion, IdEstadoSolicitud, FechaSolicitud, IdSite, CorreSite)
  SELECT TOP (500)
         CAST(l.Serie AS nvarchar(100)), CAST(l.CodPap AS nvarchar(50)), 1, l.IdEstado,
         CAST(l.PedidoSap AS nvarchar(50)), CAST(l.IdSite AS nvarchar(50)),
         d.NroSolicitud, d.Posicion, d.IdEstado, d.FechaCreacion, d.IdSite, d.CorreSite
  FROM dbo.DetLogistica l
  OUTER APPLY (SELECT TOP (1)
                      CAST(x.NroSolicitud AS nvarchar(50)) AS NroSolicitud, CAST(x.Posicion AS nvarchar(20)) AS Posicion,
                      x.IdEstado, c.FechaCreacion, CAST(x.IdSite AS nvarchar(50)) AS IdSite, x.CorreSite
               FROM dbo.DetSolicitud x
               LEFT JOIN dbo.CabSolicitud c ON c.NroSolicitud = x.NroSolicitud
               WHERE CAST(x.Serie AS nvarchar(100)) = CAST(l.Serie AS nvarchar(100))
                 AND CAST(x.CodPap AS nvarchar(50)) = CAST(l.CodPap AS nvarchar(50))
               ORDER BY CASE WHEN x.IdDespacho = 1 THEN 0 ELSE 1 END, c.FechaCreacion DESC) d
  WHERE l.IdEstado <> 99
    AND LEN(ISNULL(l.Serie, N'')) > 0
    AND l.Serie <> N'NO APLICA'
    AND CAST(l.Serie AS nvarchar(100)) LIKE N'%' + @Serie + N'%'
  ORDER BY l.Serie;

  -- 2) Series que estan en una solicitud pero no existen en DetLogistica.
  INSERT INTO @r (Serie, CodPap, EnLogistica, IdEstadoSerie, PedidoSap, IdSiteStock, NroSolicitud, Posicion, IdEstadoSolicitud, FechaSolicitud, IdSite, CorreSite)
  SELECT TOP (500)
         CAST(x.Serie AS nvarchar(100)), CAST(x.CodPap AS nvarchar(50)), 0, NULL,
         CAST(x.PedidoSap AS nvarchar(50)), NULL,
         CAST(x.NroSolicitud AS nvarchar(50)), CAST(x.Posicion AS nvarchar(20)), x.IdEstado, c.FechaCreacion,
         CAST(x.IdSite AS nvarchar(50)), x.CorreSite
  FROM dbo.DetSolicitud x
  OUTER APPLY (SELECT TOP (1) w.FechaCreacion FROM dbo.CabSolicitud w WHERE w.NroSolicitud = x.NroSolicitud
               ORDER BY CASE WHEN w.IdMovimiento = 1 THEN 0 ELSE 1 END) c
  WHERE x.IdDespacho = 1
    AND LEN(ISNULL(x.Serie, N'')) > 0
    AND x.Serie <> N'NO APLICA'
    AND CAST(x.Serie AS nvarchar(100)) LIKE N'%' + @Serie + N'%'
    AND NOT EXISTS (SELECT 1 FROM dbo.DetLogistica l
                    WHERE CAST(l.Serie AS nvarchar(100)) = CAST(x.Serie AS nvarchar(100))
                      AND CAST(l.CodPap AS nvarchar(50)) = CAST(x.CodPap AS nvarchar(50)))
  ORDER BY x.Serie;

  SELECT r.Serie, r.CodPap, m.NombreMaterial,
         CASE WHEN r.EnLogistica = 0 THEN N'Solo en solicitud'
              WHEN r.IdEstadoSerie = 2 THEN N'En stock'
              WHEN r.IdEstadoSerie = 88 THEN N'En curso'
              WHEN r.IdEstadoSerie IN (0, 1) THEN N'Por validar'
              ELSE N'Otro estado' END AS Ubicacion,
         r.IdEstadoSerie, r.PedidoSap, r.IdSiteStock,
         r.NroSolicitud, r.Posicion, r.IdEstadoSolicitud, es.Nombre AS NomEstadoSolicitud, r.FechaSolicitud,
         r.IdSite, s.NombreSite
  FROM @r r
  LEFT JOIN dbo.Material m ON CAST(m.CodPap AS nvarchar(50)) = r.CodPap
  LEFT JOIN (SELECT TRY_CONVERT(int, c.Correlativo) AS IdEstado, MAX(c.ValorIni) AS Nombre
             FROM dbo.Constante c
             WHERE c.Campo = 'ESTADO_LOG' AND TRY_CONVERT(int, c.Correlativo) IS NOT NULL
             GROUP BY TRY_CONVERT(int, c.Correlativo)) es ON es.IdEstado = r.IdEstadoSolicitud
  LEFT JOIN dbo.Site s ON s.IdSite = r.IdSite AND s.Correlativo = r.CorreSite
  ORDER BY r.Serie, r.FechaSolicitud DESC;
END;
GO
