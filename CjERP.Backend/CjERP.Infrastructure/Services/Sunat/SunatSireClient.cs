using System.IO.Compression;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using CjERP.Application.DTOs;
using CjERP.Application.Interfaces.Services;
using CjERP.Shared.Configuration;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.Options;

namespace CjERP.Infrastructure.Services.Sunat;

/// <summary>
/// Cliente de la API SIRE (RVIE). Flujo del manual "Servicios Web Api - SIRE Ventas v32":
/// 5.1 token OAuth2 -> 5.18 exportapropuesta (devuelve numTicket) -> 5.16 consultaestadotickets (espera) -> 5.17 archivoreporte (ZIP con el TXT).
/// No se cachea el token (el job es diario); no se registran credenciales ni el contenido del archivo.
/// PV: validar contra SUNAT real (username = RUC + usuario sin espacio; codigos de estado de ticket).
/// </summary>
public sealed class SunatSireClient : ISunatSireClient
{
    private const string CodLibroRvie = "140000"; // ventas (RVIE)
    private const string CodLibroRce = "080000";  // compras (RCE)
    private const string ScopeSire = "https://api-sire.sunat.gob.pe";

    private readonly HttpClient _http;
    private readonly SunatSireSettings _settings;
    private readonly IMemoryCache _cache;
    private string _infoToken = string.Empty;
    private SunatSireEmpresaSettings _emp = new();

    // Esperas ante 429/503 (SUNAT limita la frecuencia); se respeta Retry-After si viene.
    private static readonly int[] EsperasReintentoSegundos = { 15, 30, 60, 90 };

    public SunatSireClient(HttpClient http, IOptions<SunatSireSettings> settings, IMemoryCache cache)
    {
        _http = http;
        _settings = settings.Value;
        _cache = cache;
    }

    /// <summary>Envia la peticion y, si SUNAT responde 429/503, espera y reintenta (hasta 4 veces).</summary>
    private async Task<HttpResponseMessage> EnviarAsync(Func<HttpRequestMessage> crear, CancellationToken ct)
    {
        for (var intento = 0; ; intento++)
        {
            using var req = crear();
            var resp = await _http.SendAsync(req, HttpCompletionOption.ResponseContentRead, ct);
            var codigo = (int)resp.StatusCode;
            if (codigo is not (429 or 503) || intento >= EsperasReintentoSegundos.Length)
            {
                return resp;
            }

            var espera = TimeSpan.FromSeconds(EsperasReintentoSegundos[intento]);
            var retryAfter = resp.Headers.RetryAfter;
            if (retryAfter?.Delta is { } delta && delta > espera) espera = delta;
            if (espera > TimeSpan.FromMinutes(3)) espera = TimeSpan.FromMinutes(3);
            resp.Dispose();
            await Task.Delay(espera, ct);
        }
    }

    public Task<SunatSireArchivoDto> DescargarPropuestaVentasAsync(string periodo, string? ruc = null, CancellationToken cancellationToken = default, string? etiqueta = null)
    {
        // Ventas (RVIE), manual v32 5.18: exportapropuesta.
        var ruta = $"{_settings.ApiBaseUrl.TrimEnd('/')}/v1/contribuyente/migeigv/libros/rvie/propuesta/web/propuesta/{periodo}/exportapropuesta?codTipoArchivo=0";
        return DescargarPropuestaAsync(periodo, ruta, CodLibroRvie, "solicitud de propuesta de ventas (5.18)", ruc, etiqueta, cancellationToken);
    }

    public Task<SunatSireArchivoDto> DescargarPropuestaComprasAsync(string periodo, string? ruc = null, CancellationToken cancellationToken = default, string? etiqueta = null)
    {
        // Compras (RCE), manual v29 5.34: exportacioncomprobantepropuesta (codOrigenEnvio=2 = servicio API).
        var ruta = $"{_settings.ApiBaseUrl.TrimEnd('/')}/v1/contribuyente/migeigv/libros/rce/propuesta/web/propuesta/{periodo}/exportacioncomprobantepropuesta?codTipoArchivo=0&codOrigenEnvio=2";
        return DescargarPropuestaAsync(periodo, ruta, CodLibroRce, "solicitud de propuesta de compras (5.34)", ruc, etiqueta, cancellationToken);
    }

