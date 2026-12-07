/* ------------------------------------------------------------------------------------------------
   Planta - rechazar solicitudes (pestana Reporte, boton Rechazar). Reemplaza ToolRechazar_Click del VB.
   PV: NO ejecutado ni probado contra la BD. Idempotente (CREATE OR ALTER).

   Reglas del VB: una solicitud ya rechazada (99) no se vuelve a rechazar y solo se rechaza si NINGUNA linea paso de IdEstado 1
   (con "flujo avanzado" no se puede). Cabecera y lineas pasan a 99.
   Mejoras: el motivo es obligatorio y queda en AuditoriaCambios; se acepta mas de una solicitud; se revierte el ajuste de
   MaterialStock hecho al solicitar (solicitado + cant, aprobado - cant)  PV: validar con Logistica;
   una sola transaccion.   @Solicitudes = ["8000000385","8000000386"]   Devuelve una fila: Procesadas (solicitudes).
------------------------------------------------------------------------------------------------ */
SET NOCOUNT ON;
GO
CREATE OR ALTER PROCEDURE dbo.sp_Planta_Rechazar
  @Solicitudes  nvarchar(max),
  @Observacion  nvarchar(500),
  @Usuario      nvarchar(50),
  @IdEmpleadoCj int = NULL
AS
BEGIN
  SET NOCOUNT ON;
  SET XACT_ABORT ON;

  SET @Observacion = NULLIF(LTRIM(RTRIM(@Observacion)), N'');
  IF @Observacion IS NULL THROW 52400, 'Debe ingresar el motivo del rechazo.', 1;

  DECLARE @s TABLE (Nro nvarchar(20) PRIMARY KEY);
  INSERT INTO @s (Nro)
  SELECT DISTINCT LTRIM(RTRIM(value)) FROM OPENJSON(@Solicitudes) WHERE LTRIM(RTRIM(ISNULL(value, N''))) <> N'';
  IF NOT EXISTS (SELECT 1 FROM @s) THROW 52401, 'No hay solicitudes seleccionadas.', 1;

  IF EXISTS (SELECT 1 FROM @s x WHERE NOT EXISTS (SELECT 1 FROM dbo.DetPlanta a WHERE CAST(a.NroSolicitud AS nvarchar(20)) = x.Nro))
    THROW 52402, 'Alguna solicitud no existe.', 1;
  IF EXISTS (SELECT 1 FROM @s x WHERE NOT EXISTS (SELECT 1 FROM dbo.DetPlanta a WHERE CAST(a.NroSolicitud AS nvarchar(20)) = x.Nro AND a.IdEstado <> 99))
    THROW 52403, 'Alguna solicitud ya se encuentra rechazada.', 1;
  IF EXISTS (SELECT 1 FROM dbo.DetPlanta a INNER JOIN @s x ON CAST(a.NroSolicitud AS nvarchar(20)) = x.Nro WHERE a.IdEstado > 1 AND a.IdEstado <> 99)
    THROW 52404, 'No se puede rechazar una solicitud con flujo avanzado (alguna linea ya fue asignada).', 1;

  BEGIN TRY
    BEGIN TRANSACTION;

    UPDATE s SET s.Solicitado = s.Solicitado + t.Cant, s.Aprobado = s.Aprobado - t.Cant
    FROM dbo.MaterialStock s
    INNER JOIN (SELECT CAST(a.CodPap AS nvarchar(50)) AS CodPap, SUM(a.CantSap) AS Cant
                FROM dbo.DetPlanta a INNER JOIN @s x ON CAST(a.NroSolicitud AS nvarchar(20)) = x.Nro
                WHERE a.IdEstado = 1 GROUP BY CAST(a.CodPap AS nvarchar(50))) t ON CAST(s.CodPap AS nvarchar(50)) = t.CodPap;

    UPDATE a SET a.IdEstado = 99, a.UsuarioMod = @Usuario
    FROM dbo.DetPlanta a INNER JOIN @s x ON CAST(a.NroSolicitud AS nvarchar(20)) = x.Nro WHERE a.IdEstado = 1;

    UPDATE c SET c.IdEstado = 99 FROM dbo.CabPlanta c INNER JOIN @s x ON c.NroSolicitud = x.Nro;

    IF OBJECT_ID(N'dbo.sp_AuditoriaCambios_Registrar', N'P') IS NOT NULL
    BEGIN
      DECLARE @nro nvarchar(20);
      DECLARE c CURSOR LOCAL FAST_FORWARD FOR SELECT Nro FROM @s;
      OPEN c;
      FETCH NEXT FROM c INTO @nro;
      WHILE @@FETCH_STATUS = 0
      BEGIN
        EXEC dbo.sp_AuditoriaCambios_Registrar @Modulo = N'PLANTA', @Entidad = N'CabPlanta', @IdRegistro = @nro, @Accion = N'UPDATE',
             @Seccion = N'REPORTE', @Campo = N'IdEstado', @ValorAnterior = N'1', @ValorNuevo = N'99', @UsuarioAccion = @Usuario,
             @Observacion = @Observacion;
        FETCH NEXT FROM c INTO @nro;
      END;
      CLOSE c; DEALLOCATE c;
    END;

    COMMIT;
  END TRY
  BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK;
    THROW;
  END CATCH;

  SELECT (SELECT COUNT(*) FROM @s) AS Procesadas;
END;
GO
