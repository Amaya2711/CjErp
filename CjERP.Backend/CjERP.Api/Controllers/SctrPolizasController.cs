using System.Security.Claims;
using CjERP.Application.DTOs;
using CjERP.Application.Interfaces.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.SqlClient;
using Microsoft.Extensions.Caching.Memory;

namespace CjERP.Api.Controllers;

/// <summary>
/// SCTR - pestaña Pólizas de /recursoshumanos/sctr. Se asegura a empleados, externos (EmpleadoCj) y contratas (ContrataPersona)
/// siempre que estén ACTIVOS y tengan el DNI (frente y reverso) cargado. Acceso: JWT + la ruta /recursoshumanos/sctr en el menú
/// del usuario (mismo criterio que SctrPersonalController).
/// </summary>
[ApiController]
[Authorize]
[Route("api/admin/sctr/polizas")]
public sealed class SctrPolizasController(
    ISctrPolizaService service,
    ISegMenuService menus,
    IMemoryCache cache,
    ILogger<SctrPolizasController> logger) : ControllerBase
{
    private const string RutaMenu = "/recursoshumanos/sctr";

    [HttpGet]
    public Task<IActionResult> Listar([FromQuery] string? estado, CancellationToken ct) =>
        Ejecutar(async () => Ok(new { success = true, data = await service.ListarAsync(estado, ct) }));

    [HttpGet("asegurables")]
    public Task<IActionResult> Asegurables([FromQuery] string? tipoPersonal, [FromQuery] string? busqueda, [FromQuery] int? idPoliza, CancellationToken ct) =>
        Ejecutar(async () => Ok(new { success = true, data = await service.ListarAsegurablesAsync(tipoPersonal, busqueda, idPoliza, ct) }));

    [HttpGet("{id:int}")]
    public Task<IActionResult> Obtener(int id, CancellationToken ct) =>
        Ejecutar(async () =>
        {
            var item = await service.ObtenerAsync(id, ct);
            return item is null ? NotFound(new { success = false, message = "La póliza no existe." }) : Ok(new { success = true, data = item });
        });

    [HttpPost]
    public Task<IActionResult> Crear([FromBody] SctrPolizaGuardarDto request, CancellationToken ct) =>
        Ejecutar(async () =>
        {
            var usuario = UsuarioActual();
            if (usuario is null) return Prohibido();
            return Ok(new { success = true, message = "Póliza creada correctamente.", data = await service.CrearAsync(request, usuario, ct) });
        });

    [HttpPut("{id:int}")]
    public Task<IActionResult> Actualizar(int id, [FromBody] SctrPolizaGuardarDto request, CancellationToken ct) =>
        Ejecutar(async () =>
        {
            var usuario = UsuarioActual();
            if (usuario is null) return Prohibido();
            var item = await service.ActualizarAsync(id, request, usuario, ct);
            return item is null ? NotFound(new { success = false, message = "La póliza no existe." }) : Ok(new { success = true, message = "Póliza actualizada correctamente.", data = item });
        });

    [HttpPost("{id:int}/anular")]
    public Task<IActionResult> Anular(int id, CancellationToken ct) =>
        Ejecutar(async () =>
        {
            var usuario = UsuarioActual();
            if (usuario is null) return Prohibido();
            return await service.AnularAsync(id, usuario, ct)
                ? Ok(new { success = true, message = "Póliza anulada." })
                : NotFound(new { success = false, message = "La póliza no existe." });
        });

    [HttpGet("{id:int}/asegurados")]
    public Task<IActionResult> Asegurados(int id, CancellationToken ct) =>
        Ejecutar(async () => Ok(new { success = true, data = await service.ListarAseguradosAsync(id, ct) }));

    [HttpPost("{id:int}/asegurados")]
    public Task<IActionResult> AgregarAsegurados(int id, [FromBody] SctrAgregarAseguradosDto request, CancellationToken ct) =>
        Ejecutar(async () =>
        {
            var usuario = UsuarioActual();
            if (usuario is null) return Prohibido();
            var r = await service.AgregarAseguradosAsync(id, request, usuario, ct);
            return Ok(new
            {
                success = true,
                message = r.Omitidos.Count == 0 ? $"Se agregaron {r.Agregados} asegurado(s)." : $"Se agregaron {r.Agregados}; {r.Omitidos.Count} omitido(s).",
                data = r
            });
        });

    [HttpDelete("{id:int}/asegurados/{idSctrPolizaEmpleado:int}")]
    public Task<IActionResult> QuitarAsegurado(int id, int idSctrPolizaEmpleado, CancellationToken ct) =>
        Ejecutar(async () =>
        {
            var usuario = UsuarioActual();
            if (usuario is null) return Prohibido();
            return await service.QuitarAseguradoAsync(id, idSctrPolizaEmpleado, usuario, ct)
                ? Ok(new { success = true, message = "Asegurado quitado de la póliza." })
                : NotFound(new { success = false, message = "El asegurado no existe o ya estaba anulado." });
        });

    private IActionResult Prohibido() =>
        StatusCode(StatusCodes.Status403Forbidden, new { success = false, message = "No se pudo identificar al usuario." });

    private string? UsuarioActual()
    {
        var usuario = User.FindFirstValue("IdUsuario") ?? User.FindFirstValue(ClaimTypes.Name);
        return string.IsNullOrWhiteSpace(usuario) ? null : usuario.Trim();
    }

    private async Task<bool> TieneAccesoAsync()
    {
        var usuario = UsuarioActual();
        if (usuario is null) return false;

        var clave = $"sctr:acceso:{usuario.ToUpperInvariant()}";
        if (cache.TryGetValue(clave, out bool permitido)) return permitido;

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
        catch (InvalidOperationException ex)
        {
            return BadRequest(new { success = false, message = ex.Message });
        }
        catch (SqlException ex) when (ex.Number is 208 or 207)
        {
            logger.LogError(ex, "Faltan objetos de BD de pólizas SCTR.");
            return StatusCode(StatusCodes.Status500InternalServerError, new
            {
                success = false,
                message = "Faltan objetos en la BD: ejecute Recursoshumanos/20 y 22 y Mantenimiento/12."
            });
        }
        catch (Exception ex)
        {
            logger.LogError(ex, "Error en pólizas SCTR.");
            return StatusCode(StatusCodes.Status500InternalServerError, new { success = false, message = "No se pudo completar la operación de pólizas." });
        }
    }
}
