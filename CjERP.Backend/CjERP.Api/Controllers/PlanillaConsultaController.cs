using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using CjERP.Application.DTOs;
using CjERP.Application.Interfaces.Services;
using Microsoft.AspNetCore.Authorization;
using System.Security.Claims;
using Microsoft.Extensions.Logging;
using Microsoft.AspNetCore.Mvc;
using System.Diagnostics;
using Microsoft.Data.SqlClient;

namespace CjERP.Api.Controllers
{
    [ApiController]
    [Route("api/planilla/consulta-estados")]
    [Authorize]
    public class PlanillaConsultaController : ControllerBase
    {
        private static readonly string[] RequiredParameters = ["IdCargo", "IdEmpleado"];
        private const string ConsultaGastosSinAlcance = "gastos-consulta";
        private static readonly string[] RequiredParametersPagosV1 = [];
        private static readonly string[] RequiredParametersAprobar = ["IdCargo", "IdEmpleado", "Estados"];
        private static readonly string[] RequiredParametersVacaciones = [];
        private const int RolEstandar = 7;
        // Perfil que ve las vacaciones de todos los empleados aunque tenga rol ESTANDAR.
        private const int PerfilVeTodasLasVacaciones = 2;
        private static readonly string[] RequiredParametersGastosFechaDeposito = ["Estados", "FechaDeposito"];
        private static readonly string[] RequiredParametersGastosRango = ["Estados", "FechaInicio", "FechaFin"];
        private static readonly string[] RequiredParametersImportarResumenOT =
        [
            "OT",
            "IdCliente",
            "IdProyecto",
            "IdSite",
            "Correlativo",
            "TipoTrabajo"
        ];
        private static readonly string[] RequiredParametersImportarResumenOTSinOt =
        [
            "IdCliente",
            "IdProyecto",
            "IdSite",
            "Correlativo",
            "TipoTrabajo"
        ];
        private static readonly string[] RequiredParametersPlanillaOtResumen =
        ["IdCliente", "IdProyecto", "IdSite", "CorreSite", "TipoTrabajo"];
        private static readonly string[] RequiredParametersPlanillaOcResumen =
        ["IdOc", "IdCliente", "IdProyecto", "IdSite", "CorreSite", "TipoTrabajo"];
        private static readonly string[] RequiredParametersPagadosDashboard = [];
        private static readonly string[] RequiredParametersImportarConsultaDsh = [];
        private static readonly string[] RequiredParametersMovimientosGastosIngresos = [];

        private readonly IPlanillaConsultaService _planillaConsultaService;
        private readonly IPlanillaService _planillaService;
        private readonly ILogger<PlanillaConsultaController> _logger;
        private readonly IPagosV3ConsultaCache _pagosV3Cache;

        public PlanillaConsultaController(
            IPlanillaConsultaService planillaConsultaService,
            IPlanillaService planillaService,
            ILogger<PlanillaConsultaController> logger,
            IPagosV3ConsultaCache pagosV3Cache)
        {
            _pagosV3Cache = pagosV3Cache;
            _planillaConsultaService = planillaConsultaService;
            _planillaService = planillaService;
            _logger = logger;
        }

