using System.Diagnostics;
using System.Globalization;
using System.Text;
using CjERP.Application.DTOs;
using CjERP.Application.Interfaces.Repositories;
using CjERP.Application.Interfaces.Services;
using CjERP.Infrastructure.Services.BancoCorreo;

namespace CjERP.Api.Services;

public interface IBancoCorreoPagosService
{
    /// <summary>
    /// Lee el correo y registra los pagos nuevos. <paramref name="desde"/> y <paramref name="hasta"/> fuerzan el rango (opcionales).
    /// Si se indica <paramref name="correoAviso"/>, al terminar (bien o con error) se le envia un correo con el resultado.
    /// </summary>
    Task<BancoCorreoPagosLogDto> EjecutarAsync(string tipoEjecucion, string? usuario, DateTime? desde = null, DateTime? hasta = null, string? correoAviso = null, CancellationToken cancellationToken = default);

    /// <summary>Vuelve a interpretar los correos guardados como NO_RECONOCIDO (tras corregir un parser).</summary>
    Task<BancoCorreoPagosLogDto> ReprocesarNoReconocidosAsync(string? usuario, CancellationToken cancellationToken = default);
}

/// <summary>
/// Lee la casilla de pagos bancarios, clasifica cada correo por banco (reglas de <c>BancoCorreoConfig</c>), lo interpreta
/// con el parser del banco y guarda el pago. Los correos ya leídos (MessageId) no se duplican. Solo registra y consulta:
/// no concilia. Solo avisa por correo, a quien lanza una carga manual, cuando esta termina.
/// </summary>
public sealed class BancoCorreoPagosService : IBancoCorreoPagosService
{
    private readonly IBancoCorreoPagosRepository _repository;
    private readonly IBancoCorreoReader _reader;
    private readonly IReadOnlyDictionary<string, IBancoCorreoParser> _parsers;
    private readonly ISmtpMailSender _mail;
    private readonly ILogger<BancoCorreoPagosService> _logger;

    public BancoCorreoPagosService(
        IBancoCorreoPagosRepository repository,
        IBancoCorreoReader reader,
        IEnumerable<IBancoCorreoParser> parsers,
        ISmtpMailSender mail,
        ILogger<BancoCorreoPagosService> logger)
    {
        _repository = repository;
        _reader = reader;
        _parsers = parsers.ToDictionary(p => p.Banco, StringComparer.OrdinalIgnoreCase);
        _mail = mail;
        _logger = logger;
    }

    public async Task<BancoCorreoPagosLogDto> EjecutarAsync(
        string tipoEjecucion,
        string? usuario,
        DateTime? desde = null,
        DateTime? hasta = null,
        string? correoAviso = null,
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
        var rango = string.Empty;
        var nuevos = new List<(string Banco, BancoCorreoMensaje Mensaje, BancoPagoParseadoDto Pago)>();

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
            var hastaFecha = hasta?.Date;
            if (hastaFecha is not null && hastaFecha < ventana)
                throw new InvalidOperationException("La fecha hasta no puede ser anterior a la fecha desde.");
            rango = hastaFecha is null ? $"desde {ventana:dd/MM/yyyy}" : $"del {ventana:dd/MM/yyyy} al {hastaFecha.Value:dd/MM/yyyy}";

            var yaLeidos = await _repository.ObtenerMessageIdsAsync(ventana.AddDays(-2), cancellationToken);
            var lectura = await _reader.LeerAsync(
                ventana,
                hastaFecha,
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
                    case BancoCorreoRegistroResultado.PagoNuevo: log.PagosNuevos++; nuevos.Add((banco, mensaje, pago!)); break;
                    case BancoCorreoRegistroResultado.Duplicado: log.Duplicados++; break;
                    case BancoCorreoRegistroResultado.NoReconocido: log.NoReconocidos++; break;
                }
            }

