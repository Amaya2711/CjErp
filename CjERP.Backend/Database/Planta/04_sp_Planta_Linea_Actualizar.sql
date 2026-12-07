/* ------------------------------------------------------------------------------------------------
   Planta - editar UN campo de una o varias lineas (celdas editables de cada etapa y botones masivos del VB).
   PV: NO ejecutado ni probado contra la BD. Idempotente (CREATE OR ALTER).

   Reemplaza los UPDATE concatenados de los CellValueChanged del VB. Solo se pueden editar los campos de la lista blanca y solo
   mientras la linea esta en la etapa correspondiente; el valor se convierte con TRY_CAST (fechas ISO yyyy-MM-dd). Vacio = NULL.
   Linea = NroSolicitud + Posicion + IdOcRel (a partir de Recepcionar hay una fila por OC; antes IdOcRel es NULL).
   @Items = [{"nroSolicitud":"8000000385","posicion":"1","idOcRel":null}]
   Campos y estados permitidos:
     IdRespReq 1,2,6 | RutaPre 1,2            (Asignar / Requerir / Comprar)
     FechaRecojo, IdEstAdicional 7            (Recepcionar)
     FechaFab, FechaFinFab, IdEstadoFab, PesoDet 9                       (Fabricar)
     IdProveedorGal, FechaGal, FechaFinGal, ImgGuiaGal, ImgPckGal 10     (Galvanizar)
     FechaDespacho, ImgDespacho, IdEstadoDespacho 12                     (Despachar)
   Reglas de fechas (las del VB): fin requiere inicio y no puede ser anterior; IdEstadoFab exige fecha de inicio y, para 1 o 5
   (cerrado), fecha de fin. Auditoria: cada cambio queda en AuditoriaCambios (Modulo PLANTA, Entidad DetPlanta) si existe
   dbo.sp_AuditoriaCambios_Registrar. Devuelve una fila: Procesadas.
------------------------------------------------------------------------------------------------ */
SET NOCOUNT ON;
GO
CREATE OR ALTER PROCEDURE dbo.sp_Planta_Linea_Actualizar
  @Items        nvarchar(max),
  @Campo        varchar(30),
  @Valor        nvarchar(500) = NULL,
  @Usuario      nvarchar(50),
  @IdEmpleadoCj int = NULL
