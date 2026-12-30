using System.Security.Claims;
using System.Text.RegularExpressions;
using CjERP.Api.Configuration;
using CjERP.Api.Services;
using CjERP.Application.DTOs;
using CjERP.Application.Interfaces.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Options;

namespace CjERP.Api.Controllers;

/// <summary>
/// ERP web, pagina /planta/principal (migracion de FrmPlanta del sistema antiguo): solicitud de materiales de planta y su
/// seguimiento Asignar -> Requerir -> Comprar -> Recepcionar -> Fabricar -> Galvanizar -> Despachar. Capa delgada sobre
/// <see cref="IPlantaService"/>; la regla de negocio vive en los SP de Database/Planta (PV: no ejecutados en la BD real).
/// </summary>
[ApiController]
[Route("api/planta")]
[Authorize]
public sealed class PlantaController : ControllerBase
{
    private const int MaxRutaImagen = 250;

    private readonly IPlantaService _service;
    private readonly ISharePointCommercialUploadService _uploads;
    private readonly SharePointOptions _sharePoint;
    private readonly ILogger<PlantaController> _logger;

    public PlantaController(
        IPlantaService service,
        ISharePointCommercialUploadService uploads,
        IOptions<SharePointOptions> sharePoint,
        ILogger<PlantaController> logger)
    {
        _service = service;
        _uploads = uploads;
        _sharePoint = sharePoint.Value;
        _logger = logger;
    }

    public class SubirImagenRequest
    {
        public IFormFile? Archivo { get; set; }
        /// <summary>anexo | presupuesto | guia | packing | despacho.</summary>
        public string? Tipo { get; set; }
        public string? NroSolicitud { get; set; }
        public string? Posicion { get; set; }
    }

    [HttpGet("catalogos")]
    public Task<IActionResult> Catalogos(CancellationToken ct)
        => Ejecutar(async () => await _service.ListarCatalogosAsync(ct), "consultar los catalogos");

    [HttpGet("lineas")]
    public Task<IActionResult> Lineas([FromQuery] PlantaConsultaDto consulta, CancellationToken ct)
        => Ejecutar(async () => await _service.ConsultarAsync(consulta, ct), "consultar las lineas de planta");

    [HttpGet("anexos")]
    public Task<IActionResult> Anexos([FromQuery] string nroSolicitud, [FromQuery] string posicion, CancellationToken ct)
        => Ejecutar(async () => await _service.ListarAnexosAsync(nroSolicitud, posicion, ct), "consultar los anexos");

    [HttpGet("ordenes-compra")]
    public Task<IActionResult> OrdenesCompra(
        [FromQuery] string? idSite, [FromQuery] int? correSite, [FromQuery] string? tipoTrabajo, [FromQuery] string? texto, CancellationToken ct)
        => Ejecutar(async () => await _service.ListarOrdenesCompraAsync(idSite, correSite, tipoTrabajo, texto, ct), "consultar las ordenes de compra");

    [HttpPost("solicitud")]
    public Task<IActionResult> RegistrarSolicitud([FromBody] PlantaSolicitudRegistrarDto request, CancellationToken ct)
        => Ejecutar(async () => await _service.RegistrarSolicitudAsync(request, ResolveUsuario(), ResolveCodEmp(), ResolveIdEmpleadoCj(), ct), "registrar la solicitud");

    /// <summary>Edita un campo de una o varias lineas (lista blanca y estados en sp_Planta_Linea_Actualizar).</summary>
    [HttpPost("linea/actualizar")]
    public Task<IActionResult> ActualizarLineas([FromBody] PlantaLineaActualizarDto request, CancellationToken ct)
        => Ejecutar(async () => await _service.ActualizarLineasAsync(request, ResolveUsuario(), ResolveIdEmpleadoCj(), ct), "actualizar las lineas");

    /// <summary>Pasa las lineas a la siguiente etapa (Grabar de cada pestana).</summary>
    [HttpPost("etapa/grabar")]
    public Task<IActionResult> GrabarEtapa([FromBody] PlantaEtapaGrabarDto request, CancellationToken ct)
        => Ejecutar(async () => await _service.GrabarEtapaAsync(request, ResolveUsuario(), ResolveIdEmpleadoCj(), ct), "grabar la etapa");

    [HttpPost("rechazar")]
    public Task<IActionResult> Rechazar([FromBody] PlantaRechazarDto request, CancellationToken ct)
        => Ejecutar(async () => await _service.RechazarAsync(request, ResolveUsuario(), ResolveIdEmpleadoCj(), ct), "rechazar la solicitud");

    [HttpPost("material")]
    public Task<IActionResult> GuardarMaterial([FromBody] PlantaMaterialGuardarDto request, CancellationToken ct)
        => Ejecutar(async () => await _service.GuardarMaterialAsync(request, ResolveUsuario(), ct), "guardar el material");

