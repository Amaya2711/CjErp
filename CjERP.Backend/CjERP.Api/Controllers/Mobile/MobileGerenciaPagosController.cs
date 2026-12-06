using System.Globalization;
using System.Security.Claims;
using CjERP.Api.Authorization;
using CjERP.Application.DTOs;
using CjERP.Application.Interfaces.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Caching.Memory;

namespace CjERP.Api.Controllers.Mobile;

/// <summary>
/// App móvil Gerencia: bandejas APROBAR (Planilla.Estado 0) y RE-APROBAR (estado 6) de pagos_v2. Capa delgada: la consulta y la aprobación
/// las hacen los mismos servicios de la web (<see cref="IPlanillaConsultaService"/> con sp_Planilla_Consulta_Estados y
/// <see cref="IPlanillaService.ProcesarAprobacionMasivaAsync"/>); aquí solo se arma el mismo juego de parámetros que arma pagos_v2.
/// Permisos (app MOB_GERENCIA): menú MOB_GER_APROBAR / MOB_GER_REAPROBAR por permiso INDIVIDUAL por empleado
/// (Seguridad / Permisos de acciones). Ver = consultar; Aprobar (= PuedeEjecutar) = aprobar, rechazar y observar.
/// Montos siempre en la moneda real del recibo (nunca convertidos a soles).
/// </summary>
[ApiController, Authorize, Route("api/mobile/gerencia/pagos")]
public sealed class MobileGerenciaPagosController : ControllerBase
{
    private const string App = "MOB_GERENCIA";
    private const string MenuAprobar = "MOB_GER_APROBAR";
    private const string MenuReaprobar = "MOB_GER_REAPROBAR";
    private const string MenuHormiga = "MOB_GER_HORMIGA";
    private const string MenuFicticio = "MOB_GER_FICTICIO";

    /// <summary>Planilla.Estado de cada bandeja (igual que pagos_v2).</summary>
    private const string EstadoAprobar = "0";
    private const string EstadoReaprobar = "6";
    private const string EstadoHormiga = "10";
    /// <summary>La bandeja «% Ficticio &gt; 70» reúne Re-aprobar (6) y Hormiga (10), igual que la web.</summary>
    private const string EstadosFicticio = "6,10";

    /// <summary>Re-aprobar solo muestra recibos con % Ficticio &lt;= este valor (los demás van a la pestaña «% Ficticio &gt; 70» de la web).</summary>
    private const decimal UmbralFicticioAlto = 70m;

    /// <summary>Mismo tamaño de bloque que la web: cada bloque es una transacción corta en el SP.</summary>
    private const int BloqueAprobacion = 40;

    /// <summary>
    /// Tipos de cambio que la web envía al SP (valores por defecto de la pantalla de pagos_v2). Solo sirven para las columnas en soles de
    /// OT con monedas mezcladas (% Ficticio); no cambian los montos del recibo. TODO(backend): tomarlos de una constante del sistema.
    /// </summary>
    private static readonly (string Nombre, string Valor)[] TiposCambio =
    [
        ("TipoCambioUSD", "3.50"),
        ("TipoCambioEUR", "3.80"),
        ("TipoCambioDOP", "0.057"),
        ("TipoCambioCOP", "0.0010"),
    ];

    private static readonly Dictionary<int, string> SimboloMoneda = new() { [1] = "S/", [2] = "US$", [3] = "€", [4] = "RD$", [5] = "COL$" };

    private readonly IPlanillaConsultaService _consulta;
    private readonly IPlanillaService _planilla;
    private readonly ISegRolMenuPermisoService _permisos;
    private readonly IMemoryCache _cache;
    private readonly ILogger<MobileGerenciaPagosController> _logger;

    public MobileGerenciaPagosController(
        IPlanillaConsultaService consulta,
        IPlanillaService planilla,
        ISegRolMenuPermisoService permisos,
        IMemoryCache cache,
        ILogger<MobileGerenciaPagosController> logger)
    {
        _consulta = consulta;
        _planilla = planilla;
        _permisos = permisos;
        _cache = cache;
        _logger = logger;
    }

    public class AccionRequest
    {
        public List<AccionRegistro> Registros { get; set; } = [];
        public string? Observacion { get; set; }
    }

    public class AccionRegistro
    {
        public int Correlativo { get; set; }
        public string IdSite { get; set; } = string.Empty;
        public int TipoMoneda { get; set; }
        /// <summary>Planilla.Estado del recibo en la lista (solo se usa en «% Ficticio &gt; 70», donde conviven 6 y 10; el SP revalida la transición).</summary>
        public int Estado { get; set; }
    }

    // ───────────────────────── Bandejas ─────────────────────────

    /// <summary>Cantidad de pendientes en APROBAR (solo conteo, ModoLiviano) para el contador del menú principal.</summary>
    [HttpGet("aprobar/contador")]
    [RequiereMenu(App, MenuAprobar, MenuAccion.Ver)]
    public Task<IActionResult> ContadorAprobar([FromQuery] DateOnly? fechaInicio, [FromQuery] DateOnly? fechaFin, CancellationToken ct)
        => Ejecutar(async () =>
        {
            var parametros = ParametrosBandeja(EstadoAprobar, fechaInicio, fechaFin, soloConteo: true);
            var r = await _consulta.ConsultarEstadosAsync(parametros, "pagos-v1", 1, null, null, ct);
            return new { total = r.TotalRows };
        }, "contar los pagos por aprobar");

    [HttpGet("aprobar")]
    [RequiereMenu(App, MenuAprobar, MenuAccion.Ver)]
    public Task<IActionResult> ListarAprobar([FromQuery] DateOnly? fechaInicio, [FromQuery] DateOnly? fechaFin, CancellationToken ct)
        => Ejecutar(() => ListarAsync(EstadoAprobar, fechaInicio, fechaFin, Corte.Ninguno, ct), "consultar los pagos por aprobar");

    [HttpGet("reaprobar")]
    [RequiereMenu(App, MenuReaprobar, MenuAccion.Ver)]
    public Task<IActionResult> ListarReaprobar(CancellationToken ct)
        // Re-aprobar no se acota por fechas (igual que la web): solo por su estado.
        => Ejecutar(() => ListarAsync(EstadoReaprobar, null, null, Corte.HastaUmbral, ct), "consultar los pagos por re-aprobar");

