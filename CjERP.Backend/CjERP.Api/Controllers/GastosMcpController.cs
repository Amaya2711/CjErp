using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using CjERP.Application.DTOs;
using CjERP.Application.Interfaces.Repositories;
using CjERP.Application.Interfaces.Services;
using Microsoft.AspNetCore.Authorization;
using System.Globalization;
using Microsoft.AspNetCore.Mvc;

namespace CjERP.Api.Controllers;

/// <summary>
/// Servidor MCP remoto (Streamable HTTP, JSON-RPC 2.0) de SOLO LECTURA con los mismos datos que el job
/// "Gastos Excel SharePoint" (<see cref="IGastosExcelSharePointRepository.ObtenerGastosAsync"/>).
/// Se conecta desde Claude como conector personalizado con la URL <c>/api/mcp/gastos?key=LLAVE</c>
/// (o con el header <c>Authorization: Bearer LLAVE</c> / <c>X-Api-Key</c>, p. ej. Claude Code).
/// La llave vive en la variable <c>GastosMcp__Key</c> (Railway) o user-secrets <c>GastosMcp:Key</c>;
/// si no está configurada el endpoint responde 404 (desactivado). Nunca va en appsettings.
/// </summary>
[ApiController]
[Route("api/mcp/gastos")]
[AllowAnonymous]
public sealed class GastosMcpController : ControllerBase
{
    private const string ProtocoloPorDefecto = "2025-03-26";
    private const int LimiteMaximo = 2000;
    private const int LimitePorDefecto = 500;
    private const int EstadoPagado = 4;

    private static readonly JsonSerializerOptions JsonOpts = new(JsonSerializerDefaults.Web)
    {
        Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping
    };

    private const string HerramientaResumen = "consultar_gastos";
    private const string HerramientaDetalle = "consultar_gastos_detalle";

    private readonly IGastosExcelSharePointRepository _repository;
    private readonly IPlanillaConsultaService _planillaConsulta;
    private readonly IConfiguration _configuration;
    private readonly ILogger<GastosMcpController> _logger;

    public GastosMcpController(
        IGastosExcelSharePointRepository repository,
        IPlanillaConsultaService planillaConsulta,
        IConfiguration configuration,
        ILogger<GastosMcpController> logger)
    {
        _repository = repository;
        _planillaConsulta = planillaConsulta;
        _configuration = configuration;
        _logger = logger;
    }

    // Algunos clientes MCP abren un stream SSE con GET: no se ofrece (la respuesta va en el POST).
    [HttpGet]
    public IActionResult Get() => LlaveValida() ? StatusCode(StatusCodes.Status405MethodNotAllowed) : NotFound();

    [HttpPost]
    public async Task<IActionResult> Post(CancellationToken ct)
    {
        if (!LlaveValida()) return NotFound();

        JsonNode? raiz;
        try
        {
            raiz = await JsonNode.ParseAsync(Request.Body, cancellationToken: ct);
        }
        catch (JsonException)
        {
            return Json(Error(null, -32700, "JSON inválido."));
        }

        if (raiz is JsonArray lote)
        {
            var respuestas = new JsonArray();
            foreach (var item in lote)
            {
                var r = await ProcesarAsync(item as JsonObject, ct);
                if (r is not null) respuestas.Add(r);
            }
            return respuestas.Count == 0 ? Accepted() : Json(respuestas);
        }

        var respuesta = await ProcesarAsync(raiz as JsonObject, ct);
        return respuesta is null ? Accepted() : Json(respuesta);
    }

