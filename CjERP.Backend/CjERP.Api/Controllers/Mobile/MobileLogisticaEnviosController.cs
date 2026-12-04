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
/// App móvil de logística: etapa «x Enviar» (despachado → enviado a campo, con la guía de remisión). Capa delgada: la regla de negocio vive en
/// <see cref="ILogisticaEquiposService"/> y en los SP de Database/Logistica/34.
/// Permisos (app MOB_LOGISTICA; menú MOB_LOG_ENVIOS del rol "Despachador móvil"): Ver = consultar, ver fotos y agencias; Editar = subir la foto de la
/// guía y registrar el envío. No hay validador: quien envía es el empleado de la sesión.
/// </summary>
[ApiController, Authorize, Route("api/mobile/logistica/envios")]
public sealed class MobileLogisticaEnviosController : ControllerBase
{
    private const string App = "MOB_LOGISTICA";
    private const string Menu = "MOB_LOG_ENVIOS";
    private const string FolderKeyEnvios = "envios";
    private const string FolderKeyDespachos = "despachos";

    private readonly ILogisticaEquiposService _service;
    private readonly ILookupService _lookup;
    private readonly ISharePointCommercialUploadService _uploads;
    private readonly IGestorArchivoLegacyService _gestorAntiguo;
    private readonly SharePointOptions _sharePoint;
    private readonly ILogger<MobileLogisticaEnviosController> _logger;

    public MobileLogisticaEnviosController(
        ILogisticaEquiposService service,
        ILookupService lookup,
        ISharePointCommercialUploadService uploads,
        IGestorArchivoLegacyService gestorAntiguo,
        IOptions<SharePointOptions> sharePoint,
        ILogger<MobileLogisticaEnviosController> logger)
    {
        _service = service;
        _lookup = lookup;
        _uploads = uploads;
        _gestorAntiguo = gestorAntiguo;
        _sharePoint = sharePoint.Value;
        _logger = logger;
    }

    public class SubirImagenGuiaRequest
    {
        public IFormFile? Archivo { get; set; }
        public string? NroGuia { get; set; }
        /// <summary>Si se indican solicitud y posición, la imagen es la FOTO DE ENVÍO de esa línea (ENVIO_solicitud_posicion_id) y no hace falta NroGuia.</summary>
        public string? NroSolicitud { get; set; }
        public string? Posicion { get; set; }
    }

    /// <summary>Líneas pendientes de enviar (estado 5), con filtros por solicitud(es) y relación cliente-proyecto-site.</summary>
    [HttpGet]
    [RequiereMenu(App, Menu, MenuAccion.Ver)]
    public Task<IActionResult> Consultar([FromQuery] LogisticaEnvioConsultaDto consulta, CancellationToken ct)
        => Ejecutar(async () => await _service.ConsultarEnvioAsync(consulta, ct), "consultar los envíos pendientes");

    /// <summary>Relaciones cliente-proyecto-site para el filtro (mismo catálogo del FiltroOperativoLookup del ERP web).</summary>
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

    /// <summary>Agencias de envío vigentes (sp_Logistica_Agencia_Listar).</summary>
    [HttpGet("agencias")]
    [RequiereMenu(App, Menu, MenuAccion.Ver)]
    public Task<IActionResult> Agencias(CancellationToken ct)
        => Ejecutar(async () => await _service.ListarAgenciasEnvioAsync(ct), "consultar las agencias");

    /// <summary>Crea una agencia nueva (nombre obligatorio, RUC obligatorio de 11 dígitos) y la devuelve; sp_Logistica_Agencia_Crear valida duplicados.</summary>
    [HttpPost("agencias")]
    [RequiereMenu(App, Menu, MenuAccion.Editar)]
    public Task<IActionResult> CrearAgencia([FromBody] LogisticaEnvioAgenciaNuevaDto agencia, CancellationToken ct)
        => Ejecutar(async () => await _service.CrearAgenciaEnvioAsync(agencia, ResolveUsuario(), ct), "crear la agencia");

