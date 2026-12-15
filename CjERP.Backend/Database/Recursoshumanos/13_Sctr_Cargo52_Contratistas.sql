/*
  SCTR - Paso 1: cargo 52 (CONTRATA_CJ) en el catálogo de cargos.

  ESTADO: NO EJECUTADO (PV). Requiere revisión y autorización antes de correr en JC_Db.

  Qué hace (idempotente):
    * Inserta en dbo.Constante la fila Campo='CARGO', Correlativo=52, ValorIni='CONTRATA_CJ'
      copiando Sociedad/Programa de la fila del cargo 51 (EXTERNO_CJ).
    * NO toca EmpleadoCj ni ningún procedimiento. NO modifica filtros existentes.
    * Se detiene si ya hubiera empleados con IdCargo = 52 o si el 52 ya existe con otro significado.

  Contexto verificado el 2026-12-14 (solo lectura, JC_Db):
    * EmpleadoCj no tiene filas con IdCargo = 52.
    * Constante CARGO (Programa ASIGNACIONES): 50 EMPLEADO_CJ, 51 EXTERNO_CJ; el 52 no existe.
    * Ojo (no confundir): CARGO 80 = CONTRATA_ENTREGA (logística) y CARGO_INTERLOCUTOR 51 = CONTACTO_OPERACIONES
      son catálogos/valores distintos.

  Catálogo de contratistas (convención; NO se insertan filas aquí):
    Constante.Campo      = 'CONTRATISTA_SCTR'
    Constante.Correlativo= consecutivo (lo asigna la pantalla / el DBA)
    Constante.ValorIni   = razón social de la contratista
    Constante.ValorFin   = RUC (la columna no admite NULL: usar cadena vacía si no hay)
    Constante.Adicional  = cadena vacía (no admite NULL)
    Sociedad/Programa    = los mismos de EMPRESA_CJ.
*/

SET NOCOUNT ON;

IF EXISTS (SELECT 1 FROM dbo.EmpleadoCj WHERE IdCargo = 52)
BEGIN
    PRINT 'ABORTADO: ya existen filas en EmpleadoCj con IdCargo = 52. Revisar antes de registrar el cargo.';
END
ELSE IF EXISTS (SELECT 1 FROM dbo.Constante WHERE Campo = 'CARGO' AND Programa = 'ASIGNACIONES' AND Correlativo = 52
                AND ISNULL(ValorIni, '') <> 'CONTRATA_CJ')
BEGIN
    PRINT 'ABORTADO: Constante CARGO/52 ya existe con otro significado.';
END
ELSE IF NOT EXISTS (SELECT 1 FROM dbo.Constante WHERE Campo = 'CARGO' AND Programa = 'ASIGNACIONES' AND Correlativo = 51)
BEGIN
    PRINT 'ABORTADO: no se encontró Constante CARGO/51 (EXTERNO_CJ) para copiar Sociedad/Programa.';
END
ELSE IF EXISTS (SELECT 1 FROM dbo.Constante WHERE Campo = 'CARGO' AND Programa = 'ASIGNACIONES' AND Correlativo = 52)
BEGIN
    PRINT 'Sin cambios: el cargo 52 (CONTRATA_CJ) ya está registrado.';
END
ELSE
BEGIN
    -- ValorFin y Adicional NO admiten NULL en dbo.Constante (verificado 2026-12-14): se usa cadena vacía,
    -- igual que la fila del cargo 51.
    BEGIN TRY
        INSERT INTO dbo.Constante (Sociedad, Programa, Campo, Correlativo, ValorIni, ValorFin, Detalle, Adicional)
        SELECT TOP (1)
               c.Sociedad, c.Programa, c.Campo, 52, N'CONTRATA_CJ', N'',
               N'Creado para identificar al personal de contrata (SCTR)', N''
        FROM dbo.Constante c
        WHERE c.Campo = 'CARGO' AND c.Programa = 'ASIGNACIONES' AND c.Correlativo = 51;

        IF @@ROWCOUNT = 1
            PRINT 'Cargo 52 (CONTRATA_CJ) registrado en Constante.';
        ELSE
            PRINT 'No se insertó ninguna fila.';
    END TRY
    BEGIN CATCH
        PRINT 'ERROR, no se registró el cargo 52: ' + ERROR_MESSAGE();
    END CATCH;
END;

SELECT Programa, Campo, Correlativo, ValorIni, Detalle
FROM dbo.Constante
WHERE Campo = 'CARGO' AND Correlativo IN (50, 51, 52)
ORDER BY Correlativo;
