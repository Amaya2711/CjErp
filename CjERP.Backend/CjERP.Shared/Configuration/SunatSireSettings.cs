namespace CjERP.Shared.Configuration;

/// <summary>
/// Credenciales de la API SIRE de SUNAT (seccion "Sunat"). NUNCA van en appsettings: en local con
/// <c>dotnet user-secrets</c> (Sunat:Ruc, Sunat:UsuarioSol, Sunat:ClaveSol, Sunat:ClientId, Sunat:ClientSecret) y en Railway
/// como variables de entorno (Sunat__Ruc, Sunat__UsuarioSol, ...).
/// </summary>
public sealed class SunatSireSettings
{
    public string Ruc { get; set; } = string.Empty;
    /// <summary>Usuario SOL (de preferencia secundario con permiso SIRE).</summary>
    public string UsuarioSol { get; set; } = string.Empty;
    public string ClaveSol { get; set; } = string.Empty;
    /// <summary>"ID" de la aplicacion registrada en SOL > Credenciales de API SUNAT.</summary>
    public string ClientId { get; set; } = string.Empty;
    /// <summary>"CLAVE" de la aplicacion registrada en SOL > Credenciales de API SUNAT.</summary>
    public string ClientSecret { get; set; } = string.Empty;

    public string SeguridadBaseUrl { get; set; } = "https://api-seguridad.sunat.gob.pe";
    public string ApiBaseUrl { get; set; } = "https://api-sire.sunat.gob.pe";
    /// <summary>Segundos maximos esperando que SUNAT termine de generar el archivo (ticket).</summary>
    public int EsperaMaximaSegundos { get; set; } = 240;
    public int IntervaloConsultaSegundos { get; set; } = 5;
}
