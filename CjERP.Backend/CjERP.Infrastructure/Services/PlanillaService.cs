using System.Collections.Concurrent;
using System.Data;
using System.Globalization;
using System.Text.Json;
using CjERP.Application.DTOs;
using CjERP.Application.Interfaces.Services;
using CjERP.Infrastructure.Persistence.Sql;
using Dapper;
using Microsoft.Data.SqlClient;
using Microsoft.Extensions.Logging;

namespace CjERP.Infrastructure.Services
{
    public class PlanillaService : IPlanillaService
    {
        private const string VigenteStoredProcedureName = "dbo.sp_SuministroProvisional_ObtenerVigente";
        private const string InsertStoredProcedureName = "dbo.sp_Planilla_Insertar";
        private const string UpdateStoredProcedureName = "dbo.sp_Planilla_Actualizar";
        private const string UpdateStatusStoredProcedureName = "dbo.sp_Planilla_ActualizarEstado";
        private const string ProcessApprovalStoredProcedureName = "dbo.sp_Planilla_ProcesarAprobacionMasiva";

        private static decimal ObtenerTasaIgv(int idComprobante) => idComprobante switch
        {
            2 or 6 => 0.18m,
            // IdComprobante 5 no calcula IGV (regla de negocio): IGV = 0 y Total = Subtotal.
            _ => 0m,
        };

        private readonly ISqlCommandFactory _sqlCommandFactory;
        private readonly IAuditoriaCambiosService _auditoriaCambiosService;
        private readonly ILogger<PlanillaService> _logger;

        public PlanillaService(
            ISqlCommandFactory sqlCommandFactory,
            IAuditoriaCambiosService auditoriaCambiosService,
            ILogger<PlanillaService> logger)
        {
            _sqlCommandFactory = sqlCommandFactory;
            _auditoriaCambiosService = auditoriaCambiosService;
            _logger = logger;
        }

        public async Task<IReadOnlyList<SuministroProvisionalVigenteDto>> ObtenerSuministrosProvisionalesVigentesAsync(
            SuministroProvisionalVigenteRequestDto request,
            CancellationToken cancellationToken = default)
        {
            await using var connection = _sqlCommandFactory.CreateConnection();
            var parameters = await BuildSuministroVigenteParametersAsync(connection, request, cancellationToken);

            var rows = await connection.QueryAsync(
                _sqlCommandFactory.Create(
                    VigenteStoredProcedureName,
                    parameters,
                    CommandType.StoredProcedure,
                    cancellationToken));

            return rows.Select(MapSuministroVigenteRow).ToList();
        }

        public async Task<PlanillaInsertResultDto> InsertarPlanillaAsync(PlanillaInsertRequestDto request, CancellationToken cancellationToken = default)
        {
            await using var connection = _sqlCommandFactory.CreateConnection();

            var parameters = BuildPlanillaParameters(request);

            var logObject = new
            {
                IdProyecto = request.IdProyecto,
                IdSite = request.IdSite,
                CorreSite = request.CorreSite,
                IdTipoTrabajo = 0,
                IdTarea = request.IdTarea,
                Detalle = request.Detalle,
                IdResponsable = ParseRequiredInt(request.Responsable, nameof(request.Responsable)),
                IdCliente = request.IdCliente,
                IdBien = ParseRequiredInt(request.Bien, nameof(request.Bien)),
                IdComprobante = ParseRequiredInt(request.Comprobante, nameof(request.Comprobante)),
                RUC = request.Ruc,
                Serie = request.Serie,
                IdTipoPago = ParseRequiredInt(request.TipoPago, nameof(request.TipoPago)),
                TipoMoneda = ParseRequiredInt(request.Moneda, nameof(request.Moneda)),
                Total = request.Total ?? request.Monto,
                Subtotal = request.Subtotal ?? request.Monto,
                Igv = request.Igv ?? 0m,
                IdRendicion = request.IdRendicion,
                Comentario = request.Comentario,
                IdSolicitante = ParseRequiredInt(request.Solicitante, nameof(request.Solicitante)),
                IdGestor = ParseRequiredInt(request.Gestor, nameof(request.Gestor)),
                IdValidador = ParseRequiredInt(request.Validador, nameof(request.Validador)),
                FechaPropuesta = DateTime.Now,
                IdBancoCta = request.IdBancoCta,
                Cuenta = request.CuentaNumero,
                CuentaInter = request.CuentaInter,
                NombreCta = request.NombreCta,
                TipoTrabajo = request.TipoTrabajo,
                SiteNombre = request.SiteNombre,
                Usuario = request.Usuario,
                Ot = request.Ot,
                TipoCambio = request.TipoCambio ?? 0m,
                FecEmision = request.FechaEmision,//request.FechaEmision,
                RutaFacturaOriginal = request.FacturaPath,
                RutaFacturaUrl = request.FacturaUrl,
                RutaFacturaEnviada = request.FacturaPath,
                IdUsuarioFactura = request.IdUsuarioFactura,
                FechaVencimiento = request.FechaVencimiento
            };

            _logger.LogInformation(
                "[PlanillaService] Parámetros enviados a sp_Planilla_Insertar:{NewLine}{Payload}",
                Environment.NewLine,
                JsonSerializer.Serialize(logObject, new JsonSerializerOptions { WriteIndented = true }));

            var result = await connection.QuerySingleOrDefaultAsync<PlanillaInsertResultDto>(
                _sqlCommandFactory.Create(
                    InsertStoredProcedureName,
                    parameters,
                    CommandType.StoredProcedure,
                    cancellationToken,
                    commandTimeout: 120));

            if (result is null || result.CorrelativoGenerado <= 0)
            {
                throw new InvalidOperationException("sp_Planilla_Insertar no devolvió el correlativo generado.");
            }

            return result;
        }

