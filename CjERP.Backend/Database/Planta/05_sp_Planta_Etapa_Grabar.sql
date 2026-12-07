/* ------------------------------------------------------------------------------------------------
   Planta - pasar lineas a la siguiente etapa (boton Grabar de cada pestana). Reemplaza GrabarAsignacion, GrabarRequerimiento,
   GrabarCompra, GrabarRecepcion, GrabarFabPlanta, GrabarGalvanizado y GrabarDespacho del VB.
   PV: NO ejecutado ni probado contra la BD. Idempotente (CREATE OR ALTER).

   Mejoras frente al VB:
   - Una transaccion; las lineas se toman por clave y con bloqueo, y deben seguir en el estado de la etapa (si otro usuario ya las
     movio, se aborta sin tocar nada).
   - El VB avanzaba "todo lo que tuviera usuariomod = yo y estado N" (podia mover lineas ajenas). Aqui solo las lineas enviadas.
   - Las validaciones leen lo ya guardado en la linea (los campos se guardan al editar con sp_Planta_Linea_Actualizar).
   - Galvanizado: un correlativo por grupo (cliente/proyecto/site/trabajo) tomado con UPDATE atomico (el VB nunca lo incrementaba y
     solo creaba la cabecera si la primera fila de la grilla estaba marcada); una DetGalvanizado por linea (Nro+Posicion).

   @Etapa            ASIGNAR | REQUERIR | COMPRAR | RECEPCIONAR | FABRICAR | GALVANIZAR | DESPACHAR
   @Items            [{"nroSolicitud":"8000000385","posicion":"1","idOcRel":null}]   (idOcRel solo desde Recepcionar)
   @Ocs              solo COMPRAR: [{"idOc":"103086","correlativo":1234}]   (cada linea se copia una vez por OC)
   @IdValidador      solo ASIGNAR (EmpleadoCj con perfil 16)
   Transiciones (IdEstado de la linea / IdEstado de CabPlanta, valores del VB para convivir con el sistema antiguo):
     ASIGNAR 1->2 (cab 2) | REQUERIR 2->6 (cab 3) | COMPRAR 6->7 (sin cab) | RECEPCIONAR 7->9 (cab 8) | FABRICAR 9->10 (cab 5)
     GALVANIZAR 10->12 (cab 11) | DESPACHAR 12->14 (cab 12)
   Requisitos: ASIGNAR responsable (IdRespReq) | REQUERIR responsable y presupuesto (RutaPre) | COMPRAR al menos una OC |
     RECEPCIONAR FechaRecojo | FABRICAR FechaFab, FechaFinFab e IdEstadoFab en (1,5) | GALVANIZAR proveedor, fechas, guia y packing |
     DESPACHAR FechaDespacho e ImgDespacho (el VB validaba dos veces la fecha y nunca la imagen).
   PV: el VB enviaba correo con PDF en Requerir y Solicitud; no esta migrado (ver docs). Devuelve una fila: Procesadas.
------------------------------------------------------------------------------------------------ */
SET NOCOUNT ON;
GO
CREATE OR ALTER PROCEDURE dbo.sp_Planta_Etapa_Grabar
  @Etapa        varchar(20),
  @Items        nvarchar(max),
  @Ocs          nvarchar(max) = NULL,
  @IdValidador  int           = NULL,
  @Usuario      nvarchar(50),
  @IdEmpleadoCj int           = NULL
