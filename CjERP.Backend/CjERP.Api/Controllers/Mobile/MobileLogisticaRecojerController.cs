using System.Security.Claims;
using CjERP.Api.Authorization;
using CjERP.Api.Configuration;
using CjERP.Api.Services;
using CjERP.Application.DTOs;
using CjERP.Application.Interfaces;
using CjERP.Application.Interfaces.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Options;

namespace CjERP.Api.Controllers.Mobile;

/// <summary>
/// App móvil de logística: etapa «Recojer» (conformidad del recojo del excedente: 28 → 19, retorno al stock disponible). Capa delgada: la regla
/// vive en <see cref="ILogisticaEquiposService"/> y en los SP de Database/Logistica/38. Permisos: menú MOB_LOG_RECOJER por empleado
/// (Seguridad / Permisos de acciones): Ver = consultar y ver fotos; Ejecutar = registrar.
/// </summary>
[ApiController, Authorize, Route("api/mobile/logistica/recojer")]
public sealed class MobileLogisticaRecojerController : ControllerBase
{
    private const string App = "MOB_LOGISTICA";
    private const string Menu = "MOB_LOG_RECOJER";
    private static readonly string[] CarpetasPermitidas = { "excedentes", "envios", "despachos" };

    private readonly ILogisticaEquiposService _service;
    private readonly ILookupService _lookup;
    private readonly ISharePointCommercialUploadService _uploads;
    private readonly IGestorArchivoLegacyService _gestorAntiguo;
    private readonly SharePointOptions _sharePoint;
    private readonly ILogger<MobileLogisticaRecojerController> _logger;

    public MobileLogisticaRecojerController(
        ILogisticaEquiposService service,
        ILookupService lookup,
        ISharePointCommercialUploadService uploads,
        IGestorArchivoLegacyService gestorAntiguo,
        IOptions<SharePointOptions> sharePoint,
        ILogger<MobileLogisticaRecojerController> logger)
    {
        _service = service;
        _lookup = lookup;
        _uploads = uploads;
        _gestorAntiguo = gestorAntiguo;
        _sharePoint = sharePoint.Value;
        _logger = logger;
    }

    /// <summary>Líneas en recojo de excedentes (estado 28), con filtros por solicitud(es) y relación cliente-proyecto-site.</summary>
    [HttpGet]
    [RequiereMenu(App, Menu, MenuAccion.Ver)]
    public Task<IActionResult> Consultar([FromQuery] LogisticaEnvioConsultaDto consulta, CancellationToken ct)
        => Ejecutar(async () => await _service.ConsultarRecojerAsync(consulta, ct), "consultar los recojos pendientes");

    /// <summary>Relaciones cliente-proyecto-site para el filtro (mismo catálogo del ERP web).</summary>
    [HttpGet("filtros")]
    [RequiereMenu(App, Menu, MenuAccion.Ver)]
    [ResponseCache(Duration = 300, Location = ResponseCacheLocation.Client)]
    public Task<IActionResult> Filtros(CancellationToken ct)
        => Ejecutar(async () =>
        {
            var todos = await _lookup.ListarFiltrosOperativosAsync(ct);
            return todos.Select(f => new
            {
                filtroKey = f.FiltroKey,
                idCliente = f.idCliente,
                idProyecto = f.idProyecto,
                idSite = f.idSite,
                correlativo = f.correlativo,
                nroInterno = f.nroInterno,
                nombreCliente = f.nombreCliente?.Trim(),
                nombreProyecto = f.nombreProyecto?.Trim(),
                nombreSite = f.nombreSite?.Trim(),
            }).ToList();
        }, "consultar los filtros");