    private async Task<SunatSireArchivoDto> DescargarPropuestaAsync(string periodo, string rutaPropuesta, string codLibro, string paso, string? ruc, string? etiqueta, CancellationToken cancellationToken)
    {
        if (!Regex.IsMatch(periodo ?? string.Empty, @"^\d{4}(0[1-9]|1[0-2])$"))
        {
            throw new ArgumentException("El periodo debe tener el formato yyyyMM (p. ej. 202612).");
        }

        _emp = ResolverEmpresa(ruc, etiqueta);
        ValidarConfiguracion();
        var token = await ObtenerTokenAsync(cancellationToken);

        // Solicita la propuesta en TXT (codTipoArchivo=0) y devuelve el ticket.
        JsonDocument docTicket;
        try
        {
            docTicket = await GetJsonAsync(rutaPropuesta, token, cancellationToken, paso);
        }
        catch (InvalidOperationException ex) when (ex.Message.Contains("HTTP 401"))
        {
            // Se vio un 401 pasajero con credenciales correctas: se pide un token nuevo y se reintenta UNA vez.
            // Si vuelve a fallar, es un problema real de afiliación / permiso SIRE del usuario SOL.
            _cache.Remove("sunat-sire-token-" + _emp.Ruc.Trim());
            await Task.Delay(TimeSpan.FromSeconds(5), cancellationToken);
            token = await ObtenerTokenAsync(cancellationToken);
            docTicket = await GetJsonAsync(rutaPropuesta, token, cancellationToken, paso);
        }

        using var _ = docTicket;
        var numTicket = Texto(docTicket.RootElement, "numTicket");
        if (string.IsNullOrWhiteSpace(numTicket))
        {
            throw new InvalidOperationException("SUNAT no devolvio numero de ticket para la propuesta.");
        }

        // 5.16: consulta el estado hasta que termine.
        var (codProceso, perTributario, nombreReporte, codTipoReporte) = await EsperarTicketAsync(periodo, numTicket, codLibro, token, cancellationToken);

        // 5.17: descarga el ZIP y extrae el TXT.
        var rutaArchivo = $"{_settings.ApiBaseUrl.TrimEnd('/')}/v1/contribuyente/migeigv/libros/rvierce/gestionprocesosmasivos/web/masivo/archivoreporte"
            + $"?nomArchivoReporte={Uri.EscapeDataString(nombreReporte)}&codTipoArchivoReporte={Uri.EscapeDataString(codTipoReporte)}"
            + $"&perTributario={Uri.EscapeDataString(perTributario)}&codProceso={Uri.EscapeDataString(codProceso)}"
            + $"&numTicket={Uri.EscapeDataString(numTicket)}&codLibro={codLibro}";
        var bytes = await GetBytesAsync(rutaArchivo, token, cancellationToken);
        var (nombreTxt, contenido) = ExtraerTxt(bytes, nombreReporte);

        return new SunatSireArchivoDto
        {
            Periodo = periodo,
            NumTicket = numTicket,
            NombreArchivo = nombreTxt,
            Contenido = contenido
        };
    }

    /// <summary>Empresa por RUC; sin RUC, la principal. Si el RUC no está configurado, falla con un mensaje claro.</summary>
    private SunatSireEmpresaSettings ResolverEmpresa(string? ruc, string? etiqueta)
    {
        var empresas = string.IsNullOrWhiteSpace(etiqueta) ? _settings.ObtenerEmpresas() : _settings.ObtenerEmpresasReservadas(etiqueta);
        if (string.IsNullOrWhiteSpace(ruc))
        {
            return empresas.FirstOrDefault() ?? new SunatSireEmpresaSettings();
        }

        return empresas.FirstOrDefault(e => string.Equals(e.Ruc.Trim(), ruc.Trim(), StringComparison.Ordinal))
               ?? throw new InvalidOperationException($"El RUC {ruc.Trim()} no tiene credenciales SUNAT configuradas.");
    }

