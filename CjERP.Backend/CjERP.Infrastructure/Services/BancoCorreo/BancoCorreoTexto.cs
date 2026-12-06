using System.Globalization;
using System.Net;
using System.Text;
using System.Text.RegularExpressions;
using CjERP.Application.DTOs;

namespace CjERP.Infrastructure.Services.BancoCorreo;

/// <summary>Utilidades comunes para interpretar los correos de los bancos (HTML a texto, montos, monedas y fechas).</summary>
public static class BancoCorreoTexto
{
    private static readonly CompareInfo Comparador = CultureInfo.InvariantCulture.CompareInfo;
    private static readonly Regex Etiquetas = new(@"<[^>]+>", RegexOptions.Compiled);
    private static readonly Regex EstiloOScript = new(@"<(script|style)[^>]*>[\s\S]*?</\1>", RegexOptions.Compiled | RegexOptions.IgnoreCase);

    private static readonly Dictionary<string, int> Meses = new(StringComparer.OrdinalIgnoreCase)
    {
        ["enero"] = 1, ["febrero"] = 2, ["marzo"] = 3, ["abril"] = 4, ["mayo"] = 5, ["junio"] = 6,
        ["julio"] = 7, ["agosto"] = 8, ["setiembre"] = 9, ["septiembre"] = 9, ["octubre"] = 10,
        ["noviembre"] = 11, ["diciembre"] = 12
    };

    /// <summary>HTML a texto: decodifica entidades, convierte saltos de línea y quita etiquetas y espacios repetidos.</summary>
    public static string HtmlATexto(string? html)
    {
        if (string.IsNullOrEmpty(html)) return string.Empty;

        var s = EstiloOScript.Replace(html, " ");
        s = Regex.Replace(s, @"<br\s*/?>", "\n", RegexOptions.IgnoreCase);
        s = Regex.Replace(s, @"</(p|div|tr|li|h\d)>", "\n", RegexOptions.IgnoreCase);
        s = Etiquetas.Replace(s, string.Empty);
        return NormalizarTexto(WebUtility.HtmlDecode(s));
    }

    public static string NormalizarTexto(string? texto)
    {
        if (string.IsNullOrEmpty(texto)) return string.Empty;

        var s = texto.Replace(' ', ' ').Replace("\r", string.Empty);
        s = Regex.Replace(s, @"[ \t]+", " ");
        s = Regex.Replace(s, @" ?\n ?", "\n");
        s = Regex.Replace(s, @"\n{2,}", "\n");
        return s.Trim();
    }

    /// <summary>Texto del correo para analizarlo: el texto plano si existe y si no el HTML convertido.</summary>
    public static string CuerpoComoTexto(BancoCorreoMensaje mensaje)
    {
        if (!string.IsNullOrWhiteSpace(mensaje.TextoPlano)) return NormalizarTexto(WebUtility.HtmlDecode(mensaje.TextoPlano));
        return HtmlATexto(mensaje.Html);
    }

    /// <summary>Compara sin distinguir mayúsculas ni tildes (como lo hace el "contains" del flujo de n8n con el texto del banco).</summary>
    public static bool Contiene(string? texto, string patron)
    {
        if (string.IsNullOrEmpty(texto) || string.IsNullOrWhiteSpace(patron)) return false;
        return Comparador.IndexOf(texto, patron.Trim(), CompareOptions.IgnoreCase | CompareOptions.IgnoreNonSpace) >= 0;
    }

    /// <summary>Reconoce el correo según una regla de <c>BancoCorreoConfig</c> (ASUNTO o CUERPO).</summary>
    public static bool CumpleRegla(BancoCorreoMensaje mensaje, BancoCorreoReglaDto regla)
    {
        if (string.Equals(regla.DondeBuscar, "ASUNTO", StringComparison.OrdinalIgnoreCase))
            return Contiene(mensaje.Asunto, regla.Patron);

        // El flujo de n8n buscaba en el HTML del texto; se revisa el texto plano y el HTML decodificado.
        return Contiene(CuerpoComoTexto(mensaje), regla.Patron)
            || Contiene(WebUtility.HtmlDecode(mensaje.Html ?? string.Empty), regla.Patron);
    }

    public static string? Vacio(string? valor)
    {
        var s = valor?.Trim().Trim('*').Trim();
        return string.IsNullOrEmpty(s) ? null : s;
    }

    /// <summary>Convierte "S/ 5,004.80", "US$ 1.250,50" o "600.00" en número. Null si no hay un monto.</summary>
    public static decimal? ParsearMonto(string? texto)
    {
        if (string.IsNullOrWhiteSpace(texto)) return null;

        var m = Regex.Match(texto, @"\d[\d.,]*");
        if (!m.Success) return null;

        var n = m.Value.TrimEnd('.', ',');
        var ultimoPunto = n.LastIndexOf('.');
        var ultimaComa = n.LastIndexOf(',');

        if (ultimoPunto >= 0 && ultimaComa >= 0)
        {
            // El separador decimal es el que aparece al final.
            n = ultimoPunto > ultimaComa
                ? n.Replace(",", string.Empty)
                : n.Replace(".", string.Empty).Replace(',', '.');
        }
        else if (ultimaComa >= 0)
        {
            // Solo coma: decimal si le siguen 1-2 dígitos al final; si no, separador de miles.
            n = Regex.IsMatch(n, @",\d{1,2}$") ? n.Replace(',', '.') : n.Replace(",", string.Empty);
        }

        return decimal.TryParse(n, NumberStyles.Number, CultureInfo.InvariantCulture, out var valor) ? valor : null;
    }

