using System.Text.RegularExpressions;
using CjERP.Application.DTOs;
using CjERP.Application.Interfaces.Services;

namespace CjERP.Infrastructure.Services.BancoCorreo;

/// <summary>
/// Correos de BBVA (procesos@bbva.com.pe). Dos formatos con un mismo lector:
/// <list type="bullet">
/// <item>"BBVA - Constancia Transf. Interbancaria": Importe transferido, Comisión, ITF, Importe cargado, Importe abonado.</item>
/// <item>"Has realizado un consumo con tu tarjeta BBVA": Comercio, Monto, Moneda (PEN/USD), Fecha, Hora y tarjeta terminada en.</item>
/// </list>
/// PV: de la transferencia solo se vio la parte superior del correo; fecha, número de operación y cuentas se leen si
/// existen con su etiqueta ("Fecha", "Número de operación", "Cuenta de origen"...). Sin fecha en el cuerpo se usa la del correo.
/// </summary>
public sealed class BbvaCorreoParser : IBancoCorreoParser
{
    public const string NombreBanco = "BBVA";
    private const string Importe = @"((?:S/|US\$|\$)?\s*\d[\d.,]*)";

    public string Banco => NombreBanco;

    public BancoPagoParseadoDto? Parsear(BancoCorreoMensaje mensaje)
    {
        // Una sola línea: las etiquetas y sus valores pueden venir en celdas o líneas distintas.
        var texto = Regex.Replace(BancoCorreoTexto.CuerpoComoTexto(mensaje), @"\s+", " ").Trim();

        if (BancoCorreoTexto.Contiene(mensaje.Asunto, "consumo con tu tarjeta")
            || BancoCorreoTexto.Contiene(texto, "Has realizado el siguiente consumo"))
            return ParsearConsumo(texto);

        return ParsearTransferencia(mensaje, texto);
    }

    private static BancoPagoParseadoDto? ParsearConsumo(string texto)
    {
        var textoMonto = Captura(texto, @"Monto\s*:\s*([\d.,]+)");
        var monto = BancoCorreoTexto.ParsearMonto(textoMonto);
        if (monto is null) return null;

        var (tipoMoneda, moneda) = BancoCorreoTexto.DetectarMoneda(null, Captura(texto, @"Moneda\s*:\s*([A-Za-z]{3})"));
        var fecha = Captura(texto, @"Fecha\s*:\s*(\d{1,2}/\d{1,2}/\d{4})");
        var hora = Captura(texto, @"Hora\s*:\s*(\d{1,2}:\d{2}(?::\d{2})?)");
        var tarjeta = Captura(texto, @"terminada\s+en\s*\*?\s*(\d{3,4})");

        return new BancoPagoParseadoDto
        {
            Banco = NombreBanco,
            FechaOperacion = BancoCorreoTexto.ParsearFecha(fecha is null ? null : $"{fecha} {hora}"),
            TipoOperacion = "Consumo con tarjeta",
            TipoMoneda = tipoMoneda,
            Moneda = moneda,
            Monto = monto.Value,
            CuentaOrigenTipo = "Tarjeta",
            CuentaOrigenNumero = tarjeta is null ? null : $"*{tarjeta}",
            // El comercio queda como beneficiario: es a quien se pagó.
            BeneficiarioNombre = Captura(texto, @"Comercio\s*:\s*(.+?)\s+Monto\s*:"),
            Canal = "Tarjeta de crédito/débito"
        };
    }

    private static BancoPagoParseadoDto? ParsearTransferencia(BancoCorreoMensaje mensaje, string texto)
    {
        var textoMonto = Captura(texto, @"Importe\s+transferido\s*:?\s*" + Importe);
        var monto = BancoCorreoTexto.ParsearMonto(textoMonto);
        if (monto is null) return null;

        var (tipoMoneda, moneda) = BancoCorreoTexto.DetectarMoneda(textoMonto);
        var fechaCorreoLima = mensaje.Fecha.ToOffset(TimeSpan.FromHours(-5)).DateTime;
        var fechaCuerpo = Captura(texto, @"Fecha(?:\s+y\s+hora)?(?:\s+de\s+(?:la\s+)?operaci[oó]n)?\s*:?\s*(\d{1,2}(?:\s+de\s+\w+\s+(?:de\s+)?\d{4}|[/-]\d{1,2}[/-]\d{4})(?:\D{1,6}\d{1,2}:\d{2}(?::\d{2})?\s*(?:[ap]\.?\s?m\.?)?)?)");

        return new BancoPagoParseadoDto
        {
            Banco = NombreBanco,
            FechaOperacion = BancoCorreoTexto.ParsearFecha(fechaCuerpo)
                ?? BancoCorreoTexto.ParsearFechaCorta(texto, fechaCorreoLima),
            NroOperacion = Captura(texto, @"N[uú]mero\s+de\s+operaci[oó]n\s*:?\s*([0-9A-Za-z][0-9A-Za-z.\-]{3,})"),
            TipoOperacion = Captura(texto, @"[eé]xito\s+la\s+operaci[oó]n\s*:?\s*(.+?)\s+Importe\s+transferido")
                ?? "Transferencia interbancaria",
            TipoMoneda = tipoMoneda,
            Moneda = moneda,
            Monto = monto.Value,
            Comision = BancoCorreoTexto.ParsearMonto(Captura(texto, @"Comisi[oó]n\s*:?\s*" + Importe)),
            Itf = BancoCorreoTexto.ParsearMonto(Captura(texto, @"\bITF\s*:?\s*" + Importe)),
            TotalCargado = BancoCorreoTexto.ParsearMonto(Captura(texto, @"Importe\s+cargado\s*:?\s*" + Importe)),
            CuentaOrigenNumero = Captura(texto, @"Cuenta\s+(?:de\s+)?(?:origen|cargo)\s*:?\s*([0-9*\-\s]{6,30}\d)"),
            DestinoCuenta = Captura(texto, @"Cuenta\s+(?:de\s+)?(?:destino|abono)\s*:?\s*([0-9*\-\s]{6,30}\d)"),
            BeneficiarioNombre = Captura(texto, @"Beneficiario\s*:?\s*([A-Za-zÁÉÍÓÚÜÑáéíóúüñ*.,\s]{3,80}?)(?=\s+(?:Cuenta|Importe|Fecha|N[uú]mero|Comisi[oó]n)|$)"),
            Canal = "BBVA"
        };
    }

    private static string? Captura(string texto, string patron)
    {
        var m = Regex.Match(texto, patron, RegexOptions.IgnoreCase);
        return m.Success ? BancoCorreoTexto.Vacio(m.Groups[1].Value) : null;
    }
}
