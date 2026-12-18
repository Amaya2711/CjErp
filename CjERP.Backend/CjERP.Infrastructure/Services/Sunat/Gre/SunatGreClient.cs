using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using CjERP.Shared.Configuration;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.Options;

namespace CjERP.Infrastructure.Services.Sunat.Gre;

public sealed record GreTicketEstado(string CodRespuesta, string? CdrBase64, string? Mensaje);

/// <summary>
/// Cliente de la API REST de GRE de SUNAT: token OAuth2 (mismo flujo que SIRE, con scope api-cpe), envio del ZIP firmado y consulta del ticket.
/// PV: rutas/campos tomados del manual de servicios GRE (POST .../gem/comprobantes/{ruc}-09-{serie}-{numero}; GET .../gem/comprobantes/envios/{ticket});
/// validar con el primer envio real. Las credenciales (ID/CLAVE de API) son las de <see cref="SunatSireSettings"/>.
/// </summary>
public sealed class SunatGreClient
{
    private readonly HttpClient _http;
    private readonly SunatGreSettings _gre;
    private readonly SunatSireSettings _sire;
    private readonly IMemoryCache _cache;

    public SunatGreClient(HttpClient http, IOptions<SunatGreSettings> gre, IOptions<SunatSireSettings> sire, IMemoryCache cache)
    {
        _http = http;
        _gre = gre.Value;
        _sire = sire.Value;
        _cache = cache;
    }

    public async Task<string> EnviarAsync(string ruc, string serie, int numero, string nombreZip, byte[] zip, string hashHex, CancellationToken ct)
    {
        var token = await ObtenerTokenAsync(ruc, ct);
        var url = $"{_gre.ApiBaseUrl.TrimEnd('/')}/v1/contribuyente/gem/comprobantes/{ruc}-09-{serie}-{numero}";
        var cuerpo = JsonSerializer.Serialize(new { archivo = new { nomArchivo = nombreZip, arcGreZip = Convert.ToBase64String(zip), hashZip = hashHex } });
        using var req = new HttpRequestMessage(HttpMethod.Post, url) { Content = new StringContent(cuerpo, Encoding.UTF8, "application/json") };
        req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        using var resp = await _http.SendAsync(req, ct);
        var texto = await resp.Content.ReadAsStringAsync(ct);
        if (!resp.IsSuccessStatusCode)
            throw new InvalidOperationException($"SUNAT rechazo el envio (HTTP {(int)resp.StatusCode}): {Recortar(texto)}");
        using var doc = JsonDocument.Parse(texto);
        var ticket = Texto(doc.RootElement, "numTicket");
        return string.IsNullOrWhiteSpace(ticket) ? throw new InvalidOperationException("SUNAT no devolvio numTicket: " + Recortar(texto)) : ticket;
    }

    /// <summary>codRespuesta: 0 = aceptado, 98 = en proceso, 99 = rechazado/con errores (PV: confirmar con SUNAT).</summary>
    public async Task<GreTicketEstado> ConsultarTicketAsync(string ruc, string ticket, CancellationToken ct)
    {
        var token = await ObtenerTokenAsync(ruc, ct);
        var url = $"{_gre.ApiBaseUrl.TrimEnd('/')}/v1/contribuyente/gem/comprobantes/envios/{Uri.EscapeDataString(ticket)}";
        using var req = new HttpRequestMessage(HttpMethod.Get, url);
        req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        using var resp = await _http.SendAsync(req, ct);
        var texto = await resp.Content.ReadAsStringAsync(ct);
        if (!resp.IsSuccessStatusCode)
            throw new InvalidOperationException($"SUNAT rechazo la consulta del ticket (HTTP {(int)resp.StatusCode}): {Recortar(texto)}");
        using var doc = JsonDocument.Parse(texto);
        var root = doc.RootElement;
        string? msg = null;
        if (root.TryGetProperty("error", out var err) && err.ValueKind == JsonValueKind.Object)
            msg = $"{Texto(err, "numError")} {Texto(err, "desError")}".Trim();
        return new GreTicketEstado(Texto(root, "codRespuesta") ?? "", Texto(root, "arcCdr"), msg);
    }

    private async Task<string> ObtenerTokenAsync(string ruc, CancellationToken ct)
    {
        var emp = _sire.ObtenerEmpresas().FirstOrDefault(e => string.Equals(e.Ruc.Trim(), ruc.Trim(), StringComparison.Ordinal))
            ?? throw new InvalidOperationException($"No hay credenciales SUNAT configuradas para el RUC {ruc} (seccion Sunat).");
        if (!emp.Completa) throw new InvalidOperationException($"Credenciales SUNAT incompletas para el RUC {ruc}.");

        var clave = "sunat-gre-token-" + ruc.Trim();
        if (_cache.TryGetValue(clave, out string? guardado) && !string.IsNullOrWhiteSpace(guardado)) return guardado;

        var url = $"{_gre.SeguridadBaseUrl.TrimEnd('/')}/v1/clientessol/{Uri.EscapeDataString(emp.ClientId)}/oauth2/token/";
        using var resp = await _http.PostAsync(url, new FormUrlEncodedContent(new Dictionary<string, string>
        {
            ["grant_type"] = "password",
            ["scope"] = _gre.Scope,
            ["client_id"] = emp.ClientId,
            ["client_secret"] = emp.ClientSecret,
            ["username"] = emp.Ruc.Trim() + emp.UsuarioSol.Trim(),
            ["password"] = emp.ClaveSol
        }), ct);
        var texto = await resp.Content.ReadAsStringAsync(ct);
        if (!resp.IsSuccessStatusCode)
            throw new InvalidOperationException($"SUNAT rechazo la autenticacion (HTTP {(int)resp.StatusCode}): {Recortar(texto)}");
        using var doc = JsonDocument.Parse(texto);
        var token = Texto(doc.RootElement, "access_token") ?? throw new InvalidOperationException("SUNAT no devolvio access_token.");
        var seg = int.TryParse(Texto(doc.RootElement, "expires_in"), out var e) && e > 0 ? e : 3600;
        _cache.Set(clave, token, TimeSpan.FromSeconds(Math.Max(60, seg - 300)));
        return token;
    }

    private static string? Texto(JsonElement el, string nombre) =>
        el.TryGetProperty(nombre, out var v) ? (v.ValueKind == JsonValueKind.String ? v.GetString() : v.ToString()) : null;

    private static string Recortar(string s) => s.Length > 400 ? s[..400] + "..." : s;
}