        public async Task ActualizarPlanillaAsync(PlanillaUpdateRequestDto request, CancellationToken cancellationToken = default)
        {
            await using var connection = _sqlCommandFactory.CreateConnection();

            await ResolverCodigosAprobadoresAsync(connection, request, cancellationToken);
            var parameters = BuildPlanillaParameters(request);
            parameters.Add("@Correlativo", request.Correlativo, DbType.Int32);

            var logObject = new
            {
                Correlativo = request.Correlativo,
                IdProyecto = request.IdProyecto,
                IdSite = request.IdSite,
                CorreSite = request.CorreSite,
                IdTipoTrabajo = 0,
                IdTarea = request.IdTarea,
                Detalle = request.Detalle,
                IdResponsable = ParseRequiredInt(request.Responsable, nameof(request.Responsable)),
                IdCliente = request.IdCliente,
                IdBien = ParseRequiredInt(request.Bien, nameof(request.Bien)),
                IdComprobante = ParseRequiredInt(request.Comprobante, nameof(request.Comprobante)),
                RUC = request.Ruc,
                Serie = request.Serie,
                IdTipoPago = ParseRequiredInt(request.TipoPago, nameof(request.TipoPago)),
                TipoMoneda = ParseRequiredInt(request.Moneda, nameof(request.Moneda)),
                Total = request.Total ?? request.Monto,
                Subtotal = request.Subtotal ?? request.Monto,
                Igv = request.Igv ?? 0m,
                IdRendicion = request.IdRendicion,
                Comentario = request.Comentario,
                IdSolicitante = ParseRequiredInt(request.Solicitante, nameof(request.Solicitante)),
                IdGestor = ParseRequiredInt(request.Gestor, nameof(request.Gestor)),
                IdValidador = ParseRequiredInt(request.Validador, nameof(request.Validador)),
                FechaPropuesta = DateTime.Now,
                IdBancoCta = request.IdBancoCta,
                Cuenta = request.CuentaNumero,
                CuentaInter = request.CuentaInter,
                NombreCta = request.NombreCta,
                TipoTrabajo = request.TipoTrabajo,
                SiteNombre = request.SiteNombre,
                Usuario = request.Usuario,
                Ot = request.Ot,
                TipoCambio = request.TipoCambio ?? 0m,
                FecEmision = request.FechaEmision,
                RutaFacturaOriginal = request.FacturaPath,
                RutaFacturaUrl = request.FacturaUrl,
                RutaFacturaEnviada = request.FacturaPath,
                IdUsuarioFactura = request.IdUsuarioFactura,
                FechaVencimiento = request.FechaVencimiento
            };

            _logger.LogInformation(
                "[PlanillaService] ParÃ¡metros enviados a sp_Planilla_Actualizar:{NewLine}{Payload}",
                Environment.NewLine,
                JsonSerializer.Serialize(logObject, new JsonSerializerOptions { WriteIndented = true }));

            await connection.ExecuteAsync(
                _sqlCommandFactory.Create(
                    UpdateStoredProcedureName,
                    parameters,
                    CommandType.StoredProcedure,
                cancellationToken,
                commandTimeout: 120));
        }

        public async Task ActualizarNroOperacionPlanillaAsync(
            PlanillaActualizarNroOperacionRequestDto request,
            string usuarioAccion,
            CancellationToken cancellationToken = default)
        {
            if (request.Correlativo <= 0)
            {
                throw new InvalidOperationException("El correlativo es obligatorio para actualizar el numero de operacion.");
            }

            await using var connection = _sqlCommandFactory.CreateConnection();
            var planillaActual = await ObtenerPlanillaActualParaNroOperacionAsync(connection, request.Correlativo, cancellationToken);
            var nroOperacionActual = planillaActual?.NroOperacion;
            var nroOperacionNueva = NullIfWhiteSpace(request.NroOperacion);

            if (string.Equals(nroOperacionActual?.Trim() ?? string.Empty, nroOperacionNueva ?? string.Empty, StringComparison.Ordinal))
            {
                return;
            }

            if (planillaActual is null)
            {
                throw new InvalidOperationException($"No se encontro la planilla {request.Correlativo}.");
            }

            var availableParameters = NormalizeParameterNames(
                await GetStoredProcedureParametersAsync(connection, UpdateStoredProcedureName, cancellationToken));

            var parameters = new DynamicParameters();
            AddParameterIfExists(availableParameters, parameters, request.Correlativo, DbType.Int32, "@Correlativo", "@correlativo");
            AddParameterIfExists(availableParameters, parameters, nroOperacionNueva, DbType.String, "@NroOperacion", "@nroOperacion", "@nrooperacion");
            AddParameterIfExists(
                availableParameters,
                parameters,
                planillaActual.IdProvisional,
                DbType.Int64,
                "@IdProvisional",
                "@idProvisional",
                "@idprovisional",
                "@IdSuministroProvisional",
                "@idSuministroProvisional");

            _logger.LogInformation(
                "[PlanillaService] Parametros enviados a sp_Planilla_Actualizar para NroOperacion:{NewLine}{Payload}",
                Environment.NewLine,
                JsonSerializer.Serialize(
                    new
                    {
                        request.Correlativo,
                        NroOperacionAnterior = nroOperacionActual,
                        NroOperacionNueva = nroOperacionNueva,
                        planillaActual.IdProvisional,
                        Usuario = ResolveUsuarioAccion(usuarioAccion)
                    },
                    new JsonSerializerOptions { WriteIndented = true }));

            await connection.ExecuteAsync(
                _sqlCommandFactory.Create(
                    UpdateStoredProcedureName,
                    parameters,
                    CommandType.StoredProcedure,
                    cancellationToken,
                    commandTimeout: 120));

            var nroOperacionActualizada = (await ObtenerNroOperacionActualAsync(connection, request.Correlativo, cancellationToken))?.NroOperacion;

            await _auditoriaCambiosService.RegistrarAsync(
                new AuditoriaCambioDto
                {
                    Modulo = "Planilla",
                    Entidad = "Planilla",
                    IdRegistro = request.Correlativo.ToString(CultureInfo.InvariantCulture),
                    Accion = "UPDATE",
                    Seccion = "Gastos",
                    Campo = "NroOperacion",
                    ValorAnterior = nroOperacionActual,
                    ValorNuevo = nroOperacionActualizada,
                    UsuarioAccion = ResolveUsuarioAccion(usuarioAccion),
                    Observacion = "Actualizacion de NroOperacion desde conciliacion_v1."
                },
                cancellationToken);
        }

