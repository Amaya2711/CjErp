using System.Globalization;
using CjERP.Api.Jobs;
using CjERP.Application.DTOs;
using CjERP.Application.Interfaces.Repositories;
using CjERP.Shared.Configuration;
using Hangfire;
using Microsoft.Extensions.Options;

namespace CjERP.Api.Services;

public interface IPtSunatSireJobScheduler
{
    Task ReprogramarAsync(CancellationToken cancellationToken = default);
    Task<SunatSireJobConfigDto> ObtenerConfiguracionAsync(CancellationToken cancellationToken = default);
    Task ActualizarConfiguracionAsync(SunatSireJobConfigUpdateDto request, string usuario, CancellationToken cancellationToken = default);
    string EncolarEjecucionManual(string usuario, string? periodo, string? ruc = null);
    /// <summary>RUC de las empresas con credenciales (solo RUC y si están completas; nunca claves).</summary>
    IReadOnlyList<(string Ruc, bool Completa)> ObtenerEmpresas();
}

public sealed class PtSunatSireJobScheduler : IPtSunatSireJobScheduler
{
    public const string JobId = "sunat-sire-pt-diario";
    /// <summary>Etiqueta de las empresas reservadas de T&S en la configuracion Sunat:Empresas.</summary>
    public const string Etiqueta = "PT";
    private const string CodigoJob = "SUNAT_SIRE_VENTAS";
    private readonly IRecurringJobManager _recurringJobManager;
    private readonly IBackgroundJobClient _backgroundJobClient;
    private readonly IPtSunatSireJobRepository _repository;
    private readonly SunatSireSettings _settings;

    public PtSunatSireJobScheduler(
        IRecurringJobManager recurringJobManager,
        IBackgroundJobClient backgroundJobClient,
        IPtSunatSireJobRepository repository,
        IOptions<SunatSireSettings> settings)
    {
        _recurringJobManager = recurringJobManager;
        _backgroundJobClient = backgroundJobClient;
        _repository = repository;
        _settings = settings.Value;
    }

    public async Task ReprogramarAsync(CancellationToken cancellationToken = default)
    {
        var config = await ObtenerConfiguracionAsync(cancellationToken);
        if (!config.Activo)
        {
            _recurringJobManager.RemoveIfExists(JobId);
            return;
        }

        if (!TimeSpan.TryParse(config.HoraEjecucion, CultureInfo.InvariantCulture, out var time))
        {
            throw new InvalidOperationException("La hora de ejecucion del job SIRE de SUNAT no es valida.");
        }

        _recurringJobManager.AddOrUpdate<PtSunatSireJob>(
            JobId,
            job => job.EjecutarProgramadoAsync(),
            Cron.Daily(time.Hours, time.Minutes),
            new RecurringJobOptions { TimeZone = AsistenciaSharePointTimeZone.Resolve() });
    }

    public async Task<SunatSireJobConfigDto> ObtenerConfiguracionAsync(CancellationToken cancellationToken = default)
    {
        var config = await _repository.ObtenerConfiguracionAsync(cancellationToken) ?? new SunatSireJobConfigDto();
        config.CredencialesConfiguradas =
            _settings.ObtenerEmpresasReservadas(Etiqueta).Any(e => e.Completa);
        return config;
    }

    public async Task ActualizarConfiguracionAsync(SunatSireJobConfigUpdateDto request, string usuario, CancellationToken cancellationToken = default)
    {
        if (!TimeSpan.TryParse(request.HoraEjecucion, CultureInfo.InvariantCulture, out var time) ||
            time < TimeSpan.Zero || time >= TimeSpan.FromDays(1))
        {
            throw new ArgumentException("La hora de ejecucion no es valida.");
        }

        var config = new SunatSireJobConfigDto
        {
            CodigoJob = CodigoJob,
            Activo = request.Activo,
            HoraEjecucion = time.ToString(@"hh\:mm", CultureInfo.InvariantCulture),
            TimeZone = "SA Pacific Standard Time",
            CronExpression = $"{time.Minutes} {time.Hours} * * *"
        };
        await _repository.GuardarConfiguracionAsync(config, usuario, cancellationToken);
        await ReprogramarAsync(cancellationToken);
    }

    public string EncolarEjecucionManual(string usuario, string? periodo, string? ruc = null) =>
        _backgroundJobClient.Enqueue<PtSunatSireJob>(job => job.EjecutarManualAsync(usuario, periodo, ruc));

    public IReadOnlyList<(string Ruc, bool Completa)> ObtenerEmpresas() =>
        _settings.ObtenerEmpresasReservadas(Etiqueta).Select(e => (e.Ruc.Trim(), e.Completa)).ToList();
}
