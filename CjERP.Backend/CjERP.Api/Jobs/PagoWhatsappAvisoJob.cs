using CjERP.Application.Interfaces.Services;
using Hangfire;

namespace CjERP.Api.Jobs;

/// <summary>
/// Envia el aviso de "pago realizado" por WhatsApp despues de confirmar un pago. Se encola desde PagoTesoreriaController,
/// asi un fallo de Meta nunca revierte ni demora el pago. El reintento es seguro: el servicio no vuelve a avisar un recibo
/// que ya tiene un ENVIADO en dbo.PagoWhatsappLog.
/// </summary>
public sealed class PagoWhatsappAvisoJob
{
    private readonly IPagoWhatsappAvisoService _service;

    public PagoWhatsappAvisoJob(IPagoWhatsappAvisoService service)
    {
        _service = service;
    }

    [AutomaticRetry(Attempts = 2, DelaysInSeconds = new[] { 60, 300 })]
    public Task EnviarAsync(int[] correlativos) => _service.EnviarAsync(correlativos);

    /// <summary>
    /// Version vigente: <paramref name="resumenActivo"/> lo fija el servidor que encola (Railway), no el que ejecuta el job.
    /// La sobrecarga anterior se conserva solo para jobs que ya estaban encolados.
    /// </summary>
    [AutomaticRetry(Attempts = 2, DelaysInSeconds = new[] { 60, 300 })]
    public Task EnviarAsync(int[] correlativos, bool resumenActivo) => _service.EnviarAsync(correlativos, resumenActivo);
}
