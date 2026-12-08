using System.Globalization;
using CjERP.Api.Jobs;
using CjERP.Application.DTOs;
using CjERP.Application.Interfaces.Repositories;
using CjERP.Application.Interfaces.Services;
using Hangfire;

namespace CjERP.Api.Services;

public interface IBancoCorreoPagosJobScheduler
{
    Task ReprogramarAsync(CancellationToken cancellationToken = default);
    Task<BancoCorreoPagosConfigDto> ObtenerConfiguracionAsync(CancellationToken cancellationToken = default);
    Task ActualizarConfiguracionAsync(BancoCorreoPagosConfigUpdateDto request, string usuario, CancellationToken cancellationToken = default);
    string EncolarEjecucionManual(string usuario, DateTime? desde, DateTime? hasta, string? correoAviso);
}

/// <summary>Programa la lectura diaria (hora configurable, hora de Lima) y encola las ejecuciones a demanda.</summary>
public sealed class BancoCorreoPagosJobScheduler : IBancoCorreoPagosJobScheduler
{
    public const string JobId = "banco-correo-pagos-diario";
    private const string CodigoJob = "BANCO_CORREO_PAGOS";
    private readonly IRecurringJobManager _recurringJobManager;
    private readonly IBackgroundJobClient _backgroundJobClient;
    private readonly IBancoCorreoPagosRepository _repository;
    private readonly IBancoCorreoReader _reader;

    public BancoCorreoPagosJobScheduler(
        IRecurringJobManager recurringJobManager,
        IBackgroundJobClient backgroundJobClient,
        IBancoCorreoPagosRepository repository,
        IBancoCorreoReader reader)
    {
        _recurringJobManager = recurringJobManager;
        _backgroundJobClient = backgroundJobClient;
        _repository = repository;
        _reader = reader;
    }

    public async Task ReprogramarAsync(CancellationToken cancellationToken = default)
    {
        var config = await ObtenerConfiguracionAsync(cancellationToken);
        if (!config.Activo)
        {
            _recurringJobManager.RemoveIfExists(JobId);
            return;
        }

        if (!TimeSpan.TryParse(config.HoraEjecucion, CultureInfo.InvariantCulture, out var hora))
            throw new InvalidOperationException("La hora de ejecucion del job de pagos bancarios no es valida.");

        _recurringJobManager.AddOrUpdate<BancoCorreoPagosJob>(
            JobId,
            job => job.EjecutarProgramadoAsync(),
            Cron.Daily(hora.Hours, hora.Minutes),
            new RecurringJobOptions { TimeZone = AsistenciaSharePointTimeZone.Resolve() });
    }

    public async Task<BancoCorreoPagosConfigDto> ObtenerConfiguracionAsync(CancellationToken cancellationToken = default)
    {
        var config = await _repository.ObtenerConfiguracionAsync(cancellationToken) ?? new BancoCorreoPagosConfigDto();
        config.CredencialesConfiguradas = _reader.EstaConfigurado;
        return config;
    }

    public async Task ActualizarConfiguracionAsync(
        BancoCorreoPagosConfigUpdateDto request,
        string usuario,
        CancellationToken cancellationToken = default)
    {
        if (!TimeSpan.TryParse(request.HoraEjecucion, CultureInfo.InvariantCulture, out var hora) ||
            hora < TimeSpan.Zero || hora >= TimeSpan.FromDays(1))
            throw new ArgumentException("La hora de ejecucion no es valida.");

        if (request.DiasIniciales is < 1 or > 365)
            throw new ArgumentException("Los dias iniciales deben estar entre 1 y 365.");

        if (request.Activo && !_reader.EstaConfigurado)
            throw new ArgumentException("Primero configure la casilla de Gmail en el servidor (BancoCorreo__User y las credenciales OAuth o la contraseña de aplicación).");

        await _repository.GuardarConfiguracionAsync(new BancoCorreoPagosConfigDto
        {
            CodigoJob = CodigoJob,
            Activo = request.Activo,
            HoraEjecucion = hora.ToString(@"hh\:mm", CultureInfo.InvariantCulture),
            TimeZone = "SA Pacific Standard Time",
            CronExpression = $"{hora.Minutes} {hora.Hours} * * *",
            DiasIniciales = request.DiasIniciales
        }, usuario, cancellationToken);
        await ReprogramarAsync(cancellationToken);
    }

    public string EncolarEjecucionManual(string usuario, DateTime? desde, DateTime? hasta, string? correoAviso) =>
        _backgroundJobClient.Enqueue<BancoCorreoPagosJob>(job => job.EjecutarManualAsync(usuario, desde, hasta, correoAviso));
}