    private async Task<JsonNode?> ProcesarAsync(JsonObject? msg, CancellationToken ct)
    {
        if (msg is null) return Error(null, -32600, "Solicitud inválida.");

        var id = msg["id"]?.DeepClone();
        var metodo = msg["method"]?.GetValue<string>();
        if (metodo is null) return null; // respuesta de cliente: se ignora

        // Notificaciones (sin id): no llevan respuesta.
        if (id is null) return null;

        try
        {
            switch (metodo)
            {
                case "initialize":
                    var pedido = msg["params"]?["protocolVersion"]?.GetValue<string>();
                    return Resultado(id, new JsonObject
                    {
                        ["protocolVersion"] = string.IsNullOrWhiteSpace(pedido) ? ProtocoloPorDefecto : pedido,
                        ["capabilities"] = new JsonObject { ["tools"] = new JsonObject() },
                        ["serverInfo"] = new JsonObject { ["name"] = "cj-erp-gastos", ["version"] = "1.0.0" },
                        ["instructions"] = "consultar_gastos: gastos pagados de CJ Telecom agregados por site, año, proyecto, cliente, trabajo, tarea y moneda. "
                            + "consultar_gastos_detalle: recibos uno por fila (mismas columnas del Exportar de la pantalla Gastos), por estado y fechas. "
                            + "Los montos van en la moneda real del recibo (nunca convertidos): no sumes monedas distintas."
                    });
                case "ping":
                    return Resultado(id, new JsonObject());
                case "tools/list":
                    return Resultado(id, new JsonObject { ["tools"] = new JsonArray(DefinicionHerramienta(), DefinicionHerramientaDetalle()) });
                case "tools/call":
                    return Resultado(id, await LlamarHerramientaAsync(msg["params"] as JsonObject, ct));
                default:
                    return Error(id, -32601, $"Método no soportado: {metodo}");
            }
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error en MCP de gastos (método {Metodo}).", metodo);
            return Error(id, -32603, "Error interno al procesar la solicitud.");
        }
    }

    private static JsonObject DefinicionHerramienta() => new()
    {
        ["name"] = "consultar_gastos",
        ["description"] = "Consulta los gastos (Planilla) agregados por site, año, proyecto, cliente, trabajo, tarea y moneda. "
            + "Incluye todos los clientes y solo recibos PAGADOS (estado 4); no se puede cambiar. "
            + "Devuelve filas, totales por moneda y cuántas filas coincidieron. Solo lectura.",
        ["inputSchema"] = new JsonObject
        {
            ["type"] = "object",
            ["properties"] = new JsonObject
            {
                ["anio"] = new JsonObject { ["type"] = "integer", ["description"] = "Año del depósito (ej. 2026)." },
                ["site"] = new JsonObject { ["type"] = "string", ["description"] = "Texto contenido en el id o nombre del site." },
                ["proyecto"] = new JsonObject { ["type"] = "string", ["description"] = "Texto contenido en el nombre del proyecto." },
                ["trabajo"] = new JsonObject { ["type"] = "string", ["description"] = "Texto contenido en el tipo de trabajo." },
                ["tarea"] = new JsonObject { ["type"] = "string", ["description"] = "Texto contenido en la tarea." },
                ["moneda"] = new JsonObject { ["type"] = "string", ["description"] = "Moneda (ej. SOLES, DOLARES)." },
                ["limite"] = new JsonObject { ["type"] = "integer", ["description"] = $"Máximo de filas a devolver (por defecto {LimitePorDefecto}, tope {LimiteMaximo}). Los totales siempre cubren todas las filas que coinciden." }
            }
        }
    };