        /// <summary>
        /// Actualiza Serie, FecEmision, FechaPagoCre e imgFactura de varios recibos con sp_Planilla_Actualizar
        /// (los parametros no enviados conservan el valor actual). Cada registro se procesa por separado y
        /// los cambios quedan en AuditoriaCambios con el id de lote.
        /// </summary>
        public async Task<PlanillaActualizarMasivoResponseDto> ActualizarMasivoAsync(
            PlanillaActualizarMasivoRequestDto request,
            string usuarioAccion,
            CancellationToken cancellationToken = default)
        {
            var correlativos = (request.Correlativos ?? new List<int>()).Where(x => x > 0).Distinct().ToList();
            if (correlativos.Count == 0)
            {
                throw new InvalidOperationException("Debe seleccionar al menos un registro.");
            }

            var serie = NullIfWhiteSpace(request.Serie);
            var fecEmision = ParseNullableDate(request.FecEmision);
            var fechaPagoCre = ParseNullableDate(request.FechaPagoCre);
            var facturaPath = NullIfWhiteSpace(request.FacturaPath);

            if (serie is null && fecEmision is null && fechaPagoCre is null && facturaPath is null)
            {
                throw new InvalidOperationException("Debe ingresar al menos un dato a modificar.");
            }

            var usuario = ResolveUsuarioAccion(usuarioAccion);
            var idLote = Guid.NewGuid().ToString("N");
            var respuesta = new PlanillaActualizarMasivoResponseDto
            {
                IdLote = idLote,
                Solicitados = correlativos.Count
            };

            const string selectSql = """
                SELECT
                    Correlativo,
                    CONVERT(VARCHAR(10), Estado) AS Estado,
                    Serie,
                    CONVERT(VARCHAR(30), FecEmision, 23) AS FecEmision,
                    CONVERT(VARCHAR(30), FechaPagoCre, 23) AS FechaPagoCre,
                    ImgFactura
                FROM dbo.Planilla
                WHERE Correlativo IN @Correlativos;
                """;

            // Una sola consulta para todos los registros (antes eran 2 viajes a SQL por registro).
            async Task<Dictionary<int, PlanillaMasivoAuditRow>> LeerFilasAsync(IReadOnlyCollection<int> ids, CancellationToken ct)
            {
                await using var lectura = _sqlCommandFactory.CreateConnection();
                var filas = await lectura.QueryAsync<PlanillaMasivoAuditRow>(
                    _sqlCommandFactory.Create(selectSql, new { Correlativos = ids }, cancellationToken: ct));
                return filas.GroupBy(f => f.Correlativo).ToDictionary(g => g.Key, g => g.First());
            }

            var anteriores = await LeerFilasAsync(correlativos, cancellationToken);
            var validos = new List<int>();
            foreach (var correlativo in correlativos)
            {
                if (!anteriores.TryGetValue(correlativo, out var fila))
                {
                    respuesta.Errores.Add(new PlanillaActualizarMasivoErrorDto { Correlativo = correlativo, Mensaje = "No se encontro el registro." });
                }
                else if (fila.Estado == "3")
                {
                    respuesta.Errores.Add(new PlanillaActualizarMasivoErrorDto { Correlativo = correlativo, Mensaje = "El registro esta rechazado (estado 3) y no se puede modificar." });
                }
                else
                {
                    validos.Add(correlativo);
                }
            }

            var actualizados = new ConcurrentBag<int>();
            var errores = new ConcurrentBag<PlanillaActualizarMasivoErrorDto>();

            try
            {
                // sp_Planilla_Actualizar tarda ~1.3 s por registro (cada uno es una fila distinta): se ejecutan varios a la vez.
                await Parallel.ForEachAsync(
                    validos,
                    new ParallelOptions { MaxDegreeOfParallelism = 4, CancellationToken = cancellationToken },
                    async (correlativo, ct) =>
                    {
                        try
                        {
                            var parameters = new DynamicParameters();
                            parameters.Add("@Correlativo", correlativo, DbType.Int32);
                            if (serie is not null) parameters.Add("@Serie", serie, DbType.String);
                            if (fecEmision is not null) parameters.Add("@FecEmision", fecEmision.Value.Date, DbType.Date);
                            if (fechaPagoCre is not null) parameters.Add("@FechaVencimiento", fechaPagoCre.Value.Date, DbType.Date);
                            if (facturaPath is not null) parameters.Add("@RutaFactura", facturaPath, DbType.String);

                            var cronometro = System.Diagnostics.Stopwatch.StartNew();
                            await using var connection = _sqlCommandFactory.CreateConnection();
                            await connection.ExecuteAsync(
                                _sqlCommandFactory.Create(
                                    UpdateStoredProcedureName,
                                    parameters,
                                    CommandType.StoredProcedure,
                                    ct,
                                    commandTimeout: 120));

                            _logger.LogInformation(
                                "[PlanillaService] Actualizacion masiva correlativo {Correlativo}: sp_Planilla_Actualizar {MsSp} ms",
                                correlativo, cronometro.ElapsedMilliseconds);
                            actualizados.Add(correlativo);
                        }
                        catch (Exception ex) when (ex is SqlException or InvalidOperationException)
                        {
                            _logger.LogWarning(ex, "[PlanillaService] Actualizacion masiva: fallo el correlativo {Correlativo} (lote {IdLote})", correlativo, idLote);
                            errores.Add(new PlanillaActualizarMasivoErrorDto { Correlativo = correlativo, Mensaje = ex.Message });
                        }
                    });
            }
            finally
            {
                // Se audita aunque la ejecucion se interrumpa, para no perder lo ya actualizado.
                var ok = actualizados.OrderBy(x => x).ToList();
                if (ok.Count > 0)
                {
                    var actuales = await LeerFilasAsync(ok, CancellationToken.None);
                    var observacion = $"Actualizacion masiva (lote {idLote}, {correlativos.Count} registros)"
                        + (string.IsNullOrWhiteSpace(request.Motivo) ? "." : $": {request.Motivo.Trim()}");
                    var cambios = new List<AuditoriaCambioDto>();

                    foreach (var correlativo in ok)
                    {
                        var anterior = anteriores[correlativo];
                        actuales.TryGetValue(correlativo, out var actual);

                        void AddCambio(string campo, string? antes, string? despues)
                        {
                            if (string.Equals(antes?.Trim() ?? string.Empty, despues?.Trim() ?? string.Empty, StringComparison.Ordinal))
                            {
                                return;
                            }

                            cambios.Add(new AuditoriaCambioDto
                            {
                                Modulo = "Planilla",
                                Entidad = "Planilla",
                                IdRegistro = correlativo.ToString(CultureInfo.InvariantCulture),
                                Accion = "UPDATE",
                                Seccion = "Gastos",
                                Campo = campo,
                                ValorAnterior = antes,
                                ValorNuevo = despues,
                                UsuarioAccion = usuario,
                                Observacion = observacion
                            });
                        }

                        if (serie is not null) AddCambio("Serie", anterior.Serie, actual?.Serie);
                        if (fecEmision is not null) AddCambio("FecEmision", anterior.FecEmision, actual?.FecEmision);
                        if (fechaPagoCre is not null) AddCambio("FechaPagoCre", anterior.FechaPagoCre, actual?.FechaPagoCre);
                        if (facturaPath is not null) AddCambio("ImgFactura", anterior.ImgFactura, actual?.ImgFactura);
                    }

                    if (cambios.Count > 0)
                    {
                        await _auditoriaCambiosService.RegistrarLoteAsync(cambios, CancellationToken.None);
                    }
                }

                respuesta.Actualizados = ok.Count;
                respuesta.Errores.AddRange(errores.OrderBy(e => e.Correlativo));
            }

            _logger.LogInformation(
                "[PlanillaService] Actualizacion masiva lote {IdLote} usuario {Usuario}: {Actualizados}/{Solicitados} actualizados, {Errores} con error",
                idLote, usuario, respuesta.Actualizados, respuesta.Solicitados, respuesta.Errores.Count);

            return respuesta;
        }