    /// <summary>HORMIGA (Planilla.Estado 10): sin fechas y, como Re-aprobar, solo con % Ficticio &lt;= 70.</summary>
    [HttpGet("hormiga")]
    [RequiereMenu(App, MenuHormiga, MenuAccion.Ver)]
    public Task<IActionResult> ListarHormiga(CancellationToken ct)
        => Ejecutar(() => ListarAsync(EstadoHormiga, null, null, Corte.HastaUmbral, ct), "consultar los pagos en hormiga");

    /// <summary>% FICTICIO &gt; 70: recibos de Re-aprobar (6) y Hormiga (10) cuyo % Ficticio supera el umbral.</summary>
    [HttpGet("ficticio")]
    [RequiereMenu(App, MenuFicticio, MenuAccion.Ver)]
    public Task<IActionResult> ListarFicticio(CancellationToken ct)
        => Ejecutar(() => ListarAsync(EstadosFicticio, null, null, Corte.SobreUmbral, ct), "consultar los pagos con % Ficticio alto");

    private enum Corte { Ninguno, HastaUmbral, SobreUmbral }

    private async Task<object> ListarAsync(string estado, DateOnly? fechaInicio, DateOnly? fechaFin, Corte corte, CancellationToken ct)
    {
        var parametros = ParametrosBandeja(estado, fechaInicio, fechaFin, soloConteo: false);
        var r = await _consulta.ConsultarEstadosAsync(parametros, "pagos-v1", null, null, null, ct);

        var items = new List<Dictionary<string, object?>>();
        foreach (var raw in r.Rows)
        {
            var row = new Fila(raw);
            // La web oculta los recibos sin solicitante (IdSolicitante = 0).
            if (row.Num("IdSolicitante") is 0m) continue;
            var pct = PorcentajeFicticio(row);
            if (corte == Corte.HastaUmbral && pct > UmbralFicticioAlto) continue;
            if (corte == Corte.SobreUmbral && pct <= UmbralFicticioAlto) continue;
            items.Add(MapearRecibo(row, pct));
        }

        // Totales por moneda real (nunca convertidos): Subtotal / IGV / Total.
        var totales = items
            .GroupBy(i => (string)(i["moneda"] ?? ""))
            .Select(g => new
            {
                moneda = g.Key,
                cantidad = g.Count(),
                subtotal = g.Sum(i => (decimal)(i["subtotal"] ?? 0m)),
                igv = g.Sum(i => (decimal)(i["igv"] ?? 0m)),
                total = g.Sum(i => (decimal)(i["total"] ?? 0m)),
            })
            .ToList();

        return new { total = items.Count, items, totales };
    }

    private static List<PlanillaConsultaParametroDto> ParametrosBandeja(string estado, DateOnly? fechaInicio, DateOnly? fechaFin, bool soloConteo)
    {
        var p = new List<PlanillaConsultaParametroDto> { Par("Estados", estado, "string") };
        if (soloConteo) p.Add(Par("ModoLiviano", "true", "bool"));
        foreach (var (nombre, valor) in TiposCambio) p.Add(Par(nombre, valor, "decimal"));
        if (fechaInicio.HasValue) p.Add(Par("FechaInicio", Iso(fechaInicio.Value), "date"));
        if (fechaFin.HasValue) p.Add(Par("FechaFin", Iso(fechaFin.Value), "date"));
        return p;
    }

    /// <summary>
    /// Contadores del menú principal, solo de las bandejas que el usuario puede ver (las demás vienen null). RE-APROBAR, HORMIGA y % FICTICIO
    /// salen de UNA consulta de los estados 6 y 10 con el mismo corte de % Ficticio (70) que sus listas; se guarda 60 s en memoria.
    /// </summary>
    [HttpGet("contadores")]
    public async Task<IActionResult> Contadores([FromQuery] DateOnly? fechaInicio, [FromQuery] DateOnly? fechaFin, CancellationToken ct)
    {
        var idUsuario = User.FindFirstValue("IdUsuario");
        if (string.IsNullOrWhiteSpace(idUsuario) || !string.Equals(User.FindFirstValue("App"), App, StringComparison.OrdinalIgnoreCase))
            return StatusCode(StatusCodes.Status403Forbidden, new { success = false, message = "Esta sesión no pertenece a esta aplicación." });

        var acceso = await _permisos.ObtenerAccesoUsuarioAsync(idUsuario, App);
        if (!acceso.Activo || acceso.Roles.Count == 0)
            return StatusCode(StatusCodes.Status403Forbidden, new { success = false, message = "No tiene permiso para esta operación." });

        async Task<bool> Ve(string menu) => (await _permisos.ObtenerPermisoIndividualMenuAsync(idUsuario, menu)) is { PuedeVer: true };
        var veAprobar = await Ve(MenuAprobar);
        var veReaprobar = await Ve(MenuReaprobar);
        var veHormiga = await Ve(MenuHormiga);
        var veFicticio = await Ve(MenuFicticio);

        return await Ejecutar(async () =>
        {
            int? aprobar = null;
            if (veAprobar)
            {
                var clave = $"gerencia:cont:aprobar:{fechaInicio:yyyyMMdd}:{fechaFin:yyyyMMdd}";
                aprobar = await _cache.GetOrCreateAsync(clave, async e =>
                {
                    e.AbsoluteExpirationRelativeToNow = TimeSpan.FromSeconds(60);
                    var r = await _consulta.ConsultarEstadosAsync(ParametrosBandeja(EstadoAprobar, fechaInicio, fechaFin, soloConteo: true), "pagos-v1", 1, null, null, ct);
                    return r.TotalRows;
                });
            }

            int? reaprobar = null, hormiga = null, ficticio = null;
            if (veReaprobar || veHormiga || veFicticio)
            {
                var (re, ho, fi) = await _cache.GetOrCreateAsync("gerencia:cont:6y10", async e =>
                {
                    e.AbsoluteExpirationRelativeToNow = TimeSpan.FromSeconds(60);
                    var r = await _consulta.ConsultarEstadosAsync(ParametrosBandeja(EstadosFicticio, null, null, soloConteo: false), "pagos-v1", null, null, null, ct);
                    int cRe = 0, cHo = 0, cFi = 0;
                    foreach (var raw in r.Rows)
                    {
                        var f = new Fila(raw);
                        if (f.Num("IdSolicitante") is 0m) continue;
                        var estado = (int)(f.Num("Estado") ?? -1m);
                        if (PorcentajeFicticio(f) > UmbralFicticioAlto) cFi++;
                        else if (estado == 6) cRe++;
                        else if (estado == 10) cHo++;
                    }
                    return (cRe, cHo, cFi);
                });
                if (veReaprobar) reaprobar = re;
                if (veHormiga) hormiga = ho;
                if (veFicticio) ficticio = fi;
            }

            return new { aprobar, reaprobar, hormiga, ficticio };
        }, "calcular los contadores");
    }

