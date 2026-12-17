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
/// ERP web, pagina /logistica/gestionequipos/despacho: x Despachar, x Enviar, Excedente y x Recojer (mismas etapas de la app movil de logistica).
/// Capa delgada sobre <see cref="ILogisticaEquiposService"/>: la regla de negocio (SP de Database/Logistica 25, 34, 37 y 38) es la misma que usa
/// la app movil (Controllers/Mobile/MobileLogistica*). Aqui la sesion es la del ERP web (JWT sin roles), igual que el resto de /api/logistica/equipos.
/// </summary>
[ApiController]
[Route("api/logistica/equipos/despacho")]
[Authorize]
public sealed class LogisticaEquiposDespachoController : ControllerBase
{
    private static readonly string[] CarpetasRetorno = { "excedentes", "envios", "despachos" };

    private readonly ILogisticaEquiposService _service;
    private readonly ISharePointCommercialUploadService _uploads;
    private readonly SharePointOptions _sharePoint;
    private readonly ILogger<LogisticaEquiposDespachoController> _logger;

    public LogisticaEquiposDespachoController(
        ILogisticaEquiposService service,
        ISharePointCommercialUploadService uploads,
        IOptions<SharePointOptions> sharePoint,
        ILogger<LogisticaEquiposDespachoController> logger)
    {
        _service = service;
        _uploads = uploads;
        _sharePoint = sharePoint.Value;
        _logger = logger;
    }

    public class SubirImagenRequest
    {
        public IFormFile? Archivo { get; set; }
        /// <summary>despacho | guia | envio | excedente | recojo.</summary>
        public string? Tipo { get; set; }
        public string? NroSolicitud { get; set; }
        public string? CodPap { get; set; }
        public string? Posicion { get; set; }
        public string? NroGuia { get; set; }
    }

    // ---- x Despachar ----

    /// <summary>Lineas pendientes de despachar (estado 3 o 4).</summary>
    [HttpGet("despachar")]
    public Task<IActionResult> ConsultarDespachar([FromQuery] LogisticaDespachoConsultaDto consulta, CancellationToken ct)
        => Ejecutar(async () => await _service.ConsultarDespachoAsync(consulta, ct), "consultar los despachos pendientes");

    /// <summary>Series libres de un material (solo equipos).</summary>
    [HttpGet("despachar/series")]
    public Task<IActionResult> Series([FromQuery] string codPap, [FromQuery] string? buscar, CancellationToken ct)
        => Ejecutar(async () => await _service.ListarSeriesDespachoAsync(codPap, buscar, ct), "consultar las series");

    /// <summary>Validadores del despacho (sp_ListarValidadorLogistica). Web: lista a TODOS (no se excluye a quien despacha);
    /// quien despacha puede ser su propio validador (decision 2026-12-14).</summary>
    [HttpGet("despachar/validadores")]
    public Task<IActionResult> Validadores([FromQuery] string? buscar, CancellationToken ct)
        => Ejecutar(async () => await _service.ListarValidadoresDespachoAsync(buscar, null, ct), "consultar los validadores");

    /// <summary>Despacha lineas (3/4 -> 5). Foto obligatoria; serie obligatoria en equipos; cantidad parcial solo en no equipos. Exige validador.</summary>
    [HttpPost("despachar")]
    public Task<IActionResult> Despachar([FromBody] LogisticaDespachoGrabarDto request, CancellationToken ct)
        => Ejecutar(async () =>
        {
            if (request.IdValidador is null or <= 0)
                throw new InvalidOperationException("Debe elegir al validador del despacho.");
            await _service.ValidarValidadorDespachoAsync(request.IdValidador.Value, ResolveIdEmpleadoCj(), ct);
            return await _service.GrabarDespachoAsync(request, ResolveUsuario(), ResolveIdEmpleadoCj(), ct);
        }, "despachar");