        public async Task ActualizarTareaPlanillaAsync(
            PlanillaActualizarTareaRequestDto request,
            string usuarioAccion,
            CancellationToken cancellationToken = default)
        {
            if (request.Correlativo <= 0)
            {
                throw new InvalidOperationException("El correlativo es obligatorio para actualizar la tarea.");
            }

            if (request.IdTarea <= 0)
            {
                throw new InvalidOperationException("La tarea seleccionada es obligatoria.");
            }

            await using var connection = _sqlCommandFactory.CreateConnection();
            var tareaActual = await ObtenerTareaActualAsync(connection, request.Correlativo, cancellationToken);
            if (tareaActual is null)
            {
                throw new InvalidOperationException($"No se encontro la planilla {request.Correlativo}.");
            }

            if (tareaActual.IdTarea.GetValueOrDefault() == request.IdTarea)
            {
                return;
            }

            var parameters = new DynamicParameters();
            parameters.Add("@Correlativo", request.Correlativo, DbType.Int32);
            parameters.Add("@IdTarea", request.IdTarea, DbType.Int32);

            _logger.LogInformation(
                "[PlanillaService] Par\u00e1metros enviados a sp_Planilla_Actualizar:{NewLine}{Payload}",
                Environment.NewLine,
                JsonSerializer.Serialize(
                    new
                    {
                        request.Correlativo,
                        request.IdTarea
                    },
                    new JsonSerializerOptions { WriteIndented = true }));

            await connection.ExecuteAsync(
                _sqlCommandFactory.Create(
                    UpdateStoredProcedureName,
                    parameters,
                    CommandType.StoredProcedure,
                    cancellationToken,
                    commandTimeout: 120));

            var tareaNueva = await ObtenerTareaActualAsync(connection, request.Correlativo, cancellationToken);

            await _auditoriaCambiosService.RegistrarAsync(
                new AuditoriaCambioDto
                {
                    Modulo = "Planilla",
                    Entidad = "Planilla",
                    IdRegistro = request.Correlativo.ToString(CultureInfo.InvariantCulture),
                    Accion = "UPDATE",
                    Seccion = "Filtro Operativo",
                    Campo = "Tarea",
                    ValorAnterior = FormatTareaAuditValue(tareaActual.IdTarea, tareaActual.Tarea),
                    ValorNuevo = FormatTareaAuditValue(tareaNueva?.IdTarea, tareaNueva?.Tarea),
                    UsuarioAccion = ResolveUsuarioAccion(usuarioAccion),
                    Observacion = "Actualizacion de la tarea de planilla."
                },
                cancellationToken);
        }

        public async Task ActualizarEstadoPlanillaAsync(PlanillaActualizarEstadoRequestDto request, CancellationToken cancellationToken = default)
        {
            await using var connection = _sqlCommandFactory.CreateConnection();

            var idAprobador = request.IdAprobador.GetValueOrDefault();
            if (idAprobador <= 0)
            {
                throw new InvalidOperationException("El IdAprobador es obligatorio para actualizar el estado de la planilla.");
            }

            var parameters = new DynamicParameters();
            parameters.Add("@CodEstado", request.CodEstado, DbType.Int32);
            parameters.Add("@Correlativo", request.Correlativo, DbType.Int32);
            parameters.Add("@IdSite", NullIfWhiteSpace(request.IdSite), DbType.String);
            parameters.Add("@IdAprobador", idAprobador, DbType.Int32);
            parameters.Add("@Observacion", NullIfWhiteSpace(request.Observacion), DbType.String);

            _logger.LogInformation(
                "[PlanillaService] ParÃ¡metros enviados a sp_Planilla_ActualizarEstado:{NewLine}{Payload}",
                Environment.NewLine,
                JsonSerializer.Serialize(
                    new
                    {
                        request.CodEstado,
                        request.Correlativo,
                        request.IdSite,
                        IdAprobador = idAprobador,
                        request.Observacion,
                    },
                    new JsonSerializerOptions { WriteIndented = true }));

            await connection.ExecuteAsync(
                _sqlCommandFactory.Create(
                    UpdateStatusStoredProcedureName,
                    parameters,
                    CommandType.StoredProcedure,
                    cancellationToken,
                    commandTimeout: 120));
        }

        private const int EstadoAnalisis = 13;
        private const int EstadoRevision = 1;

        public async Task<PlanillaCambiarEstadoManualResultDto> CambiarEstadoManualAsync(
            int correlativo,
            PlanillaCambiarEstadoManualRequestDto request,
            int codEmpleado,
            string usuario,
            CancellationToken cancellationToken = default)
        {
            var idSite = request.IdSite?.Trim() ?? string.Empty;
            var motivo = request.Observacion?.Trim() ?? string.Empty;

            if (correlativo <= 0 || string.IsNullOrWhiteSpace(idSite))
            {
                throw new InvalidOperationException("El correlativo y el IdSite del registro son obligatorios.");
            }

            if (motivo.Length == 0)
            {
                throw new InvalidOperationException("Debe ingresar el motivo del cambio de estado.");
            }

            if (codEmpleado <= 0)
            {
                throw new InvalidOperationException("No se pudo identificar el código de empleado del usuario.");
            }

            await using var connection = _sqlCommandFactory.CreateConnection();

            // Permiso: Constante PERMISO_ESTADO, ValorIni = código de empleado. El estado 13 (ANALISIS), al que se
            // llega con el botón "Análisis" de las bandejas de pagos_v2, no lo exige (el SP solo lo admite desde 0, 6 o 10).
            // El estado 1 (botón "Aprobar" de la pestaña Regularizar) tampoco, pero el SP lo limita a registros con
            // IdRegularizar = 1 (@SoloRegularizar) y no modifica IdRegularizar.
            var soloRegularizar = false;
            var marcarRegularizar = request.MarcarRegularizar && request.NuevoEstado == EstadoRevision;
            if (request.NuevoEstado != EstadoAnalisis && !marcarRegularizar)
            {
                var permitidos = await ListarConstanteCampoAsync(connection, "PERMISO_ESTADO", cancellationToken);
                var autorizado = permitidos.Any(fila =>
                    string.Equals(ValorConstante(fila, "ValorIni"), codEmpleado.ToString(CultureInfo.InvariantCulture), StringComparison.OrdinalIgnoreCase));
                if (!autorizado)
                {
                    if (request.NuevoEstado != EstadoRevision)
                    {
                        throw new InvalidOperationException("No tiene permiso para cambiar el estado de los recibos.");
                    }
                    soloRegularizar = true;
                }
            }

            // El estado destino debe existir en Constante 'estado' (Correlativo = código del estado).
            var estados = await ListarConstanteCampoAsync(connection, "estado", cancellationToken);
            var estadoValido = estados.Any(fila =>
                int.TryParse(ValorConstante(fila, "Correlativo"), NumberStyles.Integer, CultureInfo.InvariantCulture, out var codigo)
                && codigo == request.NuevoEstado);
            if (!estadoValido)
            {
                throw new InvalidOperationException("El estado seleccionado no es válido.");
            }

            var parameters = new DynamicParameters();
            parameters.Add("@Correlativo", correlativo, DbType.Int32);
            parameters.Add("@IdSite", idSite, DbType.String);
            parameters.Add("@NuevoEstado", request.NuevoEstado, DbType.Int32);
            parameters.Add("@Observacion", motivo, DbType.String);
            parameters.Add("@Usuario", ResolveUsuarioAccion(usuario), DbType.String);
            // Solo se envía cuando aplica: así Análisis y el cambio manual siguen funcionando con el SP anterior.
            if (soloRegularizar) parameters.Add("@SoloRegularizar", true, DbType.Boolean);
            if (marcarRegularizar) parameters.Add("@MarcarRegularizar", true, DbType.Boolean);

            PlanillaCambiarEstadoManualResultDto? resultado;
            try
            {
                resultado = await connection.QuerySingleOrDefaultAsync<PlanillaCambiarEstadoManualResultDto>(
                    _sqlCommandFactory.Create(
                        "dbo.sp_Planilla_CambiarEstadoManual",
                        parameters,
                        CommandType.StoredProcedure,
                        cancellationToken,
                        commandTimeout: 60));
            }
            catch (SqlException ex) when (ex.Number is >= 50000 and < 51000)
            {
                // Errores de negocio del SP (THROW 500xx): se devuelven tal cual al usuario.
                throw new InvalidOperationException(ex.Message, ex);
            }

            if (resultado is null)
            {
                throw new InvalidOperationException("No se pudo cambiar el estado del registro.");
            }

            try
            {
                await _auditoriaCambiosService.RegistrarAsync(
                    new AuditoriaCambioDto
                    {
                        Modulo = "Planilla",
                        Entidad = "Planilla",
                        IdRegistro = correlativo.ToString(CultureInfo.InvariantCulture),
                        Accion = "UPDATE",
                        Seccion = "Cambio manual de estado",
                        Campo = "Estado",
                        ValorAnterior = resultado.EstadoAnterior.ToString(CultureInfo.InvariantCulture),
                        ValorNuevo = resultado.EstadoNuevo.ToString(CultureInfo.InvariantCulture),
                        UsuarioAccion = ResolveUsuarioAccion(usuario),
                        Observacion = $"Cambio manual de estado. Motivo: {motivo}"
                    },
                    cancellationToken);
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                // El cambio ya está confirmado y registrado en MovEstadosPagos; la auditoría no lo revierte.
                _logger.LogWarning(ex, "No se pudo registrar la auditoría del cambio manual de estado del correlativo {Correlativo}", correlativo);
            }

            return resultado;
        }

