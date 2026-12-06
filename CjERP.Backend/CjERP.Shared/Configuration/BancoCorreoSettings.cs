namespace CjERP.Shared.Configuration;

/// <summary>
/// Casilla Gmail de donde se leen los recibos de pagos bancarios (IMAP). El usuario y la contraseña de aplicación van en
/// variables de entorno (<c>BancoCorreo__User</c>, <c>BancoCorreo__AppPassword</c>), nunca en appsettings.json.
/// </summary>
public sealed class BancoCorreoSettings
{
    public string Host { get; set; } = "imap.gmail.com";
    public int Port { get; set; } = 993;
    public string User { get; set; } = string.Empty;
    public string AppPassword { get; set; } = string.Empty;
    public string Carpeta { get; set; } = "INBOX";
    public int TimeoutSeconds { get; set; } = 60;
}
