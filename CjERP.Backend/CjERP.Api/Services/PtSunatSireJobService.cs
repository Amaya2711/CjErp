using System.Diagnostics;
using System.Globalization;
using System.Text.RegularExpressions;
using CjERP.Api.Jobs;
using CjERP.Application.DTOs;
using CjERP.Application.Interfaces.Repositories;
using CjERP.Application.Interfaces.Services;
using CjERP.Shared.Configuration;
using Microsoft.Extensions.Options;

namespace CjERP.Api.Services;

public interface IPtSunatSireJobService
{
    Task<PtSunatSireJobResultado> EjecutarAsync(
        string tipoEjecucion,
        string? usuario,
        string? periodo = null,
        string? ruc = null,
        CancellationToken cancellationToken = default);
}

public sealed record PtSunatSireJobResultado(string Periodos, int Registros, int Nuevos, int Existentes, int Invalidos, string Estado);

/// <summary>
/// Descarga el RVIE (ventas) de SUNAT por la API SIRE y lo graba en dbo.pt_CxcDocumentos con la misma carga que la pantalla
/// manual (<see cref="IPtCxcCargaService"/>), que omite los comprobantes ya cargados (clave CAR SUNAT). También descarga el RCE
/// (compras) y lo graba en dbo.pt_CxpDocumentos (<see cref="IPtCxpComprasService"/>; único por empresa + CAR SUNAT).
/// Sin periodo explícito procesa el mes actual y, durante los primeros días del mes, también el anterior (SUNAT lo sigue actualizando).
/// </summary>
public sealed class PtSunatSireJobService : IPtSunatSireJobService
{
    /// <summary>Hasta qué día del mes se vuelve a consultar también el mes anterior.</summary>
    private const int DiasRevisionMesAnterior = 10;

    private readonly ISunatSireClient _sire;
    private readonly IPtCxcCargaService _cxcCarga;
    private readonly IPtCxpComprasService _cxpCompras;
    private readonly IPtSunatSireJobRepository _repository;
    private readonly ILogger<PtSunatSireJobService> _logger;
    private readonly SunatSireSettings _settings;

    public PtSunatSireJobService(
        ISunatSireClient sire,
        IPtCxcCargaService cxcCarga,
        IPtCxpComprasService cxpCompras,
        IPtSunatSireJobRepository repository,
        ILogger<PtSunatSireJobService> logger,
        IOptions<SunatSireSettings> settings)
    {
        _settings = settings.Value;
        _sire = sire;
        _cxcCarga = cxcCarga;
        _cxpCompras = cxpCompras;
        _repository = repository;
        _logger = logger;
    }