    /// <summary>
    /// ¿En qué estado está un pago? Sirve cuando se busca un correlativo que no aparece en la bandeja actual: la app avisa en cuál está
    /// (APROBAR, RE-APROBAR, HORMIGA, % FICTICIO &gt; 70) o su estado de planilla (PAGADO, OBSERVADA, RECHAZADA…). Misma consulta que la búsqueda por
    /// correlativo de pagos_v2 (sin estados ni fechas). Solo informa: no da acceso a los datos del pago.
    /// </summary>
    [HttpGet("estado/{correlativo:int}")]
    public Task<IActionResult> EstadoDePago(int correlativo, CancellationToken ct)
        => EjecutarConVer(async () =>
        {
            if (correlativo <= 0) return new { encontrado = false, correlativo, estado = (int?)null, estadoNombre = "", bandeja = (string?)null };

            var p = new List<PlanillaConsultaParametroDto> { Par("Correlativo", correlativo.ToString(CultureInfo.InvariantCulture), "int") };
            foreach (var (nombre, valor) in TiposCambio) p.Add(Par(nombre, valor, "decimal"));
            var r = await _consulta.ConsultarEstadosAsync(p, "pagos-v1", null, null, null, ct);

            var raw = r.Rows.FirstOrDefault(x => (int)(new Fila(x).Num("CORRE", "Corre", "Correlativo") ?? 0m) == correlativo);
            if (raw is null) return new { encontrado = false, correlativo, estado = (int?)null, estadoNombre = "", bandeja = (string?)null };

            var f = new Fila(raw);
            var estado = (int)(f.Num("Estado") ?? -1m);
            string? bandeja = estado switch
            {
                0 => "aprobar",
                6 or 10 => PorcentajeFicticio(f) > UmbralFicticioAlto ? "ficticio" : (estado == 6 ? "reaprobar" : "hormiga"),
                _ => null,
            };
            return new { encontrado = true, correlativo, estado = (int?)estado, estadoNombre = f.Str("NombreEstado", "EstadoNombre"), bandeja };
        }, "consultar el estado del pago");

    // ───────────────────────── Detalle (pestañas) ─────────────────────────

    /// <summary>Resumen: consumo de la OT y de la OC del recibo (planilla-ot-resumen / planilla-oc-resumen).</summary>
    [HttpGet("detalle/resumen")]
    public Task<IActionResult> Resumen([FromQuery] DetalleQuery q, CancellationToken ct)
        => EjecutarConVer(async () =>
        {
            object? ot = null;
            object? oc = null;

            if (q.IdCliente > 0 && q.IdProyecto > 0 && !string.IsNullOrWhiteSpace(q.IdSite) && q.CorSite > 0 && !string.IsNullOrWhiteSpace(q.TipoTrabajo))
            {
                var p = new List<PlanillaConsultaParametroDto>
                {
                    Par("IdCliente", q.IdCliente.ToString(CultureInfo.InvariantCulture), "int"),
                    Par("IdProyecto", q.IdProyecto.ToString(CultureInfo.InvariantCulture), "int"),
                    Par("IdSite", q.IdSite!.Trim(), "string"),
                    Par("CorreSite", q.CorSite.ToString(CultureInfo.InvariantCulture), "int"),
                    Par("TipoTrabajo", q.TipoTrabajo!.Trim(), "string"),
                };
                // La OT es criterio exclusivo de AMX (cliente 2), igual que la web.
                if (q.IdCliente == 2 && OtValida(q.Ot)) p.Insert(0, Par("OT", q.Ot!.Trim(), "string"));

                var r = await _consulta.ConsultarEstadosAsync(p, "planilla-ot-resumen", null, null, null, ct);
                if (r.Rows.Count > 0)
                {
                    var f = new Fila(r.Rows[0]);
                    var montoOc = f.Num("MontoOc", "MontoOC", "TotalOc", "MontoOc2", "MontoOT", "TotalMontoBckPorMoneda") ?? 0m;
                    var acumulado = f.Num("TotalMontoBckPorMoneda", "Monto_Bck", "MontoBck", "TotalSubtotalPorMoneda") ?? 0m;
                    var disponible = f.Num("SaldoMontoBck", "SaldoMonto_Bck", "Disponible", "Saldo", "SaldoReferencial") ?? Math.Max(montoOc - acumulado, 0m);
                    ot = new
                    {
                        ot = f.Str("OT", "OrdenTrabajo"),
                        moneda = f.Str("Moneda", "TipoMoneda"),
                        montoOt = montoOc,
                        acumulado,
                        disponible,
                        porcentaje = PorcentajeConsumo(acumulado, disponible),
                        montoPlanilla = f.Num("MontoPlanilla", "MontoPlanillaPagado", "ConPagado"),
                    };
                }
            }

            if (OcValida(q.IdOc) && q.IdCliente > 0 && q.IdProyecto > 0 && !string.IsNullOrWhiteSpace(q.IdSite) && q.CorSite > 0 && !string.IsNullOrWhiteSpace(q.TipoTrabajo))
            {
                var p = new List<PlanillaConsultaParametroDto>
                {
                    Par("IdOc", q.IdOc!.Trim(), "int"),
                    Par("IdCliente", q.IdCliente.ToString(CultureInfo.InvariantCulture), "int"),
                    Par("IdProyecto", q.IdProyecto.ToString(CultureInfo.InvariantCulture), "int"),
                    Par("IdSite", q.IdSite!.Trim(), "string"),
                    Par("CorreSite", q.CorSite.ToString(CultureInfo.InvariantCulture), "int"),
                    Par("TipoTrabajo", q.TipoTrabajo!.Trim(), "string"),
                };
                var r = await _consulta.ConsultarEstadosAsync(p, "planilla-oc-resumen", null, null, null, ct);
                if (r.Rows.Count > 0)
                {
                    var f = new Fila(r.Rows[0]);
                    oc = new
                    {
                        idOc = q.IdOc,
                        moneda = f.Str("Moneda", "TipoMoneda"),
                        solicitado = f.Num("SubOc", "SubTotalOc", "SubtotalOc", "SubtotalOC"),
                        pagado = f.Num("MontoPagadoOc", "MontoPagadoOC"),
                        disponible = f.Num("SaldoOCDisponible", "SaldoOcDisponible"),
                        total = f.Num("SubtotalCabOrdenCompra", "SubTotalCabOrdenCompra"),
                    };
                }
            }

            return new { ot, oc };
        }, "consultar el resumen");

