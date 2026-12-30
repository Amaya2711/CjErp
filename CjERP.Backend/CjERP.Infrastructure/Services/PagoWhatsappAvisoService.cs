using System.Globalization;
using System.Text.RegularExpressions;
using CjERP.Application.DTOs.WhatsappInbound;
using CjERP.Application.Interfaces.Services;
using CjERP.Infrastructure.Persistence.Sql;
using Dapper;
using Microsoft.Data.SqlClient;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace CjERP.Infrastructure.Services;

/// <summary>
/// Aviso de "pago realizado" por WhatsApp (plantilla de Meta, 11 variables de cuerpo):
/// 1 solicitante, 2 nro de solicitud (Correlativo), 3 fecha de deposito dd/MM/yyyy, 4 monto pagado, 5 moneda,
/// 6 cliente, 7 proyecto, 8 site, 9 tipo de trabajo, 10 tarea, 11 detalle.
/// El monto sale SIEMPRE en la moneda real del recibo (TotalPagar sin convertir).
/// Solo avisa recibos que pasaron a PAGADO (4) en las ultimas horas (fila de MovEstadosPagos) y que no tienen un ENVIADO en el log.
/// </summary>
public sealed class PagoWhatsappAvisoService(
    ISqlCommandFactory factory,
    IMetaWhatsAppService meta,
    IOptions<MetaWhatsAppSettings> settings,
    ILogger<PagoWhatsappAvisoService> logger) : IPagoWhatsappAvisoService
{
    // Ventana desde que el recibo paso a PAGADO. Cubre la espera/reintentos del job y evita avisar pagos antiguos
    // cuando se vuelve a grabar un recibo que ya estaba pagado.
    private static readonly TimeSpan VentanaPagoReciente = TimeSpan.FromHours(3);

    private sealed class ReciboAviso
    {
        public int Correlativo { get; set; }
        public int? IdSolicitante { get; set; }
        public string? Telefono { get; set; }
        public string? Solicitante { get; set; }
        public DateTime? FechaDeposito { get; set; }
        public decimal TotalPagar { get; set; }
        public string? Moneda { get; set; }
        public int? TipoMoneda { get; set; }
        public string? Cliente { get; set; }
        public string? Proyecto { get; set; }
        public string? Site { get; set; }
        public string? TipoTrabajo { get; set; }
        public string? Tarea { get; set; }
        public string? Detalle { get; set; }
    }

    public async Task<int> EnviarAsync(IReadOnlyCollection<int> correlativos, bool? resumenActivo = null, CancellationToken cancellationToken = default)
    {
        var ids = correlativos.Distinct().Where(x => x > 0).ToArray();
        if (ids.Length == 0) return 0;

        var cfg = settings.Value;
        if (string.IsNullOrWhiteSpace(cfg.PagoTemplateName) || !cfg.IsReady())
        {
            logger.LogWarning("[PagoWhatsapp] Aviso omitido: Meta WhatsApp no esta listo o falta MetaWhatsAppSettings:PagoTemplateName.");
            return 0;
        }

        List<ReciboAviso> recibos;
        await using (var cn = factory.CreateConnection())
        {
            recibos = (await cn.QueryAsync<ReciboAviso>(factory.Create("""
                SELECT a.Correlativo, a.IdSolicitante,
                       CASE WHEN ISNULL(a.IdWeb,0)=1 THEN sc.Telefono ELSE scOld.Telefono END AS Telefono,
                       COALESCE(CASE WHEN ISNULL(a.IdWeb,0)=1 THEN sc.NombreEmpleado ELSE s.NombreEmpleado END, scOld.NombreEmpleado) AS Solicitante,
                       f.Deposito AS FechaDeposito, a.TotalPagar, mon.ValorIni AS Moneda, TRY_CONVERT(int, a.TipoMoneda) AS TipoMoneda,
                       c.NombreCliente AS Cliente, p.NombreProyecto AS Proyecto, si.NombreSite AS Site,
                       a.Tipo_Trabajo AS TipoTrabajo, tarea.ValorIni AS Tarea,
                       CONVERT(nvarchar(500), a.Detalle) AS Detalle
                FROM Planilla a
                CROSS APPLY (SELECT
                    COALESCE(TRY_CONVERT(date,NULLIF(LTRIM(RTRIM(a.FechaDeposito)),''),23), TRY_CONVERT(date,NULLIF(LTRIM(RTRIM(a.FechaDeposito)),''),101), TRY_CONVERT(date,NULLIF(LTRIM(RTRIM(a.FechaDeposito)),''),103)) AS Deposito) f
                LEFT JOIN Empleado s ON s.IdEmpleado=a.IdSolicitante AND ISNULL(a.IdWeb,0)<>1
                LEFT JOIN EmpleadoCj sc ON sc.IdEmpleado=a.IdSolicitante AND ISNULL(a.IdWeb,0)=1
                LEFT JOIN EmpleadoCj scOld ON scOld.IdEmpleado=s.IdEmpleadoCj AND ISNULL(a.IdWeb,0)<>1
                LEFT JOIN Cliente c ON c.IdCliente=a.IdCliente
                LEFT JOIN Proyecto p ON p.IdProyecto=a.IdProyecto
                LEFT JOIN Site si ON si.IdSite=a.IdSite AND si.Correlativo=a.CorreSite
                LEFT JOIN Constante tarea ON tarea.Sociedad='PE01' AND tarea.Programa='PLANTILLA' AND tarea.Campo='TAREA' AND tarea.Correlativo=a.IdTarea
                LEFT JOIN Constante mon ON mon.Sociedad='PE01' AND mon.Programa='PLANTILLA' AND mon.Campo='TIPO_MONEDA' AND mon.Correlativo=a.TipoMoneda
                WHERE a.Correlativo IN @ids AND a.Estado = 4
                  AND EXISTS (SELECT 1 FROM MovEstadosPagos m WHERE m.Correlativo = a.Correlativo AND m.Estado = 4 AND m.FechaCreacion >= @desde)
                  AND NOT EXISTS (SELECT 1 FROM dbo.PagoWhatsappLog l WHERE l.Correlativo = a.Correlativo AND l.Estado = 'ENVIADO')
                """, new { ids, desde = DateTime.UtcNow.AddHours(-5) - VentanaPagoReciente }, cancellationToken: cancellationToken))).ToList();
        }

        if (resumenActivo ?? cfg.PagoResumenActivo)
        {
            // Con el resumen diario activo solo se avisa al instante el recibo de monto alto; el resto sale en el resumen del dia siguiente.
            // Umbral por moneda (Constante 'monto_envio wsp', Correlativo = TipoMoneda): se compara TotalPagar en su moneda real, sin convertir.
            // Una moneda sin umbral configurado no se avisa al instante (va en el resumen).
            var umbrales = await ObtenerMontosEnvioInmediatoAsync(cancellationToken);
            recibos = recibos.Where(x => x.TipoMoneda is int t && umbrales.TryGetValue(t, out var u) && x.TotalPagar >= u).ToList();
        }

        var enviados = 0;
        foreach (var r in recibos)
        {
            cancellationToken.ThrowIfCancellationRequested();
            var telefono = NormalizarTelefono(r.Telefono);
            if (telefono is null)
            {
                await RegistrarAsync(r, r.Telefono, "SIN_TELEFONO", "El solicitante no tiene un celular valido en EmpleadoCj.", cfg.PagoTemplateName, cancellationToken);
                continue;
            }

            var parametros = new[]
            {
                Texto(r.Solicitante, 100),
                r.Correlativo.ToString(CultureInfo.InvariantCulture),
                r.FechaDeposito?.ToString("dd/MM/yyyy", CultureInfo.InvariantCulture) ?? "-",
                r.TotalPagar.ToString("N2", CultureInfo.InvariantCulture),
                Texto(r.Moneda, 30),
                Texto(r.Cliente, 100),
                Texto(r.Proyecto, 100),
                Texto(r.Site, 100),
                Texto(r.TipoTrabajo, 100),
                Texto(r.Tarea, 100),
                Texto(r.Detalle, 200)
            };

            // Reserva ANTES de enviar: la fila ENVIADO (indice unico por Correlativo) la toma un solo proceso, asi dos jobs que
            // coinciden con el mismo recibo no lo envian dos veces.
            var idLog = await ReservarAsync(r.Correlativo, r.IdSolicitante, telefono, cfg.PagoTemplateName, cancellationToken);
            if (idLog is null) continue;

            var (exito, detalle) = await EnviarPlantillaAsync(telefono, cfg.PagoTemplateName, cfg.PagoTemplateLanguage, parametros, cancellationToken);
            await ResolverReservaAsync([idLog.Value], exito, detalle, cancellationToken);
            if (exito) enviados++;
        }

        return enviados;
    }

    private const string CampoMontoEnvio = "monto_envio wsp";

    /// <summary>
    /// Umbral por moneda (Constante 'monto_envio wsp': Correlativo = TipoMoneda, ValorIni = monto minimo en esa moneda).
    /// Solo los recibos con TotalPagar &gt;= umbral de su moneda se avisan al instante. Vacio = ninguno.
    /// </summary>
    private async Task<Dictionary<int, decimal>> ObtenerMontosEnvioInmediatoAsync(CancellationToken ct)
    {
        var umbrales = new Dictionary<int, decimal>();
        try
        {
            await using var cn = factory.CreateConnection();
            var filas = await cn.QueryAsync(factory.Create("dbo.sp_Constante_ListarPorCampo", new { Campo = CampoMontoEnvio },
                System.Data.CommandType.StoredProcedure, ct, commandTimeout: 30));
            foreach (var fila in filas)
            {
                var d = (IDictionary<string, object?>)fila;
                if (!d.TryGetValue("Correlativo", out var c) || !int.TryParse(Convert.ToString(c, CultureInfo.InvariantCulture)?.Trim(), out var tipoMoneda)) continue;
                if (!d.TryGetValue("ValorIni", out var v) || v is null) continue;
                var texto = Convert.ToString(v, CultureInfo.InvariantCulture)?.Trim().Replace(",", "").Replace(" ", "");
                if (decimal.TryParse(texto, NumberStyles.Number, CultureInfo.InvariantCulture, out var monto) && monto >= 0) umbrales[tipoMoneda] = monto;
            }
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            logger.LogError(ex, "[PagoWhatsapp] No se pudo leer la Constante '{Campo}'.", CampoMontoEnvio);
        }
        if (umbrales.Count == 0)
            logger.LogWarning("[PagoWhatsapp] Constante '{Campo}' ausente o invalida: ningun recibo se avisa al instante (solo resumen diario).", CampoMontoEnvio);
        return umbrales;
    }

    private sealed class ReciboResumen
    {
        public int Correlativo { get; set; }
        public int? IdSolicitante { get; set; }
        public int IdWeb { get; set; }
        public string? Telefono { get; set; }
        public string? Solicitante { get; set; }
        public decimal TotalPagar { get; set; }
        public int? TipoMoneda { get; set; }
        public string? Moneda { get; set; }
    }

    private const int MaxCorrelativosPorMoneda = 30;
    private const int MaxCaracteresVariable = 900;

    public async Task<int> EnviarResumenAsync(DateTime? dia = null, CancellationToken cancellationToken = default)
    {
        var cfg = settings.Value;
        if (string.IsNullOrWhiteSpace(cfg.PagoResumenTemplateName) || !cfg.IsReady())
        {
            logger.LogWarning("[PagoWhatsapp] Resumen omitido: Meta WhatsApp no esta listo o falta MetaWhatsAppSettings:PagoResumenTemplateName.");
            return 0;
        }

        // Hora de Lima = UTC-5 (Peru no tiene horario de verano). MovEstadosPagos.FechaCreacion se trata como hora de Lima (igual que el aviso inmediato; PV).
        var hoyLima = DateTime.UtcNow.AddHours(-5).Date;
        var diaResumen = (dia?.Date) ?? hoyLima.AddDays(-1);
        var textoDia = diaResumen == hoyLima.AddDays(-1)
            ? $"ayer, {diaResumen:dd/MM/yyyy}"
            : $"el {diaResumen:dd/MM/yyyy}";

        List<ReciboResumen> recibos;
        await using (var cn = factory.CreateConnection())
        {
            recibos = (await cn.QueryAsync<ReciboResumen>(factory.Create("""
                SELECT a.Correlativo, a.IdSolicitante, ISNULL(a.IdWeb,0) AS IdWeb,
                       CASE WHEN ISNULL(a.IdWeb,0)=1 THEN sc.Telefono ELSE scOld.Telefono END AS Telefono,
                       COALESCE(CASE WHEN ISNULL(a.IdWeb,0)=1 THEN sc.NombreEmpleado ELSE s.NombreEmpleado END, scOld.NombreEmpleado) AS Solicitante,
                       a.TotalPagar, TRY_CONVERT(int, a.TipoMoneda) AS TipoMoneda, mon.ValorIni AS Moneda
                FROM Planilla a
                LEFT JOIN Empleado s ON s.IdEmpleado=a.IdSolicitante AND ISNULL(a.IdWeb,0)<>1
                LEFT JOIN EmpleadoCj sc ON sc.IdEmpleado=a.IdSolicitante AND ISNULL(a.IdWeb,0)=1
                LEFT JOIN EmpleadoCj scOld ON scOld.IdEmpleado=s.IdEmpleadoCj AND ISNULL(a.IdWeb,0)<>1
                LEFT JOIN Constante mon ON mon.Sociedad='PE01' AND mon.Programa='PLANTILLA' AND mon.Campo='TIPO_MONEDA' AND mon.Correlativo=a.TipoMoneda
                WHERE a.Estado = 4
                  AND EXISTS (SELECT 1 FROM MovEstadosPagos m WHERE m.Correlativo = a.Correlativo AND m.Estado = 4 AND m.FechaCreacion >= @ini AND m.FechaCreacion < @fin)
                  AND NOT EXISTS (SELECT 1 FROM dbo.PagoWhatsappLog l WHERE l.Correlativo = a.Correlativo AND l.Estado = 'ENVIADO')
                """, new { ini = diaResumen, fin = diaResumen.AddDays(1) }, cancellationToken: cancellationToken))).ToList();
        }

        var enviados = 0;
        foreach (var grupo in recibos.GroupBy(r => (r.IdWeb, r.IdSolicitante)))
        {
            cancellationToken.ThrowIfCancellationRequested();
            var lista = grupo.OrderBy(r => r.Correlativo).ToList();
            var telefono = NormalizarTelefono(lista.Select(r => r.Telefono).FirstOrDefault(t => !string.IsNullOrWhiteSpace(t)));
            if (telefono is null)
            {
                foreach (var r in lista)
                    await RegistrarAsync(new ReciboAviso { Correlativo = r.Correlativo, IdSolicitante = r.IdSolicitante }, null, "SIN_TELEFONO",
                        "El solicitante no tiene un celular valido en EmpleadoCj.", cfg.PagoResumenTemplateName, cancellationToken);
                continue;
            }

            // Reserva cada recibo antes de enviar (ver ReservarAsync); los que otro proceso ya tomo se excluyen del mensaje.
            var reservas = new List<(ReciboResumen Recibo, long IdLog)>();
            foreach (var r in lista)
            {
                var idLog = await ReservarAsync(r.Correlativo, r.IdSolicitante, telefono, cfg.PagoResumenTemplateName, cancellationToken);
                if (idLog is not null) reservas.Add((r, idLog.Value));
            }
            if (reservas.Count == 0) continue;
            lista = reservas.Select(x => x.Recibo).ToList();

            var soles = lista.Where(r => r.TipoMoneda == 1).ToList();
            var dolares = lista.Where(r => r.TipoMoneda == 2).ToList();
            var otras = lista.Where(r => r.TipoMoneda != 1 && r.TipoMoneda != 2).ToList();

            var parametros = new[]
            {
                Texto(lista.Select(r => r.Solicitante).FirstOrDefault(n => !string.IsNullOrWhiteSpace(n)), 100),
                textoDia,
                lista.Count.ToString(CultureInfo.InvariantCulture),
                BloqueMoneda(soles),
                BloqueMoneda(dolares),
                BloqueMoneda(otras)
            };

            var (exito, detalle) = await EnviarPlantillaAsync(telefono, cfg.PagoResumenTemplateName, cfg.PagoResumenTemplateLanguage, parametros, cancellationToken);
            await ResolverReservaAsync(reservas.Select(x => x.IdLog).ToList(), exito, detalle, cancellationToken);
            if (exito) enviados++;
        }

        logger.LogInformation("[PagoWhatsapp] Resumen del {Dia:yyyy-MM-dd}: {Recibos} recibo(s), {Mensajes} mensaje(s) enviados.", diaResumen, recibos.Count, enviados);
        return enviados;
    }

    private static string SimboloMoneda(int? tipo, string? nombre) => tipo switch
    {
        1 => "S/",
        2 => "US$",
        3 => "€",
        4 => "RD$",
        5 => "COL$",
        _ => string.IsNullOrWhiteSpace(nombre) ? "Moneda " + (tipo?.ToString(CultureInfo.InvariantCulture) ?? "?") : nombre.Trim()
    };

    /// <summary>
    /// Bloque de una moneda: "S/ 1,250.00 (3 recibos) · N° 48213 (400.00), 48220 (450.00)". Cada moneda va con su propio total (sin convertir);
    /// las monedas restantes se unen con " | ". Sin recibos devuelve "Sin pagos" (Meta no admite variables vacias).
    /// </summary>
    private static string BloqueMoneda(List<ReciboResumen> recibos)
    {
        if (recibos.Count == 0) return "Sin pagos";
        var partes = new List<string>();
        foreach (var g in recibos.GroupBy(r => r.TipoMoneda).OrderBy(g => g.Key))
        {
            var simbolo = SimboloMoneda(g.Key, g.First().Moneda);
            var total = g.Sum(r => r.TotalPagar);
            var n = g.Count();
            var detalle = string.Join(", ", g.OrderBy(r => r.Correlativo).Take(MaxCorrelativosPorMoneda)
                .Select(r => $"{r.Correlativo.ToString(CultureInfo.InvariantCulture)} ({r.TotalPagar.ToString("N2", CultureInfo.InvariantCulture)})"));
            if (n > MaxCorrelativosPorMoneda) detalle += $" … y {n - MaxCorrelativosPorMoneda} más";
            partes.Add($"{simbolo} {total.ToString("N2", CultureInfo.InvariantCulture)} ({n} {(n == 1 ? "recibo" : "recibos")}) · N° {detalle}");
        }
        return Texto(string.Join(" | ", partes), MaxCaracteresVariable);
    }

    public async Task<(bool LogDisponible, IReadOnlyList<CjERP.Application.DTOs.PagoWhatsappLogDto> Filas)> ListarLogAsync(
        DateTime desde, DateTime hasta, string? estado, int top, CancellationToken cancellationToken = default)
    {
        top = Math.Clamp(top, 1, 5000);
        await using var cn = factory.CreateConnection();
        var existe = await cn.ExecuteScalarAsync<int>(factory.Create("SELECT CASE WHEN OBJECT_ID(N'dbo.PagoWhatsappLog', N'U') IS NULL THEN 0 ELSE 1 END", cancellationToken: cancellationToken));
        if (existe == 0) return (false, Array.Empty<CjERP.Application.DTOs.PagoWhatsappLogDto>());

        var filas = await cn.QueryAsync<CjERP.Application.DTOs.PagoWhatsappLogDto>(factory.Create($"""
            SELECT TOP ({top}) l.Id, l.Correlativo, l.IdSolicitante,
                   COALESCE(CASE WHEN ISNULL(a.IdWeb,0)=1 THEN sc.NombreEmpleado ELSE s.NombreEmpleado END, scOld.NombreEmpleado) AS Solicitante,
                   l.Telefono, l.Estado, l.Mensaje, l.Plantilla, l.FechaCreacion,
                   a.TotalPagar, mon.ValorIni AS Moneda
            FROM dbo.PagoWhatsappLog l
            LEFT JOIN Planilla a ON a.Correlativo = l.Correlativo
            LEFT JOIN Empleado s ON s.IdEmpleado=a.IdSolicitante AND ISNULL(a.IdWeb,0)<>1
            LEFT JOIN EmpleadoCj sc ON sc.IdEmpleado=a.IdSolicitante AND ISNULL(a.IdWeb,0)=1
            LEFT JOIN EmpleadoCj scOld ON scOld.IdEmpleado=s.IdEmpleadoCj AND ISNULL(a.IdWeb,0)<>1
            LEFT JOIN Constante mon ON mon.Sociedad='PE01' AND mon.Programa='PLANTILLA' AND mon.Campo='TIPO_MONEDA' AND mon.Correlativo=a.TipoMoneda
            WHERE l.FechaCreacion >= @Desde AND l.FechaCreacion < @Hasta
              AND (@Estado IS NULL OR l.Estado = @Estado)
            ORDER BY l.Id DESC
            """, new { Desde = desde.Date, Hasta = hasta.Date.AddDays(1), Estado = string.IsNullOrWhiteSpace(estado) ? null : estado.Trim().ToUpperInvariant() },
            cancellationToken: cancellationToken));
        return (true, filas.ToList());
    }

    /// <summary>
    /// Toma el derecho de enviar el aviso de un recibo insertando su fila ENVIADO (indice unico filtrado por Correlativo) ANTES de llamar a Meta.
    /// Devuelve el Id de la reserva, o null si otro proceso ya la tomo (cruce evitado) o si no se pudo escribir en el log: en ambos casos NO se envia.
    /// </summary>
    private async Task<long?> ReservarAsync(int correlativo, int? idSolicitante, string telefono, string plantilla, CancellationToken ct)
    {
        try
        {
            await using var cn = factory.CreateConnection();
            return await cn.ExecuteScalarAsync<long>(factory.Create("""
                INSERT dbo.PagoWhatsappLog (Correlativo, IdSolicitante, Telefono, Estado, Mensaje, Plantilla)
                OUTPUT INSERTED.Id
                VALUES (@Correlativo, @IdSolicitante, @Telefono, 'ENVIADO', 'RESERVADO', @Plantilla)
                """, new { Correlativo = correlativo, IdSolicitante = idSolicitante, Telefono = Recortar(telefono, 30), Plantilla = plantilla }, cancellationToken: ct));
        }
        catch (SqlException ex) when (ex.Number is 2601 or 2627)
        {
            logger.LogWarning("[PagoWhatsapp] Cruce evitado: el recibo {Correlativo} ya fue tomado por otro envio; no se vuelve a enviar.", correlativo);
            return null;
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            logger.LogError(ex, "[PagoWhatsapp] No se pudo reservar el aviso del recibo {Correlativo}; no se envia. Revise dbo.PagoWhatsappLog.", correlativo);
            return null;
        }
    }

    /// <summary>Cierra las reservas: con exito deja la respuesta de Meta en ENVIADO; con fallo las pasa a ERROR (liberan el indice y permiten reintentar).</summary>
    private async Task ResolverReservaAsync(IReadOnlyCollection<long> ids, bool exito, string? detalle, CancellationToken ct)
    {
        try
        {
            await using var cn = factory.CreateConnection();
            await cn.ExecuteAsync(factory.Create(
                "UPDATE dbo.PagoWhatsappLog SET Estado = @Estado, Mensaje = @Mensaje WHERE Id IN @ids",
                new { Estado = exito ? "ENVIADO" : "ERROR", Mensaje = Recortar(detalle, 1000), ids }, cancellationToken: ct));
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            logger.LogError(ex, "[PagoWhatsapp] No se pudo cerrar la reserva del log (ids {Ids}, exito {Exito}).", string.Join(",", ids), exito);
        }
    }

    /// <summary>Envia la plantilla sin lanzar: cualquier excepcion se convierte en un fallo para que la reserva pase a ERROR.</summary>
    private async Task<(bool Exito, string? Detalle)> EnviarPlantillaAsync(string telefono, string plantilla, string idioma, IReadOnlyList<string> parametros, CancellationToken ct)
    {
        try
        {
            var respuesta = await meta.SendTemplateAsync(new MetaWhatsAppSendTemplateRequestDto
            {
                To = telefono,
                TemplateName = plantilla,
                LanguageCode = idioma,
                BodyParameters = parametros
            }, ct);
            return respuesta.Success ? (true, respuesta.ResponseBody) : (false, respuesta.ErrorMessage);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            logger.LogError(ex, "[PagoWhatsapp] Excepcion al enviar la plantilla {Plantilla}.", plantilla);
            return (false, ex.Message);
        }
    }

    private async Task RegistrarAsync(ReciboAviso r, string? telefono, string estado, string? mensaje, string plantilla, CancellationToken ct)
    {
        try
        {
            await using var cn = factory.CreateConnection();
            await cn.ExecuteAsync(factory.Create("""
                INSERT dbo.PagoWhatsappLog (Correlativo, IdSolicitante, Telefono, Estado, Mensaje, Plantilla)
                VALUES (@Correlativo, @IdSolicitante, @Telefono, @Estado, @Mensaje, @Plantilla)
                """, new { r.Correlativo, r.IdSolicitante, Telefono = Recortar(telefono, 30), Estado = estado, Mensaje = mensaje, Plantilla = plantilla }, cancellationToken: ct));
        }
        catch (SqlException ex) when (ex.Number is 2601 or 2627)
        {
            // Otro proceso ya registro el ENVIADO de este recibo: no es un error.
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            logger.LogError(ex, "[PagoWhatsapp] No se pudo registrar el log del recibo {Correlativo} (estado {Estado}). Revise que exista dbo.PagoWhatsappLog (script Finanzas/24).", r.Correlativo, estado);
        }
    }

    /// <summary>Meta no admite saltos de linea, tabulaciones ni mas de 4 espacios seguidos en una variable, ni variables vacias.</summary>
    private static string Texto(string? valor, int maximo)
    {
        var limpio = Regex.Replace(valor ?? string.Empty, @"\s+", " ").Trim();
        if (limpio.Length == 0) return "-";
        return limpio.Length > maximo ? limpio[..maximo].TrimEnd() : limpio;
    }

    private static string? Recortar(string? valor, int maximo) =>
        valor is null ? null : valor.Length > maximo ? valor[..maximo] : valor;

    private static string? NormalizarTelefono(string? valor)
    {
        if (string.IsNullOrWhiteSpace(valor)) return null;
        var digitos = new string(valor.Where(char.IsDigit).ToArray());
        if (digitos.Length == 9 && digitos.StartsWith('9')) return "51" + digitos;
        if (digitos.Length == 11 && digitos.StartsWith("51") && digitos[2] == '9') return digitos;
        return null;
    }
}
