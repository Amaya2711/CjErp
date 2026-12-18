using System.IO.Compression;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Security.Cryptography.Xml;
using System.Text;
using System.Xml;
using CjERP.Shared.Configuration;

namespace CjERP.Infrastructure.Services.Sunat.Gre;

/// <summary>Resultado de firmar: XML firmado, ZIP y su hash (los dos que exige el envio a SUNAT) e informacion del certificado.</summary>
public sealed record GreFirmado(string XmlFirmado, byte[] Zip, string HashZipHex, string NombreZip, string CertificadoInfo, bool Autofirmado);

/// <summary>Carga el certificado (.pfx) y firma el XML (XMLDSig enveloped, C14N, RSA-SHA256) dentro de ext:ExtensionContent, como pide SUNAT.</summary>
public static class GreXmlSigner
{
    public static (X509Certificate2 Cert, bool Autofirmado) CargarCertificado(SunatGreSettings s, string rucEmisor)
    {
        byte[]? bytes = null;
        if (!string.IsNullOrWhiteSpace(s.CertificadoPfxBase64)) bytes = Convert.FromBase64String(s.CertificadoPfxBase64.Trim());
        else if (!string.IsNullOrWhiteSpace(s.CertificadoRuta))
        {
            if (!File.Exists(s.CertificadoRuta)) throw new InvalidOperationException("No se encuentra el archivo del certificado configurado (SunatGre:CertificadoRuta).");
            bytes = File.ReadAllBytes(s.CertificadoRuta);
        }

        if (bytes is not null)
        {
            var cert = new X509Certificate2(bytes, s.CertificadoClave, X509KeyStorageFlags.EphemeralKeySet | X509KeyStorageFlags.Exportable);
            if (!cert.HasPrivateKey) throw new InvalidOperationException("El certificado no incluye la clave privada (se requiere .pfx/.p12).");
            if (DateTime.Now > cert.NotAfter) throw new InvalidOperationException($"El certificado vencio el {cert.NotAfter:yyyy-MM-dd}.");
            return (cert, false);
        }

        if (!s.PermitirCertificadoAutofirmado)
            throw new InvalidOperationException("No hay certificado configurado (SunatGre:CertificadoPfxBase64 o CertificadoRuta + CertificadoClave).");

        // Solo pruebas: certificado autofirmado efimero. SUNAT lo rechazara en produccion.
        using var rsa = RSA.Create(2048);
        var req = new CertificateRequest($"CN=AUTOFIRMADO PRUEBA, O=CJ TELECOM SAC, SERIALNUMBER=RUC{rucEmisor}, C=PE", rsa, HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1);
        using var cert0 = req.CreateSelfSigned(DateTimeOffset.Now.AddDays(-1), DateTimeOffset.Now.AddDays(30));
        return (new X509Certificate2(cert0.Export(X509ContentType.Pfx), (string?)null, X509KeyStorageFlags.EphemeralKeySet), true);
    }

    public static GreFirmado Firmar(System.Xml.Linq.XDocument xml, X509Certificate2 cert, bool autofirmado, string nombreBase)
    {
        var doc = new XmlDocument { PreserveWhitespace = true };
        using (var reader = xml.CreateReader()) doc.Load(reader);

        var nsm = new XmlNamespaceManager(doc.NameTable);
        nsm.AddNamespace("ext", "urn:oasis:names:specification:ubl:schema:xsd:CommonExtensionComponents-2");
        var contenido = doc.SelectSingleNode("//ext:UBLExtensions/ext:UBLExtension/ext:ExtensionContent", nsm) as XmlElement
            ?? throw new InvalidOperationException("El XML no tiene ext:ExtensionContent para la firma.");

        using var rsa = cert.GetRSAPrivateKey() ?? throw new InvalidOperationException("El certificado no tiene clave privada RSA.");
        var signed = new SignedXml(doc) { SigningKey = rsa };
        signed.Signature.Id = "SignatureSP";
        signed.SignedInfo!.CanonicalizationMethod = SignedXml.XmlDsigC14NTransformUrl;
        signed.SignedInfo.SignatureMethod = SignedXml.XmlDsigRSASHA256Url;
        var reference = new Reference { Uri = "", DigestMethod = SignedXml.XmlDsigSHA256Url };
        reference.AddTransform(new XmlDsigEnvelopedSignatureTransform());
        signed.AddReference(reference);
        var ki = new KeyInfo();
        ki.AddClause(new KeyInfoX509Data(cert));
        signed.KeyInfo = ki;
        signed.ComputeSignature();
        contenido.AppendChild(doc.ImportNode(signed.GetXml(), true));

        string xmlFirmado;
        using (var sw = new Utf8StringWriter())
        {
            using var xw = XmlWriter.Create(sw, new XmlWriterSettings { OmitXmlDeclaration = false, Encoding = new UTF8Encoding(false) });
            doc.Save(xw);
            xw.Flush();
            xmlFirmado = sw.ToString();
        }

        using var ms = new MemoryStream();
        using (var zip = new ZipArchive(ms, ZipArchiveMode.Create, true))
        {
            var entry = zip.CreateEntry(nombreBase + ".xml");
            using var es = entry.Open();
            var b = new UTF8Encoding(false).GetBytes(xmlFirmado);
            es.Write(b, 0, b.Length);
        }

        var zipBytes = ms.ToArray();
        var hash = Convert.ToHexString(SHA256.HashData(zipBytes)).ToLowerInvariant();
        var info = $"{(autofirmado ? "AUTOFIRMADO (solo pruebas) - " : "")}{cert.Subject} | vigente hasta {cert.NotAfter:yyyy-MM-dd}";
        return new GreFirmado(xmlFirmado, zipBytes, hash, nombreBase + ".zip", info.Length > 300 ? info[..300] : info, autofirmado);
    }

    private sealed class Utf8StringWriter : StringWriter
    {
        public override Encoding Encoding => new UTF8Encoding(false);
    }
}