AS
BEGIN
  SET NOCOUNT ON;
  SET XACT_ABORT ON;

  SET @Campo = LTRIM(RTRIM(@Campo));
  SET @Valor = NULLIF(LTRIM(RTRIM(@Valor)), N'');

  DECLARE @tipo char(1), @estados nvarchar(20), @seccion nvarchar(30);
  SELECT @tipo = t.Tipo, @estados = t.Estados, @seccion = t.Seccion
  FROM (VALUES
     ('IdRespReq',       'i', '1,2,6', 'ASIGNAR'),     ('RutaPre',          's', '1,2',  'REQUERIR'),
     ('FechaRecojo',     'd', '7',     'RECEPCION'),   ('IdEstAdicional',   'i', '7',    'RECEPCION'),
     ('FechaFab',        'd', '9',     'FABRICACION'), ('FechaFinFab',      'd', '9',    'FABRICACION'),
     ('IdEstadoFab',     'i', '9',     'FABRICACION'), ('PesoDet',          'n', '9',    'FABRICACION'),
     ('IdProveedorGal',  'i', '10',    'GALVANIZADO'), ('FechaGal',         'd', '10',   'GALVANIZADO'),
     ('FechaFinGal',     'd', '10',    'GALVANIZADO'), ('ImgGuiaGal',       's', '10',   'GALVANIZADO'),
     ('ImgPckGal',       's', '10',    'GALVANIZADO'), ('FechaDespacho',    'd', '12',   'DESPACHO'),
     ('ImgDespacho',     's', '12',    'DESPACHO'),    ('IdEstadoDespacho', 'i', '12',   'DESPACHO')
  ) t (Campo, Tipo, Estados, Seccion)
  WHERE t.Campo = @Campo;
  IF @tipo IS NULL THROW 52200, 'Campo no editable.', 1;

  DECLARE @vi int, @vn decimal(18,3), @vd date;
  IF @Valor IS NOT NULL
  BEGIN
    IF @tipo = 'i' BEGIN SET @vi = TRY_CAST(@Valor AS int);            IF @vi IS NULL THROW 52201, 'El valor no es un numero entero valido.', 1; END;
    IF @tipo = 'n' BEGIN SET @vn = TRY_CAST(@Valor AS decimal(18,3));  IF @vn IS NULL OR @vn < 0 THROW 52202, 'El valor no es un numero valido.', 1; END;
    IF @tipo = 'd' BEGIN SET @vd = TRY_CONVERT(date, @Valor, 23);      IF @vd IS NULL THROW 52203, 'La fecha no es valida (use AAAA-MM-DD).', 1; END;
  END;

  CREATE TABLE #K (Nro nvarchar(20) NOT NULL, Pos nvarchar(20) NOT NULL, Oc nvarchar(50) NOT NULL);
  INSERT INTO #K (Nro, Pos, Oc)
  SELECT DISTINCT LTRIM(RTRIM(j.nroSolicitud)), LTRIM(RTRIM(j.posicion)), ISNULL(LTRIM(RTRIM(j.idOcRel)), N'')
  FROM OPENJSON(@Items) WITH (nroSolicitud nvarchar(20) '$.nroSolicitud', posicion nvarchar(20) '$.posicion', idOcRel nvarchar(50) '$.idOcRel') j
  WHERE LTRIM(RTRIM(ISNULL(j.nroSolicitud, N''))) <> N'' AND LTRIM(RTRIM(ISNULL(j.posicion, N''))) <> N'';
  IF NOT EXISTS (SELECT 1 FROM #K) THROW 52204, 'No hay lineas seleccionadas.', 1;

  -- Lineas que existen y siguen en un estado permitido (la etapa pudo avanzar desde otra sesion).
  DECLARE @ok int = (
    SELECT COUNT(*) FROM #K k
    INNER JOIN dbo.DetPlanta a ON CAST(a.NroSolicitud AS nvarchar(20)) = k.Nro AND CAST(a.Posicion AS nvarchar(20)) = k.Pos
         AND ISNULL(NULLIF(LTRIM(RTRIM(CAST(a.IdOcRel AS nvarchar(50)))), N''), N'') = k.Oc
    WHERE ',' + @estados + ',' LIKE '%,' + CAST(a.IdEstado AS varchar(10)) + ',%');
  IF @ok <> (SELECT COUNT(*) FROM #K)
    THROW 52205, 'Alguna linea ya no esta en la etapa que permite editar este campo. Vuelva a consultar.', 1;

  -- Reglas de fechas / estado de fabricacion.
  IF @Campo = 'FechaFinFab' AND @vd IS NOT NULL AND EXISTS (
       SELECT 1 FROM #K k INNER JOIN dbo.DetPlanta a ON CAST(a.NroSolicitud AS nvarchar(20)) = k.Nro AND CAST(a.Posicion AS nvarchar(20)) = k.Pos
              AND ISNULL(NULLIF(LTRIM(RTRIM(CAST(a.IdOcRel AS nvarchar(50)))), N''), N'') = k.Oc
       WHERE a.FechaFab IS NULL OR CAST(a.FechaFab AS date) > @vd)
    THROW 52206, 'La fecha fin de fabricacion requiere fecha de inicio y no puede ser anterior a ella.', 1;
  IF @Campo = 'FechaFinGal' AND @vd IS NOT NULL AND EXISTS (
       SELECT 1 FROM #K k INNER JOIN dbo.DetPlanta a ON CAST(a.NroSolicitud AS nvarchar(20)) = k.Nro AND CAST(a.Posicion AS nvarchar(20)) = k.Pos
              AND ISNULL(NULLIF(LTRIM(RTRIM(CAST(a.IdOcRel AS nvarchar(50)))), N''), N'') = k.Oc
       WHERE a.FechaGal IS NULL OR CAST(a.FechaGal AS date) > @vd)
    THROW 52207, 'La fecha fin de galvanizado requiere fecha de inicio y no puede ser anterior a ella.', 1;
  IF @Campo = 'FechaFab' AND @vd IS NOT NULL AND EXISTS (
       SELECT 1 FROM #K k INNER JOIN dbo.DetPlanta a ON CAST(a.NroSolicitud AS nvarchar(20)) = k.Nro AND CAST(a.Posicion AS nvarchar(20)) = k.Pos
              AND ISNULL(NULLIF(LTRIM(RTRIM(CAST(a.IdOcRel AS nvarchar(50)))), N''), N'') = k.Oc
       WHERE a.FechaFinFab IS NOT NULL AND CAST(a.FechaFinFab AS date) < @vd)
    THROW 52208, 'La fecha de inicio no puede ser posterior a la fecha fin.', 1;
  IF @Campo = 'FechaGal' AND @vd IS NOT NULL AND EXISTS (
       SELECT 1 FROM #K k INNER JOIN dbo.DetPlanta a ON CAST(a.NroSolicitud AS nvarchar(20)) = k.Nro AND CAST(a.Posicion AS nvarchar(20)) = k.Pos
              AND ISNULL(NULLIF(LTRIM(RTRIM(CAST(a.IdOcRel AS nvarchar(50)))), N''), N'') = k.Oc
       WHERE a.FechaFinGal IS NOT NULL AND CAST(a.FechaFinGal AS date) < @vd)
    THROW 52209, 'La fecha de inicio no puede ser posterior a la fecha fin.', 1;
  IF @Campo = 'IdEstadoFab' AND @vi IS NOT NULL AND EXISTS (
       SELECT 1 FROM #K k INNER JOIN dbo.DetPlanta a ON CAST(a.NroSolicitud AS nvarchar(20)) = k.Nro AND CAST(a.Posicion AS nvarchar(20)) = k.Pos
              AND ISNULL(NULLIF(LTRIM(RTRIM(CAST(a.IdOcRel AS nvarchar(50)))), N''), N'') = k.Oc
       WHERE a.FechaFab IS NULL OR (@vi IN (1, 5) AND a.FechaFinFab IS NULL))
    THROW 52210, 'Ingrese la fecha de inicio (y la de fin para un estado cerrado) antes de cambiar el estado de fabricacion.', 1;

  CREATE TABLE #Aud (Nro nvarchar(20), Pos nvarchar(20), Oc nvarchar(50), Anterior nvarchar(max), Nuevo nvarchar(max));

  DECLARE @col sysname = QUOTENAME(@Campo);
  DECLARE @sql nvarchar(max) = N'
    UPDATE a SET a.' + @col + N' = ' +
      CASE @tipo WHEN 'i' THEN N'@vi' WHEN 'n' THEN N'@vn' WHEN 'd' THEN N'@vd' ELSE N'@vs' END + N', a.UsuarioMod = @u
    OUTPUT CAST(inserted.NroSolicitud AS nvarchar(20)), CAST(inserted.Posicion AS nvarchar(20)),
           ISNULL(NULLIF(LTRIM(RTRIM(CAST(inserted.IdOcRel AS nvarchar(50)))), N''''), N''''),
           CAST(deleted.' + @col + N' AS nvarchar(max)), CAST(inserted.' + @col + N' AS nvarchar(max))
      INTO #Aud (Nro, Pos, Oc, Anterior, Nuevo)
    FROM dbo.DetPlanta a
    INNER JOIN #K k ON CAST(a.NroSolicitud AS nvarchar(20)) = k.Nro AND CAST(a.Posicion AS nvarchar(20)) = k.Pos
         AND ISNULL(NULLIF(LTRIM(RTRIM(CAST(a.IdOcRel AS nvarchar(50)))), N''''), N'''') = k.Oc;';

  BEGIN TRY
    BEGIN TRANSACTION;

    EXEC sp_executesql @sql, N'@vi int, @vn decimal(18,3), @vd date, @vs nvarchar(500), @u nvarchar(50)',
         @vi = @vi, @vn = @vn, @vd = @vd, @vs = @Valor, @u = @Usuario;
    DECLARE @n int = @@ROWCOUNT;

    IF OBJECT_ID(N'dbo.sp_AuditoriaCambios_Registrar', N'P') IS NOT NULL
    BEGIN
      DECLARE @nro nvarchar(20), @pos nvarchar(20), @oc nvarchar(50), @ant nvarchar(max), @nue nvarchar(max), @idReg nvarchar(100);
      DECLARE c CURSOR LOCAL FAST_FORWARD FOR
        SELECT Nro, Pos, Oc, Anterior, Nuevo FROM #Aud WHERE ISNULL(Anterior, N'') <> ISNULL(Nuevo, N'');
      OPEN c;
      FETCH NEXT FROM c INTO @nro, @pos, @oc, @ant, @nue;
      WHILE @@FETCH_STATUS = 0
      BEGIN
        SET @idReg = @nro + N'-' + @pos + CASE WHEN @oc <> N'' THEN N'-' + @oc ELSE N'' END;
        EXEC dbo.sp_AuditoriaCambios_Registrar @Modulo = N'PLANTA', @Entidad = N'DetPlanta', @IdRegistro = @idReg, @Accion = N'UPDATE',
             @Seccion = @seccion, @Campo = @Campo, @ValorAnterior = @ant, @ValorNuevo = @nue, @UsuarioAccion = @Usuario, @Observacion = NULL;
        FETCH NEXT FROM c INTO @nro, @pos, @oc, @ant, @nue;
      END;
      CLOSE c; DEALLOCATE c;
    END;

    COMMIT;
  END TRY
  BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK;
    THROW;
  END CATCH;

  SELECT @n AS Procesadas;
END;
GO