        [HttpPost]
        public async Task<IActionResult> ConsultarEstados(
            [FromBody] PlanillaConsultaEstadosRequestDto request,
            CancellationToken cancellationToken)
        {
            var consulta = request?.Consulta?.Trim();
            var parametros = (request?.Parametros ?? new List<PlanillaConsultaParametroDto>())
                .Where(parametro => parametro is not null)
                .ToList();

            var providedParameters = new Dictionary<string, string?>(
                StringComparer.OrdinalIgnoreCase);

            foreach (var parametro in parametros)
            {
                var normalizedName = parametro.Nombre?.Trim().TrimStart('@');

                if (string.IsNullOrWhiteSpace(normalizedName))
                {
                    continue;
                }

                providedParameters[normalizedName] = parametro.Valor;
            }

            // Pestaña Consulta de /finanzas/tesoreria/gastos: busca sin el alcance por usuario
            // (no se completan IdEmpleado/IdCargo desde el JWT; el SP no filtra por solicitante).
            var consultaSinAlcanceUsuario = string.Equals(consulta, ConsultaGastosSinAlcance, StringComparison.OrdinalIgnoreCase);
            if (!consultaSinAlcanceUsuario)
            {
                EnsureClaimFallback(providedParameters);
                AppendClaimFallbackParameters(parametros, providedParameters);
            }

            if (!TryRestringirVacacionesRolEstandar(consulta, parametros, out var restriccionVacaciones))
            {
                return restriccionVacaciones!;
            }

            var providedNames = new HashSet<string>(
                providedParameters.Keys,
                StringComparer.OrdinalIgnoreCase);

            var requiredParameters = string.Equals(consulta, "gastos", StringComparison.OrdinalIgnoreCase)
                ? (
                    providedNames.Contains("FechaDeposito")
                        ? RequiredParametersGastosFechaDeposito
                        : RequiredParametersGastosRango
                  )
                : string.Equals(consulta, "aprobar", StringComparison.OrdinalIgnoreCase)
                ? RequiredParametersAprobar
                : string.Equals(consulta, "analisis-gastos", StringComparison.OrdinalIgnoreCase)
                    ? Array.Empty<string>()
                : string.Equals(consulta, "planilla-por-ot", StringComparison.OrdinalIgnoreCase)
                    ? Array.Empty<string>()
                : string.Equals(consulta, "vacaciones", StringComparison.OrdinalIgnoreCase)
                    ? RequiredParametersVacaciones
                : string.Equals(consulta, "pagados-dashboard", StringComparison.OrdinalIgnoreCase)
                    ? RequiredParametersPagadosDashboard
                    : string.Equals(consulta, "importar-consulta-dsh", StringComparison.OrdinalIgnoreCase)
                            ? RequiredParametersImportarConsultaDsh
                : string.Equals(consulta, "movimientos-gastos-ingresos", StringComparison.OrdinalIgnoreCase)
                            || string.Equals(consulta, "movimientos-analisis", StringComparison.OrdinalIgnoreCase)
                            ? RequiredParametersMovimientosGastosIngresos
                 : string.Equals(consulta, "importar-resumen-ot", StringComparison.OrdinalIgnoreCase)
                            ? (providedNames.Contains("OT")
                                ? RequiredParametersImportarResumenOT
                                 : RequiredParametersImportarResumenOTSinOt)
                : string.Equals(consulta, "planilla-ot-resumen", StringComparison.OrdinalIgnoreCase)
                    ? RequiredParametersPlanillaOtResumen
                : string.Equals(consulta, "planilla-oc-resumen", StringComparison.OrdinalIgnoreCase)
                    ? RequiredParametersPlanillaOcResumen
                : (string.Equals(consulta, "pagos-v1", StringComparison.OrdinalIgnoreCase)
                    || string.Equals(consulta, "pagos-v1-resumen", StringComparison.OrdinalIgnoreCase)
                    || string.Equals(consulta, "pagos-v2-ligero", StringComparison.OrdinalIgnoreCase)
                    || string.Equals(consulta, "pagos-v2-totales", StringComparison.OrdinalIgnoreCase)
                    || consultaSinAlcanceUsuario)
                    ? RequiredParametersPagosV1
                : RequiredParameters;

            if (string.Equals(consulta, "gastos", StringComparison.OrdinalIgnoreCase))
            {
                _logger.LogInformation(
                    "[PlanillaConsulta] consulta=gastos parametros recibidos={Parametros} required={Required}",
                    string.Join(", ", providedParameters.Select(item => $"{item.Key}={item.Value ?? string.Empty}")),
                    string.Join(", ", requiredParameters));
            }

            var missingParameters = requiredParameters
                .Where(requiredName => !providedNames.Contains(requiredName))
                .ToList();

            if (missingParameters.Count > 0)
            {
                return BadRequest(new
                {
                    success = false,
                    message = $"Faltan parametros requeridos para {GetStoredProcedureLabel(consulta)}: {string.Join(", ", missingParameters)}."
                });
            }

            var emptyValueParameters = requiredParameters
                .Where(requiredName => string.IsNullOrWhiteSpace(
                    providedParameters.TryGetValue(requiredName, out var value) ? value : null))
                .ToList();

            if (emptyValueParameters.Count > 0)
            {
                return BadRequest(new
                {
                    success = false,
                    message = $"Los parametros requeridos no pueden estar vacios: {string.Join(", ", emptyValueParameters)}."
                });
            }

            try
            {
                var stopwatch = Stopwatch.StartNew();
                var result = await _planillaConsultaService.ConsultarEstadosAsync(
                    parametros,
                    consulta,
                    request?.MaxRows,
                    request?.PageNumber,
                    request?.PageSize,
                    cancellationToken);
                stopwatch.Stop();

                _logger.LogInformation(
                    "[PlanillaConsulta] consulta={Consulta} rows={Rows} limitExceeded={LimitExceeded} maxRows={MaxRows} elapsedMs={ElapsedMs}",
                    GetStoredProcedureLabel(consulta),
                    result.TotalRows,
                    result.LimitExceeded,
                    request?.MaxRows,
                    stopwatch.Elapsed.TotalMilliseconds);

                return Ok(new
                {
                    success = true,
                    message = "Consulta ejecutada correctamente.",
                    data = result
                });
            }
            catch (Exception ex)
            {
                _logger.LogError(
                    ex,
                    "[PlanillaConsulta] Error ejecutando consulta-estados. Parametros={Parametros}",
                    string.Join(
                        ", ",
                        parametros.Select(p => $"{p.Nombre}={p.Valor} ({p.Tipo})")));

                throw;
            }
        }

