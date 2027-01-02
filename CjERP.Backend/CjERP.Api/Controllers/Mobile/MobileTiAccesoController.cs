using System.Security.Claims;
using CjERP.Application.Interfaces.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace CjERP.Api.Controllers.Mobile;

/// <summary>
/// Punto de entrada de la app móvil TI (app MOB_TI). El login es el único del sistema (POST /api/auth/login con app = MOB_TI:
/// usuario y clave de dbo.Usuario). Aquí se confirma que el token es de esta app y que el usuario tiene el menú MOB_TI_INICIO.
/// </summary>
[ApiController, Authorize, Route("api/mobile/ti")]
public sealed class MobileTiAccesoController : ControllerBase
{
    private const string App = "MOB_TI";
    private readonly ISegRolMenuPermisoService _permisos;

    public MobileTiAccesoController(ISegRolMenuPermisoService permisos) => _permisos = permisos;

    /// <summary>Opciones del menú principal que puede usar el usuario (Ver individual). Solo informa a la app; la seguridad real está en [RequiereMenu]. No devuelve 403.</summary>
    [HttpGet("menus")]
    public async Task<IActionResult> Menus()
    {
        var idUsuario = User.FindFirstValue("IdUsuario");
        if (string.IsNullOrWhiteSpace(idUsuario) || !string.Equals(User.FindFirstValue("App"), App, StringComparison.OrdinalIgnoreCase))
            return Ok(new { success = true, data = new { estados = false, tareas = false, montos = false } });

        async Task<bool> Ver(string menu) => (await _permisos.ObtenerPermisoIndividualMenuAsync(idUsuario, menu)) is { PuedeVer: true };
        var estados = await Ver("MOB_TI_ESTADOS");
        var tareas = await Ver("MOB_TI_TAREAS");
        var montos = await Ver("MOB_TI_MONTOS");
        return Ok(new { success = true, data = new { estados, tareas, montos } });
    }

    [HttpGet("acceso")]
    public async Task<IActionResult> Acceso()
    {
        var idUsuario = User.FindFirstValue("IdUsuario");
        if (string.IsNullOrWhiteSpace(idUsuario)
            || !string.Equals(User.FindFirstValue("App"), App, StringComparison.OrdinalIgnoreCase)
            || (await _permisos.ObtenerPermisoIndividualMenuAsync(idUsuario, "MOB_TI_INICIO")) is not { PuedeVer: true })
            return StatusCode(StatusCodes.Status403Forbidden, new { success = false, message = "No tiene acceso a la aplicación TI." });

        return Ok(new
        {
            success = true,
            message = "Acceso permitido.",
            data = new
            {
                idUsuario,
                nombreEmpleado = User.FindFirst("NombreEmpleado")?.Value
            }
        });
    }
}
