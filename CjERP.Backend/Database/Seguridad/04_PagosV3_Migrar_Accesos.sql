-- COPIA los accesos de /finanzas/tesoreria/pagos_v2 a /finanzas/tesoreria/pagos_v3 SIN quitar los de v2.
-- Cubre: SegMenu (crea el ítem v3), SegPerfilRolMenu (perfil/rol -> menú), SegRolMenu y SegRolMenuPermiso (rol -> menú)
--        y SegPermisoAccion (pestañas/botones por rol o por empleado; RutaPagina).
-- Solo INSERTA filas nuevas para v3; no modifica ni borra nada de v2. Idempotente: se puede volver a ejecutar
-- (por ejemplo, tras asignar v2 a alguien más) y solo agrega lo que falte en v3.
-- Seguro por defecto: @Aplicar = 0 solo MUESTRA cuántas filas se copiarían. Con @Aplicar = 1 inserta en una transacción.
-- Las copias de SegPerfilRolMenu / SegRolMenu / SegRolMenuPermiso se arman leyendo las columnas reales de la tabla
-- (todas menos identidad/calculadas/timestamp) y cambiando solo IdMenu, porque su DDL no está en el repo.
-- PV: no ejecutado en BD real; correr primero la simulación.
-- Para quitar luego los accesos de v3: DELETE de las filas con el IdMenu de v3 / RutaPagina de v3 (no hay respaldo porque no se toca v2).
SET XACT_ABORT ON;
SET NOCOUNT ON;

DECLARE @Aplicar BIT = 0;                                              -- 0 = simulación, 1 = aplicar
DECLARE @De NVARCHAR(250) = N'/finanzas/tesoreria/pagos_v2';
DECLARE @A  NVARCHAR(250) = N'/finanzas/tesoreria/pagos_v3';
DECLARE @CodigoA VARCHAR(50) = 'TES_PAGOS_V3';
DECLARE @NombreA NVARCHAR(100) = N'Pagos V3';

DECLARE @IdMenuDe INT = (SELECT TOP (1) IdMenu FROM dbo.SegMenu WHERE Ruta = @De ORDER BY EsActivo DESC, IdMenu);
IF @IdMenuDe IS NULL THROW 50001, 'No existe el menú de origen en SegMenu.', 1;

DECLARE @IdMenuA INT = (SELECT TOP (1) IdMenu FROM dbo.SegMenu WHERE Ruta = @A ORDER BY EsActivo DESC, IdMenu);

-- ---------- Simulación: lo que se copiaría (filas de v2 que v3 todavía no tiene) ----------
-- Si v3 aún no existe en SegMenu, todas las filas de v2 cuentan como pendientes.
DECLARE @M INT = ISNULL(@IdMenuA, -1);
SELECT 'SegMenu v3 ya existe' AS Concepto, CASE WHEN @IdMenuA IS NULL THEN 0 ELSE 1 END AS Filas
UNION ALL SELECT 'SegPerfilRolMenu por copiar', COUNT(*) FROM dbo.SegPerfilRolMenu o
    WHERE o.IdMenu = @IdMenuDe AND NOT EXISTS (SELECT 1 FROM dbo.SegPerfilRolMenu n WHERE n.IdMenu = @M AND n.IdPerfil = o.IdPerfil AND n.IdRol = o.IdRol)
UNION ALL SELECT 'SegRolMenu por copiar', COUNT(*) FROM dbo.SegRolMenu o
    WHERE o.IdMenu = @IdMenuDe AND NOT EXISTS (SELECT 1 FROM dbo.SegRolMenu n WHERE n.IdMenu = @M AND n.IdRol = o.IdRol)
UNION ALL SELECT 'SegRolMenuPermiso por copiar', COUNT(*) FROM dbo.SegRolMenuPermiso o
    WHERE o.IdMenu = @IdMenuDe AND NOT EXISTS (SELECT 1 FROM dbo.SegRolMenuPermiso n WHERE n.IdMenu = @M AND n.IdRol = o.IdRol)
UNION ALL SELECT 'SegPermisoAccion por copiar', COUNT(*) FROM dbo.SegPermisoAccion o
    WHERE o.RutaPagina = @De AND NOT EXISTS (
        SELECT 1 FROM dbo.SegPermisoAccion n
        WHERE n.RutaPagina = @A AND n.ClaveAccion = o.ClaveAccion AND n.TipoElemento = o.TipoElemento
          AND ISNULL(n.IdRol, 0) = ISNULL(o.IdRol, 0) AND ISNULL(n.IdEmpleado, 0) = ISNULL(o.IdEmpleado, 0));

IF @Aplicar = 0
BEGIN
    PRINT 'Simulación: no se modificó nada. Poner @Aplicar = 1 para aplicar.';
    RETURN;
END;

BEGIN TRANSACTION;

