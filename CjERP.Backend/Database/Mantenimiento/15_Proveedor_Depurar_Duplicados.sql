/*
  15_Proveedor_Depurar_Duplicados.sql
  Depura proveedores ACTIVOS repetidos por NroDocumento (dbo.Empleado, IdCargo = 10, IdEstado = 1).
  - Deja UN activo por documento (sobreviviente: más OC, luego más cuentas, luego IdEmpleado menor).
  - Los demás pasan a baja lógica (IdEstado = 0), igual que la baja de MantenimientoEmpleados. NO se borra nada.
  - Si algún repetido estaba Homologado = 1, el sobreviviente hereda Homologado = 1 (no se pierde la marca).
  - Los repetidos con otro estado no se tocan.
  - Respaldo para reversa: dbo.EmpleadoProveedorDepuracion (IdEmpleado dado de baja -> sobreviviente, estado anterior).
  - NO mueve OC, recibos ni cuentas: las referencias ya existentes a la fila dada de baja siguen apuntándola.
    Por eso la simulación lista las cuentas bancarias del repetido que el sobreviviente NO tiene (revisar antes de aplicar).
  - Requiere 13 (columna Homologado). PV: no ejecutado en BD real; revisar 14 primero y probar fuera de JC_Db.

  Uso: @Aplicar = 0 simula (por defecto); @Aplicar = 1 ejecuta en una transacción.
*/
SET NOCOUNT ON;
SET XACT_ABORT ON;

DECLARE @Aplicar bit = 0;

IF COL_LENGTH('dbo.Empleado', 'Homologado') IS NULL
    THROW 51002, 'Falta dbo.Empleado.Homologado: ejecutar antes 13_Proveedor_Homologado_Columna.sql.', 1;

IF OBJECT_ID('dbo.EmpleadoProveedorDepuracion', 'U') IS NULL
    CREATE TABLE dbo.EmpleadoProveedorDepuracion (
        Id                  int IDENTITY(1,1) PRIMARY KEY,
        IdEmpleado          int NOT NULL,   -- fila dada de baja
        IdEmpleadoQuedo     int NOT NULL,   -- sobreviviente
        NroDocumento        varchar(50) NULL,
        IdEstadoAnterior    int NULL,
        HomologadoAnterior  bit NULL,
        Fecha               datetime NOT NULL DEFAULT (GETDATE())
    );

IF OBJECT_ID('tempdb..#Rank') IS NOT NULL DROP TABLE #Rank;

;WITH P AS (
    SELECT E.IdEmpleado, E.IdEstado, E.Homologado, E.NroDocumento,
           Doc = REPLACE(REPLACE(LTRIM(RTRIM(ISNULL(E.NroDocumento, ''))), ' ', ''), '-', ''),
           Cuentas = (SELECT COUNT(*) FROM dbo.CuentaEmpleado C WHERE C.IdEmpleado = E.IdEmpleado AND C.IdCargo = 10),
           OC = CASE WHEN COL_LENGTH('dbo.Empleado', 'IdEmpleadoCj') IS NULL THEN 0 ELSE 0 END  -- se completa abajo
    FROM dbo.Empleado E
    WHERE E.IdCargo = 10 AND E.IdEstado = 1
)
SELECT * INTO #Rank FROM P WHERE Doc <> '';

-- Referencias de OC (PV: cruce por IdEmpleadoCj según OrdenCompra/02); solo si existe la columna.
IF COL_LENGTH('dbo.Empleado', 'IdEmpleadoCj') IS NOT NULL
    EXEC('UPDATE R SET OC = (SELECT COUNT(*) FROM dbo.CabOrdenCompra O
                               JOIN dbo.Empleado X ON X.IdEmpleado = R.IdEmpleado AND O.IdResponsable = X.IdEmpleadoCj)
          FROM #Rank R');

