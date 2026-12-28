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

    /// <summary>
    /// Empresas ADICIONALES a la principal (la de las claves planas de arriba). Cada una con su propio usuario SOL y su propio
    /// ID/CLAVE de API (se generan en SOL por RUC). Railway: Sunat__Empresas__0__Ruc, Sunat__Empresas__0__UsuarioSol, ...__ClaveSol, ...__ClientId, ...__ClientSecret
    /// (siguiente empresa: __1__). Local: dotnet user-secrets Sunat:Empresas:0:Ruc, etc.
    /// </summary>
    public List<SunatSireEmpresaSettings> Empresas { get; set; } = new();

    /// <summary>Empresas a procesar: la principal (si tiene RUC) y las adicionales, sin repetir RUC.</summary>
    public List<SunatSireEmpresaSettings> ObtenerEmpresas()
    {
        var lista = new List<SunatSireEmpresaSettings>();
        if (!string.IsNullOrWhiteSpace(Ruc))
        {
            lista.Add(new SunatSireEmpresaSettings { Ruc = Ruc, UsuarioSol = UsuarioSol, ClaveSol = ClaveSol, ClientId = ClientId, ClientSecret = ClientSecret });
        }

        foreach (var e in Empresas)
        {
            // Las empresas con Etiqueta (p. ej. "PT") son RESERVADAS: no entran al job, ni a CxcDocumentos/CxpDocumentos, ni a la pantalla general.
            if (!string.IsNullOrWhiteSpace(e.Etiqueta)) continue;
            if (!string.IsNullOrWhiteSpace(e.Ruc) && !lista.Any(x => string.Equals(x.Ruc.Trim(), e.Ruc.Trim(), StringComparison.Ordinal)))
            {
                lista.Add(e);
            }
        }

        return lista;
    }

    /// <summary>
    /// Empresas RESERVADAS con la etiqueta indicada (p. ej. "PT" = T&amp;S). Solo las usa su pantalla propia (SIRE_PT); nunca se mezclan con el resto.
    /// Railway: Sunat__Empresas__N__Etiqueta=PT (+ Nombre, Ruc, UsuarioSol, ClaveSol, ClientId, ClientSecret).
    /// </summary>
    public List<SunatSireEmpresaSettings> ObtenerEmpresasReservadas(string etiqueta) =>
        Empresas
            .Where(e => !string.IsNullOrWhiteSpace(e.Ruc) && string.Equals(e.Etiqueta?.Trim(), etiqueta?.Trim(), StringComparison.OrdinalIgnoreCase))
            .ToList();

    public string SeguridadBaseUrl { get; set; } = "https://api-seguridad.sunat.gob.pe";
    public string ApiBaseUrl { get; set; } = "https://api-sire.sunat.gob.pe";
    /// <summary>Segundos maximos esperando que SUNAT termine de generar el archivo (ticket).</summary>
    public int EsperaMaximaSegundos { get; set; } = 240;
    public int IntervaloConsultaSegundos { get; set; } = 5;
}

/// <summary>Credenciales SIRE de una empresa (un RUC). Nunca en appsettings.</summary>
public sealed class SunatSireEmpresaSettings
{
    public string Ruc { get; set; } = string.Empty;
    public string UsuarioSol { get; set; } = string.Empty;
    public string ClaveSol { get; set; } = string.Empty;
    public string ClientId { get; set; } = string.Empty;
    public string ClientSecret { get; set; } = string.Empty;
    /// <summary>Si tiene valor (p. ej. "PT"), la empresa es reservada: se excluye de <see cref="SunatSireSettings.ObtenerEmpresas"/>.</summary>
    public string? Etiqueta { get; set; }
    /// <summary>Nombre para mostrar (solo empresas reservadas).</summary>
    public string? Nombre { get; set; }

    public bool Completa =>
        !string.IsNullOrWhiteSpace(Ruc) && !string.IsNullOrWhiteSpace(UsuarioSol) && !string.IsNullOrWhiteSpace(ClaveSol) &&
        !string.IsNullOrWhiteSpace(ClientId) && !string.IsNullOrWhiteSpace(ClientSecret);
}
