using System.Security.Claims;
using CjERP.Application.DTOs;
using CjERP.Application.Interfaces.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace CjERP.Api.Controllers;

/// <summary>Formulario de logistica de equipos (Logistica_v1). Consultas base, stock e ingreso (pedido, recepcion, series y validacion).</summary>
[ApiController]
[Route("api/logistica/equipos")]
[Authorize]
public class LogisticaEquiposController : ControllerBase
{
    private readonly ILogisticaEquiposService _service;
    private readonly ILogisticaSolicitudCorreoService _correo;
    private readonly ILogger<LogisticaEquiposController> _logger;
    private readonly IServiceScopeFactory _scopeFactory;

    public LogisticaEquiposController(
        ILogisticaEquiposService service,
        ILogisticaSolicitudCorreoService correo,
        ILogger<LogisticaEquiposController> logger,
        IServiceScopeFactory scopeFactory)
    {
        _service = service;
        _correo = correo;
        _logger = logger;
        _scopeFactory = scopeFactory;
    }

    /// <summary>
    /// Envia el PDF de las solicitudes en segundo plano (scope propio): la accion de negocio ya esta grabada y no debe esperar a Graph/SMTP.
    /// El resultado de cada envio queda en el log.
    /// </summary>
    private void EnviarCorreosEnSegundoPlano(IEnumerable<string> solicitudes)
    {
        var lista = solicitudes.Distinct().ToList();
        _ = Task.Run(async () =>
        {
            try
            {
                using var scope = _scopeFactory.CreateScope();
                var correo = scope.ServiceProvider.GetRequiredService<ILogisticaSolicitudCorreoService>();
                foreach (var nro in lista)
                {
                    var (enviado, mensaje) = await correo.EnviarSolicitudAsync(nro, "PROGRAMACION DESPACHO EQUIPOS", CancellationToken.None);
                    if (enviado) _logger.LogInformation("[LogisticaSolicitud] Correo de la solicitud {Nro} enviado.", nro);
                    else _logger.LogWarning("[LogisticaSolicitud] Correo de la solicitud {Nro} NO enviado: {Mensaje}", nro, mensaje);
                }
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "[LogisticaSolicitud] Fallo el envio de correos en segundo plano.");
            }
        });
    }

    [HttpGet("materiales")]
    public async Task<IActionResult> Materiales(
        [FromQuery] string? texto,
        [FromQuery] bool soloActivos = true,
        CancellationToken cancellationToken = default)
    {
        var data = await _service.ListarMaterialesAsync(texto, soloActivos, cancellationToken);
        return Ok(new { success = true, message = "ok", data });
    }

    [HttpPost("materiales")]
    public Task<IActionResult> GuardarMaterial([FromBody] LogisticaMaterialGuardarDto request, CancellationToken cancellationToken = default)
        => Ejecutar(async () => await _service.GuardarMaterialAsync(request, ResolveUsuario(), cancellationToken), "guardar el material");

    [HttpDelete("materiales/{codPap}")]
    public Task<IActionResult> EliminarMaterial(string codPap, CancellationToken cancellationToken = default)
        => Ejecutar(async () =>
        {
            await _service.EliminarMaterialAsync(codPap, ResolveUsuario(), cancellationToken);
            return true;
        }, "eliminar el material");

    [HttpGet("stock")]
    public async Task<IActionResult> Stock(
        [FromQuery] string? texto,
        [FromQuery] bool soloConSaldo = true,
        CancellationToken cancellationToken = default)
    {
        var data = await _service.ConsultarStockAsync(texto, soloConSaldo, cancellationToken);
        return Ok(new { success = true, message = "ok", data });
    }

    [HttpGet("stock/descuadres")]
    public async Task<IActionResult> Descuadres(CancellationToken cancellationToken = default)
    {
        var data = await _service.ConsultarDescuadresAsync(cancellationToken);
        return Ok(new { success = true, message = "ok", data });
    }

    [HttpGet("ingreso/catalogos")]
    public async Task<IActionResult> CatalogosIngreso(CancellationToken cancellationToken = default)
    {
        var data = await _service.ListarCatalogosIngresoAsync(cancellationToken);
        return Ok(new { success = true, message = "ok", data });
    }

    [HttpPost("ingreso/consultar")]
    public Task<IActionResult> ConsultarIngreso([FromBody] LogisticaIngresoConsultaDto request, CancellationToken cancellationToken = default)
        => Ejecutar(async () => await _service.ConsultarIngresoAsync(request, cancellationToken), "consultar el ingreso de equipos");

    [HttpPost("ingreso/recepcionar")]
    public Task<IActionResult> Recepcionar([FromBody] LogisticaIngresoCambioEstadoDto request, CancellationToken cancellationToken = default)
        => Ejecutar(async () => await _service.RecepcionarAsync(request, ResolveUsuario(), cancellationToken), "recepcionar equipos");

    [HttpPost("ingreso/validar")]
    public Task<IActionResult> Validar([FromBody] LogisticaIngresoCambioEstadoDto request, CancellationToken cancellationToken = default)
        => Ejecutar(async () => await _service.ValidarAsync(request, ResolveUsuario(), cancellationToken), "validar equipos");

    [HttpPost("ingreso/serie")]
    public Task<IActionResult> ActualizarSerie([FromBody] LogisticaIngresoSerieDto request, CancellationToken cancellationToken = default)
        => Ejecutar(async () =>
        {
            await _service.ActualizarSerieAsync(request, ResolveUsuario(), cancellationToken);
            return new { };
        }, "actualizar la serie");

    [HttpPost("ingreso/series/importar")]
    public Task<IActionResult> ImportarSeries([FromBody] LogisticaIngresoSerieMasivaDto request, CancellationToken cancellationToken = default)
        => Ejecutar(async () => await _service.ImportarSeriesAsync(request, ResolveUsuario(), cancellationToken), "importar series");

    [HttpPost("ingreso/guia")]
    public Task<IActionResult> ActualizarGuia([FromBody] LogisticaIngresoGuiaDto request, CancellationToken cancellationToken = default)
        => Ejecutar(async () => await _service.ActualizarGuiaAsync(request, ResolveUsuario(), cancellationToken), "actualizar la guia");

    [HttpPost("pedidos/importar")]
    public Task<IActionResult> ImportarPedido([FromBody] LogisticaPedidoImportarDto request, CancellationToken cancellationToken = default)
        => Ejecutar(async () => await _service.ImportarPedidoAsync(request, ResolveUsuario(), ResolveIdEmpleadoCj(), cancellationToken), "importar el pedido");

    [HttpPost("pedidos/importar-secundario")]
    public Task<IActionResult> ImportarSecundario([FromBody] LogisticaSecundarioImportarDto request, CancellationToken cancellationToken = default)
        => Ejecutar(async () => await _service.ImportarSecundarioAsync(request, ResolveUsuario(), cancellationToken), "reasignar el pedido");

    [HttpGet("solicitud/catalogos")]
    public async Task<IActionResult> CatalogosSolicitud(CancellationToken cancellationToken = default)
    {
        var data = await _service.ListarCatalogosSolicitudAsync(cancellationToken);
        return Ok(new { success = true, message = "ok", data });
    }

    [HttpGet("solicitud/disponibles")]
    public Task<IActionResult> DisponiblesSolicitud(
        [FromQuery] string? texto,
        [FromQuery] string? idSite,
        [FromQuery] int? correSite,
        [FromQuery] int? idCliente,
        [FromQuery] int? idProyecto,
        CancellationToken cancellationToken = default)
        => Ejecutar(async () => await _service.ListarDisponiblesSolicitudAsync(texto, idSite, correSite, idCliente, idProyecto, cancellationToken), "consultar los equipos disponibles");

    [HttpGet("solicitud/consumibles")]
    public Task<IActionResult> ConsumiblesSolicitud([FromQuery] string? texto, CancellationToken cancellationToken = default)
        => Ejecutar(async () => await _service.ListarConsumiblesSolicitudAsync(texto, cancellationToken), "consultar los consumibles");

    /// <summary>Registra la solicitud. Si no requiere aprobacion (estado 3) se envia el PDF por correo; un fallo del correo no la revierte.</summary>
    [HttpPost("solicitud/registrar")]
    public Task<IActionResult> RegistrarSolicitud([FromBody] LogisticaSolicitudRegistrarDto request, CancellationToken cancellationToken = default)
        => Ejecutar(async () =>
        {
            var resultado = await _service.RegistrarSolicitudAsync(request, ResolveUsuario(), ResolveIdEmpleadoCj(), cancellationToken);
            if (resultado.IdEstado == 3)
            {
                EnviarCorreosEnSegundoPlano(new[] { resultado.NroSolicitud });
                resultado.CorreoEnProceso = true;
            }

            return resultado;
        }, "registrar la solicitud");

    /// <summary>Vista previa en PDF (marca de agua "SIN VALIDEZ") de una solicitud que todavía no se graba. No escribe en la base de datos.</summary>
    [HttpPost("solicitud/previsualizar")]
    public IActionResult PrevisualizarSolicitud([FromBody] LogisticaSolicitudPrevisualizarDto request)
    {
        if (request?.Detalle is null || request.Detalle.Count == 0)
            return BadRequest(new { success = false, message = "No hay materiales para previsualizar." });

        var pdf = _correo.GenerarVistaPrevia(request, ResolveUsuario());
        return File(pdf, "application/pdf");
    }

    [HttpPost("solicitud/por-aprobar")]
    public Task<IActionResult> PorAprobar([FromBody] LogisticaSolicitudPorAprobarConsultaDto request, CancellationToken cancellationToken = default)
        => Ejecutar(async () => await _service.ListarPorAprobarAsync(request, cancellationToken), "consultar las solicitudes por aprobar");

    /// <summary>Historial de solicitudes en cualquier estado, con filtros (fechas, numero, estado, relacion, solicitante, usuario).</summary>
    [HttpPost("solicitud/historial")]
    public Task<IActionResult> HistorialSolicitudes([FromBody] LogisticaSolicitudHistorialConsultaDto request, CancellationToken cancellationToken = default)
        => Ejecutar(async () => await _service.ListarHistorialSolicitudesAsync(request ?? new LogisticaSolicitudHistorialConsultaDto(), cancellationToken), "consultar el historial de solicitudes");

    /// <summary>Busca una serie (parcial) en DetLogistica y DetSolicitud e indica si esta en stock o en curso.</summary>
    [HttpGet("serie")]
    public Task<IActionResult> ConsultarSerie([FromQuery] string serie, CancellationToken cancellationToken = default)
        => string.IsNullOrWhiteSpace(serie)
            ? Task.FromResult<IActionResult>(BadRequest(new { success = false, message = "Indique la serie a buscar." }))
            : Ejecutar(async () => await _service.ConsultarSerieAsync(serie, cancellationToken), "consultar la serie");

    /// <summary>Rechaza solicitudes x aprobar (9) o sin aprobacion (3) desde el Historial: devuelve el stock a Disponible. No envia correo.</summary>
    [HttpPost("solicitud/rechazar")]
    public Task<IActionResult> RechazarSolicitudes([FromBody] LogisticaSolicitudRechazarDto request, CancellationToken cancellationToken = default)
        => Ejecutar(async () => await _service.RechazarSolicitudesAsync(request, ResolveUsuario(), ResolveIdEmpleadoCj(), cancellationToken), "rechazar las solicitudes");

    [HttpGet("solicitud/{nroSolicitud}/detalle")]
    public Task<IActionResult> DetalleSolicitud(string nroSolicitud, CancellationToken cancellationToken = default)
        => Ejecutar(async () => await _service.ListarDetalleSolicitudAsync(nroSolicitud, cancellationToken), "consultar el detalle de la solicitud");

    /// <summary>Aprueba u observa solicitudes en estado 9. Al aprobar se envia el PDF por correo; un fallo del correo no revierte la aprobacion.</summary>
    [HttpPost("solicitud/aprobar")]
    public Task<IActionResult> AprobarSolicitudes([FromBody] LogisticaSolicitudAprobarDto request, CancellationToken cancellationToken = default)
        => Ejecutar(async () =>
        {
            var resultado = await _service.AprobarSolicitudesAsync(request, ResolveUsuario(), ResolveIdEmpleadoCj(), cancellationToken);
            if (string.Equals(request.Accion, "APROBAR", StringComparison.OrdinalIgnoreCase))
            {
                EnviarCorreosEnSegundoPlano(request.Solicitudes);
                resultado.CorreoEnProceso = true;
            }

            return resultado;
        }, "aprobar u observar las solicitudes");

    [HttpPost("dashboard/resumen")]
    public Task<IActionResult> ResumenDashboard([FromBody] LogisticaDashboardConsultaDto request, CancellationToken cancellationToken = default)
        => Ejecutar(async () => await _service.ObtenerDashboardAsync(request, cancellationToken), "obtener el resumen del dashboard");

    [HttpPost("campo/consultar")]
    public Task<IActionResult> ConsultarCampo([FromBody] LogisticaCampoConsultaDto request, CancellationToken cancellationToken = default)
        => Ejecutar(async () => await _service.ConsultarCampoAsync(request, cancellationToken), "consultar las lineas de campo");

    [HttpPost("campo/grabar")]
    public Task<IActionResult> GrabarCampo([FromBody] LogisticaCampoGrabarDto request, CancellationToken cancellationToken = default)
        => Ejecutar(async () => await _service.GrabarCampoAsync(request, ResolveUsuario(), ResolveIdEmpleadoCj(), cancellationToken), "grabar la conformidad de campo");

    [HttpPost("campo/actualizar")]
    public Task<IActionResult> ActualizarLineaCampo([FromBody] LogisticaCampoActualizarDto request, CancellationToken cancellationToken = default)
        => Ejecutar(async () =>
        {
            await _service.ActualizarLineaCampoAsync(request, ResolveUsuario(), ResolveIdEmpleadoCj(), cancellationToken);
            return true;
        }, "actualizar la linea de campo");

    [HttpPost("cierre/actualizar-linea")]
    public Task<IActionResult> ActualizarLineaCierre([FromBody] LogisticaCierreActualizarLineaDto request, CancellationToken cancellationToken = default)
        => Ejecutar(async () =>
        {
            await _service.ActualizarLineaCierreAsync(request, ResolveUsuario(), cancellationToken);
            return true;
        }, "actualizar la linea");

    [HttpPost("cierre/cambiar-estado")]
    public Task<IActionResult> CambiarEstadoCierre([FromBody] LogisticaCierreCambiarEstadoDto request, CancellationToken cancellationToken = default)
        => Ejecutar(async () =>
        {
            await _service.CambiarEstadoCierreAsync(request, ResolveUsuario(), ResolveIdEmpleadoCj(), cancellationToken);
            return true;
        }, "cambiar el estado de la linea");

    /// <summary>Los errores de negocio de los SP llegan como InvalidOperationException y se devuelven como 400 con su mensaje.</summary>
    private async Task<IActionResult> Ejecutar<T>(Func<Task<T>> accion, string descripcion)
    {
        try
        {
            var data = await accion();
            return Ok(new { success = true, message = "ok", data });
        }
        catch (InvalidOperationException ex)
        {
            return BadRequest(new { success = false, message = ex.Message });
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "[LogisticaEquiposController] Error al {Accion}.", descripcion);
            return StatusCode(500, new { success = false, message = $"No se pudo {descripcion}.", detail = ex.GetBaseException().Message });
        }
    }

    /// <summary>El sistema antiguo guarda el usuario con un maximo de 10 caracteres.</summary>
    private string ResolveUsuario()
    {
        var usuario = User.FindFirstValue("IdUsuario") ?? User.FindFirstValue(ClaimTypes.Name) ?? User.Identity?.Name ?? "sistema";
        return usuario.Length > 10 ? usuario[..10] : usuario;
    }

    private int? ResolveIdEmpleadoCj()
    {
        return int.TryParse(User.FindFirstValue("IdEmpleadoCj"), out var id) ? id : null;
    }
}