    private async Task<JsonObject> LlamarHerramientaAsync(JsonObject? p, CancellationToken ct)
    {
        var nombre = p?["name"]?.GetValue<string>();
        if (nombre == HerramientaDetalle) return await ConsultarDetalleAsync(p?["arguments"] as JsonObject ?? new JsonObject(), ct);
        if (nombre != HerramientaResumen) return TextoError($"Herramienta desconocida: {nombre}");

        var a = p?["arguments"] as JsonObject ?? new JsonObject();

        // No se lee la configuración del job: ObtenerConfiguracionAsync crea tablas/filas si faltan (escritura).
        // Esta API es solo de consulta: sin filtro de cliente y SIEMPRE estado 4 (pagado), no configurable.
        const int estado = EstadoPagado;
        var limite = Math.Clamp(Entero(a, "limite") ?? LimitePorDefecto, 1, LimiteMaximo);

        var anio = Entero(a, "anio");
        var site = Texto(a, "site");
        var proyecto = Texto(a, "proyecto");
        var trabajo = Texto(a, "trabajo");
        var tarea = Texto(a, "tarea");
        var moneda = Texto(a, "moneda");

        IEnumerable<GastoExcelSharePointDto> filas = await _repository.ObtenerGastosConsultaAsync(estado, ct);
        if (anio is not null) filas = filas.Where(f => f.Anio == anio);
        if (site is not null) filas = filas.Where(f => Contiene(f.IdSite, site) || Contiene(f.NombreSite, site));
        if (proyecto is not null) filas = filas.Where(f => Contiene(f.Proyecto, proyecto));
        if (trabajo is not null) filas = filas.Where(f => Contiene(f.Trabajo, trabajo));
        if (tarea is not null) filas = filas.Where(f => Contiene(f.Tarea, tarea));
        if (moneda is not null) filas = filas.Where(f => Contiene(f.Moneda, moneda));

        var coincidentes = filas.ToList();
        var totales = coincidentes
            .GroupBy(f => f.Moneda ?? "SIN MONEDA")
            .Select(g => new { moneda = g.Key, total = g.Sum(f => f.TotalGastos ?? 0m), filas = g.Count() })
            .OrderBy(t => t.moneda)
            .ToList();

        var totalesPorCliente = coincidentes
            .GroupBy(f => new { cliente = f.Cliente ?? "SIN CLIENTE", moneda = f.Moneda ?? "SIN MONEDA" })
            .Select(g => new { g.Key.cliente, g.Key.moneda, total = g.Sum(f => f.TotalGastos ?? 0m), filas = g.Count() })
            .OrderBy(t => t.cliente).ThenBy(t => t.moneda)
            .ToList();

        var salida = new
        {
            estado,
            filasCoincidentes = coincidentes.Count,
            filasDevueltas = Math.Min(limite, coincidentes.Count),
            truncado = coincidentes.Count > limite,
            totalesPorMoneda = totales,
            totalesPorClienteYMoneda = totalesPorCliente,
            filas = coincidentes.Take(limite)
        };

        return new JsonObject
        {
            ["content"] = new JsonArray(new JsonObject
            {
                ["type"] = "text",
                ["text"] = JsonSerializer.Serialize(salida, JsonOpts)
            }),
            ["isError"] = false
        };
    }