    /// <summary>Devuelve una imagen de logística (código numérico = gestor del sistema ANTIGUO; ruta con carpeta = SharePoint). Cabecera X-Origen-Imagen.</summary>
    [HttpGet("imagen")]
    [RequiereMenu(App, Menu, MenuAccion.Ver)]
    public async Task<IActionResult> Imagen([FromQuery(Name = "ref")] string? referencia, CancellationToken ct)
    {
        var origen = LogisticaImagenOrigen.Detectar(referencia);
        if (origen is null)
            return BadRequest(new { success = false, message = "No hay imagen registrada." });
        var r = referencia!.Trim();

        Response.Headers["Access-Control-Expose-Headers"] = "X-Origen-Imagen";
        Response.Headers["X-Origen-Imagen"] = origen;

        try
        {
            if (origen == LogisticaImagenOrigen.Antiguo)
            {
                var archivo = await _gestorAntiguo.DescargarAsync(r, ct);
                if (archivo is null)
                    return NotFound(new { success = false, message = "El gestor del sistema antiguo no tiene esa imagen." });
                return File(archivo.Contenido, archivo.ContentType);
            }

            if (!RutaSharePointPermitida(r))
                return BadRequest(new { success = false, message = "La ruta de la imagen no es válida." });

            var bytes = await _uploads.DownloadFileAsync(r, ct);
            return File(bytes, TipoContenido(r));
        }
        catch (FormatException)
        {
            return StatusCode(502, new { success = false, message = "El gestor antiguo devolvió un archivo inválido." });
        }
        catch (InvalidOperationException ex)
        {
            return NotFound(new { success = false, message = ex.Message });
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException && !ct.IsCancellationRequested)
        {
            _logger.LogWarning(ex, "[MobileLogisticaRecojer] No se pudo recuperar la imagen {Referencia} ({Origen}).", r, origen);
            return StatusCode(502, new { success = false, message = $"No se pudo recuperar la imagen del sistema {(origen == LogisticaImagenOrigen.Antiguo ? "antiguo" : "nuevo")}." });
        }
    }

    public class SubirImagenRecojerRequest
    {
        public IFormFile? Archivo { get; set; }
        /// <summary>Solicitud y posición de la línea: la imagen es la FOTO del recojo de esa línea (RECO_solicitud_posicion_id). Sin ellas, es la foto general.</summary>
        public string? NroSolicitud { get; set; }
        public string? Posicion { get; set; }
    }

    /// <summary>Sube la foto del recojo (de una línea o general) a SharePoint y devuelve la ruta para el registro (DetSolicitud.ImagenRecojo, 300 caracteres).</summary>
    [HttpPost("imagen")]
    [RequiereMenu(App, Menu, MenuAccion.Editar)]
    [RequestSizeLimit(10_000_000)]
    public async Task<IActionResult> SubirImagen([FromForm] SubirImagenRecojerRequest request, CancellationToken ct)
    {
        if (request.Archivo is null)
            return BadRequest(new { success = false, message = "Debe tomar o seleccionar la foto del recojo." });
        var nroSolicitud = request.NroSolicitud?.Trim();
        var posicion = request.Posicion?.Trim();
        string nombreBase;
        string referencia;
        if (!string.IsNullOrEmpty(nroSolicitud) || !string.IsNullOrEmpty(posicion))
        {
            if (string.IsNullOrEmpty(nroSolicitud) || string.IsNullOrEmpty(posicion)
                || !System.Text.RegularExpressions.Regex.IsMatch(nroSolicitud, "^[A-Za-z0-9-]{1,20}$")
                || !System.Text.RegularExpressions.Regex.IsMatch(posicion, "^[A-Za-z0-9-]{1,10}$"))
                return BadRequest(new { success = false, message = "Solicitud o posición no válidas para la foto del recojo." });
            referencia = nroSolicitud;
            nombreBase = $"RECO_{nroSolicitud}_{posicion}_{Guid.NewGuid().ToString("N")[..8]}";
        }
        else
        {
            referencia = DateTime.UtcNow.ToString("yyyyMMddHHmmss");
            nombreBase = $"RECO_{referencia}_{Guid.NewGuid().ToString("N")[..8]}";
        }

        var clave = CarpetasPermitidas.FirstOrDefault(k => _sharePoint.FolderPaths.ContainsKey(k));
        if (clave is null)
            return BadRequest(new { success = false, message = "Falta configurar SharePoint:FolderPaths:excedentes en el servidor." });

        try
        {
            var resultado = await _uploads.UploadExpenseInvoiceAsync(
                request.Archivo,
                new ExpenseInvoiceUploadContext(null, referencia, null, ResolveUsuario(), null, clave, "recojer", nombreBase),
                ct);

            if (resultado.StoragePath.Length > 300)
                return BadRequest(new { success = false, message = "La ruta de la imagen supera los 300 caracteres que admite ImagenRecojo." });

            return Ok(new
            {
                success = true,
                message = "Imagen cargada correctamente.",
                data = new { fileName = resultado.FileName, fileUrl = resultado.FileUrl, storagePath = resultado.StoragePath }
            });
        }
        catch (InvalidOperationException ex)
        {
            return BadRequest(new { success = false, message = ex.Message });
        }
    }