        [HttpGet("gastos-pagados/{id:int}")]
        public async Task<IActionResult> ObtenerGastosPagadosPorId(
            int id,
            CancellationToken cancellationToken)
        {
            if (id <= 0)
            {
                return BadRequest(new
                {
                    success = false,
                    message = "El id debe ser mayor que cero."
                });
            }

            try
            {
                var result = await _planillaConsultaService.ConsultarGastosPagadosPorIdAsync(id, cancellationToken);

                return Ok(new
                {
                    success = true,
                    message = result.TotalRows > 0 ? "Consulta ejecutada correctamente." : "No encontrado",
                    data = result
                });
            }
            catch (Exception ex)
            {
                _logger.LogError(
                    ex,
                    "[PlanillaConsulta] Error ejecutando gastos-pagados/{Id}",
                    id);

                throw;
            }
        }

        [HttpPut("{id:int}/tarea")]
        public async Task<IActionResult> ActualizarTarea(
            int id,
            [FromBody] PlanillaActualizarTareaRequestDto request,
            CancellationToken cancellationToken)
        {
            if (id <= 0)
            {
                return BadRequest(new
                {
                    success = false,
                    message = "El correlativo debe ser mayor que cero."
                });
            }

            if (request is null || request.IdTarea <= 0)
            {
                return BadRequest(new
                {
                    success = false,
                    message = "La tarea seleccionada es obligatoria."
                });
            }

            try
            {
                await _planillaService.ActualizarTareaPlanillaAsync(
                    new PlanillaActualizarTareaRequestDto
                    {
                        Correlativo = id,
                        IdTarea = request.IdTarea
                    },
                    ResolveUsuarioAccion(),
                    cancellationToken);

                return Ok(new
                {
                    success = true,
                    message = "Tarea actualizada correctamente."
                });
            }
            catch (InvalidOperationException ex)
            {
                return BadRequest(new
                {
                    success = false,
                    message = ex.Message
                });
            }
            catch (Exception ex)
            {
                _logger.LogError(
                    ex,
                    "[PlanillaConsulta] Error actualizando tarea del correlativo {Correlativo}",
                    id);

                throw;
            }
        }

