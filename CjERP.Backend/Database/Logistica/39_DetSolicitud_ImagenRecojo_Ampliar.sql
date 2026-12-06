/*
  Logistica - X RECOJER: amplia DetSolicitud.ImagenRecojo de nvarchar(50) a nvarchar(300) (la ruta de SharePoint mide ~60 caracteres).
  PV: NO ejecutado. Los codigos numericos del sistema antiguo no cambian. Ejecutar ANTES de usar la foto en x Recojer (script 38 actualizado).
*/
IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.DetSolicitud') AND name = N'ImagenRecojo' AND max_length BETWEEN 0 AND 599)
  ALTER TABLE dbo.DetSolicitud ALTER COLUMN ImagenRecojo nvarchar(300) NULL;
GO