    /// <summary>Da la conformidad del recojo de las líneas indicadas (28 → 19) y devuelve el excedente al stock disponible.</summary>
    [HttpPost("registrar")]
    [RequiereMenu(App, Menu, MenuAccion.Editar)]
    public Task<IActionResult> Registrar([FromBody] LogisticaRecojerGrabarDto request, CancellationToken ct)
        => Ejecutar(async () => await _service.GrabarRecojerAsync(request, ResolveUsuario(), ResolveIdEmpleadoCj(), ct), "registrar el recojo");

    private async Task<IActionResult> Ejecutar<T>(Func<Task<T>> accion, string descripcion)
    {
        try
        {
            var data = await accion();
            return Ok(new { success = true, message = "ok", data });
        }
        catch (InvalidOperationException ex)
        {
            return BadRequest(new { success = false, message = ex.Message });
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "[MobileLogisticaRecojer] Error al {Accion}.", descripcion);
            return StatusCode(500, new { success = false, message = $"No se pudo {descripcion}." });
        }
    }

    /// <summary>Solo se sirven archivos de SharePoint dentro de las carpetas de logística, sin rutas relativas.</summary>
    private bool RutaSharePointPermitida(string ruta)
    {
        if (ruta.Contains("..", StringComparison.Ordinal) || ruta.StartsWith('/') || ruta.Contains("://", StringComparison.Ordinal) || ruta.Contains('\\'))
            return false;
        var primera = ruta.Split('/', StringSplitOptions.RemoveEmptyEntries).FirstOrDefault();
        if (string.IsNullOrEmpty(primera)) return false;
        return CarpetasPermitidas
            .Where(k => _sharePoint.FolderPaths.ContainsKey(k))
            .Select(k => _sharePoint.FolderPaths[k].Trim('/').Split('/', StringSplitOptions.RemoveEmptyEntries).FirstOrDefault())
            .Any(carpeta => string.Equals(carpeta, primera, StringComparison.OrdinalIgnoreCase));
    }

    private static string TipoContenido(string ruta) => Path.GetExtension(ruta).ToLowerInvariant() switch
    {
        ".jpg" or ".jpeg" => "image/jpeg",
        ".png" => "image/png",
        ".gif" => "image/gif",
        ".webp" => "image/webp",
        ".pdf" => "application/pdf",
        _ => "application/octet-stream",
    };

    /// <summary>El sistema antiguo guarda el usuario con un máximo de 10 caracteres.</summary>
    private string ResolveUsuario()
    {
        var usuario = User.FindFirstValue("IdUsuario") ?? User.FindFirstValue(ClaimTypes.Name) ?? User.Identity?.Name ?? "sistema";
        return usuario.Length > 10 ? usuario[..10] : usuario;
    }

    private int? ResolveIdEmpleadoCj()
        => int.TryParse(User.FindFirstValue("IdEmpleadoCj"), out var id) ? id : null;
}