        [HttpPut("{correlativo:int}/nro-operacion")]
        public async Task<IActionResult> ActualizarNroOperacion(
            int correlativo,
            [FromBody] PlanillaActualizarNroOperacionRequestDto request,
            CancellationToken cancellationToken)
        {
            if (correlativo <= 0)
            {
                return BadRequest(new
                {
                    success = false,
                    message = "El correlativo debe ser mayor que cero."
                });
            }

            if (request is null)
            {
                return BadRequest(new
                {
                    success = false,
                    message = "La información de la operación es obligatoria."
                });
            }

            try
            {
                await _planillaService.ActualizarNroOperacionPlanillaAsync(
                    new PlanillaActualizarNroOperacionRequestDto
                    {
                        Correlativo = correlativo,
                        NroOperacion = request.NroOperacion
                    },
                    ResolveUsuarioAccion(),
                    cancellationToken);

                return Ok(new
                {
                    success = true,
                    message = "Numero de operacion actualizado correctamente."
                });
            }
            catch (InvalidOperationException ex)
            {
                return BadRequest(new
                {
                    success = false,
                    message = ex.Message
                });
            }
            catch (SqlException ex)
            {
                _logger.LogError(
                    ex,
                    "[PlanillaConsulta] Error SQL actualizando nro operacion del correlativo {Correlativo}",
                    correlativo);

                return StatusCode(500, new
                {
                    success = false,
                    message = ex.Message,
                    detail = ex.ToString()
                });
            }
            catch (Exception ex)
            {
                _logger.LogError(
                    ex,
                    "[PlanillaConsulta] Error actualizando nro operacion del correlativo {Correlativo}",
                    correlativo);

                return StatusCode(500, new
                {
                    success = false,
                    message = ex.Message,
                    detail = ex.ToString()
                });
            }
        }

        [HttpPost("aprobar-masivo")]
        public async Task<IActionResult> AprobarMasivo(
            [FromBody] PlanillaProcesarAprobacionMasivaRequestDto request,
            CancellationToken cancellationToken)
        {
            var registros = (request?.Registros ?? []).Where(item => item is not null).ToList();

            if (registros.Count == 0)
            {
                return BadRequest(new
                {
                    success = false,
                    message = "Debe seleccionar al menos un registro para aprobar."
                });
            }

            var idEmpleadoCj = ResolveIdEmpleadoCj();
            if (idEmpleadoCj <= 0)
            {
                return BadRequest(new
                {
                    success = false,
                    message = "No se pudo resolver el IdEmpleadoCj del usuario autenticado."
                });
            }

            var codEmpleado = ResolveCodEmpleado();
            if (codEmpleado <= 0)
            {
                return BadRequest(new
                {
                    success = false,
                    message = "No se pudo resolver el CodEmpleado del usuario autenticado."
                });
            }

            var usuario = ResolveUsuarioAccion();
            var codEstado = ResolveCodEstadoAprobacion(request?.CodEstado ?? 0);

            try
            {
                var resultado = await _planillaService.ProcesarAprobacionMasivaAsync(
                    registros,
                    codEstado,
                    idEmpleadoCj,
                    codEmpleado,
                    usuario,
                    request?.IdRegularizar ?? 0,
                    request?.Observacion,
                    cancellationToken);

                // pagos_v3: los conteos y sumas guardados dejan de ser validos.
                _pagosV3Cache.Invalidar();
                var resumen = resultado.Resumen ?? new AprobacionResumenDto();
                var mensajes = new List<string>();

                if (resumen.EnviadosSegundaAprobacion > 0)
                {
                    mensajes.Add($"{resumen.EnviadosSegundaAprobacion} registro(s) fueron enviados a segunda aprobación.");
                }

                if (resumen.NoProcesados > 0)
                {
                    mensajes.Add($"{resumen.NoProcesados} registro(s) no pudieron ser procesados.");
                }

                if (mensajes.Count == 0)
                {
                    mensajes.Add("Operación realizada correctamente.");
                }

                return Ok(new
                {
                    success = true,
                    message = string.Join(" ", mensajes),
                    detalle = resultado.Detalle,
                    resumen
                });
            }
            catch (InvalidOperationException ex)
            {
                return BadRequest(new
                {
                    success = false,
                    message = ex.Message
                });
            }
            catch (Exception ex)
            {
                _logger.LogError(
                    ex,
                    "[PlanillaConsulta] Error ejecutando aprobacion masiva. Registros={Registros}",
                    string.Join(", ", registros.Select(item => $"{item.Correlativo}:{item.IdSite}")));

                throw;
            }
        }

