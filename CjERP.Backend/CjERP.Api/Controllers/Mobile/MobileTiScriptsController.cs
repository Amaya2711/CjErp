using System.Security.Claims;
using CjERP.Api.Authorization;
using CjERP.Application.DTOs;
using CjERP.Application.Interfaces.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace CjERP.Api.Controllers.Mobile;

/// <summary>
/// Acciones de soporte de la app móvil TI (app MOB_TI). Capa delgada: la regla vive en <see cref="ITiScriptsService"/>.
/// Permisos INDIVIDUALES por empleado (Seguridad / Permisos de acciones): Ver = consultar; Ejecutar = modificar.
/// Menús: MOB_TI_ESTADOS (cambiar estado de Planilla), MOB_TI_TAREAS (crear tareas), MOB_TI_MONTOS (corregir montos de Planilla).
/// </summary>
[ApiController, Authorize, Route("api/mobile/ti/scripts")]
public sealed class MobileTiScriptsController : ControllerBase
{
    private const string App = "MOB_TI";
    private readonly ITiScriptsService _service;

    public MobileTiScriptsController(ITiScriptsService service) => _service = service;

    private string Usuario => User.FindFirstValue("IdUsuario") ?? "TI";

    private IActionResult Negocio(InvalidOperationException ex) => BadRequest(new { success = false, message = ex.Message });

    [HttpGet("planilla/{correlativo:decimal}")]
    public async Task<IActionResult> BuscarPlanilla(decimal correlativo, CancellationToken ct)
    {
        // Lo consultan las pantallas de estados y de montos: basta el Ver de cualquiera de las dos.
        if (!await TieneAlgunoAsync(ct)) return Forbid403();
        try { return Ok(new { success = true, data = await _service.BuscarPlanillaAsync(correlativo, ct) }); }
        catch (InvalidOperationException ex) { return Negocio(ex); }
    }

    // ---- estados
    [HttpGet("estados/catalogo"), RequiereMenu(App, "MOB_TI_ESTADOS", MenuAccion.Ver)]
    public async Task<IActionResult> CatalogoEstados(CancellationToken ct) => Ok(new { success = true, data = await _service.ListarEstadosAsync(ct) });

    [HttpPost("estados/cambiar"), RequiereMenu(App, "MOB_TI_ESTADOS", MenuAccion.Editar)]
    public async Task<IActionResult> CambiarEstado([FromBody] TiCambiarEstadoRequest request, CancellationToken ct)
    {
        try
        {
            var data = await _service.CambiarEstadoAsync(request, Usuario, ct);
            return Ok(new { success = true, message = $"{data.Count(d => d.Ok)} de {data.Count} registros actualizados.", data });
        }
        catch (InvalidOperationException ex) { return Negocio(ex); }
    }

    // ---- tareas
    [HttpGet("tareas"), RequiereMenu(App, "MOB_TI_TAREAS", MenuAccion.Ver)]
    public async Task<IActionResult> ListarTareas(CancellationToken ct) => Ok(new { success = true, data = await _service.ListarTareasAsync(ct) });

    [HttpPost("tareas"), RequiereMenu(App, "MOB_TI_TAREAS", MenuAccion.Editar)]
    public async Task<IActionResult> CrearTarea([FromBody] TiCrearTareaRequest request, CancellationToken ct)
    {
        try { return Ok(new { success = true, message = "Tarea creada.", data = await _service.CrearTareaAsync(request.Nombre ?? string.Empty, Usuario, ct) }); }
        catch (InvalidOperationException ex) { return Negocio(ex); }
    }

    // ---- montos
    [HttpPost("montos"), RequiereMenu(App, "MOB_TI_MONTOS", MenuAccion.Editar)]
    public async Task<IActionResult> ModificarMontos([FromBody] TiModificarMontosRequest request, CancellationToken ct)
    {
        try
        {
            var data = await _service.ModificarMontosAsync(request, Usuario, ct);
            return Ok(new { success = true, message = data.Aplicado ? "Montos actualizados." : "Revise las advertencias y confirme para aplicar.", data });
        }
        catch (InvalidOperationException ex) { return Negocio(ex); }
    }

    private ObjectResult Forbid403() => StatusCode(StatusCodes.Status403Forbidden, new { success = false, message = "No tiene permiso para esta operación." });

    private async Task<bool> TieneAlgunoAsync(CancellationToken ct)
    {
        var permisos = HttpContext.RequestServices.GetRequiredService<ISegRolMenuPermisoService>();
        var idUsuario = User.FindFirstValue("IdUsuario");
        if (string.IsNullOrWhiteSpace(idUsuario) || !string.Equals(User.FindFirstValue("App"), App, StringComparison.OrdinalIgnoreCase)) return false;
        foreach (var menu in new[] { "MOB_TI_ESTADOS", "MOB_TI_MONTOS" })
            if ((await permisos.ObtenerPermisoIndividualMenuAsync(idUsuario, menu)) is { PuedeVer: true }) return true;
        return false;
    }
}
