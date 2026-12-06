using System.Globalization;
using System.Security.Claims;
using System.Text.Json;
using System.Text.Json.Serialization;
using CjERP.Api.Authorization;
using CjERP.Api.Configuration;
using CjERP.Api.Services;
using CjERP.Application.Interfaces.Repositories;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Options;

namespace CjERP.Api.Controllers.Mobile;

/// <summary>
/// App móvil de asistencia remota (trabajadores de campo, app Expo en cjerp-mobile/asistencia). Reemplaza al backend Node
/// de Cj_Movil_Empleados: mismos SP y tablas, pero con el login único del ERP (app MOB_ASISTENCIA) y permisos por menú.
/// El empleado sale SIEMPRE del token (claim CodEmp), nunca del cuerpo de la petición.
/// Acceso: TODO usuario activo, sin rol ni permiso de menú ([RequiereAppActiva]); el login de MOB_ASISTENCIA tampoco exige rol (ver AuthService).
/// No se porta eliminar-prueba (borraba asistencia sin autenticación): es una herramienta de pruebas, no de la app.
/// </summary>
[ApiController, Authorize, Route("api/mobile/asistencia")]
public sealed class MobileAsistenciaController : ControllerBase
{
    private const string App = "MOB_ASISTENCIA";
    private const string CarpetaFotosPorDefecto = "ASISTENCIA";

    // Los SP devuelven columnas en PascalCase y la app las lee así: se serializa sin la política camelCase global.
    private static readonly JsonSerializerOptions JsonCrudo = new() { DictionaryKeyPolicy = null, PropertyNamingPolicy = null };

    private readonly IMobileAsistenciaRepository _repo;
    private readonly ISharePointCommercialUploadService _uploads;
    private readonly SharePointOptions _sharePoint;
    private readonly ILogger<MobileAsistenciaController> _logger;

    public MobileAsistenciaController(
        IMobileAsistenciaRepository repo,
        ISharePointCommercialUploadService uploads,
        IOptions<SharePointOptions> sharePoint,
        ILogger<MobileAsistenciaController> logger)
    {
        _repo = repo;
        _uploads = uploads;
        _sharePoint = sharePoint.Value;
        _logger = logger;
    }

    /// <summary>Confirma que la sesión es de la app de asistencia y devuelve el empleado del token.</summary>
    [HttpGet("acceso")]
    [RequiereAppActiva(App)]
    public IActionResult Acceso() => Respuesta(new
    {
        idUsuario = User.FindFirstValue("IdUsuario"),
        nombreEmpleado = User.FindFirstValue("NombreEmpleado"),
        codEmp = ResolverEmpleado(),
    });

    /// <summary>Asistencia del mes del empleado (sp_Asistencia_ListarMes).</summary>
    [HttpGet]
    [RequiereAppActiva(App)]
    public async Task<IActionResult> Mes([FromQuery] string? fechaAsistencia, CancellationToken ct)
    {
        if (ResolverEmpleado() is not int idEmpleado) return SinEmpleado();
        var filas = (await _repo.ListarMesAsync(idEmpleado, ParsearFecha(fechaAsistencia), ct)).Select(NormalizarFilaMes).ToList();
        return Respuesta(filas);
    }