        [HttpPost("{correlativo:int}/rechazar")]
        public async Task<IActionResult> Rechazar(
            int correlativo,
            [FromBody] PlanillaActualizarEstadoRequestDto request,
            CancellationToken cancellationToken)
        {
            if (correlativo <= 0)
            {
                return BadRequest(new
                {
                    success = false,
                    message = "El correlativo debe ser mayor que cero."
                });
            }

            if (request is null)
            {
                return BadRequest(new
                {
                    success = false,
                    message = "La información del rechazo es obligatoria."
                });
            }

            if (string.IsNullOrWhiteSpace(request.IdSite))
            {
                return BadRequest(new
                {
                    success = false,
                    message = "El IdSite del registro es obligatorio para rechazar."
                });
            }

            if (string.IsNullOrWhiteSpace(request.Observacion))
            {
                return BadRequest(new
                {
                    success = false,
                    message = "Debe ingresar una observación para rechazar."
                });
            }

            try
            {
                var idAprobador = ResolveIdEmpleadoCj();
                if (idAprobador <= 0)
                {
                    return BadRequest(new
                    {
                        success = false,
                        message = "No se pudo resolver el aprobador del rechazo."
                    });
                }

                await _planillaService.ActualizarEstadoPlanillaAsync(
                    new PlanillaActualizarEstadoRequestDto
                    {
                        Correlativo = correlativo,
                        CodEstado = 3,
                        IdSite = request.IdSite.Trim(),
                        IdAprobador = idAprobador,
                        Observacion = request.Observacion.Trim()
                    },
                    cancellationToken);
                _pagosV3Cache.Invalidar();

                return Ok(new
                {
                    success = true,
                    message = "Registro rechazado correctamente."
                });
            }
            catch (InvalidOperationException ex)
            {
                return BadRequest(new
                {
                    success = false,
                    message = ex.Message
                });
            }
            catch (SqlException ex)
            {
                _logger.LogError(
                    ex,
                    "[PlanillaConsulta] Error SQL rechazando planilla {Correlativo}",
                    correlativo);

                return StatusCode(500, new
                {
                    success = false,
                    message = ex.Message,
                    detail = ex.ToString()
                });
            }
            catch (Exception ex)
            {
                _logger.LogError(
                    ex,
                    "[PlanillaConsulta] Error rechazando planilla {Correlativo}",
                    correlativo);

                return StatusCode(500, new
                {
                    success = false,
                    message = ex.Message,
                    detail = ex.ToString()
                });
            }
        }

