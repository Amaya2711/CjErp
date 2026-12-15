using System.Security.Claims;
using CjERP.Application.DTOs;
using CjERP.Application.Interfaces.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.SqlClient;
using Microsoft.Extensions.Caching.Memory;

namespace CjERP.Api.Controllers;

/// <summary>
/// SCTR - personal asegurable (pestaña Personal de /recursoshumanos/sctr).
/// Maestro único: dbo.EmpleadoCj (cargos 50 propio, 51 externo, 52 contrata). Acceso: JWT + la ruta
/// /recursoshumanos/sctr debe estar en el menú del usuario (mismo criterio que PagoTesoreriaController).
/// Los catálogos (contratistas, tipo de documento, empresas) se leen con GET /api/lookup/constantes?campo=
/// (CONTRATISTA_SCTR, TIPO_DOC, EMPRESA_CJ).
/// </summary>
[ApiController]
[Authorize]
[Route("api/admin/sctr/personal")]
public sealed class SctrPersonalController(
    ISctrPersonalService service,
    ISegMenuService menus,
    IMemoryCache cache,
    ILogger<SctrPersonalController> logger) : ControllerBase
{
    private const string RutaMenu = "/recursoshumanos/sctr";

    [HttpGet("buscar-documento")]
    public Task<IActionResult> BuscarDocumento([FromQuery] string? nroDocumento, CancellationToken ct) =>
        Ejecutar(async () =>
        {
            if (string.IsNullOrWhiteSpace(nroDocumento))
            {
                return BadRequest(new { success = false, message = "Debe indicar el número de documento." });
            }

            return Ok(new { success = true, data = await service.BuscarDocumentoAsync(nroDocumento, ct) });
        });

    [HttpGet]
    public Task<IActionResult> Listar(
        [FromQuery] string? tipoPersonal,
        [FromQuery] bool soloVigentes = true,
        [FromQuery] string? busqueda = null,
        CancellationToken ct = default) =>
        Ejecutar(async () => Ok(new { success = true, data = await service.ListarAsync(tipoPersonal, soloVigentes, busqueda, ct) }));

    [HttpGet("{idEmpleado:int}")]
    public Task<IActionResult> Obtener(int idEmpleado, CancellationToken ct) =>
        Ejecutar(async () =>
        {
            var empleado = await service.ObtenerAsync(idEmpleado, ct);
            return empleado is null
                ? NotFound(new { success = false, message = "El empleado no existe o no pertenece a los cargos SCTR (50, 51, 52)." })
                : Ok(new { success = true, data = empleado });
        });

    [HttpGet("duplicados")]
    public Task<IActionResult> Duplicados([FromQuery] string? nroDocumento, CancellationToken ct) =>
        Ejecutar(async () => Ok(new { success = true, data = await service.ConsultarDuplicadosAsync(nroDocumento, ct) }));

    [HttpGet("{idEmpleado:int}/historial")]
    public Task<IActionResult> Historial(int idEmpleado, CancellationToken ct) =>
        Ejecutar(async () =>
        {
            var c = await service.ConsultarHistorialAsync(idEmpleado, ct);
            return Ok(new { success = true, data = new { solicitudes = c[0], polizas = c[1], descuentos = c[2], incidencias = c[3] } });
        });

    [HttpGet("{idEmpleado:int}/cobertura")]
    public Task<IActionResult> Cobertura(int idEmpleado, [FromQuery] DateTime desde, [FromQuery] DateTime hasta, CancellationToken ct) =>
        Ejecutar(async () => Ok(new { success = true, data = await service.ConsultarCoberturaAsync(idEmpleado, desde, hasta, ct) }));

    [HttpGet("{idEmpleado:int}/documentos")]
    public Task<IActionResult> Documentos(int idEmpleado, CancellationToken ct) =>
        Ejecutar(async () =>
        {
            var c = await service.ConsultarDocumentosAsync(idEmpleado, ct);
            return Ok(new { success = true, data = new { identidad = c[0], poliza = c[1] } });
        });

    [HttpGet("{idEmpleado:int}/asignaciones")]
    public Task<IActionResult> Asignaciones(int idEmpleado, CancellationToken ct) =>
        Ejecutar(async () =>
        {
            var c = await service.ConsultarAsignacionesAsync(idEmpleado, ct);
            return Ok(new { success = true, data = new { laborales = c[0], contratistas = c[1], solicitudes = c[2] } });
        });

    [HttpPost("contrata")]
    public Task<IActionResult> RegistrarContrata([FromBody] SctrContrataRegistrarRequestDto request, CancellationToken ct) =>
        Ejecutar(async () =>
        {
            var usuario = UsuarioActual();
            if (usuario is null)
            {
                return StatusCode(StatusCodes.Status403Forbidden, new { success = false, message = "No se pudo identificar al usuario." });
            }

            var result = await service.RegistrarContrataAsync(request, usuario, ct);
            return Ok(new { success = true, message = "Personal de contrata registrado correctamente.", data = result });
        });

    [HttpPost("{idEmpleado:int}/contrata/asignacion")]
    public Task<IActionResult> RegistrarAsignacion(int idEmpleado, [FromBody] SctrAsignacionRequestDto request, CancellationToken ct) =>
        Ejecutar(async () =>
        {
            var usuario = UsuarioActual();
            if (usuario is null)
            {
                return StatusCode(StatusCodes.Status403Forbidden, new { success = false, message = "No se pudo identificar al usuario." });
            }

            var result = await service.RegistrarAsignacionAsync(idEmpleado, request, usuario, ct);
            return Ok(new { success = true, message = "Asignación a contratista registrada.", data = result });
        });

    [HttpPost("{idEmpleado:int}/contrata/asignacion/finalizar")]
    public Task<IActionResult> FinalizarAsignacion(int idEmpleado, [FromBody] SctrFinalizarAsignacionRequestDto request, CancellationToken ct) =>
        Ejecutar(async () =>
        {
            var usuario = UsuarioActual();
            if (usuario is null)
            {
                return StatusCode(StatusCodes.Status403Forbidden, new { success = false, message = "No se pudo identificar al usuario." });
            }

            var result = await service.FinalizarAsignacionAsync(idEmpleado, request.FechaFin, usuario, ct);
            return Ok(new { success = true, message = "Asignación finalizada.", data = result });
        });

    private string? UsuarioActual()
    {
        var usuario = User.FindFirstValue("IdUsuario") ?? User.FindFirstValue(ClaimTypes.Name);
        return string.IsNullOrWhiteSpace(usuario) ? null : usuario.Trim();
    }

    private async Task<bool> TieneAccesoAsync()
    {
        var usuario = UsuarioActual();
        if (usuario is null)
        {
            return false;
        }

        var clave = $"sctr:acceso:{usuario.ToUpperInvariant()}";
        if (cache.TryGetValue(clave, out bool permitido))
        {
            return permitido;
        }

        var opciones = await menus.ListarPorUsuarioAsync(usuario);
        permitido = opciones.Any(o =>
        {
            var ruta = o.Ruta?.Trim().TrimEnd('/');
            return string.Equals(ruta, RutaMenu, StringComparison.OrdinalIgnoreCase)
                || (ruta?.StartsWith(RutaMenu + "/", StringComparison.OrdinalIgnoreCase) ?? false);
        });
        cache.Set(clave, permitido, TimeSpan.FromMinutes(2));
        return permitido;
    }

    private async Task<IActionResult> Ejecutar(Func<Task<IActionResult>> accion)
    {
        if (!await TieneAccesoAsync())
        {
            return StatusCode(StatusCodes.Status403Forbidden, new
            {
                success = false,
                message = "No tiene acceso a SCTR. Asigne la página /recursoshumanos/sctr al perfil y rol en Seguridad / Menú."
            });
        }

        try
        {
            return await accion();
        }
        catch (SqlException ex) when (ex.Number is >= 53000 and < 54000)
        {
            // Errores de negocio de los SP SCTR (THROW 53xxx): mensaje directo al usuario.
            return BadRequest(new { success = false, message = ex.Message });
        }
        catch (Exception ex)
        {
            logger.LogError(ex, "Error en SCTR personal.");
            return StatusCode(StatusCodes.Status500InternalServerError, new { success = false, message = "No se pudo completar la operación SCTR." });
        }
    }
}
