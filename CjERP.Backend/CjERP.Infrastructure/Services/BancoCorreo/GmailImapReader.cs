using System.Text.Json;
using CjERP.Application.DTOs;
using CjERP.Application.Interfaces.Services;
using CjERP.Shared.Configuration;
using MailKit;
using MailKit.Net.Imap;
using MailKit.Search;
using MailKit.Security;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using MimeKit;

namespace CjERP.Infrastructure.Services.BancoCorreo;

/// <summary>
/// Lee la casilla de Gmail por IMAP, iniciando sesion con OAuth (refresh token, sin verificacion en dos pasos) o, si no hay
/// OAuth, con una contrasena de aplicacion. Solo lectura: no marca ni mueve correos. Descarga
/// únicamente las partes de texto y HTML (no los adjuntos) de los correos que aún no se registraron.
/// </summary>
public sealed class GmailImapReader : IBancoCorreoReader
{
    private static readonly HttpClient Http = new() { Timeout = TimeSpan.FromSeconds(30) };

    private readonly BancoCorreoSettings _settings;
    private readonly ILogger<GmailImapReader> _logger;

    public GmailImapReader(IOptions<BancoCorreoSettings> settings, ILogger<GmailImapReader> logger)
    {
        _settings = settings.Value;
        _logger = logger;
    }

    private bool UsaOAuth =>
        !string.IsNullOrWhiteSpace(_settings.ClientId)
        && !string.IsNullOrWhiteSpace(_settings.ClientSecret)
        && !string.IsNullOrWhiteSpace(_settings.RefreshToken);

    public bool EstaConfigurado =>
        !string.IsNullOrWhiteSpace(_settings.User) && (UsaOAuth || !string.IsNullOrWhiteSpace(_settings.AppPassword));

    public async Task<BancoCorreoLecturaResultado> LeerAsync(
        DateTime desde,
        DateTime? hasta,
        ISet<string> yaLeidos,
        Func<BancoCorreoMensaje, bool> interesa,
        CancellationToken cancellationToken = default)
    {
        if (!EstaConfigurado)
            throw new InvalidOperationException(
                "Falta configurar la casilla de Gmail en el servidor: BancoCorreo__User y, o bien las credenciales OAuth " +
                "(BancoCorreo__ClientId, BancoCorreo__ClientSecret y BancoCorreo__RefreshToken), o bien BancoCorreo__AppPassword.");

        using var client = new ImapClient { Timeout = Math.Max(10, _settings.TimeoutSeconds) * 1000 };
        await client.ConnectAsync(_settings.Host, _settings.Port, SecureSocketOptions.SslOnConnect, cancellationToken);
        if (UsaOAuth)
        {
            var accessToken = await ObtenerAccessTokenAsync(cancellationToken);
            await client.AuthenticateAsync(new SaslMechanismOAuth2(_settings.User, accessToken), cancellationToken);
        }
        else
        {
            await client.AuthenticateAsync(_settings.User, _settings.AppPassword, cancellationToken);
        }

        var carpeta = string.Equals(_settings.Carpeta, "INBOX", StringComparison.OrdinalIgnoreCase)
            ? client.Inbox
            : await client.GetFolderAsync(_settings.Carpeta, cancellationToken);
        await carpeta.OpenAsync(FolderAccess.ReadOnly, cancellationToken);

        // SINCE es inclusivo y BEFORE exclusivo, ambos por fecha (sin hora): para incluir el dia "hasta" se pide antes del dia siguiente.
        SearchQuery consulta = SearchQuery.DeliveredAfter(desde.Date);
        if (hasta is not null) consulta = consulta.And(SearchQuery.DeliveredBefore(hasta.Value.Date.AddDays(1)));
        var uids = await carpeta.SearchAsync(consulta, cancellationToken);
        var resumenes = uids.Count == 0
            ? new List<IMessageSummary>()
            : (await carpeta.FetchAsync(
                uids,
                MessageSummaryItems.UniqueId | MessageSummaryItems.Envelope | MessageSummaryItems.BodyStructure,
                cancellationToken)).ToList();

        var aceptados = new List<BancoCorreoMensaje>();
        foreach (var resumen in resumenes)
        {
            cancellationToken.ThrowIfCancellationRequested();

            var messageId = resumen.Envelope?.MessageId;
            if (string.IsNullOrWhiteSpace(messageId))
                messageId = $"uid:{carpeta.UidValidity}:{resumen.UniqueId.Id}";   // correo sin Message-ID: llave estable de respaldo
            if (yaLeidos.Contains(messageId)) continue;

            try
            {
                var texto = await LeerParteAsync(carpeta, resumen.UniqueId, resumen.TextBody, cancellationToken);
                var html = await LeerParteAsync(carpeta, resumen.UniqueId, resumen.HtmlBody, cancellationToken);
                var fecha = resumen.Envelope?.Date ?? resumen.InternalDate ?? DateTimeOffset.UtcNow;
                var mensaje = new BancoCorreoMensaje(messageId, fecha, resumen.Envelope?.Subject ?? string.Empty, texto, html);

                if (interesa(mensaje)) aceptados.Add(mensaje);
            }
            catch (OperationCanceledException)
            {
                throw;
            }
            catch (Exception ex)
            {
                // Un correo que no se puede descargar no debe detener a los demás: se reintenta en la siguiente corrida.
                _logger.LogWarning(ex, "No se pudo descargar el correo {MessageId} de la casilla de pagos bancarios.", messageId);
            }
        }

        await client.DisconnectAsync(true, cancellationToken);
        return new BancoCorreoLecturaResultado(resumenes.Count, aceptados);
    }

