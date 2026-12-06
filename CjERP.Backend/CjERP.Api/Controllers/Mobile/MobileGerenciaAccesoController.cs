using System.Security.Claims;
using CjERP.Application.Interfaces.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace CjERP.Api.Controllers.Mobile;

/// <summary>
/// Punto de entrada de la app móvil Gerencia (app MOB_GERENCIA). Informa qué opciones del menú principal puede usar el usuario.
/// Igual que logística, el rol solo da pertenencia a la app; cada opción (MOB_GER_*) la da el permiso INDIVIDUAL por empleado
/// (Seguridad / Permisos de acciones). No todos los usuarios de la app ven todas las opciones.
/// </summary>
[ApiController, Authorize, Route("api/mobile/gerencia")]
public sealed class MobileGerenciaAccesoController : ControllerBase
{
    private const string App = "MOB_GERENCIA";
    private readonly ISegRolMenuPermisoService _permisos;

    public MobileGerenciaAccesoController(ISegRolMenuPermisoService permisos) => _permisos = permisos;

    /// <summary>
    /// Opciones visibles del menú principal (Ver sobre MOB_GER_APROBAR / REAPROBAR / HORMIGA / FICTICIO) y si puede ejecutar acciones (aprobar, rechazar, observar).
    /// Solo informa a la app para ocultar opciones; la seguridad real sigue en [RequiereMenu] de cada endpoint. No devuelve 403.
    /// </summary>
    [HttpGet("menus")]
    public async Task<IActionResult> Menus()
    {
        var vacio = new { aprobar = false, reaprobar = false, hormiga = false, ficticio = false, puedeEjecutarAprobar = false, puedeEjecutarReaprobar = false, puedeEjecutarHormiga = false, puedeEjecutarFicticio = false };
        var idUsuario = User.FindFirstValue("IdUsuario");
        if (!string.Equals(User.FindFirstValue("App"), App, StringComparison.OrdinalIgnoreCase) || string.IsNullOrWhiteSpace(idUsuario))
            return Ok(new { success = true, data = vacio });

        var acceso = await _permisos.ObtenerAccesoUsuarioAsync(idUsuario, App);
        if (!acceso.Activo || acceso.Roles.Count == 0)
            return Ok(new { success = true, data = vacio });

        var aprobar = await _permisos.ObtenerPermisoIndividualMenuAsync(idUsuario, "MOB_GER_APROBAR");
        var reaprobar = await _permisos.ObtenerPermisoIndividualMenuAsync(idUsuario, "MOB_GER_REAPROBAR");
        var hormiga = await _permisos.ObtenerPermisoIndividualMenuAsync(idUsuario, "MOB_GER_HORMIGA");
        var ficticio = await _permisos.ObtenerPermisoIndividualMenuAsync(idUsuario, "MOB_GER_FICTICIO");
        return Ok(new
        {
            success = true,
            data = new
            {
                aprobar = aprobar is { PuedeVer: true },
                reaprobar = reaprobar is { PuedeVer: true },
                puedeEjecutarAprobar = aprobar is { PuedeVer: true, PuedeEjecutar: true },
                hormiga = hormiga is { PuedeVer: true },
                ficticio = ficticio is { PuedeVer: true },
                puedeEjecutarReaprobar = reaprobar is { PuedeVer: true, PuedeEjecutar: true },
                puedeEjecutarHormiga = hormiga is { PuedeVer: true, PuedeEjecutar: true },
                puedeEjecutarFicticio = ficticio is { PuedeVer: true, PuedeEjecutar: true },
            }
        });
    }

    /// <summary>Basta con tener alguna opción de Gerencia asignada por permiso individual.</summary>
    [HttpGet("acceso")]
    public async Task<IActionResult> Acceso()
    {
        var idUsuario = User.FindFirstValue("IdUsuario");
        if (string.IsNullOrWhiteSpace(idUsuario)
            || !string.Equals(User.FindFirstValue("App"), App, StringComparison.OrdinalIgnoreCase)
            || ((await _permisos.ObtenerPermisoIndividualMenuAsync(idUsuario, "MOB_GER_APROBAR")) is not { PuedeVer: true }
                && (await _permisos.ObtenerPermisoIndividualMenuAsync(idUsuario, "MOB_GER_REAPROBAR")) is not { PuedeVer: true }
                && (await _permisos.ObtenerPermisoIndividualMenuAsync(idUsuario, "MOB_GER_HORMIGA")) is not { PuedeVer: true }
                && (await _permisos.ObtenerPermisoIndividualMenuAsync(idUsuario, "MOB_GER_FICTICIO")) is not { PuedeVer: true }))
            return StatusCode(StatusCodes.Status403Forbidden, new { success = false, message = "No tiene ninguna opción de Gerencia asignada." });

        return Ok(new
        {
            success = true,
            message = "Acceso permitido.",
            data = new
            {
                idUsuario = User.FindFirst("IdUsuario")?.Value,
                nombreEmpleado = User.FindFirst("NombreEmpleado")?.Value
            }
        });
    }
}
