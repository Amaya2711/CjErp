using System;
using System.Security.Claims;
using System.Threading;
using System.Threading.Tasks;
using CjERP.Application.Interfaces.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace CjERP.Api.Controllers
{
    /// <summary>
    /// Consultas de solo lectura de pagos_v3 con cache compartida en el servidor (KPIs de bandejas y suma por responsable).
    /// Mismos datos que las consultas de pagos_v2, pero una sola ejecucion SQL sirve a todos los usuarios con el mismo alcance.
    /// </summary>
    [ApiController]
    [Route("api/planilla/pagos-v3")]
    [Authorize]
    public class PagosV3Controller : ControllerBase
    {
        private readonly IPagosV3ConsultaCache _cache;

        public PagosV3Controller(IPagosV3ConsultaCache cache)
        {
            _cache = cache;
        }

        [HttpGet("kpis")]
        public async Task<IActionResult> Kpis(
            [FromQuery] string? fechaInicio,
            [FromQuery] string? fechaFin,
            CancellationToken cancellationToken)
        {
            var (idEmpleado, idCargo) = ResolverAlcance();
            var r = await _cache.ObtenerKpisAsync(Normalizar(fechaInicio), Normalizar(fechaFin), idEmpleado, idCargo, cancellationToken);
            return Ok(new { success = true, message = "OK", data = new { resultado = r.Data, cache = r.Origen, elapsedMs = r.ElapsedMs } });
        }

        [HttpGet("suma-responsable")]
        public async Task<IActionResult> SumaResponsable(
            [FromQuery] string estados,
            [FromQuery] string? fechaInicio,
            [FromQuery] string? fechaFin,
            CancellationToken cancellationToken)
        {
            // Solo los estados de las bandejas que usan la suma por responsable.
            var permitidos = new[] { "0", "6", "10", "2,7" };
            if (Array.IndexOf(permitidos, estados?.Trim() ?? string.Empty) < 0)
            {
                return BadRequest(new { success = false, message = "Estados no permitidos." });
            }

            var (idEmpleado, idCargo) = ResolverAlcance();
            var r = await _cache.ObtenerSumaResponsableAsync(
                estados!.Trim(), Normalizar(fechaInicio), Normalizar(fechaFin), idEmpleado, idCargo, cancellationToken);
            return Ok(new { success = true, message = "OK", data = new { resultado = r.Data, cache = r.Origen, elapsedMs = r.ElapsedMs } });
        }

        private static string? Normalizar(string? valor) => string.IsNullOrWhiteSpace(valor) ? null : valor.Trim();

        // Misma resolucion de alcance que PlanillaConsultaController (claims del JWT).
        private (string? IdEmpleado, string? IdCargo) ResolverAlcance()
        {
            var idEmpleado = PrimerEntero(
                User.FindFirstValue("IdEmpleado"),
                User.FindFirstValue("CodEmp"),
                User.FindFirstValue("codEmp"),
                User.FindFirstValue(ClaimTypes.NameIdentifier),
                User.FindFirstValue("IdUsuario"));
            var idCargo = PrimerEntero(
                User.FindFirstValue("IdCargo"),
                User.FindFirstValue("idCargo"),
                User.FindFirstValue("IdRol"),
                User.FindFirstValue("idrol"));
            return (idEmpleado, idCargo);
        }

        private static string? PrimerEntero(params string?[] valores)
        {
            foreach (var valor in valores)
            {
                if (int.TryParse(valor, out var n) && n > 0) return n.ToString();
            }
            return null;
        }
    }
}