    /// <summary>Cambia el refresh token por un token de acceso de corta vida (dura ~1 hora; se pide uno por lectura).</summary>
    private async Task<string> ObtenerAccessTokenAsync(CancellationToken cancellationToken)
    {
        using var contenido = new FormUrlEncodedContent(new Dictionary<string, string>
        {
            ["client_id"] = _settings.ClientId,
            ["client_secret"] = _settings.ClientSecret,
            ["refresh_token"] = _settings.RefreshToken,
            ["grant_type"] = "refresh_token"
        });
        using var respuesta = await Http.PostAsync("https://oauth2.googleapis.com/token", contenido, cancellationToken);
        var cuerpo = await respuesta.Content.ReadAsStringAsync(cancellationToken);

        if (!respuesta.IsSuccessStatusCode)
        {
            string? codigo = null;
            try { codigo = JsonDocument.Parse(cuerpo).RootElement.GetProperty("error").GetString(); } catch { /* respuesta no JSON */ }
            throw new InvalidOperationException(codigo == "invalid_grant"
                ? "Google rechazo el token de Gmail (vencio o fue revocado). Genere un nuevo BancoCorreo__RefreshToken; si la app OAuth sigue en modo 'pruebas' el token vence a los 7 dias: publiquela como 'en produccion'."
                : $"No se pudo obtener el token de acceso de Gmail (HTTP {(int)respuesta.StatusCode}{(codigo is null ? string.Empty : ": " + codigo)}). Revise BancoCorreo__ClientId y BancoCorreo__ClientSecret.");
        }

        using var documento = JsonDocument.Parse(cuerpo);
        return documento.RootElement.GetProperty("access_token").GetString()
            ?? throw new InvalidOperationException("Google no devolvio un token de acceso.");
    }

    private static async Task<string?> LeerParteAsync(
        IMailFolder carpeta,
        UniqueId uid,
        BodyPart? parte,
        CancellationToken cancellationToken)
    {
        if (parte is null) return null;
        var entidad = await carpeta.GetBodyPartAsync(uid, parte, cancellationToken);
        return (entidad as TextPart)?.Text;
    }
}
