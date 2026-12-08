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
        var texto = BancoCorreoTexto.CuerpoComoTexto(mensaje);

        // Pago de servicio ("Esta es la constancia de tu pago de servicio"): Monto pagado, Pagado con, Empresa o institución...
        var esServicio = BancoCorreoTexto.Contiene(texto, "constancia de tu pago de servicio");
        var textoMonto = Valor(campos, "Monto enviado", "Monto pagado");
        var monto = BancoCorreoTexto.ParsearMonto(textoMonto);
        if (monto is null)
        {
            // Constancia de lote ("Transferencia a otro Banco - Inmedi"): "... por un importe de S/ 1,234.00".
            var lote = Regex.Match(texto, @"por\s+un\s+importe\s+de\s*((?:S/|US\$|\$)?\s*\d[\d.,]*)", RegexOptions.IgnoreCase);
            if (!lote.Success) return null;
            textoMonto = lote.Groups[1].Value;
            monto = BancoCorreoTexto.ParsearMonto(textoMonto);
            if (monto is null) return null;
        }

        var (tipoMoneda, moneda) = BancoCorreoTexto.DetectarMoneda(textoMonto);
        var origen = Lineas(campos, "Cuenta de origen", "Pagado con");
        var destino = Lineas(campos, "Cuenta de destino");
        var enviadoA = Lineas(campos, "Enviado a");
        var comisionTexto = Valor(campos, "Comisión", "Comision");
        var fechaCorreoLima = mensaje.Fecha.ToOffset(TimeSpan.FromHours(-5)).DateTime;

        // "Descripción de la operación" es el texto libre que escribe quien paga ("Cj buenaventura"); en Yape viene además
        // "Descripción". El tipo de operación sale del asunto ("Transferencia a otro banco", "Transferencia Plin"...).
        var concepto = string.Join(" - ", new[]
            {
                BancoCorreoTexto.Vacio(Valor(campos, "Descripción de la operación", "Descripcion de la operacion")),
                BancoCorreoTexto.Vacio(Valor(campos, "Descripción", "Descripcion")),
                esServicio ? BancoCorreoTexto.Vacio(Valor(campos, "Servicio")) : null,
                esServicio ? BancoCorreoTexto.Vacio(Valor(campos, "N° Recibo", "Nº Recibo", "N Recibo")) is { } r ? $"Recibo {r}" : null : null
            }.Where(v => v is not null).Distinct(StringComparer.OrdinalIgnoreCase));
        var pagadoCon = Valor(campos, "Pagado con") ?? Valor(campos, "Cuenta de origen");
        var medio = esServicio
            ? (BancoCorreoTexto.Contiene(pagadoCon, "tarjeta") ? BancoCorreoTexto.MedioDeTarjeta(pagadoCon) : BancoCorreoTexto.MedioPagoServicio)
            : BancoCorreoTexto.Contiene(pagadoCon, "tarjeta") ? BancoCorreoTexto.MedioDeTarjeta(pagadoCon) : BancoCorreoTexto.MedioTransferencia;

        // El número de operación no es una fila etiquetada: está en el encabezado de la constancia ("Número de operación 784.465.550.3985").
        var nroOperacion = Regex.Match(texto, @"N[uú]mero\s+de\s+operaci[oó]n\s*:?\s*([0-9][0-9.\-]*[0-9])", RegexOptions.IgnoreCase);

        return new BancoPagoParseadoDto
        {
            Banco = NombreBanco,
            // Fecha del recibo: etiqueta "Fecha..." si existe y, si no, la del encabezado de la constancia ("07 dic., 09:33 am", sin año).
            FechaOperacion = EtiquetasFecha.Select(e => BancoCorreoTexto.ParsearFecha(Valor(campos, e))).FirstOrDefault(f => f is not null)
                ?? BancoCorreoTexto.ParsearFechaCorta(texto, fechaCorreoLima),
            NroOperacion = nroOperacion.Success ? nroOperacion.Groups[1].Value : null,
            TipoOperacion = esServicio ? "Pago de servicio" : TipoDesdeAsunto(mensaje.Asunto),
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
            BeneficiarioNombre = enviadoA.ElementAtOrDefault(0)
                ?? (esServicio ? BancoCorreoTexto.Vacio(Valor(campos, "Empresa o institución", "Empresa o institucion")) : null),
            BeneficiarioTelefono = enviadoA.ElementAtOrDefault(1),
            Canal = BancoCorreoTexto.Vacio(Valor(campos, "Destino")),
            Concepto = BancoCorreoTexto.Vacio(concepto),
            MedioPago = medio,
            Ambito = BancoCorreoTexto.AmbitoPersonal
        };
    }

    private static string? TipoDesdeAsunto(string? asunto)
    {
        var m = Regex.Match(asunto ?? string.Empty, @"Constancia\s+de\s+operaci[oó]n\s*-\s*(.+)$", RegexOptions.IgnoreCase);
        return m.Success ? BancoCorreoTexto.Vacio(m.Groups[1].Value) : null;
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
