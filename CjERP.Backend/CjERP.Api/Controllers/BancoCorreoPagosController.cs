using System.Security.Claims;
using CjERP.Api.Services;
using CjERP.Application.DTOs;
using CjERP.Application.Interfaces.Repositories;
using CjERP.Application.Interfaces.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace CjERP.Api.Controllers;

/// <summary>
/// Pagos bancarios (Scotiabank, BCP) leídos del correo: consulta, job diario y ejecución a demanda. Mismo acceso
/// administrativo que los demás jobs (PV: confirmar quién debe ver los pagos).
/// </summary>
[ApiController]
[Route("api/admin/banco-pagos")]
[Authorize]
public sealed class BancoCorreoPagosController : ControllerBase
{
    private readonly IBancoCorreoPagosJobScheduler _scheduler;
    private readonly IBancoCorreoPagosRepository _repository;
    private readonly IBancoCorreoPagosService _service;
    private readonly IReporteAutomaticoService _reporteAutomaticoService;
    private readonly IBancoPagosAccesoService _acceso;

    public BancoCorreoPagosController(
        IBancoCorreoPagosJobScheduler scheduler,
        IBancoCorreoPagosRepository repository,
        IBancoCorreoPagosService service,
        IReporteAutomaticoService reporteAutomaticoService,
        IBancoPagosAccesoService acceso)
    {
        _scheduler = scheduler;
        _repository = repository;
        _service = service;
        _reporteAutomaticoService = reporteAutomaticoService;
        _acceso = acceso;
    }

    /// <summary>Valida la clave de la constante clave_banco y entrega el token que exigen los demas endpoints.</summary>
    [HttpPost("validar-clave")]
    public async Task<IActionResult> ValidarClave([FromBody] BancoPagosClaveDto? request, CancellationToken cancellationToken)
    {
        if (!await TieneAccesoAsync(cancellationToken)) return Forbid();

        var resultado = await _acceso.ValidarClaveAsync(UsuarioActual(), request?.Clave, cancellationToken);
        if (!resultado.Correcto)
            return BadRequest(new { success = false, message = resultado.Mensaje });

        return Ok(new { success = true, data = new { token = resultado.Token, expiraMinutos = resultado.ExpiraMinutos } });
    }

    [HttpGet("configuracion")]
    public async Task<IActionResult> ObtenerConfiguracion(CancellationToken cancellationToken)
    {
        var denegado = await DenegarAsync(cancellationToken);
        if (denegado is not null) return denegado;
        return Ok(new { success = true, data = await _scheduler.ObtenerConfiguracionAsync(cancellationToken) });
    }

    [HttpPut("configuracion")]
    public async Task<IActionResult> ActualizarConfiguracion(
        [FromBody] BancoCorreoPagosConfigUpdateDto request,
        CancellationToken cancellationToken)
    {
        var denegado = await DenegarAsync(cancellationToken);
        if (denegado is not null) return denegado;
        try
        {
            await _scheduler.ActualizarConfiguracionAsync(request, UsuarioActual(), cancellationToken);
        }
        catch (ArgumentException ex)
        {
            return BadRequest(new { success = false, message = ex.Message });
        }

        return Ok(new { success = true, message = "Configuracion actualizada." });
    }