    [HttpPost("register")]
    [RequiereAppActiva(App)]
    public async Task<IActionResult> Registrar([FromBody] RegistrarAsistenciaRequest req, CancellationToken ct)
    {
        if (ResolverEmpleado() is not int idEmpleado) return SinEmpleado();
        if (string.IsNullOrWhiteSpace(req.Tipo))
            return BadRequest(new { success = false, message = "Debe especificar INGRESO o SALIDA." });
        if (req.Lat is null || req.Lon is null)
            return BadRequest(new { success = false, message = "La ubicación (GPS) no pudo ser obtenida. Verifique que la ubicación esté habilitada." });

        var esSalida = req.Tipo.Trim().ToUpperInvariant() == "SALIDA";
        var tipo = esSalida ? "SALIDA" : "INGRESO";
        var ahoraLima = AhoraLima();
        var fecha = ParsearFecha(req.FechaAsistencia) ?? ahoraLima.Date;
        var nombreFoto = $"{tipo}_{idEmpleado}_{fecha:yyyy_MM_dd}.jpg";

        // Foto: se sube a SharePoint; si falla, la asistencia igual se registra (como en el backend Node).
        string? imagenBd = null, imagenUrl = null, errorFoto = null;
        if (!string.IsNullOrWhiteSpace(req.ImagenBase64))
        {
            try
            {
                var bytes = Convert.FromBase64String(LimpiarBase64(req.ImagenBase64));
                var carpeta = _sharePoint.FolderPaths.TryGetValue("asistenciaMovil", out var c) && !string.IsNullOrWhiteSpace(c) ? c : CarpetaFotosPorDefecto;
                var subida = await _uploads.UploadBytesAsync(bytes, nombreFoto, carpeta, "image/jpeg", null, ct);
                imagenBd = string.IsNullOrWhiteSpace(subida.FileName) ? nombreFoto : subida.FileName; // SQL guarda solo la referencia corta
                imagenUrl = subida.FileUrl;
            }
            catch (Exception ex)
            {
                errorFoto = ex.Message;
                _logger.LogWarning(ex, "[MobileAsistencia] No se pudo subir la foto de {Tipo} del empleado {Emp}.", tipo, idEmpleado);
            }
        }

        MobileAsistenciaMarcaResultado marca;
        try
        {
            marca = await _repo.MarcarAsync(new MobileAsistenciaMarcaComando(
                idEmpleado, esSalida, req.Lat, req.Lon, req.Comentario, req.EstadoMarcacion ?? 1, req.EstadoSalida ?? 1, imagenBd), ct);
        }
        catch (Exception ex) when (imagenBd is not null && EsErrorDeCampoImagen(ex))
        {
            // La referencia de imagen no cupo en BD: se reintenta sin ella.
            marca = await _repo.MarcarAsync(new MobileAsistenciaMarcaComando(
                idEmpleado, esSalida, req.Lat, req.Lon, req.Comentario, req.EstadoMarcacion ?? 1, req.EstadoSalida ?? 1, null), ct);
        }
        catch (Exception ex) when (ex.Message.Contains("PRIMARY KEY", StringComparison.OrdinalIgnoreCase))
        {
            return Conflict(new { success = false, message = "Ya existe un registro para esta fecha y hora. No se puede registrar duplicado." });
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "[MobileAsistencia] Error al marcar {Tipo} del empleado {Emp}.", tipo, idEmpleado);
            return StatusCode(500, new { success = false, message = "No se pudo registrar la asistencia. Contacte al administrador." });
        }

        if (!marca.Registrada)
            return Conflict(new { success = false, message = "La marcación no fue registrada por la base de datos. Verifique restricciones de asistencia o intente nuevamente." });

        // Registro principal (hora y coordenadas exactas) y tracking: no bloquean la respuesta si fallan.
        int? principalActualizado = null;
        try { principalActualizado = await _repo.ActualizarRegistroPrincipalAsync(idEmpleado, fecha, ahoraLima, req.Lat, req.Lon, esSalida, ct); }
        catch (Exception ex) { _logger.LogWarning(ex, "[MobileAsistencia] No se actualizó el registro principal."); }

        long? sessionId = null;
        try
        {
            if (esSalida)
            {
                var cierre = await _repo.CerrarSesionTrackingAsync(new MobileTrackingCierre(null, idEmpleado.ToString(), ahoraLima, req.Lat, req.Lon, req.Accuracy), ct);
                sessionId = cierre.SessionId;
            }
            else
            {
                var inicio = await _repo.IniciarSesionTrackingAsync(new MobileTrackingInicio(
                    idEmpleado.ToString(), idEmpleado, ahoraLima.Date, Request.Headers["X-Platform"].FirstOrDefault(), req.Lat, req.Lon, req.Accuracy), ct);
                sessionId = inicio.SessionId;
            }
        }
        catch (Exception ex) { _logger.LogWarning(ex, "[MobileAsistencia] Falló el manejo de la sesión de tracking."); }