    /// <summary>Rechaza lineas en despacho (3/4 -> 6). El motivo es obligatorio.</summary>
    [HttpPost("despachar/rechazar")]
    public Task<IActionResult> Rechazar([FromBody] LogisticaDespachoRechazarDto request, CancellationToken ct)
        => Ejecutar(async () => await _service.RechazarDespachoAsync(request, ResolveUsuario(), ResolveIdEmpleadoCj(), ct), "rechazar el despacho");

    /// <summary>Materiales de las lineas marcadas que no alcanzan en el libro de stock (para el popup "Actualizar stock").</summary>
    [HttpPost("despachar/stock-faltante")]
    public Task<IActionResult> StockFaltante([FromBody] LogisticaDespachoStockConsultaDto request, CancellationToken ct)
        => Ejecutar(async () => await _service.ConsultarStockFaltanteDespachoAsync(request, ct), "consultar el stock faltante");

    /// <summary>Actualiza el stock con el stock real declarado (movimiento ACTUALIZAR_STOCK) para poder despachar o rechazar.</summary>
    [HttpPost("despachar/actualizar-stock")]
    public Task<IActionResult> ActualizarStock([FromBody] LogisticaDespachoStockActualizarDto request, CancellationToken ct)
        => Ejecutar(async () => await _service.ActualizarStockDespachoAsync(request, ResolveUsuario(), ResolveIdEmpleadoCj(), ct), "actualizar el stock");

    // ---- x Enviar ----

    /// <summary>Lineas pendientes de enviar (estado 5).</summary>
    [HttpGet("enviar")]
    public Task<IActionResult> ConsultarEnviar([FromQuery] LogisticaEnvioConsultaDto consulta, CancellationToken ct)
        => Ejecutar(async () => await _service.ConsultarEnvioAsync(consulta, ct), "consultar los envios pendientes");

    /// <summary>Registra el envio (guia de remision): 5 -> 11, stock Enviado -> Campo. Sin validador.</summary>
    [HttpPost("enviar")]
    public Task<IActionResult> Enviar([FromBody] LogisticaEnvioGrabarDto request, CancellationToken ct)
        => Ejecutar(async () => await _service.GrabarEnvioAsync(request, ResolveUsuario(), ResolveIdEmpleadoCj(), ct), "registrar el envio");

    /// <summary>Agencias vigentes (sp_Logistica_Agencia_Listar): sirven al envio y al retorno del excedente.</summary>
    [HttpGet("agencias")]
    public Task<IActionResult> Agencias(CancellationToken ct)
        => Ejecutar(async () => await _service.ListarAgenciasEnvioAsync(ct), "consultar las agencias");

    /// <summary>Crea una agencia nueva (sp_Logistica_Agencia_Crear valida duplicados).</summary>
    [HttpPost("agencias")]
    public Task<IActionResult> CrearAgencia([FromBody] LogisticaEnvioAgenciaNuevaDto agencia, CancellationToken ct)
        => Ejecutar(async () => await _service.CrearAgenciaEnvioAsync(agencia, ResolveUsuario(), ct), "crear la agencia");

    // ---- Excedente ----

    /// <summary>Lineas con excedente pendiente (estados 15, 17, 25).</summary>
    [HttpGet("excedente")]
    public Task<IActionResult> ConsultarExcedente([FromQuery] LogisticaEnvioConsultaDto consulta, CancellationToken ct)
        => Ejecutar(async () => await _service.ConsultarExcedenteAsync(consulta, ct), "consultar los excedentes pendientes");

    /// <summary>Registra el retorno del excedente: guia de retorno, agencia y foto (15/17/25 -> 28).</summary>
    [HttpPost("excedente")]
    public Task<IActionResult> RegistrarExcedente([FromBody] LogisticaExcedenteGrabarDto request, CancellationToken ct)
        => Ejecutar(async () => await _service.GrabarExcedenteAsync(request, ResolveUsuario(), ResolveIdEmpleadoCj(), ct), "registrar el excedente");

    // ---- x Recojer ----

