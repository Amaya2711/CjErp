/*
  Logistica - X ENVIAR: amplia DetSolicitud.ImagenEnvio e ImagenGuia de nvarchar(50) a nvarchar(300).
  PV: NO ejecutado. Motivo (2026-12-04): la ruta que guarda SharePoint incluye la biblioteca y la carpeta
  ("Documentos compartidos/Solicitudes/ENVIO_<solicitud>_<pos>_<id>.jpg" = unos 60 caracteres) y no cabe en 50.
  Verificado en solo lectura: ninguna de las dos columnas tiene indices, vistas con SCHEMABINDING, columnas calculadas ni triggers que las usen;
  el mayor valor actual de ImagenEnvio mide 32 caracteres (codigos del sistema antiguo) y ImagenGuia esta vacia.
  Ampliar es seguro para el sistema antiguo: los codigos numericos existentes no cambian. Ejecutar ANTES de 34 en produccion.
*/
IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.DetSolicitud') AND name = N'ImagenEnvio' AND max_length BETWEEN 0 AND 599)
  ALTER TABLE dbo.DetSolicitud ALTER COLUMN ImagenEnvio nvarchar(300) NULL;
IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.DetSolicitud') AND name = N'ImagenGuia' AND max_length BETWEEN 0 AND 599)
  ALTER TABLE dbo.DetSolicitud ALTER COLUMN ImagenGuia nvarchar(300) NULL;
GO