IF OBJECT_ID('tempdb..#Plan') IS NOT NULL DROP TABLE #Plan;
;WITH K AS (
    SELECT *, N = COUNT(*) OVER (PARTITION BY Doc),
           Orden = ROW_NUMBER() OVER (PARTITION BY Doc ORDER BY OC DESC, Cuentas DESC, IdEmpleado ASC)
    FROM #Rank
)
SELECT B.IdEmpleado AS IdBaja, S.IdEmpleado AS IdQueda, B.Doc, B.NroDocumento, B.IdEstado AS IdEstadoAnterior,
       B.Homologado AS HomologadoBaja, S.Homologado AS HomologadoQueda
INTO #Plan
FROM K B
JOIN K S ON S.Doc = B.Doc AND S.Orden = 1
WHERE B.N > 1 AND B.Orden > 1;

SELECT 'PLAN' AS Tipo, P.*, E.NombreEmpleado
FROM #Plan P JOIN dbo.Empleado E ON E.IdEmpleado = P.IdBaja
ORDER BY P.Doc, P.IdBaja;

SELECT 'CUENTAS_QUE_NO_TIENE_EL_SOBREVIVIENTE' AS Tipo, P.IdBaja, P.IdQueda, C.IdBanco, C.Cuenta, C.CuentaInter, C.NombreCta
FROM #Plan P
JOIN dbo.CuentaEmpleado C ON C.IdEmpleado = P.IdBaja AND C.IdCargo = 10
WHERE NOT EXISTS (SELECT 1 FROM dbo.CuentaEmpleado Q
                  WHERE Q.IdEmpleado = P.IdQueda AND Q.IdCargo = 10
                    AND (   (LTRIM(RTRIM(ISNULL(Q.Cuenta, ''))) <> '' AND LTRIM(RTRIM(Q.Cuenta)) = LTRIM(RTRIM(ISNULL(C.Cuenta, ''))))
                         OR (LTRIM(RTRIM(ISNULL(Q.CuentaInter, ''))) <> '' AND LTRIM(RTRIM(Q.CuentaInter)) = LTRIM(RTRIM(ISNULL(C.CuentaInter, ''))))));

SELECT DocumentosRepetidos = COUNT(DISTINCT Doc), FilasADarDeBaja = COUNT(*) FROM #Plan;

IF @Aplicar = 1
BEGIN
    BEGIN TRAN;

    INSERT dbo.EmpleadoProveedorDepuracion (IdEmpleado, IdEmpleadoQuedo, NroDocumento, IdEstadoAnterior, HomologadoAnterior)
    SELECT IdBaja, IdQueda, NroDocumento, IdEstadoAnterior, HomologadoBaja FROM #Plan;

    -- El sobreviviente hereda la marca de homologado si algún repetido la tenía.
    UPDATE E SET Homologado = 1
    FROM dbo.Empleado E
    WHERE E.IdEmpleado IN (SELECT IdQueda FROM #Plan)
      AND E.Homologado = 0
      AND EXISTS (SELECT 1 FROM #Plan P WHERE P.IdQueda = E.IdEmpleado AND P.HomologadoBaja = 1);

    UPDATE E SET IdEstado = 0
    FROM dbo.Empleado E
    JOIN #Plan P ON P.IdBaja = E.IdEmpleado
    WHERE E.IdCargo = 10 AND E.IdEstado = 1;

    PRINT CONCAT('Dados de baja: ', @@ROWCOUNT);
    COMMIT;
END
ELSE
    PRINT 'SIMULACION: no se modificó nada (@Aplicar = 0).';

/*
  Reversa (si hiciera falta):
    UPDATE E SET IdEstado = D.IdEstadoAnterior FROM dbo.Empleado E JOIN dbo.EmpleadoProveedorDepuracion D ON D.IdEmpleado = E.IdEmpleado;

  Prevención (OPCIONAL, no incluido; puede romper altas existentes, evaluar antes):
    CREATE UNIQUE INDEX UX_Empleado_Proveedor_Activo_Doc ON dbo.Empleado (NroDocumento)
      WHERE IdCargo = 10 AND IdEstado = 1 AND NroDocumento IS NOT NULL AND NroDocumento <> '';
*/