        return Respuesta(new
        {
            filasAfectadas = marca.FilasAfectadas,
            principalActualizado,
            trackingSessionId = sessionId,
            imagen = imagenUrl,
            imagenSubida = imagenUrl is not null,
            advertencia = errorFoto is null ? null : "Asistencia registrada, pero no se pudo subir la foto.",
        }, "Asistencia registrada.");
    }

    /// <summary>Listado diario del usuario (sp_CargarListadoDiario). Si la app no indica usuarioCre se usa el del token.</summary>
    [HttpPost("listado-diario")]
    [RequiereAppActiva(App)]
    public async Task<IActionResult> ListadoDiario([FromBody] ListadoDiarioRequest? req, CancellationToken ct)
    {
        var usuario = string.IsNullOrWhiteSpace(req?.UsuarioCre) ? User.FindFirstValue("IdUsuario") : req!.UsuarioCre!.Trim();
        if (string.IsNullOrWhiteSpace(usuario))
            return BadRequest(new { success = false, message = "Parámetro usuarioCre es requerido." });
        try { return Respuesta(await _repo.ListadoDiarioAsync(usuario, ct)); }
        catch (Microsoft.Data.SqlClient.SqlException ex) when (ex.Message.Contains("sp_CargarListadoDiario", StringComparison.OrdinalIgnoreCase)
                                                              && ex.Message.Contains("find stored procedure", StringComparison.OrdinalIgnoreCase))
        {
            return Respuesta(Array.Empty<object>()); // igual que el Node: si el SP no existe en esta BD, listado vacío
        }
    }

    [HttpGet("constante-oficinas")]
    [RequiereAppActiva(App)]
    public async Task<IActionResult> ConstanteOficinas(CancellationToken ct)
    {
        var filas = await _repo.ConstanteOficinasAsync(ct);
        object? valorFin = null;
        if (filas.Count > 0)
        {
            var primera = filas[0];
            foreach (var k in new[] { "ValorFin", "valorFin", "ValorFinal", "valorFinal" })
                if (primera.TryGetValue(k, out var v) && v is not null) { valorFin = v; break; }
        }
        return Respuesta(new { valorFin, filas });
    }

    [HttpPost("tracking/session/start")]
    [RequiereAppActiva(App)]
    public async Task<IActionResult> IniciarTracking([FromBody] TrackingInicioRequest req, CancellationToken ct)
    {
        if (ResolverEmpleado() is not int idEmpleado) return SinEmpleado();
        var r = await _repo.IniciarSesionTrackingAsync(new MobileTrackingInicio(
            idEmpleado.ToString(), idEmpleado, ParsearFecha(req.FechaAsistencia) ?? AhoraLima().Date,
            req.Plataforma ?? Request.Headers["X-Platform"].FirstOrDefault(), req.LatitudIngreso, req.LongitudIngreso, req.AccuracyIngreso), ct);
        return Respuesta(new { sessionId = r.SessionId, reused = r.Reutilizada });
    }

    [HttpPost("tracking/points/batch")]
    [RequiereAppActiva(App)]
    public async Task<IActionResult> PuntosTracking([FromBody] TrackingPuntosRequest req, CancellationToken ct)
    {
        if (req.SessionId is not long sesion) return BadRequest(new { success = false, message = "sessionId es requerido." });
        var puntos = (req.Points ?? new()).Where(p => p.Latitud is not null && p.Longitud is not null)
            .Select(p => new MobileTrackingPunto(
                ParsearFechaHora(p.FechaHora) ?? AhoraLima(), p.Latitud!.Value, p.Longitud!.Value, p.Accuracy, p.Speed, p.Heading, p.Source))
            .ToList();
        if (puntos.Count == 0) return Respuesta(new { insertedCount = 0 });
        var n = await _repo.GuardarPuntosTrackingAsync(sesion, puntos, ct);
        return Respuesta(new { insertedCount = n });
    }

    [HttpPost("tracking/session/stop")]
    [RequiereAppActiva(App)]
    public async Task<IActionResult> CerrarTracking([FromBody] TrackingCierreRequest req, CancellationToken ct)
    {
        if (ResolverEmpleado() is not int idEmpleado) return SinEmpleado();
        var r = await _repo.CerrarSesionTrackingAsync(new MobileTrackingCierre(
            req.SessionId, idEmpleado.ToString(), AhoraLima(), req.LatitudSalida, req.LongitudSalida, req.AccuracySalida), ct);
        return Respuesta(new { updated = r.Actualizada, sessionId = r.SessionId });
    }

    // ---------------------------------------------------------------- helpers

    private int? ResolverEmpleado() => int.TryParse(User.FindFirstValue("CodEmp"), out var id) ? id : null;

    private IActionResult SinEmpleado() => BadRequest(new { success = false, message = "El usuario no tiene un empleado asociado (CodEmp). Contacte al administrador." });

    private ContentResult Respuesta(object? data, string message = "ok")
        => Content(JsonSerializer.Serialize(new { success = true, message, data }, JsonCrudo), "application/json");

    private static IDictionary<string, object?> NormalizarFilaMes(IDictionary<string, object?> fila)
    {
        var r = new Dictionary<string, object?>(fila);
        var tiempo = r.GetValueOrDefault("TiempoTrabajado") ?? r.GetValueOrDefault("tiempoTrabajado");
        r["TiempoTrabajado"] = tiempo switch
        {
            TimeSpan t => $"{(int)t.TotalHours:00}:{t.Minutes:00}:{t.Seconds:00}",
            DateTime d => d.ToString("HH:mm:ss", CultureInfo.InvariantCulture),
            string s when s.Length >= 8 => s[..8],
            _ => string.Empty,
        };
        if (r.GetValueOrDefault("Estado") is null)
            r["Estado"] = r.GetValueOrDefault("estado") ?? r.GetValueOrDefault("EstadoMarcacion") ?? r.GetValueOrDefault("IdEstado") ?? string.Empty;
        return r;
    }

    private static bool EsErrorDeCampoImagen(Exception ex)
        => ex.Message.Contains("truncated", StringComparison.OrdinalIgnoreCase)
           || ex.Message.Contains("Error converting", StringComparison.OrdinalIgnoreCase);

    private static string LimpiarBase64(string s)
    {
        var i = s.IndexOf("base64,", StringComparison.OrdinalIgnoreCase);
        return i >= 0 ? s[(i + 7)..] : s;
    }

    private static DateTime? ParsearFecha(string? s)
        => DateTime.TryParseExact(s?.Trim(), "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var d) ? d : null;

    /// <summary>La app envía fechas ISO (UTC); el tracking se guarda en hora de Lima, igual que el backend Node.</summary>
    private static DateTime? ParsearFechaHora(string? s)
    {
        if (string.IsNullOrWhiteSpace(s)) return null;
        if (!DateTimeOffset.TryParse(s, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var dto)) return null;
        return TimeZoneInfo.ConvertTime(dto, ZonaLima()).DateTime;
    }

    private static DateTime AhoraLima() => TimeZoneInfo.ConvertTime(DateTimeOffset.UtcNow, ZonaLima()).DateTime;

    private static TimeZoneInfo ZonaLima()
    {
        foreach (var id in new[] { "SA Pacific Standard Time", "America/Lima" })
        {
            try { return TimeZoneInfo.FindSystemTimeZoneById(id); } catch (TimeZoneNotFoundException) { }
        }
        return TimeZoneInfo.Utc;
    }

    // ---------------------------------------------------------------- cuerpos de petición

    public sealed class RegistrarAsistenciaRequest
    {
        public string? Tipo { get; set; }
        public decimal? Lat { get; set; }
        public decimal? Lon { get; set; }
        public decimal? Accuracy { get; set; }
        public string? FechaAsistencia { get; set; }
        public string? Comentario { get; set; }
        public int? EstadoMarcacion { get; set; }
        public int? EstadoSalida { get; set; }
        public string? ImagenBase64 { get; set; }
    }

    public sealed class ListadoDiarioRequest { public string? UsuarioCre { get; set; } }

    public sealed class TrackingInicioRequest
    {
        public string? FechaAsistencia { get; set; }
        public string? Plataforma { get; set; }
        public decimal? LatitudIngreso { get; set; }
        public decimal? LongitudIngreso { get; set; }
        public decimal? AccuracyIngreso { get; set; }
    }

    public sealed class TrackingPuntosRequest
    {
        public long? SessionId { get; set; }
        public List<TrackingPuntoRequest>? Points { get; set; }
    }

    public sealed class TrackingPuntoRequest
    {
        public string? FechaHora { get; set; }
        public decimal? Latitud { get; set; }
        public decimal? Longitud { get; set; }
        public decimal? Accuracy { get; set; }
        public decimal? Speed { get; set; }
        public decimal? Heading { get; set; }
        public string? Source { get; set; }
    }

    public sealed class TrackingCierreRequest
    {
        public long? SessionId { get; set; }
        public decimal? LatitudSalida { get; set; }
        public decimal? LongitudSalida { get; set; }
        public decimal? AccuracySalida { get; set; }
    }
}