        /// <summary>
        /// Cambio manual de Planilla.Estado (columna "Cambiar estado" de pagos_v2). El servicio valida que el código de
        /// empleado del JWT figure en Constante PERMISO_ESTADO y que el estado exista en Constante 'estado'.
        /// </summary>
        [HttpPost("{correlativo:int}/estado-manual")]
        public async Task<IActionResult> CambiarEstadoManual(
            int correlativo,
            [FromBody] PlanillaCambiarEstadoManualRequestDto request,
            CancellationToken cancellationToken)
        {
            if (correlativo <= 0 || request is null || string.IsNullOrWhiteSpace(request.IdSite))
            {
                return BadRequest(new { success = false, message = "El correlativo y el IdSite son obligatorios." });
            }

            if (string.IsNullOrWhiteSpace(request.Observacion))
            {
                return BadRequest(new { success = false, message = "Debe ingresar el motivo del cambio de estado." });
            }

            // Mismo código que muestra la web como "Codigo" del empleado (claim CodEmp).
            var codEmpleado = int.TryParse(
                ResolveNumericClaimValue(User.FindFirstValue("CodEmp"), User.FindFirstValue("codEmp")),
                out var codigo) ? codigo : ResolveCodEmpleado();

            try
            {
                var resultado = await _planillaService.CambiarEstadoManualAsync(
                    correlativo,
                    request,
                    codEmpleado,
                    ResolveUsuarioAccion(),
                    cancellationToken);

                _pagosV3Cache.Invalidar();
                return Ok(new { success = true, message = "Estado actualizado correctamente.", data = resultado });
            }
            catch (InvalidOperationException ex)
            {
                return BadRequest(new { success = false, message = ex.Message });
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "[PlanillaConsulta] Error cambiando manualmente el estado del correlativo {Correlativo}", correlativo);
                throw;
            }
        }

        private static string GetStoredProcedureLabel(string? consulta)
        {
            return (consulta ?? string.Empty).Trim().ToLowerInvariant() switch
            {
                "aprobar" => "sp_Planilla_Consulta_Aprobar",
                "planilla-por-ot" => "sp_Planilla_ConsultarPorOT",
                "vacaciones" => "sp_EmpleadoOtros_ListarVacaciones",
                "pagados-dashboard" => "sp_Planilla_ConsultarPagados_Dsh",
                "importar-consulta-dsh" => "sp_Importar_ConsultaDsh",
                "importar-resumen-ot" => "sp_Importar_ResumenOT",
                "movimientos-gastos-ingresos" => "sp_Movimientos_Consulta_GastosIngresos",
                "movimientos-analisis" => "sp_Movimientos_Analisis",
                "clientes-activos" => "clientes-activos",
                "proyectos-activos" => "proyectos-activos",
                _ => "sp_Planilla_Consulta_Estados"
            };
        }

        private void EnsureClaimFallback(Dictionary<string, string?> providedParameters)
        {
            if (!providedParameters.ContainsKey("IdEmpleado"))
            {
                var resolvedIdEmpleado = ResolveNumericClaimValue(
                    User.FindFirstValue("IdEmpleado"),
                    User.FindFirstValue("CodEmp"),
                    User.FindFirstValue("codEmp"),
                    User.FindFirstValue(ClaimTypes.NameIdentifier),
                    User.FindFirstValue("IdUsuario"));

                if (!string.IsNullOrWhiteSpace(resolvedIdEmpleado))
                {
                    providedParameters["IdEmpleado"] = resolvedIdEmpleado;
                }
            }

            if (!providedParameters.ContainsKey("IdCargo"))
            {
                var resolvedIdCargo = ResolveNumericClaimValue(
                    User.FindFirstValue("IdCargo"),
                    User.FindFirstValue("idCargo"),
                    User.FindFirstValue("IdRol"),
                    User.FindFirstValue("idrol"));

                if (!string.IsNullOrWhiteSpace(resolvedIdCargo))
                {
                    providedParameters["IdCargo"] = resolvedIdCargo;
                }
            }
        }