        private async Task<List<IDictionary<string, object>>> ListarConstanteCampoAsync(
            SqlConnection connection,
            string campo,
            CancellationToken cancellationToken)
        {
            var rows = await connection.QueryAsync(
                _sqlCommandFactory.Create(
                    "sp_Constante_ListarPorCampo",
                    new { Campo = campo },
                    CommandType.StoredProcedure,
                    cancellationToken));

            return rows.Select(row => (IDictionary<string, object>)row).ToList();
        }

        private static string ValorConstante(IDictionary<string, object> fila, string columna)
        {
            foreach (var entrada in fila)
            {
                if (string.Equals(entrada.Key, columna, StringComparison.OrdinalIgnoreCase))
                {
                    return Convert.ToString(entrada.Value, CultureInfo.InvariantCulture)?.Trim() ?? string.Empty;
                }
            }

            return string.Empty;
        }

        public async Task<PlanillaProcesarAprobacionMasivaResponseDto> ProcesarAprobacionMasivaAsync(
            IReadOnlyList<PlanillaProcesarAprobacionItemDto> registros,
            int codEstado,
            int idEmpleadoCj,
            int codEmpleado,
            string usuario,
            int idRegularizar,
            string? observacion,
            CancellationToken cancellationToken = default)
        {
            if (registros is null || registros.Count == 0)
            {
                throw new InvalidOperationException("Debe seleccionar al menos un registro para aprobar.");
            }

            if (idEmpleadoCj <= 0)
            {
                throw new InvalidOperationException("No se pudo resolver el IdEmpleadoCj del usuario autenticado.");
            }

            var registrosNormalizados = registros
                .Select(registro => new PlanillaProcesarAprobacionItemDto
                {
                    Correlativo = registro.Correlativo,
                    IdSite = registro.IdSite?.Trim() ?? string.Empty,
                    TipoMoneda = registro.TipoMoneda
                })
                .Where(registro => registro.Correlativo > 0 && !string.IsNullOrWhiteSpace(registro.IdSite))
                .DistinctBy(registro => (registro.Correlativo, registro.IdSite, registro.TipoMoneda))
                .ToList();

            if (registrosNormalizados.Count == 0)
            {
                throw new InvalidOperationException("Debe seleccionar al menos un registro válido para aprobar.");
            }

            if (registrosNormalizados.Count != registros.Count)
            {
                _logger.LogWarning(
                    "[PlanillaService] Se detectaron registros duplicados o inválidos en la aprobacion masiva. Originales={Originales} Normalizados={Normalizados}",
                    registros.Count,
                    registrosNormalizados.Count);
            }

            var usuarioLimpio = string.IsNullOrWhiteSpace(usuario) ? "SISTEMA" : usuario.Trim();
            // El estado lo determina la acción solicitada por pagos_v1 y el
            // procedimiento almacenado; no aplicar excepciones por empleado.
            var codEstadoAplicado = codEstado > 0 ? codEstado : 10;
            var tvp = BuildAprobacionTvp(registrosNormalizados);

            await using var connection = _sqlCommandFactory.CreateConnection();
            await connection.OpenAsync(cancellationToken);

            try
            {
                var parameters = new DynamicParameters();
                parameters.Add("@Registros", tvp.AsTableValuedParameter("dbo.TVP_Planilla_Aprobacion"));
                parameters.Add("@CodEstado", codEstadoAplicado, DbType.Int32);
                parameters.Add("@IdEmpleadoCj", idEmpleadoCj, DbType.Int32);
                parameters.Add("@CodEmpleado", codEmpleado, DbType.Int32);
                parameters.Add("@Usuario", usuarioLimpio, DbType.String);
                parameters.Add("@NombreDispositivo", "WEB", DbType.String);
                parameters.Add("@Observacion", string.IsNullOrWhiteSpace(observacion) ? null : observacion.Trim(), DbType.String);
                parameters.Add("@IdRegularizar", idRegularizar > 0 ? 1 : 0, DbType.Int32);

                _logger.LogInformation(
                    "[PlanillaService] Ejecutando aprobacion masiva con {Registros} registro(s), estado {CodEstado}, idEmpleadoCj {IdEmpleadoCj}, codEmpleado {CodEmpleado}, usuario {Usuario}",
                    registrosNormalizados.Count,
                    codEstadoAplicado,
                    idEmpleadoCj,
                    codEmpleado,
                    usuarioLimpio);

                var command = new CommandDefinition(
                    ProcessApprovalStoredProcedureName,
                    parameters,
                    commandType: CommandType.StoredProcedure,
                    commandTimeout: 120,
                    cancellationToken: cancellationToken);

                PlanillaProcesarAprobacionMasivaResponseDto resultado;
                using (var multi = await connection.QueryMultipleAsync(command))
                {
                    var detalle = (await multi.ReadAsync<AprobacionResultadoDto>()).ToList();
                    var resumen = await multi.ReadSingleOrDefaultAsync<AprobacionResumenDto>();

                    resultado = new PlanillaProcesarAprobacionMasivaResponseDto
                    {
                        Detalle = detalle,
                        Resumen = resumen
                    };
                }

                await RegistrarAuditoriaCambioEstadoAsync(
                    resultado.Detalle,
                    codEstadoAplicado,
                    usuarioLimpio,
                    idRegularizar > 0,
                    observacion);

                return resultado;
            }
            catch (Exception ex)
            {
                _logger.LogError(
                    ex,
                    "[PlanillaService] Error ejecutando aprobacion masiva para {Registros} registro(s).",
                    registrosNormalizados.Count);
                throw;
            }
        }

