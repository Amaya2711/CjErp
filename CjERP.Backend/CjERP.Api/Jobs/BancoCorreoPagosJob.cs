using CjERP.Api.Services;
using Hangfire;

namespace CjERP.Api.Jobs;

/// <summary>
/// Lee el correo de pagos bancarios una vez al día (programado) o a demanda (manual). No se permiten dos lecturas a la
/// vez: la segunda espera a la primera. El reintento automático es seguro porque cada correo se guarda una sola vez.
/// </summary>
public sealed class BancoCorreoPagosJob
{
    private readonly IBancoCorreoPagosService _service;

    public BancoCorreoPagosJob(IBancoCorreoPagosService service)
    {
        _service = service;
    }

    [DisableConcurrentExecution(1800)]
    [AutomaticRetry(Attempts = 2, DelaysInSeconds = new[] { 120, 600 })]
    public Task EjecutarProgramadoAsync() => _service.EjecutarAsync("AUTOMATICO", "SISTEMA");

    [DisableConcurrentExecution(1800)]
    [AutomaticRetry(Attempts = 1, DelaysInSeconds = new[] { 60 })]
    public Task EjecutarManualAsync(string usuario, DateTime? desde, DateTime? hasta, string? correoAviso) =>
        _service.EjecutarAsync("MANUAL", usuario, desde, hasta, correoAviso);
}
