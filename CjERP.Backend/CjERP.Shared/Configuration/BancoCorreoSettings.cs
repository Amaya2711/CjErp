namespace CjERP.Shared.Configuration;

/// <summary>
/// Casilla Gmail de donde se leen los recibos de pagos bancarios (IMAP). Los datos sensibles van en variables de entorno o
/// user-secrets, nunca en appsettings.json. Dos formas de iniciar sesion (si hay OAuth completo se usa esa):
/// <list type="bullet">
/// <item>OAuth (no requiere verificacion en dos pasos): <c>User</c>, <c>ClientId</c>, <c>ClientSecret</c>, <c>RefreshToken</c>.</item>
/// <item>Contrasena de aplicacion de Google (exige verificacion en dos pasos): <c>User</c>, <c>AppPassword</c>.</item>
/// </list>
/// </summary>
public sealed class BancoCorreoSettings
{
    public string Host { get; set; } = "imap.gmail.com";
    public int Port { get; set; } = 993;
    public string User { get; set; } = string.Empty;
    public string AppPassword { get; set; } = string.Empty;
    /// <summary>Cliente OAuth de Google Cloud (tipo aplicacion web).</summary>
    public string ClientId { get; set; } = string.Empty;
    public string ClientSecret { get; set; } = string.Empty;
    /// <summary>Token de larga vida obtenido una sola vez con el alcance https://mail.google.com/ (IMAP).</summary>
    public string RefreshToken { get; set; } = string.Empty;
    public string Carpeta { get; set; } = "INBOX";
    public int TimeoutSeconds { get; set; } = 60;
}