    /// <summary>Suma responsable (SumaEmp): recibos 0/4/6/10 del mismo sitio, responsable y tarea, con el total por moneda real.</summary>
    [HttpGet("detalle/suma-responsable")]
    public Task<IActionResult> SumaResponsable([FromQuery] DetalleQuery q, CancellationToken ct)
        => EjecutarConVer(async () =>
        {
            if (q.IdCliente <= 0 || q.IdProyecto <= 0 || string.IsNullOrWhiteSpace(q.IdSite) || q.CorSite <= 0 || string.IsNullOrWhiteSpace(q.TipoTrabajo))
                return new { total = 0, items = new List<Dictionary<string, object?>>(), totales = new List<object>() };

            var p = new List<PlanillaConsultaParametroDto>
            {
                Par("Estados", "0,4,6,10", "string"),
                Par("IncluirSumaResp", "true", "bool"),
                Par("ModoLiviano", "true", "bool"),
                Par("IdCliente", q.IdCliente.ToString(CultureInfo.InvariantCulture), "int"),
                Par("IdProyecto", q.IdProyecto.ToString(CultureInfo.InvariantCulture), "int"),
                Par("IdSite", q.IdSite!.Trim(), "string"),
                Par("CorSite", q.CorSite.ToString(CultureInfo.InvariantCulture), "int"),
                Par("TipoTrabajo", q.TipoTrabajo!.Trim(), "string"),
            };
            var r = await _consulta.ConsultarEstadosAsync(p, "pagos-v1", null, null, null, ct);

            var items = new List<Dictionary<string, object?>>();
            foreach (var raw in r.Rows)
            {
                var f = new Fila(raw);
                var estado = f.Num("Estado");
                var moneda = (int)(f.Num("TipoMoneda") ?? 0m);
                if (estado is null || moneda < 1 || moneda > 5) continue;
                if (!new[] { 0m, 4m, 6m, 10m }.Contains(estado.Value)) continue;
                if ((int)(f.Num("IdResponsable") ?? 0m) != q.IdResponsable) continue;
                if ((int)(f.Num("IdTarea") ?? 0m) != q.IdTarea) continue;
                items.Add(MapearReciboHistorial(f));
            }
            return new { total = items.Count, items, totales = TotalesPorMoneda(items) };
        }, "consultar la suma por responsable");

    /// <summary>Historial del sitio: recibos PAGADOS (estado 4) del mismo cliente/proyecto/sitio/tipo de trabajo (y OT si la hay).</summary>
    [HttpGet("detalle/historial-sitio")]
    public Task<IActionResult> HistorialSitio([FromQuery] DetalleQuery q, CancellationToken ct)
        => EjecutarConVer(async () =>
        {
            if (q.IdCliente <= 0 || q.IdProyecto <= 0 || string.IsNullOrWhiteSpace(q.IdSite) || string.IsNullOrWhiteSpace(q.TipoTrabajo))
                return new { total = 0, items = new List<Dictionary<string, object?>>(), totales = new List<object>() };

            var p = new List<PlanillaConsultaParametroDto>
            {
                Par("Estados", "4", "string"),
                Par("IdCliente", q.IdCliente.ToString(CultureInfo.InvariantCulture), "int"),
                Par("IdProyecto", q.IdProyecto.ToString(CultureInfo.InvariantCulture), "int"),
                Par("IdSite", q.IdSite!.Trim(), "string"),
                Par("TipoTrabajo", q.TipoTrabajo!.Trim(), "string"),
            };
            if (OtValida(q.Ot)) p.Insert(1, Par("OT", q.Ot!.Trim(), "string"));

            var r = await _consulta.ConsultarEstadosAsync(p, "pagos-v1", null, null, null, ct);
            var items = r.Rows.Select(x => MapearReciboHistorial(new Fila(x))).ToList();
            return new { total = items.Count, items, totales = TotalesPorMoneda(items) };
        }, "consultar el historial del sitio");

    /// <summary>Historial de la OC: recibos PAGADOS (estado 4) de la línea (IdOc + Fila) de la orden de compra.</summary>
    [HttpGet("detalle/historial-oc")]
    public Task<IActionResult> HistorialOc([FromQuery] DetalleQuery q, CancellationToken ct)
        => EjecutarConVer(async () =>
        {
            if (!OcValida(q.IdOc) || string.IsNullOrWhiteSpace(q.Fila))
                return new { total = 0, items = new List<Dictionary<string, object?>>(), totales = new List<object>() };

            var p = new List<PlanillaConsultaParametroDto>
            {
                Par("Estados", "4", "string"),
                Par("IdOc", q.IdOc!.Trim(), "string"),
                Par("Fila", q.Fila!.Trim(), "string"),
            };
            var r = await _consulta.ConsultarEstadosAsync(p, "pagos-v1", null, null, null, ct);
            var items = r.Rows.Select(x => MapearReciboHistorial(new Fila(x))).ToList();
            return new { total = items.Count, items, totales = TotalesPorMoneda(items) };
        }, "consultar el historial de la OC");

    public class DetalleQuery
    {
        public int IdCliente { get; set; }
        public int IdProyecto { get; set; }
        public string? IdSite { get; set; }
        public int CorSite { get; set; }
        public string? TipoTrabajo { get; set; }
        public string? Ot { get; set; }
        public string? IdOc { get; set; }
        public string? Fila { get; set; }
        public int IdResponsable { get; set; }
        public int IdTarea { get; set; }
    }

    // ───────────────────────── Acciones ─────────────────────────
    // codEstado (igual que pagos_v2): Aprobar = 10 (en Hormiga = 1), Re-aprobar = 6, Observar = 2, Rechazar = 3. Lo decide el servidor, no la app.

