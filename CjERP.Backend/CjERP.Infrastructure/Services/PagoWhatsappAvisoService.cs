using System.Globalization;
using System.Text.RegularExpressions;
using CjERP.Application.DTOs.WhatsappInbound;
using CjERP.Application.Interfaces.Services;
using CjERP.Infrastructure.Persistence.Sql;
using Dapper;
using Microsoft.Data.SqlClient;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace CjERP.Infrastructure.Services;

/// <summary>
/// Aviso de "pago realizado" por WhatsApp (plantilla de Meta, 11 variables de cuerpo):
/// 1 solicitante, 2 nro de solicitud (Correlativo), 3 fecha de deposito dd/MM/yyyy, 4 monto pagado, 5 moneda,
/// 6 cliente, 7 proyecto, 8 site, 9 tipo de trabajo, 10 tarea, 11 detalle.
/// El monto sale SIEMPRE en la moneda real del recibo (TotalPagar sin convertir).
/// Solo avisa recibos que pasaron a PAGADO (4) en las ultimas horas (fila de MovEstadosPagos) y que no tienen un ENVIADO en el log.
/// </summary>
public sealed class PagoWhatsappAvisoService(
    ISqlCommandFactory factory,
    IMetaWhatsAppService meta,
    IOptions<MetaWhatsAppSettings> settings,
    ILogger<PagoWhatsappAvisoService> logger) : IPagoWhatsappAvisoService
{
    // Ventana desde que el recibo paso a PAGADO. Cubre la espera/reintentos del job y evita avisar pagos antiguos
    // cuando se vuelve a grabar un recibo que ya estaba pagado.
    private static readonly TimeSpan VentanaPagoReciente = TimeSpan.FromHours(3);

    private sealed class ReciboAviso
    {
        public int Correlativo { get; set; }
        public int? IdSolicitante { get; set; }
        public string? Telefono { get; set; }
        public string? Solicitante { get; set; }
        public DateTime? FechaDeposito { get; set; }
        public decimal TotalPagar { get; set; }
        public string? Moneda { get; set; }
        public string? Cliente { get; set; }
        public string? Proyecto { get; set; }
        public string? Site { get; set; }
        public string? TipoTrabajo { get; set; }
        public string? Tarea { get; set; }
        public string? Detalle { get; set; }
    }

    public async Task<int> EnviarAsync(IReadOnlyCollection<int> correlativos, CancellationToken cancellationToken = default)
    {
        var ids = correlativos.Distinct().Where(x => x > 0).ToArray();
        if (ids.Length == 0) return 0;

        var cfg = settings.Value;
        if (string.IsNullOrWhiteSpace(cfg.PagoTemplateName) || !cfg.IsReady())
        {
            logger.LogWarning("[PagoWhatsapp] Aviso omitido: Meta WhatsApp no esta listo o falta MetaWhatsAppSettings:PagoTemplateName.");
            return 0;
        }

        List<ReciboAviso> recibos;
        await using (var cn = factory.CreateConnection())
        {
            recibos = (await cn.QueryAsync<ReciboAviso>(factory.Create("""
                SELECT a.Correlativo, a.IdSolicitante,
                       CASE WHEN ISNULL(a.IdWeb,0)=1 THEN sc.Telefono ELSE scOld.Telefono END AS Telefono,
                       COALESCE(CASE WHEN ISNULL(a.IdWeb,0)=1 THEN sc.NombreEmpleado ELSE s.NombreEmpleado END, scOld.NombreEmpleado) AS Solicitante,
                       f.Deposito AS FechaDeposito, a.TotalPagar, mon.ValorIni AS Moneda,
                       c.NombreCliente AS Cliente, p.NombreProyecto AS Proyecto, si.NombreSite AS Site,
                       a.Tipo_Trabajo AS TipoTrabajo, tarea.ValorIni AS Tarea,
                       CONVERT(nvarchar(500), a.Detalle) AS Detalle
                FROM Planilla a
                CROSS APPLY (SELECT
                    COALESCE(TRY_CONVERT(date,NULLIF(LTRIM(RTRIM(a.FechaDeposito)),''),23), TRY_CONVERT(date,NULLIF(LTRIM(RTRIM(a.FechaDeposito)),''),101), TRY_CONVERT(date,NULLIF(LTRIM(RTRIM(a.FechaDeposito)),''),103)) AS Deposito) f
                LEFT JOIN Empleado s ON s.IdEmpleado=a.IdSolicitante AND ISNULL(a.IdWeb,0)<>1
                LEFT JOIN EmpleadoCj sc ON sc.IdEmpleado=a.IdSolicitante AND ISNULL(a.IdWeb,0)=1
                LEFT JOIN EmpleadoCj scOld ON scOld.IdEmpleado=s.IdEmpleadoCj AND ISNULL(a.IdWeb,0)<>1
                LEFT JOIN Cliente c ON c.IdCliente=a.IdCliente
                LEFT JOIN Proyecto p ON p.IdProyecto=a.IdProyecto
                LEFT JOIN Site si ON si.IdSite=a.IdSite AND si.Correlativo=a.CorreSite
                LEFT JOIN Constante tarea ON tarea.Sociedad='PE01' AND tarea.Programa='PLANTILLA' AND tarea.Campo='TAREA' AND tarea.Correlativo=a.IdTarea
                LEFT JOIN Constante mon ON mon.Sociedad='PE01' AND mon.Programa='PLANTILLA' AND mon.Campo='TIPO_MONEDA' AND mon.Correlativo=a.TipoMoneda
                WHERE a.Correlativo IN @ids AND a.Estado = 4
                  AND EXISTS (SELECT 1 FROM MovEstadosPagos m WHERE m.Correlativo = a.Correlativo AND m.Estado = 4 AND m.FechaCreacion >= @desde)
                  AND NOT EXISTS (SELECT 1 FROM dbo.PagoWhatsappLog l WHERE l.Correlativo = a.Correlativo AND l.Estado = 'ENVIADO')
                """, new { ids, desde = DateTime.UtcNow.AddHours(-5) - VentanaPagoReciente }, cancellationToken: cancellationToken))).ToList();
        }

        var enviados = 0;
        foreach (var r in recibos)
        {
            cancellationToken.ThrowIfCancellationRequested();
            var telefono = NormalizarTelefono(r.Telefono);
            if (telefono is null)
            {
                await RegistrarAsync(r, r.Telefono, "SIN_TELEFONO", "El solicitante no tiene un celular valido en EmpleadoCj.", cfg.PagoTemplateName, cancellationToken);
                continue;
            }

            var parametros = new[]
            {
                Texto(r.Solicitante, 100),
                r.Correlativo.ToString(CultureInfo.InvariantCulture),
                r.FechaDeposito?.ToString("dd/MM/yyyy", CultureInfo.InvariantCulture) ?? "-",
                r.TotalPagar.ToString("N2", CultureInfo.InvariantCulture),
                Texto(r.Moneda, 30),
                Texto(r.Cliente, 100),
                Texto(r.Proyecto, 100),
                Texto(r.Site, 100),
                Texto(r.TipoTrabajo, 100),
                Texto(r.Tarea, 100),
                Texto(r.Detalle, 200)
            };

            var respuesta = await meta.SendTemplateAsync(new MetaWhatsAppSendTemplateRequestDto
            {
                To = telefono,
                TemplateName = cfg.PagoTemplateName,
                LanguageCode = cfg.PagoTemplateLanguage,
                BodyParameters = parametros
            }, cancellationToken);

            if (respuesta.Success)
            {
                enviados++;
                await RegistrarAsync(r, telefono, "ENVIADO", Recortar(respuesta.ResponseBody, 1000), cfg.PagoTemplateName, cancellationToken);
            }
            else
            {
                await RegistrarAsync(r, telefono, "ERROR", Recortar(respuesta.ErrorMessage, 1000), cfg.PagoTemplateName, cancellationToken);
            }
        }

        return enviados;
    }

    private async Task RegistrarAsync(ReciboAviso r, string? telefono, string estado, string? mensaje, string plantilla, CancellationToken ct)
    {
        try
        {
            await using var cn = factory.CreateConnection();
            await cn.ExecuteAsync(factory.Create("""
                INSERT dbo.PagoWhatsappLog (Correlativo, IdSolicitante, Telefono, Estado, Mensaje, Plantilla)
                VALUES (@Correlativo, @IdSolicitante, @Telefono, @Estado, @Mensaje, @Plantilla)
                """, new { r.Correlativo, r.IdSolicitante, Telefono = Recortar(telefono, 30), Estado = estado, Mensaje = mensaje, Plantilla = plantilla }, cancellationToken: ct));
        }
        catch (SqlException ex) when (ex.Number is 2601 or 2627)
        {
            // Otro proceso ya registro el ENVIADO de este recibo: no es un error.
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            logger.LogError(ex, "[PagoWhatsapp] No se pudo registrar el log del recibo {Correlativo} (estado {Estado}). Revise que exista dbo.PagoWhatsappLog (script Finanzas/24).", r.Correlativo, estado);
        }
    }

    /// <summary>Meta no admite saltos de linea, tabulaciones ni mas de 4 espacios seguidos en una variable, ni variables vacias.</summary>
    private static string Texto(string? valor, int maximo)
    {
        var limpio = Regex.Replace(valor ?? string.Empty, @"\s+", " ").Trim();
        if (limpio.Length == 0) return "-";
        return limpio.Length > maximo ? limpio[..maximo].TrimEnd() : limpio;
    }

    private static string? Recortar(string? valor, int maximo) =>
        valor is null ? null : valor.Length > maximo ? valor[..maximo] : valor;

    private static string? NormalizarTelefono(string? valor)
    {
        if (string.IsNullOrWhiteSpace(valor)) return null;
        var digitos = new string(valor.Where(char.IsDigit).ToArray());
        if (digitos.Length == 9 && digitos.StartsWith('9')) return "51" + digitos;
        if (digitos.Length == 11 && digitos.StartsWith("51") && digitos[2] == '9') return digitos;
        return null;
    }
}
