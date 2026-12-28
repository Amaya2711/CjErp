using CjERP.Api.Services;
using Hangfire;

namespace CjERP.Api.Jobs;

/// <summary>Descarga el RVIE de SUNAT (API SIRE) y lo graba en CxcDocumentos. No se permite más de una ejecución a la vez.</summary>
public sealed class PtSunatSireJob
{
    private readonly IPtSunatSireJobService _service;

    public PtSunatSireJob(IPtSunatSireJobService service)
    {
        _service = service;
    }

    [DisableConcurrentExecution(3600)]
    [AutomaticRetry(Attempts = 1, DelaysInSeconds = new[] { 300 })]
    public Task EjecutarProgramadoAsync() => _service.EjecutarAsync("AUTOMATICO", "SISTEMA");

    [DisableConcurrentExecution(3600)]
    [AutomaticRetry(Attempts = 0)]
    public Task EjecutarManualAsync(string usuario, string? periodo, string? ruc = null) => _service.EjecutarAsync("MANUAL", usuario, periodo, ruc, CancellationToken.None);
}
