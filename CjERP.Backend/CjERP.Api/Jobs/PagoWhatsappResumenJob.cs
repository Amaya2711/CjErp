using CjERP.Application.Interfaces.Services;
using Hangfire;

namespace CjERP.Api.Jobs;

/// <summary>
/// Resumen diario de pagos por WhatsApp: cada mañana envia a cada solicitante un solo mensaje con los recibos pagados el dia anterior,
/// agrupados por moneda. Solo se programa si MetaWhatsAppSettings:PagoResumenActivo = true. El reintento es seguro: cada recibo
/// enviado queda como ENVIADO en dbo.PagoWhatsappLog y no se vuelve a incluir.
/// </summary>
public sealed class PagoWhatsappResumenJob
{
    public const string JobId = "pago-whatsapp-resumen-diario";

    private readonly IPagoWhatsappAvisoService _service;

    public PagoWhatsappResumenJob(IPagoWhatsappAvisoService service)
    {
        _service = service;
    }

    [DisableConcurrentExecution(1800)]
    [AutomaticRetry(Attempts = 2, DelaysInSeconds = new[] { 300, 900 })]
    public Task EjecutarAsync() => _service.EnviarResumenAsync();
}
