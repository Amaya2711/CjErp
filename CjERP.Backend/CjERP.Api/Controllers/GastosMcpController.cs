using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using CjERP.Application.DTOs;
using CjERP.Application.Interfaces.Repositories;
using Microsoft.AspNetCore.Authorization;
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

    private readonly IGastosExcelSharePointRepository _repository;
    private readonly IConfiguration _configuration;
    private readonly ILogger<GastosMcpController> _logger;

    public GastosMcpController(
        IGastosExcelSharePointRepository repository,
        IConfiguration configuration,
        ILogger<GastosMcpController> logger)
    {
        _repository = repository;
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
                        ["instructions"] = "Gastos pagados de CJ Telecom agregados por site, año, proyecto, cliente, trabajo, tarea y moneda. "
                            + "Los montos van en la moneda real del recibo (nunca convertidos): no sumes monedas distintas."
                    });
                case "ping":
                    return Resultado(id, new JsonObject());
                case "tools/list":
                    return Resultado(id, new JsonObject { ["tools"] = new JsonArray(DefinicionHerramienta()) });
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
        if (nombre != "consultar_gastos") return TextoError($"Herramienta desconocida: {nombre}");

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