    // ---------------------------------------------------------------------------------------------------------
    // consultar_gastos_detalle: MISMO listado que el botón Exportar de /finanzas/tesoreria/gastos (pestaña
    // Consulta): sp_Planilla_Consulta_Estados con consulta "gastos-consulta" (sin alcance por usuario), una fila por
    // recibo y las mismas 27 columnas/rótulos de gastos.tsx. Montos en la moneda real del recibo (sin convertir).
    // ---------------------------------------------------------------------------------------------------------
    private static JsonObject DefinicionHerramientaDetalle() => new()
    {
        ["name"] = HerramientaDetalle,
        ["description"] = "Lista los recibos/gastos (Planilla) uno por fila con las mismas columnas del Exportar de la pantalla Gastos: "
            + "Id, Cliente, Proyecto, Site, Tipo Trabajo, Tarea, Estado, Bien, Comprobante, Monto, IGV, Total, Monto Retención, Total Pagar, "
            + "Moneda, Banco, NroOperacion, FechaDeposito, FecIngreso, OT, IdOc, Solicitante, Responsable, Cuenta, Cuenta Inter, Validador, Detalle. "
            + "Obligatorio 'estados' y al menos un acotador: fechas, correlativo, idOc o idSite. Montos en la moneda real del recibo. Solo lectura.",
        ["inputSchema"] = new JsonObject
        {
            ["type"] = "object",
            ["properties"] = new JsonObject
            {
                ["estados"] = new JsonObject { ["type"] = "string", ["description"] = "Códigos de estado separados por coma (ej. \"0\" falta aprobar, \"4\" pagado). Obligatorio." },
                ["fechaInicio"] = new JsonObject { ["type"] = "string", ["description"] = "yyyy-MM-dd. Fecha de ingreso (de depósito si el estado es 4)." },
                ["fechaFin"] = new JsonObject { ["type"] = "string", ["description"] = "yyyy-MM-dd." },
                ["correlativo"] = new JsonObject { ["type"] = "integer", ["description"] = "Id del recibo (no se acota por fechas)." },
                ["idOc"] = new JsonObject { ["type"] = "string", ["description"] = "Id de orden de compra." },
                ["idCliente"] = new JsonObject { ["type"] = "integer" },
                ["idProyecto"] = new JsonObject { ["type"] = "integer" },
                ["idSite"] = new JsonObject { ["type"] = "string" },
                ["tipoTrabajo"] = new JsonObject { ["type"] = "string" },
                ["idTarea"] = new JsonObject { ["type"] = "integer" },
                ["idResponsable"] = new JsonObject { ["type"] = "string", ["description"] = "IdEmpleado del responsable (varios separados por coma)." },
                ["limite"] = new JsonObject { ["type"] = "integer", ["description"] = $"Máximo de filas a devolver (por defecto {LimitePorDefecto}, tope {LimiteMaximo}). Los totales cubren todas las filas." }
            },
            ["required"] = new JsonArray("estados")
        }
    };