    private static readonly Func<AccionRegistro, int?> Fijo10 = _ => 10;
    private static readonly Func<AccionRegistro, int?> Fijo1 = _ => 1;
    private static readonly Func<AccionRegistro, int?> Fijo6 = _ => 6;
    private static readonly Func<AccionRegistro, int?> Fijo3 = _ => 3;
    private static readonly Func<AccionRegistro, int?> Fijo2 = _ => 2;
    /// <summary>En «% Ficticio &gt; 70» cada recibo se re-aprueba según su estado: 6 → re-aprobación (6); 10 (hormiga) → aprobación final (1).</summary>
    private static readonly Func<AccionRegistro, int?> PorEstado = r => r.Estado == 6 ? 6 : r.Estado == 10 ? 1 : null;
    /// <summary>Regularizar solo aplica a los de estado 6; los de hormiga no se regularizan.</summary>
    private static readonly Func<AccionRegistro, int?> SoloEstado6 = r => r.Estado == 6 ? 6 : null;

    [HttpPost("aprobar/aprobar")]
    [RequiereMenu(App, MenuAprobar, MenuAccion.Aprobar)]
    public Task<IActionResult> Aprobar([FromBody] AccionRequest request, CancellationToken ct)
        => ProcesarAsync(request, Fijo10, exigeObservacion: false, "aprobar", ct);

    [HttpPost("aprobar/rechazar")]
    [RequiereMenu(App, MenuAprobar, MenuAccion.Aprobar)]
    public Task<IActionResult> RechazarAprobar([FromBody] AccionRequest request, CancellationToken ct)
        => ProcesarAsync(request, Fijo3, exigeObservacion: true, "rechazar", ct);

    [HttpPost("aprobar/observar")]
    [RequiereMenu(App, MenuAprobar, MenuAccion.Aprobar)]
    public Task<IActionResult> ObservarAprobar([FromBody] AccionRequest request, CancellationToken ct)
        => ProcesarAsync(request, Fijo2, exigeObservacion: true, "observar", ct);

    /// <summary>Regularizar en APROBAR: aprobación (10) con IdRegularizar = 1. Solo REGULARIZA el pago: no genera un depósito (igual que pagos_v2).</summary>
    [HttpPost("aprobar/regularizar")]
    [RequiereMenu(App, MenuAprobar, MenuAccion.Aprobar)]
    public Task<IActionResult> RegularizarAprobar([FromBody] AccionRequest request, CancellationToken ct)
        => ProcesarAsync(request, Fijo10, exigeObservacion: false, "regularizar", ct, idRegularizar: 1);

    [HttpPost("reaprobar/reaprobar")]
    [RequiereMenu(App, MenuReaprobar, MenuAccion.Aprobar)]
    public Task<IActionResult> Reaprobar([FromBody] AccionRequest request, CancellationToken ct)
        // El SP interpreta 6 como segunda aprobación y hace la transición interna al estado final.
        => ProcesarAsync(request, Fijo6, exigeObservacion: false, "re-aprobar", ct);

    [HttpPost("reaprobar/rechazar")]
    [RequiereMenu(App, MenuReaprobar, MenuAccion.Aprobar)]
    public Task<IActionResult> RechazarReaprobar([FromBody] AccionRequest request, CancellationToken ct)
        => ProcesarAsync(request, Fijo3, exigeObservacion: true, "rechazar", ct);

    [HttpPost("reaprobar/observar")]
    [RequiereMenu(App, MenuReaprobar, MenuAccion.Aprobar)]
    public Task<IActionResult> ObservarReaprobar([FromBody] AccionRequest request, CancellationToken ct)
        => ProcesarAsync(request, Fijo2, exigeObservacion: true, "observar", ct);

    /// <summary>Regularizar en RE-APROBAR: re-aprobación (6) con IdRegularizar = 1. No genera un depósito (igual que pagos_v2).</summary>
    [HttpPost("reaprobar/regularizar")]
    [RequiereMenu(App, MenuReaprobar, MenuAccion.Aprobar)]
    public Task<IActionResult> RegularizarReaprobar([FromBody] AccionRequest request, CancellationToken ct)
        => ProcesarAsync(request, Fijo6, exigeObservacion: false, "regularizar", ct, idRegularizar: 1);

    // HORMIGA (estado 10): aprobar = codEstado 1 (aprobación final), igual que la web.
    [HttpPost("hormiga/aprobar")]
    [RequiereMenu(App, MenuHormiga, MenuAccion.Aprobar)]
    public Task<IActionResult> AprobarHormiga([FromBody] AccionRequest request, CancellationToken ct)
        => ProcesarAsync(request, Fijo1, exigeObservacion: false, "aprobar", ct);

    [HttpPost("hormiga/rechazar")]
    [RequiereMenu(App, MenuHormiga, MenuAccion.Aprobar)]
    public Task<IActionResult> RechazarHormiga([FromBody] AccionRequest request, CancellationToken ct)
        => ProcesarAsync(request, Fijo3, exigeObservacion: true, "rechazar", ct);

    [HttpPost("hormiga/observar")]
    [RequiereMenu(App, MenuHormiga, MenuAccion.Aprobar)]
    public Task<IActionResult> ObservarHormiga([FromBody] AccionRequest request, CancellationToken ct)
        => ProcesarAsync(request, Fijo2, exigeObservacion: true, "observar", ct);

    // % FICTICIO > 70: conviven recibos de estado 6 y 10; cada uno se procesa según su estado.
    [HttpPost("ficticio/reaprobar")]
    [RequiereMenu(App, MenuFicticio, MenuAccion.Aprobar)]
    public Task<IActionResult> ReaprobarFicticio([FromBody] AccionRequest request, CancellationToken ct)
        => ProcesarAsync(request, PorEstado, exigeObservacion: false, "re-aprobar", ct);

    [HttpPost("ficticio/rechazar")]
    [RequiereMenu(App, MenuFicticio, MenuAccion.Aprobar)]
    public Task<IActionResult> RechazarFicticio([FromBody] AccionRequest request, CancellationToken ct)
        => ProcesarAsync(request, Fijo3, exigeObservacion: true, "rechazar", ct);

    [HttpPost("ficticio/observar")]
    [RequiereMenu(App, MenuFicticio, MenuAccion.Aprobar)]
    public Task<IActionResult> ObservarFicticio([FromBody] AccionRequest request, CancellationToken ct)
        => ProcesarAsync(request, Fijo2, exigeObservacion: true, "observar", ct);

