using System.Diagnostics;
using System.Globalization;
using System.Text.RegularExpressions;
using CjERP.Api.Jobs;
using CjERP.Application.DTOs;
using CjERP.Application.Interfaces.Repositories;
using CjERP.Application.Interfaces.Services;

namespace CjERP.Api.Services;

public interface ISunatSireJobService
{
    Task<SunatSireJobResultado> EjecutarAsync(
        string tipoEjecucion,
        string? usuario,
        string? periodo = null,
        CancellationToken cancellationToken = default);
}

public sealed record SunatSireJobResultado(string Periodos, int Registros, int Nuevos, int Existentes, int Invalidos, string Estado);

/// <summary>
/// Descarga el RVIE (ventas) de SUNAT por la API SIRE y lo graba en dbo.CxcDocumentos con la misma carga que la pantalla
/// manual (<see cref="ICxcCargaService"/>), que omite los comprobantes ya cargados (clave CAR SUNAT).
/// Sin periodo explícito procesa el mes actual y, durante los primeros días del mes, también el anterior (SUNAT lo sigue actualizando).
/// </summary>
public sealed class SunatSireJobService : ISunatSireJobService
{
    /// <summary>Hasta qué día del mes se vuelve a consultar también el mes anterior.</summary>
    private const int DiasRevisionMesAnterior = 10;

    private readonly ISunatSireClient _sire;
    private readonly ICxcCargaService _cxcCarga;
    private readonly ISunatSireJobRepository _repository;
    private readonly ILogger<SunatSireJobService> _logger;

    public SunatSireJobService(
        ISunatSireClient sire,
        ICxcCargaService cxcCarga,
        ISunatSireJobRepository repository,
        ILogger<SunatSireJobService> logger)
    {
        _sire = sire;
        _cxcCarga = cxcCarga;
        _repository = repository;
        _logger = logger;
    }

    public async Task<SunatSireJobResultado> EjecutarAsync(
        string tipoEjecucion,
        string? usuario,
        string? periodo = null,
        CancellationToken cancellationToken = default)
    {
        var tipo = string.IsNullOrWhiteSpace(tipoEjecucion) ? "AUTOMATICO" : tipoEjecucion.Trim().ToUpperInvariant();
        var periodos = ResolverPeriodos(periodo);
        var stopwatch = Stopwatch.StartNew();
        var log = new SunatSireJobLogDto
        {
            TipoEjecucion = tipo,
            Periodos = string.Join(",", periodos),
            Estado = "INICIADO",
            FechaInicioEjecucion = DateTimeOffset.UtcNow,
            Usuario = usuario,
            Mensaje = "Descarga SIRE iniciada."
        };
        var logId = await _repository.IniciarLogAsync(log, cancellationToken);
        _logger.LogInformation("Iniciando descarga SIRE de SUNAT. Periodos={Periodos}, Tipo={Tipo}, Usuario={Usuario}", log.Periodos, tipo, usuario);

        var fallos = new List<string>();
        var resumen = new List<string>();
        foreach (var per in periodos)
        {
            try
            {
                var archivo = await _sire.DescargarPropuestaVentasAsync(per, cancellationToken);
                var r = await _cxcCarga.CargarSireAsync(new CxcCargaSireRequestDto
                {
                    NombreArchivo = $"SIRE_API_{per}_{archivo.NumTicket}.txt",
                    Contenido = archivo.Contenido,
                    SoloAnalizar = false
                }, usuario ?? "SISTEMA", cancellationToken);

                log.CantidadRegistros += r.TotalFilas;
                log.CantidadNuevos += r.Insertados;
                log.CantidadExistentes += r.YaExisten + r.RepetidosEnArchivo;
                log.CantidadInvalidos += r.Invalidos;
                resumen.Add($"{per}: {r.TotalFilas} filas, {r.Insertados} nuevas, {r.YaExisten} ya cargadas, {r.Invalidos} invalidas");
            }
            catch (OperationCanceledException)
            {
                throw;
            }
            catch (Exception ex)
            {
                _logger.LogWarning("Descarga SIRE del periodo {Periodo} fallo: {Mensaje}", per, ex.Message);
                fallos.Add($"{per}: {ex.Message}");
            }
        }

        stopwatch.Stop();
        log.Estado = fallos.Count == 0 ? "COMPLETADO" : fallos.Count == periodos.Count ? "ERROR" : "CON_ERRORES";
        log.FechaFinEjecucion = DateTimeOffset.UtcNow;
        log.DuracionSegundos = (int)stopwatch.Elapsed.TotalSeconds;
        log.Mensaje = Truncar(string.Join(" | ", resumen.Count > 0 ? resumen : new List<string> { "Sin periodos procesados." }));
        log.DetalleError = fallos.Count > 0 ? string.Join(Environment.NewLine, fallos) : null;
        await _repository.FinalizarLogAsync(logId, log, CancellationToken.None);

        if (log.Estado == "ERROR")
        {
            // Hangfire lo marca como fallido y aplica el reintento configurado.
            throw new InvalidOperationException("La descarga SIRE fallo: " + log.DetalleError);
        }

        return new SunatSireJobResultado(
            log.Periodos, log.CantidadRegistros, log.CantidadNuevos, log.CantidadExistentes, log.CantidadInvalidos, log.Estado);
    }

    private static List<string> ResolverPeriodos(string? periodo)
    {
        if (!string.IsNullOrWhiteSpace(periodo))
        {
            var p = periodo.Trim();
            if (!Regex.IsMatch(p, @"^\d{4}(0[1-9]|1[0-2])$"))
            {
                throw new ArgumentException("El periodo debe tener el formato yyyyMM (p. ej. 202612).");
            }

            return new List<string> { p };
        }

        var ahora = TimeZoneInfo.ConvertTime(DateTimeOffset.UtcNow, AsistenciaSharePointTimeZone.Resolve());
        var lista = new List<string> { ahora.ToString("yyyyMM", CultureInfo.InvariantCulture) };
        if (ahora.Day <= DiasRevisionMesAnterior)
        {
            lista.Add(ahora.AddMonths(-1).ToString("yyyyMM", CultureInfo.InvariantCulture));
        }

        return lista;
    }

    private static string Truncar(string s) => s.Length <= 1000 ? s : s[..997] + "...";
}
