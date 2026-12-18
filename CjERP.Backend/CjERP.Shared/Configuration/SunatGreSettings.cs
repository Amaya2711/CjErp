namespace CjERP.Shared.Configuration;

/// <summary>
/// Guia de Remision Electronica por la API REST de SUNAT (seccion "SunatGre"). Las credenciales OAuth (RUC, usuario SOL, ID y CLAVE de API)
/// se toman de <see cref="SunatSireSettings"/> (seccion "Sunat"). El certificado NUNCA va en appsettings: Railway = variables
/// <c>SunatGre__CertificadoPfxBase64</c> y <c>SunatGre__CertificadoClave</c>; local = <c>dotnet user-secrets</c> (SunatGre:CertificadoRuta / CertificadoClave).
/// </summary>
public sealed class SunatGreSettings
{
    /// <summary>false (por defecto) = solo genera y firma el XML; NO llama a SUNAT. Activar solo con certificado, credenciales y URL confirmados.</summary>
    public bool EnvioHabilitado { get; set; }

    /// <summary>PV: SUNAT solo documenta beta para los servicios SOAP; si no existe beta REST de guias, el envio real es contra produccion.</summary>
    public string ApiBaseUrl { get; set; } = "https://api-cpe.sunat.gob.pe";
    public string SeguridadBaseUrl { get; set; } = "https://api-seguridad.sunat.gob.pe";
    public string Scope { get; set; } = "https://api-cpe.sunat.gob.pe";

    /// <summary>Certificado .pfx en base64 (Railway) o ruta a un .pfx (local). Con el certificado se firma el XML (XMLDSig, RSA-SHA256).</summary>
    public string CertificadoPfxBase64 { get; set; } = string.Empty;
    public string CertificadoRuta { get; set; } = string.Empty;
    public string CertificadoClave { get; set; } = string.Empty;

    /// <summary>Sin certificado configurado, genera uno autofirmado en memoria (solo pruebas de firma; SUNAT lo rechazara en produccion).</summary>
    public bool PermitirCertificadoAutofirmado { get; set; } = true;

    public int EsperaMaximaSegundos { get; set; } = 60;
    public int IntervaloConsultaSegundos { get; set; } = 3;
}