    [HttpPost("ficticio/regularizar")]
    [RequiereMenu(App, MenuFicticio, MenuAccion.Aprobar)]
    public Task<IActionResult> RegularizarFicticio([FromBody] AccionRequest request, CancellationToken ct)
        => ProcesarAsync(request, SoloEstado6, exigeObservacion: false, "regularizar", ct, idRegularizar: 1);

    private async Task<IActionResult> ProcesarAsync(AccionRequest request, Func<AccionRegistro, int?> codEstadoDe, bool exigeObservacion, string verbo, CancellationToken ct, int idRegularizar = 0)
    {
        var enviados = (request?.Registros ?? []).Where(r => r.Correlativo > 0 && !string.IsNullOrWhiteSpace(r.IdSite)).ToList();
        if (enviados.Count == 0)
            return BadRequest(new { success = false, message = $"Seleccione al menos un registro para {verbo}." });

        // Cada registro se procesa con su propio código de estado; los que no aplican a la acción se descartan.
        var registros = enviados.Select(r => (Registro: r, Cod: codEstadoDe(r))).Where(x => x.Cod.HasValue).ToList();
        if (registros.Count == 0)
            return BadRequest(new { success = false, message = $"Ninguno de los registros seleccionados admite la acción «{verbo}»." });

        var observacion = request?.Observacion?.Trim();
        if (exigeObservacion && string.IsNullOrWhiteSpace(observacion))
            return BadRequest(new { success = false, message = $"Debe ingresar una observación para {verbo}." });

        var idEmpleadoCj = ResolverEntero("IdEmpleado", "IdEmpleadoCj", "CodEmp", "codEmp", "CodEmpleadoMostrar", ClaimTypes.NameIdentifier, "IdUsuario");
        if (idEmpleadoCj <= 0)
            return BadRequest(new { success = false, message = "No se pudo resolver el empleado del usuario autenticado." });
        var codEmpleado = ResolverEntero("CodEmpleado", "codEmpleado", "CodEmp", "codEmp", "IdUsuario", ClaimTypes.NameIdentifier, "IdEmpleado");
        if (codEmpleado <= 0)
            return BadRequest(new { success = false, message = "No se pudo resolver el código de empleado del usuario autenticado." });

        var usuario = User.FindFirstValue("Usuario") ?? User.FindFirstValue("IdUsuario") ?? User.FindFirstValue(ClaimTypes.Name) ?? "SISTEMA";

        var detalle = new List<AprobacionResultadoDto>();
        var resumen = new AprobacionResumenDto();
        string? errorBloque = null;
        try
        {
            foreach (var grupo in registros.GroupBy(x => x.Cod!.Value))
            {
                var items = grupo
                    .Select(x => new PlanillaProcesarAprobacionItemDto { Correlativo = x.Registro.Correlativo, IdSite = x.Registro.IdSite.Trim(), TipoMoneda = x.Registro.TipoMoneda })
                    .ToList();
                for (var i = 0; i < items.Count && errorBloque == null; i += BloqueAprobacion)
                {
                    ct.ThrowIfCancellationRequested();
                    var bloque = items.Skip(i).Take(BloqueAprobacion).ToList();
                    try
                    {
                        var res = await _planilla.ProcesarAprobacionMasivaAsync(bloque, grupo.Key, idEmpleadoCj, codEmpleado, usuario, idRegularizar, observacion, ct);
                        detalle.AddRange(res.Detalle);
                        var rs = res.Resumen;
                        if (rs != null)
                        {
                            resumen.TotalSeleccionados += rs.TotalSeleccionados;
                            resumen.Procesados += rs.Procesados;
                            resumen.NoProcesados += rs.NoProcesados;
                            resumen.EnviadosSegundaAprobacion += rs.EnviadosSegundaAprobacion;
                        }
                    }
                    catch (InvalidOperationException ex)
                    {
                        errorBloque = ex.Message;
                    }
                }
                if (errorBloque != null) break;
            }
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            _logger.LogError(ex, "[MobileGerenciaPagos] Error al {Verbo} {Cantidad} registro(s).", verbo, registros.Count);
            return StatusCode(500, new { success = false, message = $"No se pudo {verbo}. Intente nuevamente." });
        }

        // Un error en el primer bloque sin nada procesado es un rechazo del servidor (regla de negocio, 400: no cierra la sesión).
        if (errorBloque != null && detalle.Count == 0)
            return BadRequest(new { success = false, message = errorBloque });

        var mensajes = new List<string> { $"{resumen.Procesados} de {enviados.Count} registro(s) procesado(s)." };
        if (registros.Count < enviados.Count) mensajes.Add($"{enviados.Count - registros.Count} no aplicaban a esta acción.");
        if (resumen.EnviadosSegundaAprobacion > 0) mensajes.Add($"{resumen.EnviadosSegundaAprobacion} fueron enviados a segunda aprobación.");
        if (resumen.NoProcesados > 0) mensajes.Add($"{resumen.NoProcesados} no pudieron ser procesados.");
        if (errorBloque != null) mensajes.Add($"El proceso se detuvo: {errorBloque}");

        return Ok(new { success = true, message = string.Join(" ", mensajes), data = new { resumen, detalle } });
    }

    // ───────────────────────── Mapeo ─────────────────────────

