/*
  14_Proveedor_Duplicados_Diagnostico_SoloLectura.sql   (SOLO LECTURA)
  Proveedores (dbo.Empleado, IdCargo = 10) ACTIVOS (IdEstado = 1) con el mismo NroDocumento.
  Documento normalizado: sin espacios ni guiones. Se ignoran documentos vacíos.
  Pueden existir repetidos con otro estado (no se consideran).

  Referencias contadas (PV: validar en BD):
    - Cuentas   = dbo.CuentaEmpleado (IdEmpleado + IdCargo = 10)
    - OC        = dbo.CabOrdenCompra.IdResponsable = Empleado.IdEmpleadoCj (así lo cruza OrdenCompra/02; si la columna
                  IdEmpleadoCj no existe en Empleado, esa columna sale NULL)
  Sobreviviente propuesto (Orden = 1): más OC, luego más cuentas, luego IdEmpleado menor (el más antiguo).
*/
SET NOCOUNT ON;

;WITH P AS (
    SELECT E.IdEmpleado,
           E.NombreEmpleado,
           Doc = REPLACE(REPLACE(LTRIM(RTRIM(ISNULL(E.NroDocumento, ''))), ' ', ''), '-', ''),
           E.Homologado
    FROM dbo.Empleado E
    WHERE E.IdCargo = 10 AND E.IdEstado = 1
),
D AS (SELECT Doc FROM P WHERE Doc <> '' GROUP BY Doc HAVING COUNT(*) > 1)
SELECT P.Doc,
       P.IdEmpleado,
       P.NombreEmpleado,
       P.Homologado,
       Cuentas = (SELECT COUNT(*) FROM dbo.CuentaEmpleado C WHERE C.IdEmpleado = P.IdEmpleado AND C.IdCargo = 10),
       OC = CASE WHEN COL_LENGTH('dbo.Empleado', 'IdEmpleadoCj') IS NULL THEN NULL ELSE
            (SELECT COUNT(*) FROM dbo.CabOrdenCompra O
              JOIN dbo.Empleado X ON X.IdEmpleado = P.IdEmpleado AND O.IdResponsable = X.IdEmpleadoCj) END
FROM P
JOIN D ON D.Doc = P.Doc
ORDER BY P.Doc, P.IdEmpleado;

-- Resumen
;WITH P AS (
    SELECT Doc = REPLACE(REPLACE(LTRIM(RTRIM(ISNULL(NroDocumento, ''))), ' ', ''), '-', '')
    FROM dbo.Empleado WHERE IdCargo = 10 AND IdEstado = 1
)
SELECT DocumentosRepetidos = COUNT(*), FilasSobrantes = SUM(n - 1)
FROM (SELECT Doc, n = COUNT(*) FROM P WHERE Doc <> '' GROUP BY Doc HAVING COUNT(*) > 1) T;

-- Activos sin documento (no se pueden depurar por esta vía)
SELECT ActivosSinDocumento = COUNT(*)
FROM dbo.Empleado
WHERE IdCargo = 10 AND IdEstado = 1
  AND REPLACE(REPLACE(LTRIM(RTRIM(ISNULL(NroDocumento, ''))), ' ', ''), '-', '') = '';