    private async Task<JsonObject> ConsultarDetalleAsync(JsonObject a, CancellationToken ct)
    {
        var estadosTxt = Texto(a, "estados");
        var estados = (estadosTxt ?? "").Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .Where(e => int.TryParse(e, out _)).Distinct().ToList();
        if (estados.Count == 0) return TextoError("Indique 'estados' (códigos numéricos separados por coma).");

        var correlativo = Entero(a, "correlativo");
        var idOc = Texto(a, "idOc");
        var idSite = Texto(a, "idSite");
        var fechaInicio = FechaParametro(Texto(a, "fechaInicio"));
        var fechaFin = FechaParametro(Texto(a, "fechaFin"));
        if (Texto(a, "fechaInicio") is not null && fechaInicio is null) return TextoError("fechaInicio debe ser yyyy-MM-dd.");
        if (Texto(a, "fechaFin") is not null && fechaFin is null) return TextoError("fechaFin debe ser yyyy-MM-dd.");

        // Igual que la pantalla: con correlativo, OC o site no se acota por fechas; si no, las fechas son obligatorias.
        var sinFechas = correlativo is not null || idOc is not null || idSite is not null;
        if (!sinFechas && (fechaInicio is null || fechaFin is null))
            return TextoError("Indique fechaInicio y fechaFin, o bien correlativo, idOc o idSite.");

        var limite = Math.Clamp(Entero(a, "limite") ?? LimitePorDefecto, 1, LimiteMaximo);

        // El SP filtra por fecha de depósito TODAS las filas si entre los estados viene el 4: se separa (igual que la pantalla).
        var grupos = estados.Contains("4") && estados.Count > 1
            ? new List<string> { string.Join(",", estados.Where(e => e != "4")), "4" }
            : new List<string> { string.Join(",", estados) };

        var vistos = new Dictionary<long, Dictionary<string, object?>>();
        foreach (var grupo in grupos)
        {
            var prm = new List<PlanillaConsultaParametroDto> { new() { Nombre = "Estados", Valor = grupo, Tipo = "string" } };
            if (correlativo is not null) prm.Add(new() { Nombre = "Correlativo", Valor = correlativo.ToString(), Tipo = "int" });
            else if (!sinFechas || fechaInicio is not null || fechaFin is not null)
            {
                if (fechaInicio is not null) prm.Add(new() { Nombre = "FechaInicio", Valor = fechaInicio, Tipo = "date" });
                if (fechaFin is not null) prm.Add(new() { Nombre = "FechaFin", Valor = fechaFin, Tipo = "date" });
            }
            if (idOc is not null) prm.Add(new() { Nombre = "IdOc", Valor = idOc, Tipo = "string" });
            if (idSite is not null) prm.Add(new() { Nombre = "IdSite", Valor = idSite, Tipo = "string" });
            if (Entero(a, "idCliente") is { } cli) prm.Add(new() { Nombre = "IdCliente", Valor = cli.ToString(), Tipo = "int" });
            if (Entero(a, "idProyecto") is { } pro) prm.Add(new() { Nombre = "IdProyecto", Valor = pro.ToString(), Tipo = "int" });
            if (Entero(a, "idTarea") is { } tar) prm.Add(new() { Nombre = "IdTarea", Valor = tar.ToString(), Tipo = "int" });
            if (Texto(a, "tipoTrabajo") is { } tt) prm.Add(new() { Nombre = "TipoTrabajo", Valor = tt, Tipo = "string" });
            if (Texto(a, "idResponsable") is { } resp) prm.Add(new() { Nombre = "IdResponsable", Valor = resp, Tipo = "string" });

            var respuesta = await _planillaConsulta.ConsultarEstadosAsync(prm, "gastos-consulta", cancellationToken: ct);
            foreach (var fila in respuesta.Rows)
            {
                var id = Numero(fila, "Corre", "CorrelativoPlanilla", "Id", "IdPlanilla");
                if (id is null) continue;
                vistos[(long)id.Value] = fila;
            }
        }

        // Mismo orden del SP (correlativo descendente).
        var filas = vistos.OrderByDescending(k => k.Key).Select(k => FilaExportacion(k.Value)).ToList();

        var totales = filas
            .GroupBy(f => (string?)f["Moneda"] is { Length: > 0 } m ? m : "SIN MONEDA")
            .Select(g => new { moneda = g.Key, totalPagar = g.Sum(f => f["Total Pagar"] as decimal? ?? 0m), filas = g.Count() })
            .OrderBy(t => t.moneda).ToList();

        var salida = new
        {
            estados,
            filasCoincidentes = filas.Count,
            filasDevueltas = Math.Min(limite, filas.Count),
            truncado = filas.Count > limite,
            totalPagarPorMoneda = totales,
            filas = filas.Take(limite)
        };

        return new JsonObject
        {
            ["content"] = new JsonArray(new JsonObject { ["type"] = "text", ["text"] = JsonSerializer.Serialize(salida, JsonOpts) }),
            ["isError"] = false
        };
    }