    public async Task<PtSunatSireJobResultado> EjecutarAsync(
        string tipoEjecucion,
        string? usuario,
        string? periodo = null,
        string? ruc = null,
        CancellationToken cancellationToken = default)
    {
        var tipo = string.IsNullOrWhiteSpace(tipoEjecucion) ? "AUTOMATICO" : tipoEjecucion.Trim().ToUpperInvariant();
        var periodos = ResolverPeriodos(periodo);
        // Una pasada por empresa (RUC) configurada. Sin ninguna, una pasada con la principal para que informe qué falta.
        // Empresas activas = con las 5 credenciales cargadas. Una a medio configurar se omite (no rompe a las demás) y se avisa en el log.
        var todas = _settings.ObtenerEmpresasReservadas(PtSunatSireJobScheduler.Etiqueta);
        var incompletas = todas.Where(e => !e.Completa).Select(e => e.Ruc.Trim()).ToList();
        var configuradas = todas.Select(e => e.Ruc.Trim()).ToList();
        var empresas = string.IsNullOrWhiteSpace(ruc)
            ? todas.Where(e => e.Completa).Select(e => e.Ruc.Trim()).ToList()
            : configuradas.Where(r => r == ruc.Trim()).ToList();
        if (!string.IsNullOrWhiteSpace(ruc) && empresas.Count == 0)
        {
            throw new ArgumentException($"El RUC {ruc.Trim()} no tiene credenciales SUNAT configuradas.");
        }

        if (empresas.Count == 0) empresas.Add(string.Empty);
        var multiple = configuradas.Count > 1 || !string.IsNullOrWhiteSpace(ruc);
        var total = empresas.Count * periodos.Count * 2; // ventas + compras
        var stopwatch = Stopwatch.StartNew();
        var log = new SunatSireJobLogDto
        {
            TipoEjecucion = tipo,
            Periodos = string.Join(",", periodos),
            Estado = "INICIADO",
            FechaInicioEjecucion = DateTimeOffset.UtcNow,
            Usuario = usuario,
            Mensaje = multiple
                ? string.Join(" | ", empresas.SelectMany(e => periodos.Select(p => $"{e} {p}: en proceso")))
                : "Descarga SIRE iniciada."
        };
        var logId = await _repository.IniciarLogAsync(log, cancellationToken);
        _logger.LogInformation("Iniciando descarga SIRE de SUNAT. Periodos={Periodos}, Tipo={Tipo}, Usuario={Usuario}", log.Periodos, tipo, usuario);

        var fallos = new List<string>();
        var resumen = new List<string>();

        foreach (var rucEmp in empresas)
        foreach (var per in periodos)
        {
            var etiqueta = multiple ? $"{rucEmp} {per}" : per;
            try
            {
                var archivo = await _sire.DescargarPropuestaVentasAsync(per, rucEmp.Length > 0 ? rucEmp : null, cancellationToken, PtSunatSireJobScheduler.Etiqueta);
                var r = await _cxcCarga.CargarSireAsync(new CxcCargaSireRequestDto
                {
                    NombreArchivo = multiple ? $"SIRE_API_{rucEmp}_{per}_{archivo.NumTicket}.txt" : $"SIRE_API_{per}_{archivo.NumTicket}.txt",
                    Contenido = archivo.Contenido,
                    SoloAnalizar = false
                }, usuario ?? "SISTEMA", cancellationToken);

                log.CantidadRegistros += r.TotalFilas;
                log.CantidadNuevos += r.Insertados;
                log.CantidadExistentes += r.YaExisten + r.RepetidosEnArchivo;
                log.CantidadInvalidos += r.Invalidos;
                resumen.Add($"{etiqueta}: {r.TotalFilas} filas, {r.Insertados} nuevas, {r.YaExisten} ya cargadas, {r.Invalidos} invalidas");
            }
            catch (OperationCanceledException)
            {
                throw;
            }
            catch (Exception ex)
            {
                _logger.LogWarning("Descarga SIRE {Etiqueta} fallo: {Mensaje}", etiqueta, ex.Message);
                fallos.Add($"{etiqueta}: {ex.Message}");
            }

            // Compras (RCE): independiente de ventas; un fallo aquí no afecta lo ya grabado de ventas.
            try
            {
                var archivoC = await _sire.DescargarPropuestaComprasAsync(per, rucEmp.Length > 0 ? rucEmp : null, cancellationToken, PtSunatSireJobScheduler.Etiqueta);
                var rc = await _cxpCompras.CargarAsync(new CxcCargaSireRequestDto
                {
                    NombreArchivo = multiple ? $"SIRE_RCE_{rucEmp}_{per}_{archivoC.NumTicket}.txt" : $"SIRE_RCE_{per}_{archivoC.NumTicket}.txt",
                    Contenido = archivoC.Contenido,
                    SoloAnalizar = false
                }, usuario ?? "SISTEMA", cancellationToken);

                log.CantidadRegistros += rc.TotalFilas;
                log.CantidadNuevos += rc.Insertados;
                log.CantidadExistentes += rc.YaExisten + rc.RepetidosEnArchivo;
                log.CantidadInvalidos += rc.Invalidos;
                resumen.Add($"{etiqueta} COMPRAS: {rc.TotalFilas} filas, {rc.Insertados} nuevas, {rc.YaExisten} ya cargadas, {rc.Invalidos} invalidas");
            }
            catch (OperationCanceledException)
            {
                throw;
            }
            catch (Exception ex)
            {
                _logger.LogWarning("Descarga SIRE compras {Etiqueta} fallo: {Mensaje}", etiqueta, ex.Message);
                fallos.Add($"{etiqueta} COMPRAS: {ex.Message}");
            }
        }

        if (string.IsNullOrWhiteSpace(ruc))
        {
            foreach (var r in incompletas)
            {
                resumen.Add($"{r}: omitida (credenciales incompletas)");
            }
        }

        stopwatch.Stop();
        log.Estado = fallos.Count == 0 ? "COMPLETADO" : fallos.Count == total ? "ERROR" : "CON_ERRORES";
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

        return new PtSunatSireJobResultado(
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
