using System.Security.Claims;
using CjERP.Api.Authorization;
using CjERP.Application.Interfaces.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace CjERP.Api.Controllers.Mobile;

/// <summary>
/// Punto de entrada de la app móvil de logística. Solo confirma que el usuario autenticado
/// (app MOB_LOGISTICA) tiene permiso sobre el menú MOB_LOG_DESPACHOS. Los endpoints de
/// despacho se agregan aquí con [RequiereMenu] cuando se defina el flujo.
/// </summary>
[ApiController, Authorize, Route("api/mobile/logistica")]
public sealed class MobileLogisticaAccesoController : ControllerBase
{
    private const string App = "MOB_LOGISTICA";
    private readonly ISegRolMenuPermisoService _permisos;

    public MobileLogisticaAccesoController(ISegRolMenuPermisoService permisos) => _permisos = permisos;

    /// <summary>
    /// Qué opciones del menú principal puede usar el usuario (Ver sobre MOB_LOG_DESPACHOS / MOB_LOG_ENVIOS en alguno de sus roles de la app).
    /// Solo informa a la app para ocultar opciones; la seguridad real sigue en [RequiereMenu] de cada endpoint. No devuelve 403.
    /// </summary>
    [HttpGet("menus")]
    public async Task<IActionResult> Menus()
    {
        var idUsuario = User.FindFirstValue("IdUsuario");
        if (!string.Equals(User.FindFirstValue("App"), App, StringComparison.OrdinalIgnoreCase) || string.IsNullOrWhiteSpace(idUsuario))
            return Ok(new { success = true, data = new { despachos = false, envios = false, excedentes = false, recojer = false } });

        var acceso = await _permisos.ObtenerAccesoUsuarioAsync(idUsuario, App);
        var despachos = false;
        var envios = false;
        var excedentes = false;
        var recojer = false;
        // El rol solo da pertenencia a la app; cada opcion (MOB_LOG_*) la da el permiso individual por empleado
        // (Seguridad / Permisos de acciones), igual que en [RequiereMenu].
        if (acceso.Activo && acceso.Roles.Count > 0)
        {
            despachos = (await _permisos.ObtenerPermisoIndividualMenuAsync(idUsuario, "MOB_LOG_DESPACHOS")) is { PuedeVer: true };
            envios = (await _permisos.ObtenerPermisoIndividualMenuAsync(idUsuario, "MOB_LOG_ENVIOS")) is { PuedeVer: true };
            excedentes = (await _permisos.ObtenerPermisoIndividualMenuAsync(idUsuario, "MOB_LOG_EXCEDENTES")) is { PuedeVer: true };
            recojer = (await _permisos.ObtenerPermisoIndividualMenuAsync(idUsuario, "MOB_LOG_RECOJER")) is { PuedeVer: true };
        }
        return Ok(new { success = true, data = new { despachos, envios, excedentes, recojer } });
    }

    [HttpGet("acceso")]
    public async Task<IActionResult> Acceso()
    {
        // Basta con tener alguna opcion de logistica (despachos o envios) por permiso individual.
        var idUsuario = User.FindFirstValue("IdUsuario");
        if (string.IsNullOrWhiteSpace(idUsuario)
            || !string.Equals(User.FindFirstValue("App"), App, StringComparison.OrdinalIgnoreCase)
            || ((await _permisos.ObtenerPermisoIndividualMenuAsync(idUsuario, "MOB_LOG_DESPACHOS")) is not { PuedeVer: true }
                && (await _permisos.ObtenerPermisoIndividualMenuAsync(idUsuario, "MOB_LOG_ENVIOS")) is not { PuedeVer: true }
                && (await _permisos.ObtenerPermisoIndividualMenuAsync(idUsuario, "MOB_LOG_EXCEDENTES")) is not { PuedeVer: true }
                && (await _permisos.ObtenerPermisoIndividualMenuAsync(idUsuario, "MOB_LOG_RECOJER")) is not { PuedeVer: true }))
            return StatusCode(StatusCodes.Status403Forbidden, new { success = false, message = "No tiene ninguna opción de logística asignada." });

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
