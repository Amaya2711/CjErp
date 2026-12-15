using System.Security.Claims;
using CjERP.Api.Services;
using CjERP.Application.Interfaces.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.SqlClient;
using Microsoft.Extensions.Caching.Memory;

namespace CjERP.Api.Controllers;

/// <summary>
/// Imagen del DNI de cualquier EmpleadoCj (propio, externo o contrata). Acceso: JWT + alguna de las pantallas de empleados
/// en el menú del usuario (el DNI es dato sensible). Archivo en SharePoint ...APLICATIVOS EXTERNOS/DNI.
/// </summary>
[ApiController]
[Authorize]
[Route("api/empleados/{idEmpleado:int}/dni")]
public sealed class EmpleadoDniController(
    IEmpleadoDniService service,
    ISegMenuService menus,
    IMemoryCache cache,
    ILogger<EmpleadoDniController> logger) : ControllerBase
{
    private static readonly string[] RutasPermitidas =
    {
        "/mantenimiento/empleados", "/mantenimiento/externo", "/mantenimiento/mantenimiento/m_empleado",
        "/recursoshumanos/ficha", "/recursoshumanos/sctr"
    };

    [HttpGet]
    public Task<IActionResult> Obtener(int idEmpleado, CancellationToken ct) =>
        Ejecutar(async () =>
        {
            var estado = await service.ObtenerAsync(idEmpleado, ct);
            return estado is null
                ? NotFound(new { success = false, message = "El empleado no existe." })
                : Ok(new { success = true, data = new { estado.IdEmpleado, estado.TieneFrente, estado.TieneReverso } });
        });

    public sealed class SubirDniRequest
    {
        public string Lado { get; set; } = string.Empty;
        public IFormFile? Archivo { get; set; }
    }

    [HttpPost]
    [Consumes("multipart/form-data")]
    [RequestSizeLimit(10_000_000)]
    public Task<IActionResult> Subir(int idEmpleado, [FromForm] SubirDniRequest request, CancellationToken ct) =>
        Ejecutar(async () =>
        {
            var usuario = UsuarioActual();
            if (usuario is null) return StatusCode(StatusCodes.Status403Forbidden, new { success = false, message = "No se pudo identificar al usuario." });
            if (request.Archivo is null)
                return BadRequest(new { success = false, message = "Debe adjuntar el archivo del DNI." });
            var e = await service.SubirAsync(idEmpleado, request.Lado, request.Archivo, usuario, ct);
            return Ok(new { success = true, message = "DNI cargado correctamente.", data = new { e.IdEmpleado, e.TieneFrente, e.TieneReverso } });
        });

    [HttpGet("archivo")]
    public Task<IActionResult> Archivo(int idEmpleado, [FromQuery] string lado, CancellationToken ct) =>
        Ejecutar(async () =>
        {
            var r = await service.DescargarAsync(idEmpleado, lado, ct);
            return r is null
                ? NotFound(new { success = false, message = "No hay imagen de DNI cargada para ese lado." })
                : File(r.Value.Contenido, r.Value.ContentType);
        });

    private string? UsuarioActual()
    {
        var usuario = User.FindFirstValue("IdUsuario") ?? User.FindFirstValue(ClaimTypes.Name);
        return string.IsNullOrWhiteSpace(usuario) ? null : usuario.Trim();
    }

    private async Task<bool> TieneAccesoAsync()
    {
        var usuario = UsuarioActual();
        if (usuario is null) return false;
        var clave = $"empleadodni:acceso:{usuario.ToUpperInvariant()}";
        if (cache.TryGetValue(clave, out bool permitido)) return permitido;
        var opciones = await menus.ListarPorUsuarioAsync(usuario);
        permitido = opciones.Any(o =>
        {
            var ruta = o.Ruta?.Trim().TrimEnd('/');
            return ruta is not null && RutasPermitidas.Any(r =>
                string.Equals(ruta, r, StringComparison.OrdinalIgnoreCase) || ruta.StartsWith(r + "/", StringComparison.OrdinalIgnoreCase));
        });
        cache.Set(clave, permitido, TimeSpan.FromMinutes(2));
        return permitido;
    }

    private async Task<IActionResult> Ejecutar(Func<Task<IActionResult>> accion)
    {
        if (!await TieneAccesoAsync())
            return StatusCode(StatusCodes.Status403Forbidden, new { success = false, message = "No tiene acceso a los datos de empleados." });
        try
        {
            return await accion();
        }
        catch (InvalidOperationException ex)
        {
            return BadRequest(new { success = false, message = ex.Message });
        }
        catch (SqlException ex) when (ex.Number is >= 53000 and < 54000)
        {
            return BadRequest(new { success = false, message = ex.Message });
        }
        catch (SqlException ex) when (ex.Number == 207)
        {
            return StatusCode(StatusCodes.Status500InternalServerError, new { success = false, message = "Falta la columna EmpleadoCj.DniImg: ejecute Database/Recursoshumanos/20_EmpleadoCj_DniImg.sql." });
        }
        catch (Exception ex)
        {
            logger.LogError(ex, "Error en DNI de empleado.");
            return StatusCode(StatusCodes.Status500InternalServerError, new { success = false, message = "No se pudo completar la operación del DNI." });
        }
    }
}