    [HttpGet("dashboard")]
    public Task<IActionResult> Dashboard([FromQuery] DateTime? desde, [FromQuery] DateTime? hasta, CancellationToken ct)
        => Ejecutar(async () => await _service.ObtenerDashboardAsync(desde, hasta, ct), "consultar el dashboard");

    /// <summary>
    /// Sube un anexo a SharePoint (carpeta SharePoint:FolderPaths:planta) y devuelve su ruta (storagePath) para guardarla en la linea.
    /// anexo = PLANTA_ANEXO_id; presupuesto/guia/packing/despacho = PLANTA_{tipo}_{solicitud}_{posicion}_id. Para ver un archivo ya
    /// registrado el ERP usa utils/adjuntos (SharePoint o gestor antiguo).
    /// </summary>
    [HttpPost("imagen")]
    [RequestSizeLimit(15_000_000)]
    public async Task<IActionResult> SubirImagen([FromForm] SubirImagenRequest request, CancellationToken ct)
    {
        if (request.Archivo is null)
            return BadRequest(new { success = false, message = "Debe seleccionar un archivo." });

        var tipo = (request.Tipo ?? string.Empty).Trim().ToLowerInvariant();
        if (tipo is not ("anexo" or "presupuesto" or "guia" or "packing" or "despacho"))
            return BadRequest(new { success = false, message = "Tipo de archivo no valido." });

        var nro = request.NroSolicitud?.Trim();
        var pos = request.Posicion?.Trim();
        if (!string.IsNullOrEmpty(nro) && !Regex.IsMatch(nro, "^[A-Za-z0-9-]{1,20}$"))
            return BadRequest(new { success = false, message = "Numero de solicitud no valido." });
        if (!string.IsNullOrEmpty(pos) && !Regex.IsMatch(pos, "^[A-Za-z0-9-]{1,10}$"))
            return BadRequest(new { success = false, message = "Posicion no valida." });
        if (tipo != "anexo" && (string.IsNullOrEmpty(nro) || string.IsNullOrEmpty(pos)))
            return BadRequest(new { success = false, message = "Faltan el numero de solicitud o la posicion." });

        // Carpeta propia (FolderPaths:planta); si no esta configurada se usa la de despachos (Solicitudes), igual que envios/excedentes.
        var claveCarpeta = _sharePoint.FolderPaths.ContainsKey("planta") ? "planta"
                         : _sharePoint.FolderPaths.ContainsKey("despachos") ? "despachos" : null;
        if (claveCarpeta is null)
            return BadRequest(new { success = false, message = "Falta configurar SharePoint:FolderPaths:planta en el servidor." });

        var id = Guid.NewGuid().ToString("N")[..8];
        var referencia = string.IsNullOrEmpty(nro) ? DateTime.UtcNow.ToString("yyyyMMdd") : nro;
        var nombreBase = tipo == "anexo" ? $"PLANTA_ANEXO_{id}" : $"PLANTA_{tipo.ToUpperInvariant()}_{nro}_{pos}_{id}";

        try
        {
            var resultado = await _uploads.UploadExpenseInvoiceAsync(
                request.Archivo,
                new ExpenseInvoiceUploadContext(null, referencia, string.IsNullOrEmpty(pos) ? null : pos, ResolveUsuario(), null, claveCarpeta, tipo, nombreBase),
                ct);

            if (resultado.StoragePath.Length > MaxRutaImagen)
                return BadRequest(new { success = false, message = $"La ruta del archivo supera los {MaxRutaImagen} caracteres admitidos. Acorte la carpeta SharePoint:FolderPaths:planta." });

            return Ok(new
            {
                success = true,
                message = "Archivo cargado correctamente.",
                data = new { fileName = resultado.FileName, fileUrl = resultado.FileUrl, storagePath = resultado.StoragePath }
            });
        }
        catch (InvalidOperationException ex)
        {
            return BadRequest(new { success = false, message = ex.Message });
        }
    }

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
            _logger.LogError(ex, "[Planta] Error al {Accion}.", descripcion);
            return StatusCode(500, new { success = false, message = $"No se pudo {descripcion}." });
        }
    }

    /// <summary>El sistema antiguo guarda el usuario con un maximo de 10 caracteres.</summary>
    private string ResolveUsuario()
    {
        var usuario = User.FindFirstValue("IdUsuario") ?? User.FindFirstValue(ClaimTypes.Name) ?? User.Identity?.Name ?? "sistema";
        return usuario.Length > 10 ? usuario[..10] : usuario;
    }

    private int? ResolveIdEmpleadoCj()
        => int.TryParse(User.FindFirstValue("IdEmpleadoCj"), out var id) ? id : null;

    /// <summary>pCodEmpleado del sistema antiguo (claim CodEmp).</summary>
    private int? ResolveCodEmp()
        => int.TryParse(User.FindFirstValue("CodEmp"), out var id) ? id : null;
}