    private void ValidarConfiguracion()
    {
        var faltan = new List<string>();
        if (string.IsNullOrWhiteSpace(_emp.Ruc)) faltan.Add("Sunat:Ruc");
        if (string.IsNullOrWhiteSpace(_emp.UsuarioSol)) faltan.Add("Sunat:UsuarioSol");
        if (string.IsNullOrWhiteSpace(_emp.ClaveSol)) faltan.Add("Sunat:ClaveSol");
        if (string.IsNullOrWhiteSpace(_emp.ClientId)) faltan.Add("Sunat:ClientId");
        if (string.IsNullOrWhiteSpace(_emp.ClientSecret)) faltan.Add("Sunat:ClientSecret");
        if (faltan.Count > 0)
        {
            throw new InvalidOperationException("Faltan credenciales de SUNAT en la configuracion: " + string.Join(", ", faltan) + ".");
        }
    }

    // 5.1 Api Seguridad: POST form-urlencoded.
    private async Task<string> ObtenerTokenAsync(CancellationToken ct)
    {
        // El token se reutiliza entre periodos (dura ~1 h) para no golpear la API de seguridad en cada descarga.
        var claveCache = "sunat-sire-token-" + _emp.Ruc.Trim();
        if (_cache.TryGetValue(claveCache, out string? guardado) && !string.IsNullOrWhiteSpace(guardado))
        {
            return guardado;
        }

        var url = $"{_settings.SeguridadBaseUrl.TrimEnd('/')}/v1/clientessol/{Uri.EscapeDataString(_emp.ClientId)}/oauth2/token/";
        using var resp = await EnviarAsync(() => new HttpRequestMessage(HttpMethod.Post, url)
        {
            Content = new FormUrlEncodedContent(new Dictionary<string, string>
            {
                ["grant_type"] = "password",
                ["scope"] = ScopeSire,
                ["client_id"] = _emp.ClientId,
                ["client_secret"] = _emp.ClientSecret,
                ["username"] = _emp.Ruc.Trim() + _emp.UsuarioSol.Trim(),
                ["password"] = _emp.ClaveSol
            })
        }, ct);
        var cuerpo = await resp.Content.ReadAsStringAsync(ct);
        if (!resp.IsSuccessStatusCode)
        {
            throw new InvalidOperationException($"SUNAT rechazo la autenticacion (HTTP {(int)resp.StatusCode}): {Recortar(cuerpo)}");
        }

        using var doc = JsonDocument.Parse(cuerpo);
        var token = Texto(doc.RootElement, "access_token");
        if (string.IsNullOrWhiteSpace(token))
        {
            throw new InvalidOperationException("SUNAT no devolvio access_token.");
        }

        // Datos NO secretos del token, solo para diagnostico (nunca el token en si).
        _infoToken = $"token_type={Texto(doc.RootElement, "token_type")}, expires_in={Texto(doc.RootElement, "expires_in")}, scope={Texto(doc.RootElement, "scope")}, jwt=[{ResumenJwt(token)}]";

        var segundos = int.TryParse(Texto(doc.RootElement, "expires_in"), out var exp) && exp > 0 ? exp : 3600;
        _cache.Set(claveCache, token, TimeSpan.FromSeconds(Math.Max(60, segundos - 300)));
        return token;
    }