        /// <summary>
        /// Deja en AuditoriaCambios cada cambio de estado hecho por aprobar / re-aprobar / observar / rechazar
        /// (una fila por recibo procesado, con estado anterior y nuevo) para validarlos desde el monitor.
        /// El historial propio del SP en MovEstadosPagos no se toca; la auditoría nunca revierte la operación.
        /// </summary>
        private async Task RegistrarAuditoriaCambioEstadoAsync(
            IEnumerable<AprobacionResultadoDto> detalle,
            int codEstadoSolicitado,
            string usuario,
            bool regularizar,
            string? observacion)
        {
            try
            {
                var accion = codEstadoSolicitado switch
                {
                    1 => "Aprobación (Hormiga)",
                    2 => "Observación",
                    3 => "Rechazo",
                    6 => "Re-aprobación",
                    10 => "Primera aprobación",
                    _ => $"Acción {codEstadoSolicitado}"
                };
                var motivo = string.IsNullOrWhiteSpace(observacion) ? string.Empty : $" Observación: {observacion.Trim()}";

                var cambios = detalle
                    .Where(item => item.Exito)
                    .Select(item => new AuditoriaCambioDto
                    {
                        Modulo = "Planilla",
                        Entidad = "Planilla",
                        IdRegistro = item.Correlativo.ToString(CultureInfo.InvariantCulture),
                        Accion = "UPDATE",
                        Seccion = "Cambio de estado",
                        Campo = "Estado",
                        ValorAnterior = item.EstadoAnterior?.ToString(CultureInfo.InvariantCulture),
                        ValorNuevo = item.EstadoAplicado.ToString(CultureInfo.InvariantCulture),
                        UsuarioAccion = usuario,
                        Observacion =
                            $"{accion} desde la web (IdSite {item.IdSite})"
                            + (regularizar ? ", con regularización" : string.Empty)
                            + (item.RequiereSegundaAprobacion ? ", enviado a segunda aprobación" : string.Empty)
                            + $".{motivo}"
                    })
                    .ToList();

                if (cambios.Count > 0)
                {
                    await _auditoriaCambiosService.RegistrarLoteAsync(cambios, CancellationToken.None);
                }
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "No se pudo registrar la auditoría del cambio de estado (aprobación masiva).");
            }
        }

        private static DataTable BuildAprobacionTvp(IEnumerable<PlanillaProcesarAprobacionItemDto> registros)
        {
            var table = new DataTable();
            table.Columns.Add("Correlativo", typeof(int));
            table.Columns.Add("IdSite", typeof(string));
            table.Columns.Add("TipoMoneda", typeof(int));

            foreach (var item in registros)
            {
                table.Rows.Add(
                    item.Correlativo,
                    item.IdSite?.Trim() ?? string.Empty,
                    item.TipoMoneda);
            }

            return table;
        }

        private static DynamicParameters BuildPlanillaParameters(PlanillaInsertRequestDto request)
        {
            var idResponsable = ParseRequiredInt(request.Responsable, nameof(request.Responsable));
            var idBien = ParseRequiredInt(request.Bien, nameof(request.Bien));
            var idComprobante = ParseRequiredInt(request.Comprobante, nameof(request.Comprobante));
            var idTipoPago = ParseRequiredInt(request.TipoPago, nameof(request.TipoPago));
            var tipoMoneda = ParseRequiredInt(request.Moneda, nameof(request.Moneda));
            var idSolicitante = ParseRequiredInt(request.Solicitante, nameof(request.Solicitante));
            var idGestor = ParseRequiredInt(request.Gestor, nameof(request.Gestor));
            var idValidador = ParseRequiredInt(request.Validador, nameof(request.Validador));
            var subtotal = request.Subtotal ?? request.Monto;
            var igv = Math.Round(subtotal * ObtenerTasaIgv(idComprobante), 2);
            var total = subtotal + igv;

            var parameters = new DynamicParameters();
            parameters.Add("@IdProyecto", request.IdProyecto, DbType.Int32);
            parameters.Add("@IdSite", NullIfWhiteSpace(request.IdSite), DbType.String);
            parameters.Add("@CorreSite", request.CorreSite, DbType.Int32);
            parameters.Add("@IdTipoTrabajo", 0, DbType.Int32);
            parameters.Add("@IdTarea", request.IdTarea, DbType.Int32);
            parameters.Add("@Detalle", NullIfWhiteSpace(request.Detalle), DbType.String);
            parameters.Add("@IdResponsable", idResponsable, DbType.Int32);
            parameters.Add("@IdCliente", request.IdCliente, DbType.Int32);
            parameters.Add("@IdBien", idBien, DbType.Int32);
            parameters.Add("@IdComprobante", idComprobante, DbType.Int32);
            parameters.Add("@RUC", NullIfWhiteSpace(request.Ruc), DbType.String);
            parameters.Add("@Serie", NullIfWhiteSpace(request.Serie), DbType.String);
            parameters.Add("@IdTipoPago", idTipoPago, DbType.Int32);
            parameters.Add("@TipoMoneda", tipoMoneda, DbType.Int32);
            parameters.Add("@Total", total, DbType.Decimal);
            parameters.Add("@Subtotal", subtotal, DbType.Decimal);
            parameters.Add("@Igv", igv, DbType.Decimal);
            parameters.Add("@IdRendicion", request.IdRendicion, DbType.Int32);
            parameters.Add("@Comentario", NullIfWhiteSpace(request.Comentario), DbType.String);
            parameters.Add("@IdSolicitante", idSolicitante, DbType.Int32);
            parameters.Add("@IdGestor", idGestor, DbType.Int32);
            parameters.Add("@IdValidador", idValidador, DbType.Int32);
            parameters.Add("@FechaPropuesta", DateTime.Now, DbType.DateTime);
            parameters.Add("@IdBancoCta", request.IdBancoCta, DbType.Int32);
            parameters.Add("@Cuenta", NullIfWhiteSpace(request.CuentaNumero), DbType.String);
            parameters.Add("@CuentaInter", NullIfWhiteSpace(request.CuentaInter), DbType.String);
            parameters.Add("@NombreCta", NullIfWhiteSpace(request.NombreCta), DbType.String);
            parameters.Add("@TipoTrabajo", NullIfWhiteSpace(request.TipoTrabajo), DbType.String);
            parameters.Add("@SiteNombre", NullIfWhiteSpace(request.SiteNombre), DbType.String);
            parameters.Add("@Usuario", NullIfWhiteSpace(request.Usuario), DbType.String);
            parameters.Add("@Ot", NullIfWhiteSpace(request.Ot), DbType.String);
            parameters.Add("@TipoCambio", request.TipoCambio ?? 0m, DbType.Decimal);
            parameters.Add("@FecEmision", ParseNullableDate(request.FechaEmision), DbType.DateTime);
            parameters.Add("@RutaFactura", NullIfWhiteSpace(request.FacturaPath), DbType.String);
            parameters.Add("@IdUsuarioFactura", request.IdUsuarioFactura, DbType.Int32);
            parameters.Add("@FechaVencimiento", ParseNullableDate(request.FechaVencimiento), DbType.DateTime);
            // sp_Planilla_Insertar trata NULL como una selección obligatoria. Para
            // registrar un gasto sin suministro provisional se utiliza 0, que
            // representa una asociación no seleccionada en la tabla Planilla.
            parameters.Add("@IdProvisional", request.IdSuministroProvisional is > 0
                ? request.IdSuministroProvisional
                : 0, DbType.Int32);

            return parameters;
        }

