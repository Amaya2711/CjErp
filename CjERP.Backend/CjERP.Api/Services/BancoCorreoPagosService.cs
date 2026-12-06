using System.Diagnostics;
using CjERP.Application.DTOs;
using CjERP.Application.Interfaces.Repositories;
using CjERP.Application.Interfaces.Services;
using CjERP.Infrastructure.Services.BancoCorreo;

namespace CjERP.Api.Services;

public interface IBancoCorreoPagosService
{
    /// <summary>Lee el correo y registra los pagos nuevos. <paramref name="desde"/> fuerza la ventana (opcional).</summary>
    Task<BancoCorreoPagosLogDto> EjecutarAsync(string tipoEjecucion, string? usuario, DateTime? desde = null, CancellationToken cancellationToken = default);

    /// <summary>Vuelve a interpretar los correos guardados como NO_RECONOCIDO (tras corregir un parser).</summary>
    Task<BancoCorreoPagosLogDto> ReprocesarNoReconocidosAsync(string? usuario, CancellationToken cancellationToken = default);
}

/// <summary>
/// Lee la casilla de pagos bancarios, clasifica cada correo por banco (reglas de <c>BancoCorreoConfig</c>), lo interpreta
/// con el parser del banco y guarda el pago. Los correos ya leídos (MessageId) no se duplican. Solo registra y consulta:
/// no concilia ni envía resultados por correo.
/// </summary>
public sealed class BancoCorreoPagosService : IBancoCorreoPagosService
{
    private readonly IBancoCorreoPagosRepository _repository;
    private readonly IBancoCorreoReader _reader;
    private readonly IReadOnlyDictionary<string, IBancoCorreoParser> _parsers;
    private readonly ILogger<BancoCorreoPagosService> _logger;

    public BancoCorreoPagosService(
        IBancoCorreoPagosRepository repository,
        IBancoCorreoReader reader,
        IEnumerable<IBancoCorreoParser> parsers,
        ILogger<BancoCorreoPagosService> logger)
    {
        _repository = repository;
        _reader = reader;
        _parsers = parsers.ToDictionary(p => p.Banco, StringComparer.OrdinalIgnoreCase);
        _logger = logger;
    }

    public async Task<BancoCorreoPagosLogDto> EjecutarAsync(
        string tipoEjecucion,
        string? usuario,
        DateTime? desde = null,
        CancellationToken cancellationToken = default)
    {
        var tipo = string.IsNullOrWhiteSpace(tipoEjecucion) ? "AUTOMATICO" : tipoEjecucion.Trim().ToUpperInvariant();
        var stopwatch = Stopwatch.StartNew();
        var log = new BancoCorreoPagosLogDto
        {
            TipoEjecucion = tipo,
            Estado = "INICIADO",
            FechaInicioEjecucion = DateTimeOffset.UtcNow,
            Usuario = usuario,
            Mensaje = "Lectura iniciada."
        };
        var logId = await _repository.IniciarLogAsync(log, cancellationToken);

        try
        {
            var config = await _repository.ObtenerConfiguracionAsync(cancellationToken) ?? new BancoCorreoPagosConfigDto();
            var reglas = await _repository.ObtenerReglasAsync(cancellationToken);
            if (reglas.Count == 0)
                throw new InvalidOperationException("No hay reglas activas en BancoCorreoConfig.");

            // Ventana: lo indicado a mano; si no, desde un día antes de la última corrida correcta (el traslape lo
            // absorbe el MessageId); y si nunca corrió, los DiasIniciales de la configuración.
            var ultima = await _repository.ObtenerUltimaCorridaCorrectaAsync(cancellationToken);
            var hoyLima = DateTimeOffset.UtcNow.ToOffset(TimeSpan.FromHours(-5)).Date;
            var ventana = desde?.Date
                ?? (ultima is not null
                    ? ultima.Value.ToOffset(TimeSpan.FromHours(-5)).Date.AddDays(-1)
                    : hoyLima.AddDays(-Math.Max(1, config.DiasIniciales)));
            log.DesdeFecha = ventana;

            var yaLeidos = await _repository.ObtenerMessageIdsAsync(ventana.AddDays(-2), cancellationToken);
            var lectura = await _reader.LeerAsync(
                ventana,
                yaLeidos,
                mensaje => ClasificarBanco(mensaje, reglas) is not null,
                cancellationToken);
            log.CorreosLeidos = lectura.CorreosRevisados;

            foreach (var mensaje in lectura.Mensajes)
            {
                var banco = ClasificarBanco(mensaje, reglas)!;
                BancoPagoParseadoDto? pago = null;
                string? detalle = null;
                try
                {
                    pago = _parsers.TryGetValue(banco, out var parser) ? parser.Parsear(mensaje) : null;
                    if (pago is null) detalle = "No se pudo interpretar el correo (faltan campos esenciales).";
                }
                catch (Exception ex)
                {
                    detalle = $"Error al interpretar el correo: {ex.Message}";
                    _logger.LogWarning(ex, "Falló el parser de {Banco} para el correo {MessageId}.", banco, mensaje.MessageId);
                }

                switch (await _repository.RegistrarAsync(mensaje, banco, pago, detalle, logId, cancellationToken))
                {
                    case BancoCorreoRegistroResultado.PagoNuevo: log.PagosNuevos++; break;
                    case BancoCorreoRegistroResultado.Duplicado: log.Duplicados++; break;
                    case BancoCorreoRegistroResultado.NoReconocido: log.NoReconocidos++; break;
                }
            }

            log.Estado = "COMPLETADO";
            log.Mensaje =
                $"Revisó {log.CorreosLeidos} correos desde {ventana:dd/MM/yyyy}: {log.PagosNuevos} pagos nuevos, " +
                $"{log.Duplicados} duplicados, {log.NoReconocidos} no reconocidos.";
        }
        catch (Exception ex)
        {
            log.Estado = "ERROR";
            log.Mensaje = "La lectura de correos falló.";
            log.DetalleError = ex.Message;
            _logger.LogError(ex, "Error en la lectura de pagos bancarios por correo. Tipo={Tipo}", tipo);
            await Cerrar(log, logId, stopwatch);
            throw;
        }

        await Cerrar(log, logId, stopwatch);
        _logger.LogInformation("Pagos bancarios por correo: {Mensaje}", log.Mensaje);
        return log;
    }