AS
BEGIN
  SET NOCOUNT ON;
  SET XACT_ABORT ON;

  SET @Etapa = UPPER(LTRIM(RTRIM(@Etapa)));
  DECLARE @ahora datetime = CONVERT(datetime, SYSDATETIMEOFFSET() AT TIME ZONE 'SA Pacific Standard Time');
  DECLARE @hoy   datetime = CAST(CAST(@ahora AS date) AS datetime);

  DECLARE @desde int, @hasta int, @cab int;
  SELECT @desde = t.Desde, @hasta = t.Hasta, @cab = t.Cab
  FROM (VALUES ('ASIGNAR', 1, 2, 2), ('REQUERIR', 2, 6, 3), ('COMPRAR', 6, 7, NULL), ('RECEPCIONAR', 7, 9, 8),
               ('FABRICAR', 9, 10, 5), ('GALVANIZAR', 10, 12, 11), ('DESPACHAR', 12, 14, 12)) t (Etapa, Desde, Hasta, Cab)
  WHERE t.Etapa = @Etapa;
  IF @desde IS NULL THROW 52300, 'Etapa de planta no valida.', 1;

  CREATE TABLE #K (Nro nvarchar(20) NOT NULL, Pos nvarchar(20) NOT NULL, Oc nvarchar(50) NOT NULL);
  INSERT INTO #K (Nro, Pos, Oc)
  SELECT DISTINCT LTRIM(RTRIM(j.nroSolicitud)), LTRIM(RTRIM(j.posicion)), ISNULL(LTRIM(RTRIM(j.idOcRel)), N'')
  FROM OPENJSON(@Items) WITH (nroSolicitud nvarchar(20) '$.nroSolicitud', posicion nvarchar(20) '$.posicion', idOcRel nvarchar(50) '$.idOcRel') j
  WHERE LTRIM(RTRIM(ISNULL(j.nroSolicitud, N''))) <> N'' AND LTRIM(RTRIM(ISNULL(j.posicion, N''))) <> N'';
  IF NOT EXISTS (SELECT 1 FROM #K) THROW 52301, 'No hay lineas seleccionadas.', 1;

  IF @Etapa = 'ASIGNAR' AND (@IdValidador IS NULL OR NOT EXISTS (
        SELECT 1 FROM dbo.EmpleadoCjPerfil p WHERE p.IdEmpleadoCj = @IdValidador AND p.IdPerfil = 16))
    THROW 52302, 'Seleccione un validador valido (perfil 16).', 1;

  CREATE TABLE #O (IdOc nvarchar(50) NOT NULL, Correlativo int NULL);
  IF @Etapa = 'COMPRAR'
  BEGIN
    INSERT INTO #O (IdOc, Correlativo)
    SELECT DISTINCT LTRIM(RTRIM(j.idOc)), j.correlativo
    FROM OPENJSON(ISNULL(@Ocs, N'[]')) WITH (idOc nvarchar(50) '$.idOc', correlativo int '$.correlativo') j
    WHERE LTRIM(RTRIM(ISNULL(j.idOc, N''))) <> N'';
    IF NOT EXISTS (SELECT 1 FROM #O) THROW 52303, 'Seleccione al menos una orden de compra.', 1;
    IF EXISTS (SELECT 1 FROM #O o WHERE NOT EXISTS (
          SELECT 1 FROM dbo.CabOrdenCompra c WHERE CAST(c.IdOc AS nvarchar(50)) = o.IdOc AND c.IdEstado NOT IN (0, 6)))
      THROW 52304, 'Hay ordenes de compra no aprobadas o rechazadas.', 1;
  END;

  DECLARE @nroGal bigint, @nroGalTxt nvarchar(20), @procesadas int;

  BEGIN TRY
    BEGIN TRANSACTION;

    -- Lineas de la etapa, bloqueadas. Deben ser exactamente las enviadas.
    SELECT CAST(a.NroSolicitud AS nvarchar(20)) AS Nro, CAST(a.Posicion AS nvarchar(20)) AS Pos,
           ISNULL(NULLIF(LTRIM(RTRIM(CAST(a.IdOcRel AS nvarchar(50)))), N''), N'') AS Oc,
           a.IdCliente, a.IdProyecto, a.IdSite, a.CorreSite, a.TipoTrabajo, CAST(a.CodPap AS nvarchar(50)) AS CodPap, a.CantSap,
           a.IdRespReq, a.RutaPre, a.FechaRecojo, a.FechaFab, a.FechaFinFab, a.IdEstadoFab,
           a.IdProveedorGal, a.FechaGal, a.FechaFinGal, a.ImgGuiaGal, a.ImgPckGal, a.FechaDespacho, a.ImgDespacho
    INTO #L
    FROM dbo.DetPlanta a WITH (UPDLOCK, HOLDLOCK)
    INNER JOIN #K k ON CAST(a.NroSolicitud AS nvarchar(20)) = k.Nro AND CAST(a.Posicion AS nvarchar(20)) = k.Pos
         AND ISNULL(NULLIF(LTRIM(RTRIM(CAST(a.IdOcRel AS nvarchar(50)))), N''), N'') = k.Oc
    WHERE a.IdEstado = @desde
      AND (@Etapa NOT IN ('RECEPCIONAR','FABRICAR','GALVANIZAR') OR NULLIF(LTRIM(RTRIM(CAST(a.IdOcRel AS nvarchar(50)))), N'') IS NOT NULL)
      AND (@Etapa <> 'RECEPCIONAR' OR a.IdSub = 1);

    IF (SELECT COUNT(*) FROM #L) <> (SELECT COUNT(*) FROM #K)
      THROW 52305, 'Alguna linea ya no esta en esta etapa (otro usuario la proceso). Vuelva a consultar.', 1;

    -- Requisitos por etapa (lo guardado en cada linea).
    IF @Etapa = 'ASIGNAR'     AND EXISTS (SELECT 1 FROM #L WHERE IdRespReq IS NULL)
      THROW 52310, 'Hay lineas seleccionadas sin responsable.', 1;
    IF @Etapa = 'REQUERIR'    AND EXISTS (SELECT 1 FROM #L WHERE IdRespReq IS NULL)
      THROW 52311, 'Hay lineas seleccionadas sin responsable.', 1;
    IF @Etapa = 'REQUERIR'    AND EXISTS (SELECT 1 FROM #L WHERE NULLIF(LTRIM(RTRIM(RutaPre)), N'') IS NULL)
      THROW 52312, 'Hay lineas seleccionadas sin presupuesto adjunto.', 1;
    IF @Etapa = 'RECEPCIONAR' AND EXISTS (SELECT 1 FROM #L WHERE FechaRecojo IS NULL)
      THROW 52313, 'Hay lineas seleccionadas sin fecha de recepcion.', 1;
    IF @Etapa = 'FABRICAR'    AND EXISTS (SELECT 1 FROM #L WHERE FechaFab IS NULL)
      THROW 52314, 'Hay lineas seleccionadas sin fecha de inicio de fabricacion.', 1;
    IF @Etapa = 'FABRICAR'    AND EXISTS (SELECT 1 FROM #L WHERE FechaFinFab IS NULL)
      THROW 52315, 'Hay lineas seleccionadas sin fecha fin de fabricacion.', 1;
    IF @Etapa = 'FABRICAR'    AND EXISTS (SELECT 1 FROM #L WHERE ISNULL(IdEstadoFab, 0) NOT IN (1, 5))
      THROW 52316, 'Hay lineas seleccionadas sin un estado de fabricacion que permita cerrar (1 o 5).', 1;
    IF @Etapa = 'GALVANIZAR'  AND EXISTS (SELECT 1 FROM #L WHERE ISNULL(IdProveedorGal, 0) = 0)
      THROW 52317, 'Hay lineas seleccionadas sin proveedor de galvanizado.', 1;
    IF @Etapa = 'GALVANIZAR'  AND EXISTS (SELECT 1 FROM #L WHERE NULLIF(LTRIM(RTRIM(ImgGuiaGal)), N'') IS NULL)
      THROW 52318, 'Hay lineas seleccionadas sin guia adjunta.', 1;
    IF @Etapa = 'GALVANIZAR'  AND EXISTS (SELECT 1 FROM #L WHERE NULLIF(LTRIM(RTRIM(ImgPckGal)), N'') IS NULL)
      THROW 52319, 'Hay lineas seleccionadas sin packing adjunto.', 1;
    IF @Etapa = 'GALVANIZAR'  AND EXISTS (SELECT 1 FROM #L WHERE FechaGal IS NULL OR FechaFinGal IS NULL)
      THROW 52320, 'Hay lineas seleccionadas sin fecha de inicio o fin de galvanizado.', 1;
    IF @Etapa = 'DESPACHAR'   AND EXISTS (SELECT 1 FROM #L WHERE FechaDespacho IS NULL)
      THROW 52321, 'Hay lineas seleccionadas sin fecha de despacho.', 1;
    IF @Etapa = 'DESPACHAR'   AND EXISTS (SELECT 1 FROM #L WHERE NULLIF(LTRIM(RTRIM(ImgDespacho)), N'') IS NULL)
      THROW 52322, 'Hay lineas seleccionadas sin imagen de despacho.', 1;

    -- ---- Efectos propios de cada etapa ----
    IF @Etapa = 'ASIGNAR'
      UPDATE a SET a.IdRespAprobar = @IdValidador, a.FechaAprobar = @ahora FROM dbo.DetPlanta a INNER JOIN #L l ON CAST(a.NroSolicitud AS nvarchar(20)) = l.Nro
        AND CAST(a.Posicion AS nvarchar(20)) = l.Pos AND ISNULL(NULLIF(LTRIM(RTRIM(CAST(a.IdOcRel AS nvarchar(50)))), N''), N'') = l.Oc;

    IF @Etapa = 'REQUERIR'
      UPDATE a SET a.FechaReq = @ahora FROM dbo.DetPlanta a INNER JOIN #L l ON CAST(a.NroSolicitud AS nvarchar(20)) = l.Nro
        AND CAST(a.Posicion AS nvarchar(20)) = l.Pos AND ISNULL(NULLIF(LTRIM(RTRIM(CAST(a.IdOcRel AS nvarchar(50)))), N''), N'') = l.Oc;

    IF @Etapa = 'COMPRAR'
    BEGIN
      -- Una fila hija por linea y OC (misma regla del VB: copia la linea con IdOcRel/CorrelativoRel y estado 7).
      INSERT INTO dbo.DetPlanta (IdCliente, IdProyecto, IdSite, CorreSite, TipoTrabajo, NroSolicitud, Posicion, CodPap, CantSap, IdEstado,
                                 IdDespacho, IdRespDespacho, FechaSolicitud, IdRespSolicitud, CantDesp, IdBloqueo, RutaPre, IdRespReq,
                                 FechaReq, PedidoSap, Correlativo, IdOcRel, CorrelativoRel, Usuario, Fecha, Hora, UsuarioMod, IdSub,
                                 FechaAprobar, IdRespAprobar, IdRespCompra, FechaCompra, FechaEntrega, Observacion)
      SELECT a.IdCliente, a.IdProyecto, a.IdSite, a.CorreSite, a.TipoTrabajo, a.NroSolicitud, a.Posicion, a.CodPap, a.CantSap, 7,
             a.IdDespacho, a.IdRespDespacho, a.FechaSolicitud, a.IdRespSolicitud, a.CantDesp, a.IdBloqueo, a.RutaPre, a.IdRespReq,
             a.FechaReq, a.PedidoSap, a.Correlativo, o.IdOc, o.Correlativo, @Usuario, @hoy, @ahora, @Usuario, 1,
             a.FechaAprobar, a.IdRespAprobar, @IdEmpleadoCj, @ahora, a.FechaEntrega, a.Observacion
      FROM dbo.DetPlanta a
      INNER JOIN #L l ON CAST(a.NroSolicitud AS nvarchar(20)) = l.Nro AND CAST(a.Posicion AS nvarchar(20)) = l.Pos
           AND ISNULL(NULLIF(LTRIM(RTRIM(CAST(a.IdOcRel AS nvarchar(50)))), N''), N'') = l.Oc
      CROSS JOIN #O o
      WHERE NOT EXISTS (SELECT 1 FROM dbo.DetPlanta x WHERE x.NroSolicitud = a.NroSolicitud AND x.Posicion = a.Posicion
                          AND CAST(x.IdOcRel AS nvarchar(50)) = o.IdOc);

      UPDATE a SET a.IdRespCompra = @IdEmpleadoCj, a.FechaCompra = @ahora, a.IdSub = 1
      FROM dbo.DetPlanta a INNER JOIN #L l ON CAST(a.NroSolicitud AS nvarchar(20)) = l.Nro
        AND CAST(a.Posicion AS nvarchar(20)) = l.Pos AND ISNULL(NULLIF(LTRIM(RTRIM(CAST(a.IdOcRel AS nvarchar(50)))), N''), N'') = l.Oc;
    END;

    IF @Etapa = 'RECEPCIONAR'
      UPDATE a SET a.IdRespRecojo = @IdEmpleadoCj FROM dbo.DetPlanta a INNER JOIN #L l ON CAST(a.NroSolicitud AS nvarchar(20)) = l.Nro
        AND CAST(a.Posicion AS nvarchar(20)) = l.Pos AND ISNULL(NULLIF(LTRIM(RTRIM(CAST(a.IdOcRel AS nvarchar(50)))), N''), N'') = l.Oc;

    IF @Etapa = 'FABRICAR'
    BEGIN
      UPDATE a SET a.IdRespFab = @IdEmpleadoCj FROM dbo.DetPlanta a INNER JOIN #L l ON CAST(a.NroSolicitud AS nvarchar(20)) = l.Nro
        AND CAST(a.Posicion AS nvarchar(20)) = l.Pos AND ISNULL(NULLIF(LTRIM(RTRIM(CAST(a.IdOcRel AS nvarchar(50)))), N''), N'') = l.Oc;

      -- Lote de galvanizado: una cabecera por grupo cliente/proyecto/site/trabajo.
      DECLARE @g TABLE (IdCliente int, IdProyecto int, IdSite nvarchar(50), CorreSite int, TipoTrabajo nvarchar(100), NroGal nvarchar(20));
      INSERT INTO @g (IdCliente, IdProyecto, IdSite, CorreSite, TipoTrabajo)
      SELECT DISTINCT IdCliente, IdProyecto, IdSite, CorreSite, TipoTrabajo FROM #L;

      DECLARE @gc int, @gp int, @gs nvarchar(50), @gcs int, @gt nvarchar(100);
      DECLARE cg CURSOR LOCAL FAST_FORWARD FOR SELECT IdCliente, IdProyecto, IdSite, CorreSite, TipoTrabajo FROM @g;
      OPEN cg;
      FETCH NEXT FROM cg INTO @gc, @gp, @gs, @gcs, @gt;
      WHILE @@FETCH_STATUS = 0
      BEGIN
        SET @nroGal = NULL;
        UPDATE dbo.Constante SET @nroGal = CAST(ValorFin AS bigint) + 1, ValorFin = @nroGal WHERE Campo = 'CORRELATIVO' AND Correlativo = 9;
        IF @nroGal IS NULL THROW 52330, 'No existe el correlativo de galvanizado (Constante CORRELATIVO/9).', 1;
        SET @nroGalTxt = CAST(@nroGal AS nvarchar(20));
        UPDATE @g SET NroGal = @nroGalTxt WHERE IdCliente = @gc AND IdProyecto = @gp AND IdSite = @gs AND CorreSite = @gcs AND TipoTrabajo = @gt;

        INSERT INTO dbo.CabGalvanizado (IdCliente, IdProyecto, IdSite, CorreSite, TipoTrabajo, NroGalvanizado, Usuario, FechaCreacion,
                                        HoraCreacion, IdEstado, IdSolicitante, NombreCliente, NombreProyecto, IdMovimiento, PedidoSap)
        SELECT @gc, @gp, @gs, @gcs, @gt, @nroGalTxt, @Usuario, @hoy, @ahora, 5, @IdEmpleadoCj,
               (SELECT TOP (1) NombreCliente FROM dbo.Cliente WHERE IdCliente = @gc),
               (SELECT TOP (1) NombreProyecto FROM dbo.Proyecto WHERE IdProyecto = @gp), 1, '.';
        FETCH NEXT FROM cg INTO @gc, @gp, @gs, @gcs, @gt;
      END;
      CLOSE cg; DEALLOCATE cg;

      INSERT INTO dbo.DetGalvanizado (IdCliente, IdProyecto, IdSite, CorreSite, TipoTrabajo, NroGalvanizado, Posicion, CodPap, CantSap,
                                      Usuario, Fecha, Hora, IdEstado, NroSolicitud, PedidoSap, Correlativo)
      SELECT l.IdCliente, l.IdProyecto, l.IdSite, l.CorreSite, l.TipoTrabajo, g.NroGal, l.Pos, l.CodPap, l.CantSap,
             @Usuario, @hoy, @ahora, 5, l.Nro, '.', '.'
      FROM (SELECT DISTINCT Nro, Pos, IdCliente, IdProyecto, IdSite, CorreSite, TipoTrabajo, CodPap, CantSap FROM #L) l
      INNER JOIN @g g ON g.IdCliente = l.IdCliente AND g.IdProyecto = l.IdProyecto AND g.IdSite = l.IdSite AND g.CorreSite = l.CorreSite
                     AND g.TipoTrabajo = l.TipoTrabajo
      WHERE NOT EXISTS (SELECT 1 FROM dbo.DetGalvanizado d WHERE d.NroSolicitud = l.Nro AND CAST(d.Posicion AS nvarchar(20)) = l.Pos);
    END;

    IF @Etapa = 'GALVANIZAR'
      UPDATE a SET a.IdRespGal = @IdEmpleadoCj FROM dbo.DetPlanta a INNER JOIN #L l ON CAST(a.NroSolicitud AS nvarchar(20)) = l.Nro
        AND CAST(a.Posicion AS nvarchar(20)) = l.Pos AND ISNULL(NULLIF(LTRIM(RTRIM(CAST(a.IdOcRel AS nvarchar(50)))), N''), N'') = l.Oc;

    IF @Etapa = 'DESPACHAR'
      UPDATE a SET a.IdRespDespacho = @IdEmpleadoCj FROM dbo.DetPlanta a INNER JOIN #L l ON CAST(a.NroSolicitud AS nvarchar(20)) = l.Nro
        AND CAST(a.Posicion AS nvarchar(20)) = l.Pos AND ISNULL(NULLIF(LTRIM(RTRIM(CAST(a.IdOcRel AS nvarchar(50)))), N''), N'') = l.Oc;

    -- ---- Cambio de estado de las lineas (y de la cabecera cuando el VB lo hacia) ----
    UPDATE a SET a.IdEstado = @hasta, a.UsuarioMod = @Usuario
    FROM dbo.DetPlanta a INNER JOIN #L l ON CAST(a.NroSolicitud AS nvarchar(20)) = l.Nro
      AND CAST(a.Posicion AS nvarchar(20)) = l.Pos AND ISNULL(NULLIF(LTRIM(RTRIM(CAST(a.IdOcRel AS nvarchar(50)))), N''), N'') = l.Oc;
    SET @procesadas = @@ROWCOUNT;

    IF @cab IS NOT NULL
      UPDATE c SET c.IdEstado = @cab FROM dbo.CabPlanta c WHERE c.NroSolicitud IN (SELECT DISTINCT Nro FROM #L);

    -- Auditoria de la transicion (una fila por linea).
    IF OBJECT_ID(N'dbo.sp_AuditoriaCambios_Registrar', N'P') IS NOT NULL
    BEGIN
      DECLARE @nro nvarchar(20), @pos nvarchar(20), @oc nvarchar(50), @idReg nvarchar(100);
      DECLARE c2 CURSOR LOCAL FAST_FORWARD FOR SELECT Nro, Pos, Oc FROM #L;
      OPEN c2;
      FETCH NEXT FROM c2 INTO @nro, @pos, @oc;
      WHILE @@FETCH_STATUS = 0
      BEGIN
        SET @idReg = @nro + N'-' + @pos + CASE WHEN @oc <> N'' THEN N'-' + @oc ELSE N'' END;
        DECLARE @ant nvarchar(20) = CAST(@desde AS nvarchar(20)), @nue nvarchar(20) = CAST(@hasta AS nvarchar(20));
        EXEC dbo.sp_AuditoriaCambios_Registrar @Modulo = N'PLANTA', @Entidad = N'DetPlanta', @IdRegistro = @idReg, @Accion = N'UPDATE',
             @Seccion = @Etapa, @Campo = N'IdEstado', @ValorAnterior = @ant, @ValorNuevo = @nue, @UsuarioAccion = @Usuario, @Observacion = NULL;
        FETCH NEXT FROM c2 INTO @nro, @pos, @oc;
      END;
      CLOSE c2; DEALLOCATE c2;
    END;

    COMMIT;
  END TRY
  BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK;
    THROW;
  END CATCH;

  SELECT @procesadas AS Procesadas;
END;
GO