        private async Task<DynamicParameters> BuildSuministroVigenteParametersAsync(
            SqlConnection connection,
            SuministroProvisionalVigenteRequestDto request,
            CancellationToken cancellationToken)
        {
            var parameters = new DynamicParameters();
            var availableParameters = NormalizeParameterNames(
                await GetStoredProcedureParametersAsync(connection, VigenteStoredProcedureName, cancellationToken));

            AddParameterIfExists(availableParameters, parameters, request.IdResponsable, DbType.Int32, "@IdResponsable", "@idResponsable", "@idresponsable");
            AddParameterIfExists(availableParameters, parameters, request.IdTarea, DbType.Int32, "@IdTarea", "@idTarea", "@idtarea", "@id_tarea");
            AddParameterIfExists(availableParameters, parameters, request.IdCliente, DbType.Int32, "@IdCliente", "@idCliente", "@idcliente");
            AddParameterIfExists(availableParameters, parameters, request.IdProyecto, DbType.Int32, "@IdProyecto", "@idProyecto", "@idproyecto");
            AddParameterIfExists(availableParameters, parameters, NullIfWhiteSpace(request.IdSite), DbType.String, "@IdSite", "@idSite", "@idsite");
            AddParameterIfExists(availableParameters, parameters, request.CorreSite, DbType.Int32, "@CorreSite", "@correSite", "@corresite", "@Correlativo", "@correlativo");
            AddParameterIfExists(availableParameters, parameters, 1, DbType.Int32, "@IdEstado", "@idEstado", "@idestado");
            AddParameterIfExists(availableParameters, parameters, NullIfWhiteSpace(request.TipoTrabajo), DbType.String, "@TipoTrabajo", "@tipoTrabajo", "@tipo_trabajo");

            return parameters;
        }

        private static IReadOnlySet<string> NormalizeParameterNames(IEnumerable<string> parameters)
        {
            return parameters
                .Where(static name => !string.IsNullOrWhiteSpace(name))
                .Select(static name => name.Trim())
                .ToHashSet(StringComparer.OrdinalIgnoreCase);
        }

        private static void AddParameterIfExists(
            IReadOnlySet<string> availableParameters,
            DynamicParameters parameters,
            object? value,
            DbType dbType,
            params string[] candidateNames)
        {
            var parameterName = candidateNames.FirstOrDefault(availableParameters.Contains);
            if (string.IsNullOrWhiteSpace(parameterName))
            {
                return;
            }

            parameters.Add(parameterName, value, dbType);
        }