            log.Estado = "COMPLETADO";
            log.Mensaje =
                $"Revisó {log.CorreosLeidos} correos {rango}: {log.PagosNuevos} pagos nuevos, " +
                $"{log.Duplicados} duplicados, {log.NoReconocidos} no reconocidos.";
        }
        catch (Exception ex)
        {
            log.Estado = "ERROR";
            log.Mensaje = "La lectura de correos falló.";
            log.DetalleError = ex.Message;
            _logger.LogError(ex, "Error en la lectura de pagos bancarios por correo. Tipo={Tipo}", tipo);
            await Cerrar(log, logId, stopwatch);
            await AvisarAsync(correoAviso, log, rango, nuevos);
            throw;
        }

        await Cerrar(log, logId, stopwatch);
        _logger.LogInformation("Pagos bancarios por correo: {Mensaje}", log.Mensaje);
        await AvisarAsync(correoAviso, log, rango, nuevos);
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

    /// <summary>
    /// Correo de fin de carga a quien la lanzó. Adjunta el detalle: un CSV con los pagos nuevos o, si fallo, el error. Un fallo al
    /// enviar el aviso no afecta la lectura (ya quedo guardada).
    /// </summary>
    private async Task AvisarAsync(
        string? correo,
        BancoCorreoPagosLogDto log,
        string rango,
        IReadOnlyList<(string Banco, BancoCorreoMensaje Mensaje, BancoPagoParseadoDto Pago)> nuevos)
    {
        if (string.IsNullOrWhiteSpace(correo) || !correo.Contains('@')) return;

        try
        {
            var fallo = log.Estado == "ERROR";
            var asunto = fallo
                ? "Pagos bancarios: la lectura de correos falló"
                : $"Pagos bancarios: terminó la lectura de correos {rango}".TrimEnd();

            var cuerpo = new StringBuilder();
            cuerpo.AppendLine(fallo ? "La lectura de correos de pagos bancarios terminó con un error." : "Terminó la lectura de correos de pagos bancarios.");
            cuerpo.AppendLine();
            cuerpo.AppendLine($"Resultado: {log.Mensaje}");
            if (fallo)
            {
                cuerpo.AppendLine($"Error: {log.DetalleError}");
            }
            else
            {
                cuerpo.AppendLine($"Correos revisados: {log.CorreosLeidos}");
                cuerpo.AppendLine($"Pagos nuevos: {log.PagosNuevos}");
                cuerpo.AppendLine($"Duplicados: {log.Duplicados}");
                cuerpo.AppendLine($"No reconocidos: {log.NoReconocidos}");
                if (log.NoReconocidos > 0)
                    cuerpo.AppendLine("Los no reconocidos se revisan en la pestaña \"No reconocidos\" de Pagos bancarios (correo).");
            }

            cuerpo.AppendLine();
            cuerpo.AppendLine("Duración: " + log.DuracionSegundos + " s. Mensaje automático.");

            // El envío por Graph exige un adjunto: se adjunta el detalle de lo cargado (o del error).
            var marca = DateTimeOffset.UtcNow.ToOffset(TimeSpan.FromHours(-5)).ToString("yyyyMMdd_HHmm", CultureInfo.InvariantCulture);
            var (nombre, bytes, tipo) = fallo
                ? ($"error_{marca}.txt", Encoding.UTF8.GetBytes(log.DetalleError ?? log.Mensaje ?? "Sin detalle."), "text/plain")
                : ($"pagos_nuevos_{marca}.csv", ConstruirCsv(nuevos), "text/csv");

            await _mail.EnviarAsync(new[] { correo.Trim() }, asunto, cuerpo.ToString(), nombre, bytes, tipo);
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "No se pudo enviar el aviso de fin de lectura de pagos bancarios.");
        }
    }

    // CSV con BOM UTF-8 para que Excel respete las tildes. Los montos van en su moneda real, con la moneda en columna aparte.
    private static byte[] ConstruirCsv(IReadOnlyList<(string Banco, BancoCorreoMensaje Mensaje, BancoPagoParseadoDto Pago)> nuevos)
    {
        static string C(string? valor)
        {
            var v = valor ?? string.Empty;
            return v.IndexOfAny(new[] { ';', '"', '\n', '\r' }) >= 0 ? "\"" + v.Replace("\"", "\"\"") + "\"" : v;
        }

        var sb = new StringBuilder();
        sb.AppendLine("Banco;Fecha;Nro operación;Tipo;Moneda;Monto;Beneficiario / destino;Concepto");
        foreach (var (banco, mensaje, pago) in nuevos)
        {
            var fecha = pago.FechaOperacion ?? mensaje.Fecha.ToOffset(TimeSpan.FromHours(-5)).DateTime;
            sb.AppendLine(string.Join(';', new[]
            {
                C(banco),
                fecha.ToString("dd/MM/yyyy HH:mm", CultureInfo.InvariantCulture),
                C(pago.NroOperacion),
                C(pago.TipoOperacion),
                C(pago.Moneda),
                pago.Monto.ToString("0.00", CultureInfo.InvariantCulture),
                C(pago.BeneficiarioNombre ?? pago.DestinoNombre),
                C(pago.Concepto)
            }));
        }

        return Encoding.UTF8.GetPreamble().Concat(Encoding.UTF8.GetBytes(sb.ToString())).ToArray();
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