    private async Task<(string CodProceso, string PerTributario, string NombreReporte, string CodTipoReporte)> EsperarTicketAsync(
        string periodo, string numTicket, string codLibro, string token, CancellationToken ct)
    {
        var url = $"{_settings.ApiBaseUrl.TrimEnd('/')}/v1/contribuyente/migeigv/libros/rvierce/gestionprocesosmasivos/web/masivo/consultaestadotickets"
            + $"?perIni={periodo}&perFin={periodo}&page=1&perPage=20&numTicket={Uri.EscapeDataString(numTicket)}"
            + $"&codLibro={codLibro}&codOrigenEnvio=2";

        var limite = DateTime.UtcNow.AddSeconds(Math.Max(10, _settings.EsperaMaximaSegundos));
        var espera = TimeSpan.FromSeconds(Math.Max(2, _settings.IntervaloConsultaSegundos));
        string ultimoEstado = "(sin estado)";

        while (true)
        {
            using var doc = await GetJsonAsync(url, token, ct, "estado del ticket (5.16)");
            if (doc.RootElement.TryGetProperty("registros", out var registros) && registros.ValueKind == JsonValueKind.Array)
            {
                foreach (var reg in registros.EnumerateArray())
                {
                    if (!string.Equals(Texto(reg, "numTicket"), numTicket, StringComparison.OrdinalIgnoreCase)) continue;

                    var estado = Texto(reg, "codEstadoProceso");
                    ultimoEstado = $"{estado} {Texto(reg, "desEstadoProceso")}".Trim();

                    // Anexo III: 01 cargado, 02 validando, 05 en proceso (esperar); 03 con errores, 04 sin errores, 06 terminado.
                    if (estado is "03" or "3" or "04" or "4" or "06" or "6")
                    {
                        if (reg.TryGetProperty("archivoReporte", out var archivos) && archivos.ValueKind == JsonValueKind.Array)
                        {
                            foreach (var a in archivos.EnumerateArray())
                            {
                                var nombre = Texto(a, "nomArchivoReporte");
                                if (string.IsNullOrWhiteSpace(nombre)) continue;
                                // El manual escribe el campo de salida como "codTipoAchivoReporte" (sin r); se aceptan ambas formas.
                                var tipo = Texto(a, "codTipoArchivoReporte");
                                if (string.IsNullOrEmpty(tipo)) tipo = Texto(a, "codTipoAchivoReporte");
                                return (Texto(reg, "codProceso"), Texto(reg, "perTributario") is { Length: > 0 } p ? p : periodo, nombre, tipo);
                            }
                        }

                        throw new InvalidOperationException(
                            $"El ticket {numTicket} termino (estado {ultimoEstado}) pero SUNAT no devolvio archivo. " +
                            "Si el periodo no tiene comprobantes, es normal.");
                    }
                }
            }

            if (DateTime.UtcNow + espera > limite)
            {
                throw new TimeoutException($"SUNAT no termino el ticket {numTicket} a tiempo (ultimo estado: {ultimoEstado}). Reintente mas tarde.");
            }

            await Task.Delay(espera, ct);
        }
    }

    private async Task<JsonDocument> GetJsonAsync(string url, string token, CancellationToken ct, string paso)
    {
        using var resp = await EnviarAsync(() => NuevaPeticionGet(url, token), ct);
        var cuerpo = await resp.Content.ReadAsStringAsync(ct);
        if (!resp.IsSuccessStatusCode)
        {
            if ((int)resp.StatusCode == 401) _cache.Remove("sunat-sire-token-" + _emp.Ruc.Trim());
            var limite = (int)resp.StatusCode == 429
                ? " SUNAT limita la frecuencia de consultas: espere unos minutos y reintente (los periodos ya grabados no se duplican)."
                : string.Empty;
            var pista = limite + ((int)resp.StatusCode is 401 or 403
                ? " El token se obtuvo, pero SUNAT no lo acepta para SIRE: revise que la empresa este afiliada al SIRE y que el usuario SOL tenga permiso SIRE (RVIE). Token recibido: [" + _infoToken + "]."
                : string.Empty);
            var www = resp.Headers.WwwAuthenticate.Count > 0 ? $" WWW-Authenticate: {resp.Headers.WwwAuthenticate}." : string.Empty;
            throw new InvalidOperationException($"Paso '{paso}': SUNAT respondio HTTP {(int)resp.StatusCode}: {Recortar(cuerpo)}{www}{pista}");
        }

        return JsonDocument.Parse(cuerpo);
    }

    private async Task<byte[]> GetBytesAsync(string url, string token, CancellationToken ct)
    {
        using var resp = await EnviarAsync(() => NuevaPeticionGet(url, token), ct);
        if (!resp.IsSuccessStatusCode)
        {
            var cuerpo = await resp.Content.ReadAsStringAsync(ct);
            throw new InvalidOperationException($"SUNAT no entrego el archivo (HTTP {(int)resp.StatusCode}): {Recortar(cuerpo)}");
        }

        return await resp.Content.ReadAsByteArrayAsync(ct);
    }

