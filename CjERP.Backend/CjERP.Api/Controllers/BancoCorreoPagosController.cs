using System.Security.Claims;
using CjERP.Api.Services;
using CjERP.Application.DTOs;
using CjERP.Application.DTOs.Seguridad;
using CjERP.Application.Interfaces.Repositories;
using CjERP.Application.Interfaces.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Caching.Memory;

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
    private readonly ISegMenuService _menus;
    private readonly IMemoryCache _cache;
    private const string RutaMenu = "/finanzas/tesoreria/pagosbanco";

    public BancoCorreoPagosController(
        IBancoCorreoPagosJobScheduler scheduler,
        IBancoCorreoPagosRepository repository,
        IBancoCorreoPagosService service,
        IReporteAutomaticoService reporteAutomaticoService,
        ISegMenuService menus,
        IMemoryCache cache)
    {
        _menus = menus;
        _cache = cache;
        _scheduler = scheduler;
        _repository = repository;
        _service = service;
        _reporteAutomaticoService = reporteAutomaticoService;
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

    /// <summary>
    /// Acceso: usuario con la pantalla /finanzas/tesoreria/pagosbanco en su menú (permisos desde Seguridad / Menú) O acceso
    /// administrativo (regla de los demás jobs). Resultado en caché 2 min por usuario. Null si todo está en orden.
    /// </summary>
    private async Task<IActionResult?> DenegarAsync(CancellationToken cancellationToken)
    {
        var usuario = UsuarioActual();
        var clave = $"bancopagos:acceso:{usuario.ToUpperInvariant()}";
        if (!_cache.TryGetValue(clave, out bool permitido))
        {
            static bool EsRuta(MenuDto o) =>
                o.Ruta?.Trim().TrimEnd('/') is { } ruta
                && (string.Equals(ruta, RutaMenu, StringComparison.OrdinalIgnoreCase) || ruta.StartsWith(RutaMenu + "/", StringComparison.OrdinalIgnoreCase));

            permitido = (await _menus.ListarMenuDinamicoAsync(usuario, null, null)).Any(EsRuta);
            if (!permitido) permitido = (await _menus.ListarPorUsuarioAsync(usuario)).Any(EsRuta);
            if (!permitido) permitido = await _reporteAutomaticoService.UsuarioTieneAccesoAdministrativoAsync(usuario, cancellationToken);
            _cache.Set(clave, permitido, TimeSpan.FromMinutes(2));
        }
        return permitido ? null : Forbid();
    }
}