    private static Dictionary<string, object?> MapearRecibo(Fila f, decimal pctFicticio)
    {
        var monedas = MonedasOt(f);
        var mixto = monedas.Count > 1;
        var tipoMoneda = (int)(f.Num("TipoMoneda") ?? 0m);
        var simbolo = mixto ? "S/" : SimboloMoneda.GetValueOrDefault(monedas.FirstOrDefault() is > 0 ? monedas[0] : tipoMoneda, f.Str("Moneda", "NombreMoneda", "MonedaLabel"));
        var subtotal = f.Num("Subtotal", "Monto") ?? 0m;
        var igv = f.Num("IGV", "Igv") ?? 0m;
        var total = f.Num("Total", "TotalPagar") ?? subtotal + igv;

        return new Dictionary<string, object?>
        {
            ["correlativo"] = (int)(f.Num("CORRE", "Corre", "Correlativo") ?? 0m),
            ["idSite"] = f.Str("SiteId", "IdSite"),
            ["tipoMoneda"] = tipoMoneda,
            ["estado"] = (int)(f.Num("Estado") ?? -1m),
            ["estadoNombre"] = f.Str("NombreEstado", "EstadoNombre"),
            ["moneda"] = f.Str("Moneda", "NombreMoneda", "MonedaLabel") is { Length: > 0 } m ? m : f.Str("TipoMoneda"),
            ["fecha"] = f.Fecha("Fecha", "FecIngreso", "FechaIngreso"),
            ["solicitante"] = f.Str("Solicitante", "NombreSolicitante"),
            ["responsable"] = f.Str("Responsable", "NombreResponsable"),
            ["validador"] = f.Str("Validador", "NombreValidador", "Aprobador", "NombreAprobador"),
            ["cliente"] = f.Str("Cliente", "NombreCliente"),
            ["proyecto"] = f.Str("Proyecto", "NombreProyecto"),
            ["site"] = f.Str("Site", "NombreSite"),
            ["tipoTrabajo"] = f.Str("TipoTrabajo", "Tipo_Trabajo"),
            ["tarea"] = f.Str("Tarea", "DescTarea"),
            ["ot"] = f.Str("OT", "OrdenTrabajo"),
            ["fila"] = f.Str("FILA", "Fila"),
            ["idOc"] = f.Str("IdOc", "IdOC", "OC"),
            ["documento"] = f.Str("Documento"),
            ["serie"] = f.Str("Serie", "SerieDocumento", "SerieFactura"),
            ["comprobante"] = f.Str("Comprobante"),
            ["detalle"] = f.Str("Detalle"),
            ["observacion"] = f.Str("Observacion", "Comentario"),
            ["atp"] = f.Str("Atp", "ATP"),
            ["statusPap"] = f.Str("status_Pap", "Status_Pap", "StatusPap"),
            ["diasEstado"] = (int)(f.Num("DiasEstado") ?? 0m),
            ["subtotal"] = subtotal,
            ["igv"] = igv,
            ["total"] = total,
            // Claves para consultar las pestañas del detalle (el servidor vuelve a armar los parámetros).
            ["idCliente"] = (int)(f.Num("IdCliente", "ClienteId", "IdClienteCj", "IdClienteImportar") ?? 0m),
            ["idProyecto"] = (int)(f.Num("IdProyecto", "ProyectoId", "IdProyectoCj", "IdProyectoImportar") ?? 0m),
            ["corSite"] = (int)(f.Num("CorSite", "COR_SITE", "Cor_Site") ?? 0m),
            ["idResponsable"] = (int)(f.Num("IdResponsable") ?? 0m),
            ["idTarea"] = (int)(f.Num("IdTarea") ?? 0m),
            // Estadísticas para decidir (mismos cálculos de pagos_v2, en la moneda de la OT; mixtas = S/).
            ["totalGastado"] = f.Num("TotalpagadoConvertidoSoles", "TotalPagadoConvertidoSoles") ?? 0m,
            ["totalSitio"] = mixto ? f.Num("TotalMontoBckSoles") ?? 0m : f.Num("TotalMontoBckPorMoneda") ?? 0m,
            ["totalVisible"] = mixto ? f.Num("TotalMontoVisibleSoles") ?? 0m : f.Num("TotalMontoVisiblePorMoneda") ?? 0m,
            ["subFicticio"] = SubFicticio(f, mixto, subtotal),
            ["pctFicticio"] = Math.Round(pctFicticio, 2),
            ["monedaFicticio"] = simbolo,
            ["consumoOcPercent"] = ConsumoOcPorcentaje(f),
        };
    }

    private static Dictionary<string, object?> MapearReciboHistorial(Fila f)
    {
        var moneda = (int)(f.Num("TipoMoneda") ?? 0m);
        return new Dictionary<string, object?>
        {
            ["correlativo"] = (int)(f.Num("CORRE", "Corre", "Correlativo") ?? 0m),
            ["fecha"] = f.Fecha("FechaDeposito", "Fecha", "FecIngreso", "FechaIngreso"),
            ["estado"] = (int)(f.Num("Estado") ?? 0m),
            ["estadoNombre"] = f.Str("NombreEstado", "EstadoNombre"),
            ["tipoMoneda"] = moneda,
            ["moneda"] = f.Str("Moneda", "NombreMoneda", "MonedaLabel") is { Length: > 0 } m ? m : f.Str("TipoMoneda"),
            ["solicitante"] = f.Str("Solicitante", "NombreSolicitante"),
            ["responsable"] = f.Str("Responsable", "NombreResponsable"),
            ["tarea"] = f.Str("Tarea", "DescTarea"),
            ["ot"] = f.Str("OT", "OrdenTrabajo"),
            ["detalle"] = f.Str("Detalle"),
            ["subtotal"] = f.Num("Subtotal", "Monto") ?? 0m,
            ["total"] = f.Num("Total", "TotalPagar") ?? f.Num("Subtotal", "Monto") ?? 0m,
        };
    }

    private static List<object> TotalesPorMoneda(List<Dictionary<string, object?>> items)
        => items
            .GroupBy(i => (string)(i["moneda"] ?? ""))
            .Select(g => (object)new { moneda = g.Key, cantidad = g.Count(), subtotal = g.Sum(i => (decimal)(i["subtotal"] ?? 0m)) })
            .ToList();

