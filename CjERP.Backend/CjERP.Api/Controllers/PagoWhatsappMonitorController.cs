using System.Security.Claims;
using CjERP.Application.DTOs.WhatsappInbound;
using CjERP.Application.DTOs;
using CjERP.Application.Interfaces.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Options;

namespace CjERP.Api.Controllers;

/// <summary>Monitor (solo lectura) de los avisos/resumen diario de pagos por WhatsApp. Mismo acceso administrativo que los otros jobs.</summary>
[ApiController]
[Route("api/admin/pago-whatsapp")]
[Authorize]
public sealed class PagoWhatsappMonitorController(
    IPagoWhatsappAvisoService avisos,
    IReporteAutomaticoService reporteAutomaticoService,
    IOptions<MetaWhatsAppSettings> settings) : ControllerBase
{
    [HttpGet("historial")]
    public async Task<IActionResult> Historial(
        [FromQuery] DateTime? desde, [FromQuery] DateTime? hasta, [FromQuery] string? estado, [FromQuery] int top = 1000,
        CancellationToken cancellationToken = default)
    {
        if (!await TieneAccesoAsync(cancellationToken)) return Forbid();
        var hoy = DateTime.UtcNow.AddHours(-5).Date; // hora de Lima
        var h = hasta?.Date ?? hoy;
        var d = desde?.Date ?? h.AddDays(-7);
        if (d > h) return BadRequest(new { success = false, message = "La fecha Desde no puede ser mayor que Hasta." });

        var (disponible, filas) = await avisos.ListarLogAsync(d, h, estado, top, cancellationToken);
        var cfg = settings.Value;
        return Ok(new
        {
            success = true,
            data = new
            {
                config = new PagoWhatsappMonitorConfigDto
                {
                    ResumenActivo = cfg.PagoResumenActivo,
                    Hora = cfg.PagoResumenHora,
                    PlantillaAviso = cfg.PagoTemplateName,
                    PlantillaResumen = cfg.PagoResumenTemplateName,
                    LogDisponible = disponible
                },
                filas
            }
        });
    }

    private Task<bool> TieneAccesoAsync(CancellationToken cancellationToken) =>
        reporteAutomaticoService.UsuarioTieneAccesoAdministrativoAsync(
            User.FindFirstValue("IdUsuario") ?? User.FindFirstValue(ClaimTypes.Name) ?? User.Identity?.Name ?? "SISTEMA",
            cancellationToken);
}