    /// <summary>Moneda por el símbolo o la palabra: 1 soles, 2 dólares, 3 euros (Constante PLANTILLA/TIPO_MONEDA).</summary>
    public static (int? Tipo, string? Nombre) DetectarMoneda(string? textoMonto, string? palabraMoneda = null)
    {
        var palabra = palabraMoneda?.Trim().Trim('*').Trim();
        if (!string.IsNullOrEmpty(palabra))
        {
            if (Contiene(palabra, "sol")) return (1, "SOLES");
            if (Contiene(palabra, "dolar") || Contiene(palabra, "usd")) return (2, "DOLARES");
            if (Contiene(palabra, "euro")) return (3, "EUROS");
        }

        var t = textoMonto?.TrimStart() ?? string.Empty;
        if (Regex.IsMatch(t, @"^(S/|S\$|PEN)", RegexOptions.IgnoreCase)) return (1, "SOLES");
        if (Regex.IsMatch(t, @"^(US\$|U\$S|USD|\$)", RegexOptions.IgnoreCase)) return (2, "DOLARES");
        if (t.StartsWith('€') || t.StartsWith("EUR", StringComparison.OrdinalIgnoreCase)) return (3, "EUROS");
        return (null, palabra?.ToUpperInvariant());
    }

    /// <summary>
    /// Fecha del recibo: "25 de Noviembre de 2026 - 21:32", "27/11/2026 06:30" o "2026-11-27 06:30". Sin zona horaria:
    /// se toma como hora de Lima.
    /// </summary>
    public static DateTime? ParsearFecha(string? texto)
    {
        if (string.IsNullOrWhiteSpace(texto)) return null;

        var m = Regex.Match(texto,
            @"(?<d>\d{1,2})\s+de\s+(?<mes>[A-Za-zÁÉÍÓÚáéíóúñ]+)\s+(?:de\s+)?(?<y>\d{4})(?:\D+(?<h>\d{1,2}):(?<mi>\d{2})(?::(?<s>\d{2}))?\s*(?<ap>[ap]\.?\s?m\.?)?)?",
            RegexOptions.IgnoreCase);
        if (m.Success)
        {
            var mesTexto = QuitarTildes(m.Groups["mes"].Value);
            if (Meses.TryGetValue(mesTexto, out var mes)
                && TryCrear(int.Parse(m.Groups["y"].Value), mes, int.Parse(m.Groups["d"].Value), m, out var f))
                return f;
        }

        m = Regex.Match(texto,
            @"(?<d>\d{1,2})[/-](?<mes>\d{1,2})[/-](?<y>\d{4})(?:\D+(?<h>\d{1,2}):(?<mi>\d{2})(?::(?<s>\d{2}))?\s*(?<ap>[ap]\.?\s?m\.?)?)?",
            RegexOptions.IgnoreCase);
        if (m.Success && TryCrear(int.Parse(m.Groups["y"].Value), int.Parse(m.Groups["mes"].Value), int.Parse(m.Groups["d"].Value), m, out var g))
            return g;

        m = Regex.Match(texto, @"(?<y>\d{4})-(?<mes>\d{2})-(?<d>\d{2})(?:[T ](?<h>\d{1,2}):(?<mi>\d{2})(?::(?<s>\d{2}))?)?");
        if (m.Success && TryCrear(int.Parse(m.Groups["y"].Value), int.Parse(m.Groups["mes"].Value), int.Parse(m.Groups["d"].Value), m, out var h))
            return h;

        return null;
    }

    private static bool TryCrear(int anio, int mes, int dia, Match m, out DateTime fecha)
    {
        fecha = default;
        var hora = m.Groups["h"].Success ? int.Parse(m.Groups["h"].Value) : 0;
        var minuto = m.Groups["mi"].Success ? int.Parse(m.Groups["mi"].Value) : 0;
        var segundo = m.Groups["s"].Success ? int.Parse(m.Groups["s"].Value) : 0;

        if (m.Groups["ap"].Success)
        {
            var pm = m.Groups["ap"].Value.StartsWith('p') || m.Groups["ap"].Value.StartsWith('P');
            if (pm && hora < 12) hora += 12;
            if (!pm && hora == 12) hora = 0;
        }

        try
        {
            fecha = new DateTime(anio, mes, dia, hora, minuto, segundo, DateTimeKind.Unspecified);
            return true;
        }
        catch (ArgumentOutOfRangeException)
        {
            return false;
        }
    }

    private static string QuitarTildes(string texto)
    {
        var d = texto.Normalize(NormalizationForm.FormD);
        var sb = new StringBuilder(d.Length);
        foreach (var c in d)
            if (CharUnicodeInfo.GetUnicodeCategory(c) != UnicodeCategory.NonSpacingMark) sb.Append(c);
        return sb.ToString().Normalize(NormalizationForm.FormC);
    }
}