    // Réplica del mapeo de gastos.tsx (mapPlanillaConsultaRowToGastoDto + mapGastoDtoToView + Exportar).
    private static Dictionary<string, object?> FilaExportacion(Dictionary<string, object?> r)
    {
        var total = Numero(r, "Total", "Totalb", "TotalPagar");
        var igv = Numero(r, "IGV", "Igv", "Igvb");
        var subtotal = Numero(r, "Subtotal", "Subtotalb") ?? (total is not null && igv is not null ? Math.Round(total.Value - igv.Value, 2) : total);

        return new Dictionary<string, object?>
        {
            ["Id"] = Numero(r, "Corre", "CorrelativoPlanilla", "Id", "IdPlanilla"),
            ["Cliente"] = Cadena(r, "Cliente", "NombreCliente"),
            ["Proyecto"] = Cadena(r, "NombreProyecto"),
            ["Site"] = Cadena(r, "Site", "SiteNombre", "NombreSite"),
            ["Tipo Trabajo"] = Cadena(r, "Tipo_Trabajo", "TipoTrabajo"),
            ["Tarea"] = Cadena(r, "Tarea", "NomTarea", "DescTarea"),
            ["Estado"] = Cadena(r, "EstadoNombre", "NombreEstado", "DescEstado", "DescripcionEstado"),
            ["Bien"] = Cadena(r, "Bien"),
            ["Comprobante"] = Cadena(r, "Comprobante"),
            ["Monto"] = subtotal,
            ["IGV"] = igv,
            ["Total"] = total,
            ["Monto Retención"] = Numero(r, "MontoRetencion"),
            ["Total Pagar"] = TotalPagar(r, subtotal, total, igv),
            ["Moneda"] = Cadena(r, "Moneda"),
            ["Banco"] = Cadena(r, "Banco"),
            ["NroOperacion"] = Cadena(r, "NroOperacion"),
            ["FechaDeposito"] = FechaVista(Cadena(r, "FechaDeposito")),
            ["FecIngreso"] = FechaVista(FechaIso(Cadena(r, "FecIngreso", "FechaIngreso", "Fecha", "FechaCreacion"))),
            ["OT"] = Cadena(r, "Ot", "OT"),
            ["IdOc"] = Cadena(r, "IdOc", "IdOC"),
            ["Solicitante"] = Cadena(r, "Solicitante", "SolicitanteLabel"),
            ["Responsable"] = Cadena(r, "Responsable", "NomResponsable"),
            ["Cuenta"] = Cadena(r, "CuentaNumero", "Cuenta"),
            ["Cuenta Inter"] = Cadena(r, "CuentaInter"),
            ["Validador"] = Cadena(r, "Validador", "ValidadorLabel"),
            ["Detalle"] = System.Text.RegularExpressions.Regex.Replace(Cadena(r, "Detalle"), @"\s+", " ").Trim()
        };
    }

    // normalizarTotalPagarConsulta: TotalPagarOriginal manda (moneda real); sin IGV no excede el total del comprobante.
    private static decimal? TotalPagar(Dictionary<string, object?> r, decimal? subtotal, decimal? total, decimal? igv)
    {
        var original = Numero(r, "TotalPagarOriginal");
        if (original is not null) return original;
        var totalPagar = Numero(r, "TotalPagar");
        var idComprobante = Numero(r, "IdComprobante");
        if (totalPagar is not null && (idComprobante == 5) && (igv ?? 0m) == 0m)
        {
            var sinIgv = total ?? subtotal;
            if (sinIgv is not null && totalPagar > sinIgv) return sinIgv;
        }
        return totalPagar ?? total ?? subtotal;
    }

    private static object? Valor(Dictionary<string, object?> r, string[] claves)
    {
        foreach (var c in claves)
        {
            var par = r.FirstOrDefault(k => string.Equals(k.Key, c, StringComparison.OrdinalIgnoreCase));
            if (par.Key is not null && par.Value is not null && par.Value is not DBNull) return par.Value;
        }
        return null;
    }

    private static string Cadena(Dictionary<string, object?> r, params string[] claves)
    {
        var v = Valor(r, claves);
        return v switch
        {
            null => "",
            DateTime d => d.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
            _ => Convert.ToString(v, CultureInfo.InvariantCulture)?.Trim() ?? ""
        };
    }

    private static decimal? Numero(Dictionary<string, object?> r, params string[] claves)
    {
        var v = Valor(r, claves);
        if (v is null) return null;
        if (v is IConvertible c && v is not string) return Convert.ToDecimal(c, CultureInfo.InvariantCulture);
        var t = v.ToString()!.Trim();
        if (t.Length == 0) return null;
        if (decimal.TryParse(t, NumberStyles.Any, CultureInfo.InvariantCulture, out var d)) return d;
        t = t.Contains(',') && !t.Contains('.') ? t.Replace(',', '.') : t.Replace(",", "");
        return decimal.TryParse(t, NumberStyles.Any, CultureInfo.InvariantCulture, out d) ? d : null;
    }

