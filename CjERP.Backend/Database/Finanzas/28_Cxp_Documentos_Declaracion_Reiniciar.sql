/*
  28_Cxp_Documentos_Declaracion_Reiniciar.sql
  Deja TODAS las compras (dbo.CxpDocumentos) como pendientes de declarar y limpia el control de declaracion:
  Declarada = 0, PeriodoDeclaracion / FechaDeclaracion / UsuarioDeclaracion / ObservacionDeclaracion = NULL.
  Sirve para volver a ejecutar la importacion de pendientes desde cero.
  No toca montos ni ningun otro dato. NO borra registros de AuditoriaCambios.

  SIMULACION por defecto: con @Aplicar = 0 solo muestra cuantos documentos cambiarian.
  Para aplicar: cambiar @Aplicar a 1 y ejecutar. PV: NO ejecutado; requiere los scripts 25, 26 y 27.
  @RucComprador opcional: limitar a una empresa (NULL = todas).
*/
SET NOCOUNT ON;
DECLARE @Aplicar BIT = 0;
DECLARE @RucComprador VARCHAR(15) = NULL;

IF COL_LENGTH(N'dbo.CxpDocumentos', N'ObservacionDeclaracion') IS NULL
    THROW 51602, 'Faltan los scripts Database/Finanzas/26 y 27.', 1;

SELECT RucComprador,
       COUNT(*) AS Total,
       SUM(CASE WHEN Declarada = 1 THEN 1 ELSE 0 END) AS DeclaradasQueSeLimpian,
       SUM(CASE WHEN ObservacionDeclaracion IS NOT NULL THEN 1 ELSE 0 END) AS ConObservacionQueSeLimpia
FROM dbo.CxpDocumentos
WHERE IdActivo = 1 AND (@RucComprador IS NULL OR RucComprador = @RucComprador)
GROUP BY RucComprador;

IF @Aplicar = 1
BEGIN
    BEGIN TRAN;
    UPDATE dbo.CxpDocumentos
       SET Declarada = 0, PeriodoDeclaracion = NULL, FechaDeclaracion = NULL, UsuarioDeclaracion = NULL, ObservacionDeclaracion = NULL
     WHERE (@RucComprador IS NULL OR RucComprador = @RucComprador)
       AND (Declarada = 1 OR PeriodoDeclaracion IS NOT NULL OR FechaDeclaracion IS NOT NULL OR UsuarioDeclaracion IS NOT NULL OR ObservacionDeclaracion IS NOT NULL);
    SELECT @@ROWCOUNT AS DocumentosReiniciados;
    COMMIT;
END
ELSE
    PRINT 'Simulacion: no se modifico nada. Cambie @Aplicar a 1 para aplicar.';
