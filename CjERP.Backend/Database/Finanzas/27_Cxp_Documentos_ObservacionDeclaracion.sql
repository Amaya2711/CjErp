/*
  27_Cxp_Documentos_ObservacionDeclaracion.sql
  Agrega dbo.CxpDocumentos.ObservacionDeclaracion: nota visible al usuario sobre la declaracion del documento
  (p. ej. ANULADO, RECHAZADO, PAGADO, Autodetraccion; se llena al importar la lista de pendientes de declarar).
  Idempotente. PV: NO ejecutado automaticamente; requiere los scripts 25 y 26.
*/
IF COL_LENGTH(N'dbo.CxpDocumentos', N'Declarada') IS NULL
    THROW 51601, 'Falta ejecutar antes el script Database/Finanzas/26 (columnas de declaracion).', 1;
GO
IF COL_LENGTH(N'dbo.CxpDocumentos', N'ObservacionDeclaracion') IS NULL
    ALTER TABLE dbo.CxpDocumentos ADD ObservacionDeclaracion NVARCHAR(200) NULL;
GO