    [HttpPost("ejecutar")]
    public async Task<IActionResult> Ejecutar([FromBody] BancoCorreoPagosEjecutarDto? request, CancellationToken cancellationToken)
    {
        var denegado = await DenegarAsync(cancellationToken);
        if (denegado is not null) return denegado;
        if (request?.Hasta is not null && request.Desde is null)
            return BadRequest(new { success = false, message = "Indique la fecha desde para usar un rango." });
        if (request?.Desde is not null && request.Hasta is not null)
        {
            if (request.Hasta.Value.Date < request.Desde.Value.Date)
                return BadRequest(new { success = false, message = "La fecha hasta no puede ser anterior a la fecha desde." });
            if ((request.Hasta.Value.Date - request.Desde.Value.Date).TotalDays > 366)
                return BadRequest(new { success = false, message = "El rango no puede superar un año; divida la carga en varios tramos." });
        }

        // Aviso de fin de carga: al correo de la sesion de quien la lanza (claim Correo del JWT), si lo tiene.
        var correo = User.FindFirstValue("Correo")?.Trim();
        var avisarPorCorreo = !string.IsNullOrWhiteSpace(correo) && correo.Contains('@');
        var jobId = _scheduler.EncolarEjecucionManual(UsuarioActual(), request?.Desde, request?.Hasta, avisarPorCorreo ? correo : null);
        return Accepted(new
        {
            success = true,
            accepted = true,
            jobId,
            avisoPorCorreo = avisarPorCorreo,
            message = "La lectura de correos fue programada correctamente."
        });
    }

    [HttpPost("reprocesar")]
    public async Task<IActionResult> Reprocesar(CancellationToken cancellationToken)
    {
        var denegado = await DenegarAsync(cancellationToken);
        if (denegado is not null) return denegado;
        var resultado = await _service.ReprocesarNoReconocidosAsync(UsuarioActual(), cancellationToken);
        return Ok(new { success = true, message = resultado.Mensaje, data = resultado });
    }

    [HttpGet("historial")]
    public async Task<IActionResult> Historial([FromQuery] int top = 100, CancellationToken cancellationToken = default)
    {
        var denegado = await DenegarAsync(cancellationToken);
        if (denegado is not null) return denegado;
        return Ok(new { success = true, data = await _repository.ObtenerHistorialAsync(top, cancellationToken) });
    }

    [HttpGet("pagos")]
    public async Task<IActionResult> Pagos(
        [FromQuery] string? banco,
        [FromQuery] DateTime? desde,
        [FromQuery] DateTime? hasta,
        [FromQuery] int? tipoMoneda,
        [FromQuery] string? medioPago,
        [FromQuery] string? ambito,
        CancellationToken cancellationToken)
    {
        var denegado = await DenegarAsync(cancellationToken);
        if (denegado is not null) return denegado;
        var filtro = new BancoPagoFiltroDto { Banco = banco, Desde = desde, Hasta = hasta, TipoMoneda = tipoMoneda, MedioPago = medioPago, Ambito = ambito };
        return Ok(new { success = true, data = await _repository.ListarPagosAsync(filtro, cancellationToken) });
    }

    [HttpGet("lecturas")]
    public async Task<IActionResult> Lecturas(
        [FromQuery] string? estado,
        [FromQuery] int top = 200,
        CancellationToken cancellationToken = default)
    {
        var denegado = await DenegarAsync(cancellationToken);
        if (denegado is not null) return denegado;
        return Ok(new { success = true, data = await _repository.ListarLecturasAsync(estado, top, cancellationToken) });
    }

    private string UsuarioActual() =>
        User.FindFirstValue("IdUsuario")
        ?? User.FindFirstValue(ClaimTypes.Name)
        ?? User.Identity?.Name
        ?? "SISTEMA";

    /// <summary>Acceso administrativo + token de la clave (encabezado X-Banco-Acceso). Null si todo esta en orden.</summary>
    private async Task<IActionResult?> DenegarAsync(CancellationToken cancellationToken)
    {
        if (!await TieneAccesoAsync(cancellationToken)) return Forbid();

        var token = Request.Headers["X-Banco-Acceso"].FirstOrDefault();
        if (_acceso.TokenValido(UsuarioActual(), token)) return null;

        return StatusCode(StatusCodes.Status403Forbidden, new
        {
            success = false,
            code = "CLAVE_REQUERIDA",
            message = "Ingrese la clave de acceso a Pagos bancarios."
        });
    }

    private Task<bool> TieneAccesoAsync(CancellationToken cancellationToken) =>
        _reporteAutomaticoService.UsuarioTieneAccesoAdministrativoAsync(UsuarioActual(), cancellationToken);
}

public sealed class BancoPagosClaveDto
{
    public string? Clave { get; set; }
}