    /// <summary>Lineas en recojo de excedentes (estado 28).</summary>
    [HttpGet("recojer")]
    public Task<IActionResult> ConsultarRecojer([FromQuery] LogisticaEnvioConsultaDto consulta, CancellationToken ct)
        => Ejecutar(async () => await _service.ConsultarRecojerAsync(consulta, ct), "consultar los recojos pendientes");

    /// <summary>Conformidad del recojo (28 -> 19): el excedente vuelve al stock disponible.</summary>
    [HttpPost("recojer")]
    public Task<IActionResult> RegistrarRecojer([FromBody] LogisticaRecojerGrabarDto request, CancellationToken ct)
        => Ejecutar(async () => await _service.GrabarRecojerAsync(request, ResolveUsuario(), ResolveIdEmpleadoCj(), ct), "registrar el recojo");

    // ---- Fotos ----

    /// <summary>
    /// Sube una foto a SharePoint y devuelve su ruta (storagePath) para enviarla al registrar. Mismos nombres y carpetas que la app movil:
    /// despacho = nrosolicitud_codigo_posicion_id; guia = GUIA_nroguia_id; envio = ENVIO_solicitud_posicion_id;
    /// excedente = EXCE_(solicitud_posicion | nroguia)_id; recojo = RECO_(solicitud_posicion | fecha)_id.
    /// Para ver una foto ya registrada el ERP usa utils/adjuntos (SharePoint o gestor antiguo).
    /// </summary>
    [HttpPost("imagen")]
    [RequestSizeLimit(10_000_000)]
    public async Task<IActionResult> SubirImagen([FromForm] SubirImagenRequest request, CancellationToken ct)
    {
        if (request.Archivo is null)
            return BadRequest(new { success = false, message = "Debe seleccionar una imagen." });

        var tipo = (request.Tipo ?? string.Empty).Trim().ToLowerInvariant();
        var nro = request.NroSolicitud?.Trim();
        var pos = request.Posicion?.Trim();
        var guia = request.NroGuia?.Trim();
        var cod = request.CodPap?.Trim();
        var id = Guid.NewGuid().ToString("N")[..8];

        bool LineaValida() => !string.IsNullOrEmpty(nro) && !string.IsNullOrEmpty(pos)
            && Regex.IsMatch(nro, "^[A-Za-z0-9-]{1,20}$") && Regex.IsMatch(pos, "^[A-Za-z0-9-]{1,10}$");
        bool HayLinea() => !string.IsNullOrEmpty(nro) || !string.IsNullOrEmpty(pos);

        string? clave;
        string referencia;
        string? posicionCtx = null;
        string categoria;
        string nombreBase;
        int maxRuta;
        string mensajeMaxRuta;

        switch (tipo)
        {
            case "despacho":
                if (string.IsNullOrEmpty(nro) || string.IsNullOrEmpty(cod) || string.IsNullOrEmpty(pos))
                    return BadRequest(new { success = false, message = "Faltan el numero de solicitud, el codigo del material o la posicion." });
                clave = _sharePoint.FolderPaths.ContainsKey("despachos") ? "despachos" : null;
                if (clave is null)
                    return BadRequest(new { success = false, message = "Falta configurar SharePoint:FolderPaths:despachos en el servidor." });
                referencia = nro;
                posicionCtx = pos;
                categoria = "despacho";
                nombreBase = $"{nro}_{cod}_{pos}_{id}";
                maxRuta = 150;
                mensajeMaxRuta = "La ruta de la imagen supera los 150 caracteres admitidos. Acorte la carpeta SharePoint:FolderPaths:despachos.";
                break;

            case "guia":
                if (string.IsNullOrEmpty(guia))
                    return BadRequest(new { success = false, message = "Ingrese primero el numero de la guia." });
                if (guia.Length > 40)
                    return BadRequest(new { success = false, message = "El numero de guia admite hasta 40 caracteres." });
                clave = _sharePoint.FolderPaths.ContainsKey("envios") ? "envios"
                      : _sharePoint.FolderPaths.ContainsKey("despachos") ? "despachos" : null;
                if (clave is null)
                    return BadRequest(new { success = false, message = "Falta configurar SharePoint:FolderPaths:envios en el servidor." });
                referencia = guia;
                categoria = "guia";
                nombreBase = $"GUIA_{guia}_{id}";
                maxRuta = 300;
                mensajeMaxRuta = "La ruta de la imagen supera los 300 caracteres que admite ImagenGuia. Acorte el numero de guia o la carpeta SharePoint:FolderPaths:envios.";
                break;

            case "envio":
                if (!LineaValida())
                    return BadRequest(new { success = false, message = "Solicitud o posicion no validas para la foto de envio." });
                clave = _sharePoint.FolderPaths.ContainsKey("envios") ? "envios"
                      : _sharePoint.FolderPaths.ContainsKey("despachos") ? "despachos" : null;
                if (clave is null)
                    return BadRequest(new { success = false, message = "Falta configurar SharePoint:FolderPaths:envios en el servidor." });
                referencia = nro!;
                categoria = "envio";
                nombreBase = $"ENVIO_{nro}_{pos}_{id}";
                maxRuta = 300;
                mensajeMaxRuta = "La ruta de la imagen supera los 300 caracteres que admite ImagenEnvio.";
                break;

            case "excedente":
                if (HayLinea())
                {
                    if (!LineaValida())
                        return BadRequest(new { success = false, message = "Solicitud o posicion no validas para la foto del excedente." });
                    referencia = nro!;
                    nombreBase = $"EXCE_{nro}_{pos}_{id}";
                }
                else
                {
                    if (string.IsNullOrEmpty(guia))
                        return BadRequest(new { success = false, message = "Ingrese primero el numero de la guia de retorno." });
                    if (guia.Length > 40)
                        return BadRequest(new { success = false, message = "El numero de guia admite hasta 40 caracteres para el nombre de la foto." });
                    referencia = guia;
                    nombreBase = $"EXCE_{guia}_{id}";
                }
                clave = CarpetasRetorno.FirstOrDefault(k => _sharePoint.FolderPaths.ContainsKey(k));
                if (clave is null)
                    return BadRequest(new { success = false, message = "Falta configurar SharePoint:FolderPaths:excedentes en el servidor." });
                categoria = "excedente";
                maxRuta = 250;
                mensajeMaxRuta = "La ruta de la imagen supera los 250 caracteres que admite ImagenExcedente. Acorte el numero de guia o la carpeta de SharePoint.";
                break;

            case "recojo":
                if (HayLinea())
                {
                    if (!LineaValida())
                        return BadRequest(new { success = false, message = "Solicitud o posicion no validas para la foto del recojo." });
                    referencia = nro!;
                    nombreBase = $"RECO_{nro}_{pos}_{id}";
                }
                else
                {
                    referencia = DateTime.UtcNow.ToString("yyyyMMddHHmmss");
                    nombreBase = $"RECO_{referencia}_{id}";
                }
                clave = CarpetasRetorno.FirstOrDefault(k => _sharePoint.FolderPaths.ContainsKey(k));
                if (clave is null)
                    return BadRequest(new { success = false, message = "Falta configurar SharePoint:FolderPaths:excedentes en el servidor." });
                categoria = "recojer";
                maxRuta = 300;
                mensajeMaxRuta = "La ruta de la imagen supera los 300 caracteres que admite ImagenRecojo.";
                break;

            default:
                return BadRequest(new { success = false, message = "Tipo de imagen no valido." });
        }

        try
        {
            var resultado = await _uploads.UploadExpenseInvoiceAsync(
                request.Archivo,
                new ExpenseInvoiceUploadContext(null, referencia, posicionCtx, ResolveUsuario(), null, clave, categoria, nombreBase),
                ct);

            if (resultado.StoragePath.Length > maxRuta)
                return BadRequest(new { success = false, message = mensajeMaxRuta });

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
            _logger.LogError(ex, "[LogisticaEquiposDespacho] Error al {Accion}.", descripcion);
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
}
