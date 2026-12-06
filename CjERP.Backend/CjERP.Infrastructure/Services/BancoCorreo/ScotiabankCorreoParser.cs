using System.Text.RegularExpressions;
using CjERP.Application.DTOs;
using CjERP.Application.Interfaces.Services;

namespace CjERP.Infrastructure.Services.BancoCorreo;

/// <summary>
/// Constancia de transferencia de Scotiabank (asunto "Constancia de operación - Transferencia"). Equivale al nodo
/// "Banco Scotiabank" del flujo de n8n: filas <c>&lt;p&gt;&lt;b&gt;Etiqueta:&lt;/b&gt;&lt;/p&gt;&lt;/td&gt;&lt;td&gt;valor</c> del HTML.
/// PV: validar contra correos reales (el fragmento pegado del regex original perdió los asteriscos) y confirmar si el
/// cuerpo trae la fecha de la operación; si no la trae, el pago usa la fecha del correo.
/// </summary>
public sealed class ScotiabankCorreoParser : IBancoCorreoParser
{
    public const string NombreBanco = "SCOTIABANK";

    private static readonly Regex FilaHtml = new(
        @"<p>\s*<b>\s*([^<:]+?)\s*:\s*</b>\s*</p>\s*</td>\s*<td[^>]*>\s*([\s\S]*?)</td>",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);

    private static readonly string[] EtiquetasFecha =
    {
        "Fecha y hora de la operación", "Fecha y hora", "Fecha de la operación", "Fecha de operación", "Fecha"
    };

    public string Banco => NombreBanco;

    public BancoPagoParseadoDto? Parsear(BancoCorreoMensaje mensaje)
    {
        var campos = ExtraerCampos(mensaje);
        if (campos.Count == 0) return null;

        var textoMonto = Valor(campos, "Monto enviado");
        var monto = BancoCorreoTexto.ParsearMonto(textoMonto);
        if (monto is null) return null;

        var (tipoMoneda, moneda) = BancoCorreoTexto.DetectarMoneda(textoMonto);
        var origen = Lineas(campos, "Cuenta de origen");
        var destino = Lineas(campos, "Cuenta de destino");
        var enviadoA = Lineas(campos, "Enviado a");
        var comisionTexto = Valor(campos, "Comisión", "Comision");

        return new BancoPagoParseadoDto
        {
            Banco = NombreBanco,
            FechaOperacion = EtiquetasFecha.Select(e => BancoCorreoTexto.ParsearFecha(Valor(campos, e))).FirstOrDefault(f => f is not null),
            TipoOperacion = BancoCorreoTexto.Vacio(Valor(campos, "Descripción de la operación", "Descripcion de la operacion")),
            TipoMoneda = tipoMoneda,
            Moneda = moneda,
            Monto = monto.Value,
            // "Gratis" = sin comisión.
            Comision = BancoCorreoTexto.ParsearMonto(comisionTexto) ?? (BancoCorreoTexto.Contiene(comisionTexto, "gratis") ? 0m : null),
            TotalCargado = BancoCorreoTexto.ParsearMonto(Valor(campos, "Total cargado")),
            CuentaOrigenTipo = origen.ElementAtOrDefault(0),
            CuentaOrigenNumero = origen.ElementAtOrDefault(1),
            DestinoNombre = destino.ElementAtOrDefault(0),
            DestinoCuenta = destino.Count > 1 ? string.Join(" ", destino.Skip(1)) : null,
            BeneficiarioNombre = enviadoA.ElementAtOrDefault(0),
            BeneficiarioTelefono = enviadoA.ElementAtOrDefault(1),
            Canal = BancoCorreoTexto.Vacio(Valor(campos, "Destino")),
            Concepto = BancoCorreoTexto.Vacio(Valor(campos, "Descripción", "Descripcion"))
        };
    }

    private static Dictionary<string, string> ExtraerCampos(BancoCorreoMensaje mensaje)
    {
        var campos = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);

        if (!string.IsNullOrWhiteSpace(mensaje.Html))
        {
            foreach (Match m in FilaHtml.Matches(mensaje.Html))
            {
                var etiqueta = BancoCorreoTexto.HtmlATexto(m.Groups[1].Value);
                var valor = BancoCorreoTexto.HtmlATexto(m.Groups[2].Value);
                if (etiqueta.Length > 0 && !campos.ContainsKey(etiqueta)) campos[etiqueta] = valor;
            }
        }

        if (campos.Count > 0) return campos;

        // Respaldo si el HTML cambió de estructura: líneas "Etiqueta: valor" del texto del correo.
        var texto = BancoCorreoTexto.CuerpoComoTexto(mensaje);
        foreach (Match m in Regex.Matches(texto, @"^\s*([^:\n]{3,60}?)\s*:\s*(.+)$", RegexOptions.Multiline))
        {
            var etiqueta = m.Groups[1].Value.Trim();
            if (!campos.ContainsKey(etiqueta)) campos[etiqueta] = m.Groups[2].Value.Trim();
        }

        return campos;
    }

    private static string? Valor(Dictionary<string, string> campos, params string[] etiquetas)
    {
        foreach (var e in etiquetas)
            if (campos.TryGetValue(e, out var v) && !string.IsNullOrWhiteSpace(v)) return v;
        return null;
    }

    private static List<string> Lineas(Dictionary<string, string> campos, params string[] etiquetas)
    {
        var v = Valor(campos, etiquetas);
        return v is null
            ? new List<string>()
            : v.Split('\n', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).ToList();
    }
}