-- 1) Ítem de menú v3 (mismo padre y formato que v2), idempotente.
IF @IdMenuA IS NULL
BEGIN
    INSERT dbo.SegMenu
        (IdMenuPadre, NombreMenu, Ruta, Icono, OrdenMenu, NivelMenu, EsVisible, EsActivo, EsNodoPrincipal, CodigoMenu, UsuarioCreacion, FechaCreacion)
    SELECT IdMenuPadre, @NombreA, @A, Icono, ISNULL(OrdenMenu, 0) + 1, NivelMenu, EsVisible, 1, EsNodoPrincipal, @CodigoA, 'MIGRACION', GETDATE()
    FROM dbo.SegMenu WHERE IdMenu = @IdMenuDe;
    SET @IdMenuA = SCOPE_IDENTITY();
END;

-- 2) Copias de las tablas de menú: mismas columnas que v2, solo cambia IdMenu.
DECLARE @Tablas TABLE (Tabla SYSNAME, Clave NVARCHAR(200));
INSERT @Tablas VALUES
    (N'SegPerfilRolMenu',    N'n.IdPerfil = o.IdPerfil AND n.IdRol = o.IdRol'),
    (N'SegRolMenu',          N'n.IdRol = o.IdRol'),
    (N'SegRolMenuPermiso',   N'n.IdRol = o.IdRol');

DECLARE @Tabla SYSNAME, @Clave NVARCHAR(200), @Cols NVARCHAR(MAX), @Sel NVARCHAR(MAX), @Sql NVARCHAR(MAX);
DECLARE c CURSOR LOCAL FAST_FORWARD FOR SELECT Tabla, Clave FROM @Tablas;
OPEN c;
FETCH NEXT FROM c INTO @Tabla, @Clave;
WHILE @@FETCH_STATUS = 0
BEGIN
    SELECT
        @Cols = STRING_AGG(CAST(QUOTENAME(col.name) AS NVARCHAR(MAX)), N', ') WITHIN GROUP (ORDER BY col.column_id),
        @Sel  = STRING_AGG(CAST(CASE WHEN col.name = N'IdMenu' THEN N'@IdMenuA' ELSE N'o.' + QUOTENAME(col.name) END AS NVARCHAR(MAX)), N', ') WITHIN GROUP (ORDER BY col.column_id)
    FROM sys.columns col
    JOIN sys.types ty ON ty.user_type_id = col.user_type_id
    WHERE col.object_id = OBJECT_ID(N'dbo.' + @Tabla)
      AND col.is_identity = 0 AND col.is_computed = 0 AND ty.name <> N'timestamp';

    SET @Sql = N'INSERT dbo.' + QUOTENAME(@Tabla) + N' (' + @Cols + N')
                 SELECT ' + @Sel + N' FROM dbo.' + QUOTENAME(@Tabla) + N' o
                 WHERE o.IdMenu = @IdMenuDe
                   AND NOT EXISTS (SELECT 1 FROM dbo.' + QUOTENAME(@Tabla) + N' n WHERE n.IdMenu = @IdMenuA AND ' + @Clave + N');';
    EXEC sp_executesql @Sql, N'@IdMenuDe INT, @IdMenuA INT', @IdMenuDe = @IdMenuDe, @IdMenuA = @IdMenuA;
    PRINT CONCAT(@Tabla, ' copiadas: ', @@ROWCOUNT);

    FETCH NEXT FROM c INTO @Tabla, @Clave;
END;
CLOSE c;
DEALLOCATE c;

-- 3) Permisos por pestaña/botón (rol o empleado), misma configuración que v2.
INSERT dbo.SegPermisoAccion
    (RutaPagina, ClaveAccion, Etiqueta, TipoElemento, IdRol, IdEmpleado, PuedeVer, PuedeEjecutar, EsActivo, UsuarioCreacion)
SELECT @A, o.ClaveAccion, o.Etiqueta, o.TipoElemento, o.IdRol, o.IdEmpleado, o.PuedeVer, o.PuedeEjecutar, o.EsActivo, 'MIGRACION'
FROM dbo.SegPermisoAccion o
WHERE o.RutaPagina = @De
  AND NOT EXISTS (
        SELECT 1 FROM dbo.SegPermisoAccion n
        WHERE n.RutaPagina = @A AND n.ClaveAccion = o.ClaveAccion AND n.TipoElemento = o.TipoElemento
          AND ISNULL(n.IdRol, 0) = ISNULL(o.IdRol, 0) AND ISNULL(n.IdEmpleado, 0) = ISNULL(o.IdEmpleado, 0));
PRINT CONCAT('SegPermisoAccion copiadas: ', @@ROWCOUNT);

COMMIT;

-- Verificación: v2 y v3 deben tener la misma cantidad de asignaciones.
SELECT 'SegPerfilRolMenu v2' AS Concepto, COUNT(*) AS Filas FROM dbo.SegPerfilRolMenu WHERE IdMenu = @IdMenuDe
UNION ALL SELECT 'SegPerfilRolMenu v3', COUNT(*) FROM dbo.SegPerfilRolMenu WHERE IdMenu = @IdMenuA
UNION ALL SELECT 'SegPermisoAccion v2', COUNT(*) FROM dbo.SegPermisoAccion WHERE RutaPagina = @De
UNION ALL SELECT 'SegPermisoAccion v3', COUNT(*) FROM dbo.SegPermisoAccion WHERE RutaPagina = @A;
