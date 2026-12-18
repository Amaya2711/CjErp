using System.Security.Claims;
using CjERP.Application.DTOs;
using CjERP.Application.DTOs.Seguridad;
using CjERP.Application.Interfaces.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Caching.Memory;

namespace CjERP.Api.Controllers;

/// <summary>
/// Guia de Remision Electronica remitente (SUNAT), pagina /logistica/gestionequipos/guiaremision. Acceso: tener esa ruta en el menu
/// (permisos desde Seguridad / Menu). Capa delgada sobre <see cref="IGuiaRemisionService"/>.
/// </summary>
[ApiController]
[Route("api/logistica/guias-remision")]
[Authorize]
public sealed class GuiaRemisionController : ControllerBase
{
    private const string RutaMenu = "/logistica/gestionequipos/guiaremision";

    private readonly IGuiaRemisionService _service;
    private readonly ISegMenuService _menus;
    private readonly IMemoryCache _cache;
    private readonly ILogger<GuiaRemisionController> _logger;

    public GuiaRemisionController(IGuiaRemisionService service, ISegMenuService menus, IMemoryCache cache, ILogger<GuiaRemisionController> logger)
    {
        _service = service;
        _menus = menus;
        _cache = cache;
        _logger = logger;
    }

    [HttpGet("configuracion")]
    public Task<IActionResult> Configuracion(CancellationToken ct) => Ejecutar(() => _service.ObtenerConfiguracionAsync(ct), "consultar la configuracion");

    [HttpGet]
    public Task<IActionResult> Listar([FromQuery] string? estado, [FromQuery] string? desde, [FromQuery] string? hasta, CancellationToken ct)
        => Ejecutar(() => _service.ListarAsync(estado, desde, hasta, ct), "listar las guias");

    [HttpGet("{id:int}")]
    public Task<IActionResult> Obtener(int id, CancellationToken ct) => Ejecutar(async () =>
        await _service.ObtenerAsync(id, ct) ?? throw new InvalidOperationException("La guia no existe."), "consultar la guia");

    [HttpPost]
    public Task<IActionResult> Guardar([FromBody] GreGuardarDto dto, CancellationToken ct) => Ejecutar(() => _service.GuardarAsync(dto, UsuarioActual(), ct), "guardar la guia");

    [HttpPost("{id:int}/emitir")]
    public Task<IActionResult> Emitir(int id, CancellationToken ct) => Ejecutar(() => _service.EmitirAsync(id, UsuarioActual(), ct), "emitir la guia");

    [HttpPost("{id:int}/consultar-ticket")]
    public Task<IActionResult> ConsultarTicket(int id, CancellationToken ct) => Ejecutar(() => _service.ConsultarTicketAsync(id, UsuarioActual(), ct), "consultar el ticket");

    [HttpDelete("{id:int}")]
    public Task<IActionResult> Eliminar(int id, CancellationToken ct) => Ejecutar(async () => { await _service.EliminarBorradorAsync(id, UsuarioActual(), ct); return true; }, "eliminar el borrador");

    [HttpGet("{id:int}/xml")]
    public Task<IActionResult> Xml(int id, CancellationToken ct) => Descargar(() => _service.ObtenerXmlAsync(id, ct), "descargar el XML");

    [HttpGet("{id:int}/cdr")]
    public Task<IActionResult> Cdr(int id, CancellationToken ct) => Descargar(() => _service.ObtenerCdrAsync(id, ct), "descargar el CDR");

    [HttpGet("{id:int}/pdf")]
    public Task<IActionResult> Pdf(int id, CancellationToken ct) => Descargar(() => _service.ObtenerPdfAsync(id, ct), "generar el PDF");

    private async Task<IActionResult> Ejecutar<T>(Func<Task<T>> accion, string descripcion)
    {
        if (!await TieneAccesoAsync()) return Forbid();
        try
        {
            return Ok(new { success = true, message = "ok", data = await accion() });
        }
        catch (InvalidOperationException ex)
        {
            return BadRequest(new { success = false, message = ex.Message });
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "[GuiaRemision] Error al {Accion}.", descripcion);
            return StatusCode(500, new { success = false, message = $"No se pudo {descripcion}." });
        }
    }

    private async Task<IActionResult> Descargar(Func<Task<GreArchivoDto>> accion, string descripcion)
    {
        if (!await TieneAccesoAsync()) return Forbid();
        try
        {
            var a = await accion();
            return File(a.Contenido, a.ContentType, a.NombreArchivo);
        }
        catch (InvalidOperationException ex)
        {
            return BadRequest(new { success = false, message = ex.Message });
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "[GuiaRemision] Error al {Accion}.", descripcion);
            return StatusCode(500, new { success = false, message = $"No se pudo {descripcion}." });
        }
    }

    private string UsuarioActual() =>
        User.FindFirstValue("IdUsuario") ?? User.FindFirstValue(ClaimTypes.Name) ?? User.Identity?.Name ?? "SISTEMA";

    private async Task<bool> TieneAccesoAsync()
    {
        var usuario = UsuarioActual();
        var clave = $"gre:acceso:{usuario.ToUpperInvariant()}";
        if (_cache.TryGetValue(clave, out bool permitido)) return permitido;

        static bool EsRuta(MenuDto o) => string.Equals(o.Ruta?.Trim().TrimEnd('/'), RutaMenu, StringComparison.OrdinalIgnoreCase);
        permitido = (await _menus.ListarMenuDinamicoAsync(usuario, null, null)).Any(EsRuta);
        if (!permitido) permitido = (await _menus.ListarPorUsuarioAsync(usuario)).Any(EsRuta);

        _cache.Set(clave, permitido, TimeSpan.FromMinutes(2));
        return permitido;
    }
}
