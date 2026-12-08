using System.Text.RegularExpressions;
using CjERP.Application.DTOs;
using CjERP.Application.Interfaces.Services;

namespace CjERP.Infrastructure.Services.BancoCorreo;

/// <summary>
/// Constancia de "Transferencia a terceros BCP". Equivale al nodo "BCP" del flujo de n8n: trabaja sobre el texto del
/// correo, con cada valor entre asteriscos tras su etiqueta. Como respaldo toma el texto que sigue a la etiqueta hasta la
/// siguiente. Igual que n8n, un correo sin "Fecha y hora" no se considera un recibo.
/// PV: validar contra correos reales (el fragmento pegado del regex original perdió los asteriscos).
/// </summary>
public sealed class BcpCorreoParser : IBancoCorreoParser
{
    public const string NombreBanco = "BCP";

    private const string EtFecha = @"Fecha\s*y\s*hora";
    private const string EtOperacion = @"Operaci[oó]n\s*realizada";
    private const string EtEnviado = @"Enviado\s*a";
    private const string EtMoneda = @"Moneda";
    private const string EtDesde = @"Desde(?:\s*\(\s*Cuenta\s*\))?";
    private const string EtMonto = @"Monto\s*transferido";
    private const string EtCanal = @"Canal";
    private const string EtNumero = @"N[uú]mero\s*de\s*operaci[oó]n";
    private const string EtMensaje = @"Mensaje";

    private static readonly string[] TodasLasEtiquetas =
        { EtFecha, EtOperacion, EtEnviado, EtMoneda, EtDesde, EtMonto, EtCanal, EtNumero, EtMensaje };

    public string Banco => NombreBanco;

    public BancoPagoParseadoDto? Parsear(BancoCorreoMensaje mensaje)
    {
        // Una sola línea, sin saltos, como hacía el nodo de n8n.
        var texto = Regex.Replace(BancoCorreoTexto.CuerpoComoTexto(mensaje), @"\s+", " ").Trim();

        var fechaHora = Campo(texto, EtFecha);
        if (fechaHora is null) return null;   // regla de n8n: sin "Fecha y hora" no es un recibo

        var textoMonto = Campo(texto, EtMonto);
        var monto = BancoCorreoTexto.ParsearMonto(textoMonto);
        if (monto is null) return null;

        var (tipoMoneda, moneda) = BancoCorreoTexto.DetectarMoneda(textoMonto, Campo(texto, EtMoneda));

        return new BancoPagoParseadoDto
        {
            Banco = NombreBanco,
            FechaOperacion = BancoCorreoTexto.ParsearFecha(fechaHora),
            NroOperacion = Campo(texto, EtNumero),
            TipoOperacion = Campo(texto, EtOperacion),
            TipoMoneda = tipoMoneda,
            Moneda = moneda,
            Monto = monto.Value,
            CuentaOrigenTipo = Campo(texto, EtDesde),
            BeneficiarioNombre = Campo(texto, EtEnviado),
            Canal = Campo(texto, EtCanal),
            Concepto = CampoEntreAsteriscos(texto, EtMensaje),   // el último campo: sin asteriscos arrastraría el pie del correo
            MedioPago = BancoCorreoTexto.MedioTransferencia,
            Ambito = BancoCorreoTexto.AmbitoPersonal
        };
    }

    private static string? CampoEntreAsteriscos(string texto, string etiqueta)
    {
        var m = Regex.Match(texto, etiqueta + @"\s*\*+\s*([^*]*?)\s*\*", RegexOptions.IgnoreCase);
        var valor = m.Success ? BancoCorreoTexto.Vacio(m.Groups[1].Value) : null;
        // Mensaje vacio ("Mensaje ** Canal *...*"): lo capturado seria el nombre del campo siguiente, no un mensaje.
        return string.Equals(valor, EtCanal, StringComparison.OrdinalIgnoreCase) ? null : valor;
    }

    private static string? Campo(string texto, string etiqueta)
    {
        var conAsteriscos = CampoEntreAsteriscos(texto, etiqueta);
        if (conAsteriscos is not null) return conAsteriscos;

        // Respaldo: lo que sigue a la etiqueta hasta la siguiente etiqueta del recibo.
        if (etiqueta == EtMensaje) return null;

        var inicio = Regex.Match(texto, etiqueta, RegexOptions.IgnoreCase);
        if (!inicio.Success) return null;

        var desde = inicio.Index + inicio.Length;
        var fin = texto.Length;
        foreach (var otra in TodasLasEtiquetas)
        {
            if (otra == etiqueta) continue;
            var m = Regex.Match(texto[desde..], otra, RegexOptions.IgnoreCase);
            if (m.Success && desde + m.Index < fin) fin = desde + m.Index;
        }

        var valor = texto[desde..fin].Replace("*", string.Empty).Trim().TrimStart(':').Trim();
        return valor.Length is > 0 and <= 200 ? valor : null;
    }
}