    // normalizeFecIngresoFromStore: a ISO yyyy-MM-dd (d/M/yyyy ambiguo: si el 1.º > 12 es día, si no mes).
    private static string FechaIso(string v)
    {
        if (v.Length == 0 || System.Text.RegularExpressions.Regex.IsMatch(v, @"^\d{4}-\d{2}-\d{2}$")) return v;
        var m = System.Text.RegularExpressions.Regex.Match(v, @"^(\d{1,2})/(\d{1,2})/(\d{4})");
        if (m.Success)
        {
            var p = int.Parse(m.Groups[1].Value); var s = int.Parse(m.Groups[2].Value);
            var mes = p > 12 ? s : p; var dia = p > 12 ? p : s;
            return $"{m.Groups[3].Value}-{mes:00}-{dia:00}";
        }
        return DateTime.TryParse(v, CultureInfo.InvariantCulture, DateTimeStyles.None, out var d) ? d.ToString("yyyy-MM-dd") : v;
    }

    // formatInputDateForDisplay: dd/MM/yyyy.
    private static string FechaVista(string v)
    {
        var iso = System.Text.RegularExpressions.Regex.Match(v, @"^(\d{4})-(\d{2})-(\d{2})");
        if (iso.Success) return $"{iso.Groups[3].Value}/{iso.Groups[2].Value}/{iso.Groups[1].Value}";
        var sl = System.Text.RegularExpressions.Regex.Match(v, @"^(\d{1,2})/(\d{1,2})/(\d{4})");
        return sl.Success ? $"{sl.Groups[1].Value.PadLeft(2, '0')}/{sl.Groups[2].Value.PadLeft(2, '0')}/{sl.Groups[3].Value}" : v;
    }

    // El SP recibe fechas como MM/dd/yyyy (formatInputDateForPlanillaParametro).
    private static string? FechaParametro(string? iso)
    {
        if (iso is null) return null;
        return DateTime.TryParseExact(iso, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var d)
            ? d.ToString("MM/dd/yyyy", CultureInfo.InvariantCulture) : null;
    }

    private bool LlaveValida()
    {
        var esperada = _configuration["GastosMcp:Key"];
        if (string.IsNullOrWhiteSpace(esperada)) return false;

        string? recibida = null;
        var auth = Request.Headers.Authorization.ToString();
        if (auth.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase)) recibida = auth[7..].Trim();
        recibida ??= Request.Headers["X-Api-Key"].FirstOrDefault();
        recibida ??= Request.Query["key"].FirstOrDefault();
        if (string.IsNullOrEmpty(recibida)) return false;

        var a = SHA256.HashData(Encoding.UTF8.GetBytes(recibida));
        var b = SHA256.HashData(Encoding.UTF8.GetBytes(esperada));
        return CryptographicOperations.FixedTimeEquals(a, b);
    }

    private static bool Contiene(string? valor, string buscado) =>
        valor?.Contains(buscado, StringComparison.OrdinalIgnoreCase) == true;

    private static string? Texto(JsonObject a, string clave)
    {
        var v = a[clave]?.ToString();
        return string.IsNullOrWhiteSpace(v) ? null : v.Trim();
    }

    private static int? Entero(JsonObject a, string clave)
    {
        var n = a[clave];
        if (n is null) return null;
        return int.TryParse(n.ToString(), out var v) ? v : null;
    }

    private static JsonObject TextoError(string mensaje) => new()
    {
        ["content"] = new JsonArray(new JsonObject { ["type"] = "text", ["text"] = mensaje }),
        ["isError"] = true
    };

    private static JsonObject Resultado(JsonNode id, JsonNode resultado) => new()
    {
        ["jsonrpc"] = "2.0",
        ["id"] = id,
        ["result"] = resultado
    };

    private static JsonObject Error(JsonNode? id, int codigo, string mensaje) => new()
    {
        ["jsonrpc"] = "2.0",
        ["id"] = id,
        ["error"] = new JsonObject { ["code"] = codigo, ["message"] = mensaje }
    };

    private ContentResult Json(JsonNode nodo) => new()
    {
        Content = nodo.ToJsonString(),
        ContentType = "application/json; charset=utf-8",
        StatusCode = StatusCodes.Status200OK
    };
}
