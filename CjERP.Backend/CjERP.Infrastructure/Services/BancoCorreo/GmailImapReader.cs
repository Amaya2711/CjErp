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
/// Lee la casilla de Gmail por IMAP con una contraseña de aplicación. Solo lectura: no marca ni mueve correos. Descarga
/// únicamente las partes de texto y HTML (no los adjuntos) de los correos que aún no se registraron.
/// </summary>
public sealed class GmailImapReader : IBancoCorreoReader
{
    private readonly BancoCorreoSettings _settings;
    private readonly ILogger<GmailImapReader> _logger;

    public GmailImapReader(IOptions<BancoCorreoSettings> settings, ILogger<GmailImapReader> logger)
    {
        _settings = settings.Value;
        _logger = logger;
    }

    public bool EstaConfigurado =>
        !string.IsNullOrWhiteSpace(_settings.User) && !string.IsNullOrWhiteSpace(_settings.AppPassword);

    public async Task<BancoCorreoLecturaResultado> LeerAsync(
        DateTime desde,
        ISet<string> yaLeidos,
        Func<BancoCorreoMensaje, bool> interesa,
        CancellationToken cancellationToken = default)
    {
        if (!EstaConfigurado)
            throw new InvalidOperationException(
                "Falta configurar la casilla de Gmail en el servidor (variables BancoCorreo__User y BancoCorreo__AppPassword).");

        using var client = new ImapClient { Timeout = Math.Max(10, _settings.TimeoutSeconds) * 1000 };
        await client.ConnectAsync(_settings.Host, _settings.Port, SecureSocketOptions.SslOnConnect, cancellationToken);
        await client.AuthenticateAsync(_settings.User, _settings.AppPassword, cancellationToken);

        var carpeta = string.Equals(_settings.Carpeta, "INBOX", StringComparison.OrdinalIgnoreCase)
            ? client.Inbox
            : await client.GetFolderAsync(_settings.Carpeta, cancellationToken);
        await carpeta.OpenAsync(FolderAccess.ReadOnly, cancellationToken);

        var uids = await carpeta.SearchAsync(SearchQuery.DeliveredAfter(desde.Date), cancellationToken);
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