        private async Task<IReadOnlyList<string>> GetStoredProcedureParametersAsync(
            SqlConnection connection,
            string procedureName,
            CancellationToken cancellationToken)
        {
            const string sql = """
                SELECT p.name
                FROM sys.parameters p
                INNER JOIN sys.objects o ON p.object_id = o.object_id
                INNER JOIN sys.schemas s ON o.schema_id = s.schema_id
                WHERE s.name = @SchemaName
                  AND o.name = @ProcedureName
                """;

            var normalized = procedureName.Split('.', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
            var schemaName = normalized.Length > 1 ? normalized[0] : "dbo";
            var objectName = normalized.Length > 1 ? normalized[1] : normalized[0];

            var rows = await connection.QueryAsync<string>(
                _sqlCommandFactory.Create(
                    sql,
                    new { SchemaName = schemaName, ProcedureName = objectName },
                    cancellationToken: cancellationToken));

            return rows.ToList();
        }

        private static SuministroProvisionalVigenteDto MapSuministroVigenteRow(dynamic row)
        {
            var values = (IDictionary<string, object?>)row;

            return new SuministroProvisionalVigenteDto
            {
                IdProvisional = GetNullableLong(values, "IdProvisional", "idProvisional", "idprovisional", "IdSuministroProvisional", "idSuministroProvisional"),
                IdResponsable = GetNullableInt(values, "IdResponsable", "idResponsable", "idresponsable"),
                Responsable = GetNullableString(values, "Responsable", "responsable", "NombreEmpleado", "nombreempleado") ?? string.Empty,
                IdTarea = GetNullableInt(values, "IdTarea", "idTarea", "idtarea", "Id_Tarea", "id_tarea"),
                Tarea = GetNullableString(values, "Tarea", "tarea", "valorini") ?? string.Empty,
                TipoTrabajo = GetNullableString(values, "TipoTrabajo", "tipoTrabajo", "tipo_trabajo") ?? string.Empty,
                Ot = GetNullableString(values, "Ot", "ot", "OT") ?? string.Empty,
                Comentario = GetNullableString(values, "Comentario", "comentario") ?? string.Empty,
                Monto = GetNullableDecimal(values, "Monto", "monto"),
                FechaInicio = GetNullableDateTime(values, "FechaInicio", "fechaInicio", "fechainicio"),
                NombreCliente = GetNullableString(values, "NombreCliente", "nombreCliente", "nombrecliente") ?? string.Empty,
                NombreProyecto = GetNullableString(values, "NombreProyecto", "nombreProyecto", "nombreproyecto") ?? string.Empty,
                NombreSite = GetNullableString(values, "NombreSite", "nombreSite", "nombresite") ?? string.Empty
            };
        }

        private static string? GetNullableString(IDictionary<string, object?> values, params string[] keys)
        {
            foreach (var key in keys)
            {
                if (values.TryGetValue(key, out var value) && value is not null && value != DBNull.Value)
                {
                    var text = value.ToString()?.Trim();
                    if (!string.IsNullOrWhiteSpace(text))
                    {
                        return text;
                    }
                }
            }

            return null;
        }

        private static int? GetNullableInt(IDictionary<string, object?> values, params string[] keys)
        {
            foreach (var key in keys)
            {
                if (values.TryGetValue(key, out var value) && value is not null && value != DBNull.Value)
                {
                    if (value is int intValue)
                    {
                        return intValue;
                    }

                    if (int.TryParse(value.ToString(), out var parsed))
                    {
                        return parsed;
                    }
                }
            }

            return null;
        }

        private static long? GetNullableLong(IDictionary<string, object?> values, params string[] keys)
        {
            foreach (var key in keys)
            {
                if (values.TryGetValue(key, out var value) && value is not null && value != DBNull.Value)
                {
                    if (value is long longValue)
                    {
                        return longValue;
                    }

                    if (long.TryParse(value.ToString(), out var parsed))
                    {
                        return parsed;
                    }
                }
            }

            return null;
        }

        private static decimal? GetNullableDecimal(IDictionary<string, object?> values, params string[] keys)
        {
            foreach (var key in keys)
            {
                if (values.TryGetValue(key, out var value) && value is not null && value != DBNull.Value)
                {
                    if (value is decimal decimalValue)
                    {
                        return decimalValue;
                    }

                    if (decimal.TryParse(value.ToString(), out var parsed))
                    {
                        return parsed;
                    }
                }
            }

            return null;
        }

        private static DateTime? GetNullableDateTime(IDictionary<string, object?> values, params string[] keys)
        {
            foreach (var key in keys)
            {
                if (values.TryGetValue(key, out var value) && value is not null && value != DBNull.Value)
                {
                    if (value is DateTime dateTime)
                    {
                        return dateTime;
                    }

                    if (DateTime.TryParse(value.ToString(), out var parsed))
                    {
                        return parsed;
                    }
                }
            }

            return null;
        }

        private static string? NullIfWhiteSpace(string? value)
        {
            return string.IsNullOrWhiteSpace(value) ? null : value.Trim();
        }

        private static DateTime? ParseNullableDate(string? value)
        {
            if (string.IsNullOrWhiteSpace(value))
            {
                return null;
            }

            return DateTime.TryParse(value, CultureInfo.InvariantCulture, DateTimeStyles.None, out var parsed)
                ? parsed
                : null;
        }

        private async Task<PlanillaTareaAuditRow?> ObtenerTareaActualAsync(
            SqlConnection connection,
            int correlativo,
            CancellationToken cancellationToken)
        {
            const string sql = """
                SELECT TOP (1)
                    a.IdTarea,
                    c.ValorIni AS Tarea
                FROM dbo.Planilla a
                LEFT JOIN dbo.Constante c
                    ON c.Sociedad = 'PE01'
                   AND c.Programa = 'PLANTILLA'
                   AND c.Campo = 'TAREA'
                   AND a.IdTarea = c.Correlativo
                WHERE a.Correlativo = @Correlativo;
                """;

            return await connection.QuerySingleOrDefaultAsync<PlanillaTareaAuditRow>(
                _sqlCommandFactory.Create(
                    sql,
                    new { Correlativo = correlativo },
                    cancellationToken: cancellationToken));
        }

        private async Task<PlanillaNroOperacionAuditRow?> ObtenerNroOperacionActualAsync(
            SqlConnection connection,
            int correlativo,
            CancellationToken cancellationToken)
        {
            const string sql = """
                SELECT TOP (1)
                    NroOperacion
                FROM dbo.Planilla
                WHERE Correlativo = @Correlativo;
                """;

            return await connection.QuerySingleOrDefaultAsync<PlanillaNroOperacionAuditRow>(
                _sqlCommandFactory.Create(
                    sql,
                    new { Correlativo = correlativo },
                    cancellationToken: cancellationToken));
        }

        private async Task<PlanillaNroOperacionActualRow?> ObtenerPlanillaActualParaNroOperacionAsync(
            SqlConnection connection,
            int correlativo,
            CancellationToken cancellationToken)
        {
            const string sql = """
                SELECT TOP (1)
                    NroOperacion,
                    IdProvisional
                FROM dbo.Planilla
                WHERE Correlativo = @Correlativo;
                """;

            return await connection.QuerySingleOrDefaultAsync<PlanillaNroOperacionActualRow>(
                _sqlCommandFactory.Create(
                    sql,
                    new { Correlativo = correlativo },
                    cancellationToken: cancellationToken));
        }

        private static string? FormatTareaAuditValue(int? idTarea, string? tarea)
        {
            if (!idTarea.HasValue || idTarea.Value <= 0)
            {
                return null;
            }

            var tareaTexto = string.IsNullOrWhiteSpace(tarea) ? string.Empty : $" - {tarea.Trim()}";
            return $"{idTarea.Value.ToString(CultureInfo.InvariantCulture)}{tareaTexto}";
        }

        private static string ResolveUsuarioAccion(string? usuarioAccion)
        {
            return string.IsNullOrWhiteSpace(usuarioAccion)
                ? "SISTEMA"
                : usuarioAccion.Trim();
        }

        private static int ParseRequiredInt(string? value, string fieldName)
        {
            if (int.TryParse(value, out var parsed))
            {
                return parsed;
            }

            throw new InvalidOperationException(
                $"El campo {fieldName} debe enviarse como cÃ³digo numÃ©rico. Valor recibido: '{value ?? "null"}'.");
        }

        private async Task ResolverCodigosAprobadoresAsync(
            SqlConnection connection,
            PlanillaUpdateRequestDto request,
            CancellationToken cancellationToken)
        {
            if (EsCodigoNumerico(request.Solicitante) &&
                EsCodigoNumerico(request.Gestor) &&
                EsCodigoNumerico(request.Validador))
            {
                return;
            }

            var actual = await connection.QuerySingleOrDefaultAsync<PlanillaAprobadoresRow>(
                _sqlCommandFactory.Create(
                    """
                    SELECT IdSolicitante, IdGestor, IdValidador
                    FROM dbo.Planilla
                    WHERE Correlativo = @Correlativo;
                    """,
                    new { request.Correlativo },
                    CommandType.Text,
                    cancellationToken));

            if (actual is null)
            {
                return;
            }

            if (!EsCodigoNumerico(request.Solicitante) && actual.IdSolicitante.HasValue)
            {
                request.Solicitante = actual.IdSolicitante.Value.ToString(CultureInfo.InvariantCulture);
            }

            if (!EsCodigoNumerico(request.Gestor) && actual.IdGestor.HasValue)
            {
                request.Gestor = actual.IdGestor.Value.ToString(CultureInfo.InvariantCulture);
            }

            if (!EsCodigoNumerico(request.Validador) && actual.IdValidador.HasValue)
            {
                request.Validador = actual.IdValidador.Value.ToString(CultureInfo.InvariantCulture);
            }
        }

        private static bool EsCodigoNumerico(string? value) => int.TryParse(value, out _);

        private sealed class PlanillaAprobadoresRow
        {
            public int? IdSolicitante { get; set; }
            public int? IdGestor { get; set; }
            public int? IdValidador { get; set; }
        }
        private sealed class PlanillaTareaAuditRow
        {
            public int? IdTarea { get; set; }
            public string? Tarea { get; set; }
        }

        private sealed class PlanillaMasivoAuditRow
        {
            public int Correlativo { get; set; }
            public string? Estado { get; set; }
            public string? Serie { get; set; }
            public string? FecEmision { get; set; }
            public string? FechaPagoCre { get; set; }
            public string? ImgFactura { get; set; }
        }

        private sealed class PlanillaNroOperacionAuditRow
        {
            public string? NroOperacion { get; set; }
        }

        private sealed class PlanillaNroOperacionActualRow
        {
            public string? NroOperacion { get; set; }
            public long? IdProvisional { get; set; }
        }
    }
}
