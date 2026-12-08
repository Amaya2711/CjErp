using System.Text.RegularExpressions;
using CjERP.Application.DTOs;
using CjERP.Application.Interfaces.Services;

namespace CjERP.Infrastructure.Services.BancoCorreo;

/// <summary>
/// "Constancia de Transferencia a terceros" de Interbank Empresas (bancaporinternet@empresas.interbank.pe). Trae etiquetas
/// con dos puntos: Número de solicitud, Fecha, Hora, De, Para, Cuenta de cargo, Cuenta de destino, Estado y Monto.
/// El número de solicitud hace de número de operación. Es una cuenta de la empresa: el ámbito sale del remitente ("De").
/// PV: el estado puede ser "Procesada" o "Enviada al banco"; si el mismo número llega dos veces se conserva la primera lectura.
/// </summary>
public sealed class InterbankCorreoParser : IBancoCorreoParser
{
    public const string NombreBanco = "INTERBANK";

    public string Banco => NombreBanco;

    public BancoPagoParseadoDto? Parsear(BancoCorreoMensaje mensaje)
    {
        var texto = Regex.Replace(BancoCorreoTexto.CuerpoComoTexto(mensaje), @"\s+", " ").Trim();

        var textoMonto = Captura(texto, @"Monto\s*:\s*((?:S/|US\$|\$)?\s*\d[\d.,]*)");
        var monto = BancoCorreoTexto.ParsearMonto(textoMonto);
        if (monto is null) return null;

        var fecha = Captura(texto, @"Fecha\s*:\s*(\d{1,2}/\d{1,2}/\d{4})");
        var hora = Captura(texto, @"Hora\s*:\s*(\d{1,2}:\d{2}(?::\d{2})?\s*[ap]\.?\s?m\.?)");
        var (tipoMoneda, moneda) = BancoCorreoTexto.DetectarMoneda(textoMonto);

        var remitente = Captura(texto, @"\bDe\s*:\s*(.+?)\s+Para\s*:");
        var cargo = Captura(texto, @"Cuenta\s+de\s+cargo\s*:\s*(.+?)\s+Cuenta\s+de\s+destino\s*:");
        var cargoPartes = cargo is null ? null : Regex.Match(cargo, @"^(.*?)\s*([\d*\-]{4,})$");
        var estado = Captura(texto, @"Estado\s*:\s*(.+?)\s+Monto\s*:");

        return new BancoPagoParseadoDto
        {
            Banco = NombreBanco,
            FechaOperacion = BancoCorreoTexto.ParsearFecha(fecha is null ? null : $"{fecha} {hora}"),
            NroOperacion = Captura(texto, @"N[uú]mero\s+de\s+solicitud\s*:\s*(\d+)"),
            TipoOperacion = "Transferencia a terceros",
            TipoMoneda = tipoMoneda,
            Moneda = moneda,
            Monto = monto.Value,
            CuentaOrigenTipo = cargoPartes is { Success: true } ? BancoCorreoTexto.Vacio(cargoPartes.Groups[1].Value) : cargo,
            CuentaOrigenNumero = cargoPartes is { Success: true } ? cargoPartes.Groups[2].Value : null,
            DestinoCuenta = Captura(texto, @"Cuenta\s+de\s+destino\s*:\s*(.+?)\s+Estado\s*:"),
            BeneficiarioNombre = Captura(texto, @"Para\s*:\s*(.+?)\s+Cuenta\s+de\s+cargo\s*:"),
            Canal = "Interbank Empresas",
            Concepto = estado is null ? null : $"Estado: {estado.TrimEnd('*').Trim()}",
            MedioPago = BancoCorreoTexto.MedioTransferencia,
            // Este correo viene de la banca por internet de empresas: la cuenta de cargo es de la razon social.
            Ambito = BancoCorreoTexto.AmbitoEmpresa
        };
    }

    private static string? Captura(string texto, string patron)
    {
        var m = Regex.Match(texto, patron, RegexOptions.IgnoreCase);
        return m.Success ? BancoCorreoTexto.Vacio(m.Groups[1].Value) : null;
    }
}