    /// <summary>
    /// Devuelve la imagen indicada. Decide dónde está: un código solo de dígitos es del gestor de archivos del SISTEMA ANTIGUO; una ruta con carpeta
    /// y extensión es de SharePoint (SISTEMA NUEVO). La cabecera X-Origen-Imagen indica cuál fue.
    /// </summary>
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
            _logger.LogWarning(ex, "[MobileLogisticaEnvios] No se pudo recuperar la imagen {Referencia} ({Origen}).", r, origen);
            return StatusCode(502, new { success = false, message = $"No se pudo recuperar la imagen del sistema {(origen == LogisticaImagenOrigen.Antiguo ? "antiguo" : "nuevo")}." });
        }
    }

    /// <summary>Sube la imagen de la guía de remisión (obligatoria) y devuelve la ruta para enviarla al registrar el envío.</summary>
    [HttpPost("imagen")]
    [RequiereMenu(App, Menu, MenuAccion.Editar)]
    [RequestSizeLimit(10_000_000)]
    public async Task<IActionResult> SubirImagenGuia([FromForm] SubirImagenGuiaRequest request, CancellationToken ct)
    {
        if (request.Archivo is null)
            return BadRequest(new { success = false, message = "Debe tomar o seleccionar la imagen de la guía." });
        var nroSolicitud = request.NroSolicitud?.Trim();
        var posicion = request.Posicion?.Trim();
        var esLinea = !string.IsNullOrEmpty(nroSolicitud) || !string.IsNullOrEmpty(posicion);
        var nroGuia = request.NroGuia?.Trim();
        string nombreBase;
        if (esLinea)
        {
            if (string.IsNullOrEmpty(nroSolicitud) || string.IsNullOrEmpty(posicion)
                || !System.Text.RegularExpressions.Regex.IsMatch(nroSolicitud, "^[A-Za-z0-9-]{1,20}$")
                || !System.Text.RegularExpressions.Regex.IsMatch(posicion, "^[A-Za-z0-9-]{1,10}$"))
                return BadRequest(new { success = false, message = "Solicitud o posición no válidas para la foto de envío." });
            nroGuia = nroSolicitud;
            nombreBase = $"ENVIO_{nroSolicitud}_{posicion}_{Guid.NewGuid().ToString("N")[..8]}";
        }
        else
        {
            if (string.IsNullOrEmpty(nroGuia))
                return BadRequest(new { success = false, message = "Ingrese primero el número de la guía." });
            if (nroGuia.Length > 40)
                return BadRequest(new { success = false, message = "El número de guía admite hasta 40 caracteres." });
            // Nombre: GUIA_nroguia_id (id corto único). Una guía cubre varias líneas, por eso no lleva solicitud ni material.
            nombreBase = $"GUIA_{nroGuia}_{Guid.NewGuid().ToString("N")[..8]}";
        }

        // La carpeta de las guías: FolderPaths:envios. Si no está configurada se usa la de despachos (Solicitudes); si ninguna, se exige configurarla.
        var clave = _sharePoint.FolderPaths.ContainsKey(FolderKeyEnvios) ? FolderKeyEnvios
                  : _sharePoint.FolderPaths.ContainsKey(FolderKeyDespachos) ? FolderKeyDespachos : null;
        if (clave is null)
            return BadRequest(new { success = false, message = "Falta configurar SharePoint:FolderPaths:envios en el servidor." });

        try
        {
            var resultado = await _uploads.UploadExpenseInvoiceAsync(
                request.Archivo,
                new ExpenseInvoiceUploadContext(
                    null, nroGuia, null, ResolveUsuario(), null, clave, esLinea ? "envio" : "guia", nombreBase),
                ct);

            // DetSolicitud.ImagenEnvio e ImagenGuia son nvarchar(300) (script 36).
            if (resultado.StoragePath.Length > 300)
                return BadRequest(new { success = false, message = "La ruta de la imagen supera los 300 caracteres que admiten ImagenEnvio e ImagenGuia. Acorte el número de guía o la carpeta SharePoint:FolderPaths:envios." });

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

    /// <summary>Registra el envío (guía de remisión) de las líneas indicadas: 5 → 11, stock Enviado → Campo. Sin validador.</summary>
    [HttpPost("enviar")]
    [RequiereMenu(App, Menu, MenuAccion.Editar)]
    public Task<IActionResult> Enviar([FromBody] LogisticaEnvioGrabarDto request, CancellationToken ct)
        => Ejecutar(async () => await _service.GrabarEnvioAsync(request, ResolveUsuario(), ResolveIdEmpleadoCj(), ct), "registrar el envío");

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
            _logger.LogError(ex, "[MobileLogisticaEnvios] Error al {Accion}.", descripcion);
            return StatusCode(500, new { success = false, message = $"No se pudo {descripcion}." });
        }
    }

    /// <summary>Solo se sirven archivos de SharePoint que estén dentro de las carpetas de logística (despachos / envíos), sin rutas relativas.</summary>
    private bool RutaSharePointPermitida(string ruta)
    {
        if (ruta.Contains("..", StringComparison.Ordinal) || ruta.StartsWith('/') || ruta.Contains("://", StringComparison.Ordinal) || ruta.Contains('\\'))
            return false;
        var primera = ruta.Split('/', StringSplitOptions.RemoveEmptyEntries).FirstOrDefault();
        if (string.IsNullOrEmpty(primera)) return false;
        return new[] { FolderKeyEnvios, FolderKeyDespachos }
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
