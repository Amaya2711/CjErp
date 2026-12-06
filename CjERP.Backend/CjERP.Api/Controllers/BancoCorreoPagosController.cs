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

    public BancoCorreoPagosController(
        IBancoCorreoPagosJobScheduler scheduler,
        IBancoCorreoPagosRepository repository,
        IBancoCorreoPagosService service,
        IReporteAutomaticoService reporteAutomaticoService)
    {
        _scheduler = scheduler;
        _repository = repository;
        _service = service;
        _reporteAutomaticoService = reporteAutomaticoService;
    }

    [HttpGet("configuracion")]
    public async Task<IActionResult> ObtenerConfiguracion(CancellationToken cancellationToken)
    {
        if (!await TieneAccesoAsync(cancellationToken)) return Forbid();
        return Ok(new { success = true, data = await _scheduler.ObtenerConfiguracionAsync(cancellationToken) });
    }

    [HttpPut("configuracion")]
    public async Task<IActionResult> ActualizarConfiguracion(
        [FromBody] BancoCorreoPagosConfigUpdateDto request,
        CancellationToken cancellationToken)
    {
        if (!await TieneAccesoAsync(cancellationToken)) return Forbid();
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
        if (!await TieneAccesoAsync(cancellationToken)) return Forbid();
        var jobId = _scheduler.EncolarEjecucionManual(UsuarioActual(), request?.Desde);
        return Accepted(new
        {
            success = true,
            accepted = true,
            jobId,
            message = "La lectura de correos fue programada correctamente."
        });
    }

    [HttpPost("reprocesar")]
    public async Task<IActionResult> Reprocesar(CancellationToken cancellationToken)
    {
        if (!await TieneAccesoAsync(cancellationToken)) return Forbid();
        var resultado = await _service.ReprocesarNoReconocidosAsync(UsuarioActual(), cancellationToken);
        return Ok(new { success = true, message = resultado.Mensaje, data = resultado });
    }

    [HttpGet("historial")]
    public async Task<IActionResult> Historial([FromQuery] int top = 100, CancellationToken cancellationToken = default)
    {
        if (!await TieneAccesoAsync(cancellationToken)) return Forbid();
        return Ok(new { success = true, data = await _repository.ObtenerHistorialAsync(top, cancellationToken) });
    }

    [HttpGet("pagos")]
    public async Task<IActionResult> Pagos(
        [FromQuery] string? banco,
        [FromQuery] DateTime? desde,
        [FromQuery] DateTime? hasta,
        [FromQuery] int? tipoMoneda,
        CancellationToken cancellationToken)
    {
        if (!await TieneAccesoAsync(cancellationToken)) return Forbid();
        var filtro = new BancoPagoFiltroDto { Banco = banco, Desde = desde, Hasta = hasta, TipoMoneda = tipoMoneda };
        return Ok(new { success = true, data = await _repository.ListarPagosAsync(filtro, cancellationToken) });
    }

    [HttpGet("lecturas")]
    public async Task<IActionResult> Lecturas(
        [FromQuery] string? estado,
        [FromQuery] int top = 200,
        CancellationToken cancellationToken = default)
    {
        if (!await TieneAccesoAsync(cancellationToken)) return Forbid();
        return Ok(new { success = true, data = await _repository.ListarLecturasAsync(estado, top, cancellationToken) });
    }

    private string UsuarioActual() =>
        User.FindFirstValue("IdUsuario")
        ?? User.FindFirstValue(ClaimTypes.Name)
        ?? User.Identity?.Name
        ?? "SISTEMA";

    private Task<bool> TieneAccesoAsync(CancellationToken cancellationToken) =>
        _reporteAutomaticoService.UsuarioTieneAccesoAdministrativoAsync(UsuarioActual(), cancellationToken);
}