    public async Task<BancoCorreoPagosLogDto> ReprocesarNoReconocidosAsync(string? usuario, CancellationToken cancellationToken = default)
    {
        var stopwatch = Stopwatch.StartNew();
        var log = new BancoCorreoPagosLogDto
        {
            TipoEjecucion = "REPROCESO",
            Estado = "INICIADO",
            FechaInicioEjecucion = DateTimeOffset.UtcNow,
            Usuario = usuario,
            Mensaje = "Reproceso iniciado."
        };
        var logId = await _repository.IniciarLogAsync(log, cancellationToken);

        try
        {
            var pendientes = await _repository.ObtenerNoReconocidosAsync(500, cancellationToken);
            log.CorreosLeidos = pendientes.Count;

            foreach (var p in pendientes)
            {
                if (!_parsers.TryGetValue(p.Banco, out var parser)) { log.NoReconocidos++; continue; }

                var mensaje = new BancoCorreoMensaje(p.MessageId, new DateTimeOffset(p.FechaCorreo, TimeSpan.FromHours(-5)),
                    p.Asunto ?? string.Empty, p.CuerpoTexto, p.CuerpoHtml);
                BancoPagoParseadoDto? pago;
                try { pago = parser.Parsear(mensaje); }
                catch (Exception ex)
                {
                    _logger.LogWarning(ex, "Falló el reproceso de la lectura {Id}.", p.Id);
                    pago = null;
                }

                if (pago is null) { log.NoReconocidos++; continue; }
                if (await _repository.PromoverLecturaAsync(p.Id, pago, logId, cancellationToken)) log.PagosNuevos++;
                else log.Duplicados++;
            }

            log.Estado = "COMPLETADO";
            log.Mensaje =
                $"Reprocesó {log.CorreosLeidos} correos: {log.PagosNuevos} pagos nuevos, {log.Duplicados} duplicados, " +
                $"{log.NoReconocidos} siguen sin reconocer.";
        }
        catch (Exception ex)
        {
            log.Estado = "ERROR";
            log.Mensaje = "El reproceso falló.";
            log.DetalleError = ex.Message;
            _logger.LogError(ex, "Error al reprocesar correos de pagos bancarios.");
            await Cerrar(log, logId, stopwatch);
            throw;
        }

        await Cerrar(log, logId, stopwatch);
        return log;
    }

    private async Task Cerrar(BancoCorreoPagosLogDto log, long logId, Stopwatch stopwatch)
    {
        stopwatch.Stop();
        log.Id = logId;
        log.FechaFinEjecucion = DateTimeOffset.UtcNow;
        log.DuracionSegundos = (int)stopwatch.Elapsed.TotalSeconds;
        await _repository.FinalizarLogAsync(logId, log, CancellationToken.None);
    }

    private static string? ClasificarBanco(BancoCorreoMensaje mensaje, IReadOnlyList<BancoCorreoReglaDto> reglas) =>
        reglas.FirstOrDefault(r => BancoCorreoTexto.CumpleRegla(mensaje, r))?.Banco;
}
