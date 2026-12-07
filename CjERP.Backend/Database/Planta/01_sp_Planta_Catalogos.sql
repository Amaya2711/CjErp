/* ------------------------------------------------------------------------------------------------
   Planta (migracion de FrmPlanta, VB) - catalogos de las listas desplegables.
   PV: NO ejecutado ni probado contra la BD. Idempotente (CREATE OR ALTER).
   Devuelve UN resultset (Tipo, Codigo, Nombre, Extra):
     MATERIAL     materiales de planta (CodPap 50xxxxxxxx, activos); Extra = unidad de medida.
     RESPONSABLE  EmpleadoCj con perfil 18  (mCargarLookFnd(...,18) del sistema antiguo).
     VALIDADOR    EmpleadoCj con perfil 16  (SqlTxtA del sistema antiguo).
     PROVEEDOR    EmpleadoCj con perfil 19  (proveedores / ejecutores de planta).
     ESTADO_FAB | PROVEEDOR_GALVANIZADO | STOCK_DESPACHO | RECEPCION_PLANTA | UNIDAD | ESTADO_PLANTA
                  filas de Constante (Campo = tipo; Codigo = Correlativo; Nombre = ValorIni).
   PV: confirmar que los perfiles 16/18/19 y los Campo de Constante son los del sistema antiguo.
------------------------------------------------------------------------------------------------ */
SET NOCOUNT ON;
GO
CREATE OR ALTER PROCEDURE dbo.sp_Planta_Catalogos
AS
BEGIN
  SET NOCOUNT ON;

  SELECT N'MATERIAL' AS Tipo, CAST(m.CodPap AS nvarchar(50)) AS Codigo, CAST(m.NombreMaterial AS nvarchar(300)) AS Nombre,
         CAST(m.UnidadMedida AS nvarchar(100)) AS Extra
  FROM dbo.Material m
  WHERE m.CodEstado = 1 AND LEFT(CAST(m.CodPap AS varchar(20)), 2) = '50'

  UNION ALL
  SELECT N'RESPONSABLE', CAST(e.IdEmpleado AS nvarchar(50)), CAST(e.NombreEmpleado AS nvarchar(300)), NULL
  FROM dbo.EmpleadoCj e
  WHERE EXISTS (SELECT 1 FROM dbo.EmpleadoCjPerfil p WHERE p.IdEmpleadoCj = e.IdEmpleado AND p.IdPerfil = 18)

  UNION ALL
  SELECT N'VALIDADOR', CAST(e.IdEmpleado AS nvarchar(50)), CAST(e.NombreEmpleado AS nvarchar(300)), NULL
  FROM dbo.EmpleadoCj e
  WHERE EXISTS (SELECT 1 FROM dbo.EmpleadoCjPerfil p WHERE p.IdEmpleadoCj = e.IdEmpleado AND p.IdPerfil = 16)

  UNION ALL
  SELECT N'PROVEEDOR', CAST(e.IdEmpleado AS nvarchar(50)), CAST(e.NombreEmpleado AS nvarchar(300)), NULL
  FROM dbo.EmpleadoCj e
  WHERE EXISTS (SELECT 1 FROM dbo.EmpleadoCjPerfil p WHERE p.IdEmpleadoCj = e.IdEmpleado AND p.IdPerfil = 19)

  UNION ALL
  SELECT UPPER(CAST(c.Campo AS nvarchar(50))), CAST(c.Correlativo AS nvarchar(50)), CAST(c.ValorIni AS nvarchar(300)), NULL
  FROM dbo.Constante c
  WHERE c.Campo IN (N'ESTADO_FAB', N'PROVEEDOR_GALVANIZADO', N'STOCK_DESPACHO', N'RECEPCION_PLANTA', N'UNIDAD', N'ESTADO_PLANTA')

  ORDER BY 1, 3;
END;
GO