        /// <summary>
        /// Rol ESTANDAR (7), salvo perfil 2: solo puede consultar sus propias vacaciones. El filtro por empleado se toma del JWT
        /// y reemplaza cualquier IdEmpleadoCj enviado por el cliente. Si no se puede resolver, no se consulta nada.
        /// </summary>
        private bool TryRestringirVacacionesRolEstandar(
            string? consulta,
            List<PlanillaConsultaParametroDto> parametros,
            out IActionResult? rechazo)
        {
            rechazo = null;

            if (!string.Equals(consulta, "vacaciones", StringComparison.OrdinalIgnoreCase) ||
                !int.TryParse(User.FindFirstValue("IdRol"), out var idRol) ||
                idRol != RolEstandar ||
                (int.TryParse(User.FindFirstValue("IdPerfil"), out var idPerfil) && idPerfil == PerfilVeTodasLasVacaciones))
            {
                return true;
            }

            var idEmpleadoCj = ResolveNumericClaimValue(
                User.FindFirstValue("IdEmpleadoCj"),
                User.FindFirstValue("CodEmp"),
                User.FindFirstValue("codEmp"));

            if (string.IsNullOrWhiteSpace(idEmpleadoCj))
            {
                rechazo = StatusCode(StatusCodes.Status403Forbidden, new
                {
                    success = false,
                    message = "No se pudo identificar el empleado del usuario para consultar vacaciones."
                });
                return false;
            }

            parametros.RemoveAll(parametro =>
                string.Equals(parametro.Nombre?.Trim().TrimStart('@'), "IdEmpleadoCj", StringComparison.OrdinalIgnoreCase));
            parametros.Add(new PlanillaConsultaParametroDto
            {
                Nombre = "IdEmpleadoCj",
                Valor = idEmpleadoCj,
                Tipo = "int"
            });

            return true;
        }

        private static void AppendClaimFallbackParameters(
            List<PlanillaConsultaParametroDto> parametros,
            IReadOnlyDictionary<string, string?> providedParameters)
        {
            foreach (var parameterName in new[] { "IdEmpleado", "IdCargo" })
            {
                if (parametros.Any(parametro =>
                        string.Equals(
                            parametro.Nombre?.Trim().TrimStart('@'),
                            parameterName,
                            StringComparison.OrdinalIgnoreCase)))
                {
                    continue;
                }

                if (!providedParameters.TryGetValue(parameterName, out var value) ||
                    string.IsNullOrWhiteSpace(value))
                {
                    continue;
                }

                parametros.Add(new PlanillaConsultaParametroDto
                {
                    Nombre = parameterName,
                    Valor = value,
                    Tipo = "int"
                });
            }
        }

        private static string? ResolveNumericClaimValue(params string?[] values)
        {
            foreach (var value in values)
            {
                if (int.TryParse(value, out var parsed) && parsed > 0)
                {
                    return parsed.ToString();
                }
            }

            return null;
        }

        private string ResolveUsuarioAccion()
        {
            return User.FindFirstValue("Usuario")
                ?? User.FindFirstValue("IdUsuario")
                ?? User.FindFirstValue(ClaimTypes.Name)
                ?? User.Identity?.Name
                ?? "SISTEMA";
        }

        private int ResolveIdEmpleadoCj()
        {
            var resolved = ResolveNumericClaimValue(
                User.FindFirstValue("IdEmpleado"),
                User.FindFirstValue("IdEmpleadoCj"),
                User.FindFirstValue("CodEmp"),
                User.FindFirstValue("codEmp"),
                User.FindFirstValue("CodEmpleadoMostrar"),
                User.FindFirstValue(ClaimTypes.NameIdentifier),
                User.FindFirstValue("IdUsuario"));

            return int.TryParse(resolved, out var idEmpleadoCj) ? idEmpleadoCj : 0;
        }

        private int ResolveCodEmpleado()
        {
            var resolved = ResolveNumericClaimValue(
                User.FindFirstValue("CodEmpleado"),
                User.FindFirstValue("codEmpleado"),
                User.FindFirstValue("CodEmp"),
                User.FindFirstValue("codEmp"),
                User.FindFirstValue("IdUsuario"),
                User.FindFirstValue(ClaimTypes.NameIdentifier),
                User.FindFirstValue("IdEmpleado"));

            return int.TryParse(resolved, out var codEmpleado) ? codEmpleado : 0;
        }

        private static int ResolveCodEstadoAprobacion(int codEstadoSolicitado)
        {
            return codEstadoSolicitado > 0 ? codEstadoSolicitado : 10;
        }
    }
}