    private static HttpRequestMessage NuevaPeticionGet(string url, string token)
    {
        var req = new HttpRequestMessage(HttpMethod.Get, url);
        req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        req.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
        return req;
    }

    /// <summary>El archivo llega como ZIP con el TXT dentro; si SUNAT lo entregara plano, se usa tal cual.</summary>
    private static (string Nombre, string Contenido) ExtraerTxt(byte[] bytes, string nombreReporte)
    {
        if (bytes.Length > 4 && bytes[0] == 0x50 && bytes[1] == 0x4B)
        {
            using var zip = new ZipArchive(new MemoryStream(bytes), ZipArchiveMode.Read);
            var entrada = zip.Entries.FirstOrDefault(e => e.FullName.EndsWith(".txt", StringComparison.OrdinalIgnoreCase))
                          ?? zip.Entries.FirstOrDefault(e => e.Length > 0)
                          ?? throw new InvalidOperationException("El ZIP de SUNAT esta vacio.");
            using var ms = new MemoryStream();
            using (var s = entrada.Open()) s.CopyTo(ms);
            return (entrada.Name, Decodificar(ms.ToArray()));
        }

        return (nombreReporte, Decodificar(bytes));
    }

    private static string Decodificar(byte[] datos)
    {
        try
        {
            return new UTF8Encoding(false, true).GetString(datos).TrimStart('﻿');
        }
        catch (DecoderFallbackException)
        {
            return Encoding.Latin1.GetString(datos);
        }
    }

    /// <summary>
    /// Solo para diagnostico: nombres de los claims del JWT y el valor de los que indican destino/alcance (aud, scope, scp, iss).
    /// Nunca devuelve la firma ni el token; no incluye datos personales (ruc, usuario, etc.).
    /// </summary>
    private static string ResumenJwt(string token)
    {
        try
        {
            var partes = token.Split('.');
            if (partes.Length < 2) return "no es JWT";
            var b64 = partes[1].Replace('-', '+').Replace('_', '/');
            b64 = b64.PadRight(b64.Length + (4 - b64.Length % 4) % 4, '=');
            using var doc = JsonDocument.Parse(Convert.FromBase64String(b64));
            var items = new List<string>();
            foreach (var p in doc.RootElement.EnumerateObject())
            {
                var n = p.Name.ToLowerInvariant();
                items.Add(n is "aud" or "scope" or "scp" or "iss" or "scopes"
                    ? $"{p.Name}={Recortar(p.Value.ToString())}"
                    : p.Name);
            }

            return string.Join(", ", items);
        }
        catch
        {
            return "no se pudo leer";
        }
    }

    /// <summary>Lee una propiedad como texto sin importar si SUNAT la envia como string o numero.</summary>
    private static string Texto(JsonElement e, string nombre)
    {
        if (e.ValueKind != JsonValueKind.Object) return string.Empty;
        foreach (var p in e.EnumerateObject())
        {
            if (!string.Equals(p.Name, nombre, StringComparison.OrdinalIgnoreCase)) continue;
            return p.Value.ValueKind switch
            {
                JsonValueKind.String => p.Value.GetString() ?? string.Empty,
                JsonValueKind.Number => p.Value.GetRawText(),
                _ => string.Empty
            };
        }

        return string.Empty;
    }

    /// <summary>Recorta el cuerpo de error; si es HTML del portal de SUNAT (p. ej. "401 Authorization Required") solo conserva el titulo.</summary>
    private static string Recortar(string s)
    {
        if (s.TrimStart().StartsWith('<'))
        {
            var m = Regex.Match(s, @"<title>(.*?)</title>", RegexOptions.IgnoreCase | RegexOptions.Singleline);
            return m.Success ? $"(HTML) {m.Groups[1].Value.Trim()}" : "(respuesta HTML)";
        }

        return s.Length <= 300 ? s : s[..300] + "...";
    }
}