    private static List<int> MonedasOt(Fila f)
    {
        var ids = new SortedSet<int>();
        var propia = (int)(f.Num("TipoMoneda") ?? 0m);
        if (propia > 0) ids.Add(propia);
        foreach (var lista in new[] { f.Str("MonedasPagadoOt"), f.Str("MonedasImportarOt") })
            foreach (var parte in lista.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
                if (int.TryParse(parte, NumberStyles.Integer, CultureInfo.InvariantCulture, out var id) && id > 0) ids.Add(id);
        return ids.ToList();
    }

    private static decimal SubFicticio(Fila f, bool mixto, decimal subtotal)
        => mixto
            ? (f.Num("TotalpagadoConvertidoSoles", "TotalPagadoConvertidoSoles") ?? 0m) + (f.Num("SubtotalSoles") ?? subtotal)
            : (f.Num("TotalSubtotalPorMoneda") ?? 0m) + subtotal;

    /// <summary>% Ficticio = Sub Ficticio ÷ Total Visible × 100 (mismo cálculo de pagos_v2: calcPctFicticioFila). Total Visible 0 → 0 %.</summary>
    private static decimal PorcentajeFicticio(Fila f)
    {
        var mixto = MonedasOt(f).Count > 1;
        var subtotal = f.Num("Subtotal", "Monto") ?? 0m;
        var sub = SubFicticio(f, mixto, subtotal);
        var visible = mixto ? f.Num("TotalMontoVisibleSoles") ?? 0m : f.Num("TotalMontoVisiblePorMoneda") ?? 0m;
        return visible > 0 ? sub / visible * 100m : 0m;
    }

    /// <summary>Consumo de la línea de la OC en % (mismo cálculo de pagos_v2: calcularConsumoOcPorcentaje). Null si no hay total de OC.</summary>
    private static int? ConsumoOcPorcentaje(Fila f)
    {
        var totalFila = f.Num("TotalOcFila");
        var usaFila = totalFila != null;
        var totalOc = usaFila ? totalFila : f.Num("TotalOcConsumo");
        if (totalOc is null or <= 0m) return null;

        var pagadoOc = Math.Max((usaFila ? f.Num("PagadoOcFila") : f.Num("PagadoOcConsumo")) ?? 0m, 0m);
        var estado = ((int)(f.Num("Estado") ?? -1m)).ToString(CultureInfo.InvariantCulture);
        var subtotal = f.Num("SubtotalOriginal", "Subtotalb", "Subtotal") ?? 0m;
        var solicitado = estado is "4" or "2" ? 0m : Math.Max(subtotal, 0m);
        return PorcentajeConsumo(totalOc.Value, totalOc.Value - (solicitado + pagadoOc));
    }

    private static int PorcentajeConsumo(decimal total, decimal disponible)
    {
        if (total <= 0m) return 0;
        var pct = 1m - Math.Max(disponible, 0m) / total;
        return (int)Math.Max(0m, Math.Min(100m, Math.Round(pct * 100m, MidpointRounding.AwayFromZero)));
    }

    /// <summary>Vista de una fila del SP con búsqueda de columnas sin distinguir mayúsculas (la web prueba varias capitalizaciones).</summary>
    private sealed class Fila
    {
        private readonly Dictionary<string, object?> _d;
        public Fila(Dictionary<string, object?> raw) => _d = new Dictionary<string, object?>(raw, StringComparer.OrdinalIgnoreCase);

        private object? Get(string[] keys)
        {
            foreach (var k in keys)
                if (_d.TryGetValue(k, out var v) && v is not null && v is not DBNull) return v;
            return null;
        }

        public string Str(params string[] keys) => Convert.ToString(Get(keys), CultureInfo.InvariantCulture)?.Trim() ?? string.Empty;

        public decimal? Num(params string[] keys)
        {
            var v = Get(keys);
            return v switch
            {
                null => null,
                decimal d => d,
                bool b => b ? 1m : 0m,
                IConvertible c when v is not string => TryDec(c),
                string s when decimal.TryParse(s.Replace(",", ""), NumberStyles.Any, CultureInfo.InvariantCulture, out var n) => n,
                _ => null,
            };
        }

        private static decimal? TryDec(IConvertible c)
        {
            try { return c.ToDecimal(CultureInfo.InvariantCulture); }
            catch { return null; }
        }

        /// <summary>Fecha ISO yyyy-MM-dd (o texto tal cual si no es fecha).</summary>
        public string Fecha(params string[] keys)
        {
            var v = Get(keys);
            return v switch
            {
                null => string.Empty,
                DateTime dt => dt.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
                DateOnly d => d.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
                _ => Convert.ToString(v, CultureInfo.InvariantCulture)?.Trim() ?? string.Empty,
            };
        }
    }

    // ───────────────────────── Utilidades ─────────────────────────

    private static PlanillaConsultaParametroDto Par(string nombre, string valor, string tipo) => new() { Nombre = nombre, Valor = valor, Tipo = tipo };

    private static string Iso(DateOnly d) => d.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);

    /// <summary>Misma validación de la web: una OT/OC vacía o de relleno ("-", "0", "N/A") no se consulta.</summary>
    private static bool OtValida(string? v) => ValorValido(v);
    private static bool OcValida(string? v) => ValorValido(v) && int.TryParse(v!.Trim(), out var n) && n > 0;
    private static bool ValorValido(string? v)
    {
        var t = v?.Trim();
        return !string.IsNullOrEmpty(t) && t is not ("-" or "0" or "#N/A") && !t.Equals("N/A", StringComparison.OrdinalIgnoreCase);
    }

    private int ResolverEntero(params string[] claims)
    {
        foreach (var c in claims)
            if (int.TryParse(User.FindFirstValue(c), out var n) && n > 0) return n;
        return 0;
    }

    private async Task<IActionResult> Ejecutar<T>(Func<Task<T>> accion, string descripcion)
    {
        try
        {
            var data = await accion();
            return Ok(new { success = true, message = "ok", data });
        }
        catch (InvalidOperationException ex)
        {
            return BadRequest(new { success = false, message = ex.Message });
        }
        catch (OperationCanceledException)
        {
            return StatusCode(499);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "[MobileGerenciaPagos] Error al {Accion}.", descripcion);
            return StatusCode(500, new { success = false, message = $"No se pudo {descripcion}." });
        }
    }

    /// <summary>Pestañas del detalle: sirven a quien pueda ver alguna bandeja (APROBAR, RE-APROBAR, HORMIGA o % FICTICIO) (permiso individual por empleado, igual que [RequiereMenu]).</summary>
    private async Task<IActionResult> EjecutarConVer<T>(Func<Task<T>> accion, string descripcion)
    {
        var idUsuario = User.FindFirstValue("IdUsuario");
        if (string.IsNullOrWhiteSpace(idUsuario) || !string.Equals(User.FindFirstValue("App"), App, StringComparison.OrdinalIgnoreCase))
            return StatusCode(StatusCodes.Status403Forbidden, new { success = false, message = "Esta sesión no pertenece a esta aplicación." });

        var acceso = await _permisos.ObtenerAccesoUsuarioAsync(idUsuario, App);
        var puede = acceso.Activo && acceso.Roles.Count > 0
            && await TieneAlgunMenuAsync(idUsuario);
        if (!puede)
            return StatusCode(StatusCodes.Status403Forbidden, new { success = false, message = "No tiene permiso para esta operación." });

        return await Ejecutar(accion, descripcion);
    }

    private async Task<bool> TieneAlgunMenuAsync(string idUsuario)
    {
        foreach (var menu in new[] { MenuAprobar, MenuReaprobar, MenuHormiga, MenuFicticio })
            if ((await _permisos.ObtenerPermisoIndividualMenuAsync(idUsuario, menu)) is { PuedeVer: true }) return true;
        return false;
    }
}
