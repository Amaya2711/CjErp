using System.Security.Claims;
using System.Text.RegularExpressions;
using CjERP.Api.Services;
using CjERP.Application.DTOs;
using CjERP.Application.DTOs.Seguridad;
using CjERP.Application.Interfaces.Repositories;
using CjERP.Application.Interfaces.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Caching.Memory;

namespace CjERP.Api.Controllers;

/// <summary>
/// API SIRE de SUNAT (ventas / RVIE): job diario que descarga y graba en CxcDocumentos, ejecución manual, historial y una
/// prueba que solo ANALIZA (no graba). SIRE de la empresa reservada PT (T&S) sobre las tablas pt_*. Acceso: solo con la ruta sire_pt en el menu.
/// </summary>
[ApiController]
[Route("api/admin/sunat-sire-pt")]
[Authorize]
public sealed class SunatSirePtController : ControllerBase
{
    private readonly ISunatSireClient _sire;
    private readonly IPtCxcCargaService _cxcCarga;
    private readonly IPtCxpComprasService _cxpCompras;
    private readonly IPtSunatSireJobScheduler _scheduler;
    private readonly IPtSunatSireJobRepository _repository;
    private readonly ILogger<SunatSirePtController> _logger;
    private readonly ISegMenuService _menus;
    private readonly IMemoryCache _cache;

    /// <summary>Pantalla del módulo: quien la tenga en su menú puede consultar y operar sin necesitar un rol administrativo.</summary>
    private const string RutaMenu = "/mantenimiento/sistemas/sire_pt";

    public SunatSirePtController(
        ISunatSireClient sire,
        IPtCxcCargaService cxcCarga,
        IPtCxpComprasService cxpCompras,
        IPtSunatSireJobScheduler scheduler,
        IPtSunatSireJobRepository repository,
        ILogger<SunatSirePtController> logger,
        ISegMenuService menus,
        IMemoryCache cache)
    {
        _menus = menus;
        _cache = cache;
        _sire = sire;
        _cxcCarga = cxcCarga;
        _cxpCompras = cxpCompras;
        _scheduler = scheduler;
        _repository = repository;
        _logger = logger;
    }

    [HttpGet("configuracion")]
    public async Task<IActionResult> ObtenerConfiguracion(CancellationToken cancellationToken)
    {
        if (!await TieneAccesoAsync(cancellationToken)) return Forbid();
        return Ok(new { success = true, data = await _scheduler.ObtenerConfiguracionAsync(cancellationToken) });
    }

    [HttpPut("configuracion")]
    public async Task<IActionResult> ActualizarConfiguracion([FromBody] SunatSireJobConfigUpdateDto request, CancellationToken cancellationToken)
    {
        if (!await TieneAccesoAsync(cancellationToken)) return Forbid();
        try
        {
            await _scheduler.ActualizarConfiguracionAsync(request, UsuarioActual(), cancellationToken);
        }
        catch (ArgumentException ex)
        {
            return BadRequest(new { success = false, message = ex.Message });
        }

        return Ok(new { success = true, message = "Configuracion actualizada." });
    }

    /// <summary>Encola la descarga real (graba). Periodo opcional yyyyMM; vacío = actual (y el anterior los primeros días del mes).</summary>
    [HttpPost("ejecutar")]
    public async Task<IActionResult> Ejecutar([FromBody] SunatSireJobEjecutarDto? request, CancellationToken cancellationToken)
    {
        if (!await TieneAccesoAsync(cancellationToken)) return Forbid();
        var periodo = string.IsNullOrWhiteSpace(request?.Periodo) ? null : request!.Periodo!.Trim();
        if (periodo is not null && !PeriodoValido(periodo))
        {
            return BadRequest(new { success = false, message = "El periodo debe tener el formato yyyyMM (p. ej. 202612)." });
        }

        var ruc = string.IsNullOrWhiteSpace(request?.Ruc) ? null : request!.Ruc!.Trim();
        if (ruc is not null && !_scheduler.ObtenerEmpresas().Any(e => e.Ruc == ruc))
        {
            return BadRequest(new { success = false, message = $"El RUC {ruc} no tiene credenciales SUNAT configuradas." });
        }

        var jobId = _scheduler.EncolarEjecucionManual(UsuarioActual(), periodo, ruc);
        return Accepted(new { success = true, accepted = true, jobId, message = "La descarga SIRE fue programada correctamente." });
    }

    /// <summary>Empresas (RUC) con credenciales SUNAT en el servidor, para elegir cuál descargar. No devuelve claves.</summary>
    [HttpGet("empresas")]
    public async Task<IActionResult> Empresas(CancellationToken cancellationToken)
    {
        if (!await TieneAccesoAsync(cancellationToken)) return Forbid();
        var empresas = _scheduler.ObtenerEmpresas();
        IReadOnlyDictionary<string, string> nombres;
        try { nombres = await _repository.ObtenerNombresEmpresasAsync(empresas.Select(e => e.Ruc), cancellationToken); }
        catch (Microsoft.Data.SqlClient.SqlException ex)
        {
            _logger.LogWarning("No se pudieron leer los nombres de empresa: {Mensaje}", ex.Message);
            nombres = new Dictionary<string, string>();
        }

        return Ok(new { success = true, data = empresas.Select(e => new { ruc = e.Ruc, completa = e.Completa, nombre = nombres.TryGetValue(e.Ruc, out var n) ? n : null }) });
    }

    [HttpGet("historial")]
    public async Task<IActionResult> Historial([FromQuery] int top = 100, CancellationToken cancellationToken = default)
    {
        if (!await TieneAccesoAsync(cancellationToken)) return Forbid();
        return Ok(new { success = true, data = await _repository.ObtenerHistorialAsync(top, cancellationToken) });
    }

    /// <summary>Comprobantes de un periodo ya cargados en el ERP, con montos, para cotejarlos contra el SIRE. Solo lectura.</summary>
    [HttpGet("documentos-periodo")]
    public async Task<IActionResult> DocumentosPeriodo([FromQuery] string periodo, CancellationToken cancellationToken)
    {
        if (!await TieneAccesoAsync(cancellationToken)) return Forbid();

        try
        {
            return Ok(new { success = true, data = await _cxcCarga.ListarDetallePeriodoAsync(periodo, cancellationToken) });
        }
        catch (ArgumentException ex)
        {
            return BadRequest(new { success = false, message = ex.Message });
        }
        catch (Microsoft.Data.SqlClient.SqlException ex) when (ex.Number == 208)
        {
            return StatusCode(500, new { success = false, message = "Falta la tabla dbo.pt_CxcDocumentos (script Database/Finanzas/01_pt_Cxc_Cxp_Documentos.sql)." });
        }
    }

    /// <summary>
    /// Descarga el TXT del RVIE (propuesta) de un periodo tal como lo entrega SUNAT, SIN grabar nada, para cotejarlo a mano
    /// contra el SIRE. Se entrega en UTF-8 con BOM para que Excel respete las tildes.
    /// </summary>
    [HttpGet("descargar-propuesta")]
    public async Task<IActionResult> DescargarPropuesta([FromQuery] string periodo, [FromQuery] string? libro, [FromQuery] string? ruc, CancellationToken cancellationToken)
    {
        if (!await TieneAccesoAsync(cancellationToken)) return Forbid();

        try
        {
            // libro = "compras" -> RCE; cualquier otro valor (o vacio) -> ventas (RVIE).
            var per = periodo?.Trim() ?? string.Empty;
            var archivo = string.Equals(libro?.Trim(), "compras", StringComparison.OrdinalIgnoreCase)
                ? await _sire.DescargarPropuestaComprasAsync(per, ruc, cancellationToken, PtSunatSireJobScheduler.Etiqueta)
                : await _sire.DescargarPropuestaVentasAsync(per, ruc, cancellationToken, PtSunatSireJobScheduler.Etiqueta);
            var texto = System.Text.Encoding.UTF8.GetBytes(archivo.Contenido);
            var bytes = System.Text.Encoding.UTF8.GetPreamble().Concat(texto).ToArray();
            return File(bytes, "text/plain; charset=utf-8", string.IsNullOrWhiteSpace(archivo.NombreArchivo) ? $"SIRE_{archivo.Periodo}.txt" : archivo.NombreArchivo);
        }
        catch (Exception ex) when (ex is ArgumentException or InvalidOperationException or TimeoutException)
        {
            _logger.LogWarning("Descarga de propuesta SIRE fallo: {Mensaje}", ex.Message);
            return BadRequest(new { success = false, message = ex.Message });
        }
    }

    /// <summary>Resumen de ventas del año (por mes y por cliente, separado por moneda) calculado sobre CxcDocumentos. Solo lectura.</summary>
    [HttpGet("resumen-ventas")]
    public async Task<IActionResult> ResumenVentas([FromQuery] int? anio, CancellationToken cancellationToken)
    {
        if (!await TieneAccesoAsync(cancellationToken)) return Forbid();

        try
        {
            var data = await _cxcCarga.ObtenerResumenVentasAsync(anio ?? DateTime.Now.Year, cancellationToken);
            return Ok(new { success = true, data });
        }
        catch (ArgumentException ex)
        {
            return BadRequest(new { success = false, message = ex.Message });
        }
        catch (Microsoft.Data.SqlClient.SqlException ex) when (ex.Number == 208)
        {
            return StatusCode(500, new { success = false, message = "Falta la tabla dbo.pt_CxcDocumentos (script Database/Finanzas/01_pt_Cxc_Cxp_Documentos.sql)." });
        }
    }

    /// <summary>
    /// Descarga la propuesta del RCE (compras) del periodo por la API SIRE y la graba en dbo.pt_CxpDocumentos
    /// (o solo la analiza con SoloAnalizar = true). No hay carga manual de archivos.
    /// </summary>
    [HttpPost("compras/descargar")]
    public async Task<IActionResult> DescargarCompras([FromBody] SunatSireComprasRequestDto request, CancellationToken cancellationToken)
    {
        if (!await TieneAccesoAsync(cancellationToken)) return Forbid();

        // Las descargas que graban quedan en el historial (mismo formato que el job: "RUC periodo COMPRAS: ..."); las pruebas (solo analizar) no.
        var registrar = !request.SoloAnalizar;
        var etiqueta = $"{request.Ruc?.Trim()} {request.Periodo?.Trim()} COMPRAS".Trim();
        var cronometro = System.Diagnostics.Stopwatch.StartNew();
        var log = new SunatSireJobLogDto
        {
            TipoEjecucion = "MANUAL",
            Periodos = request.Periodo?.Trim() ?? string.Empty,
            Estado = "INICIADO",
            FechaInicioEjecucion = DateTimeOffset.UtcNow,
            Usuario = UsuarioActual(),
            Mensaje = $"{etiqueta}: en proceso"
        };
        long logId = 0;
        if (registrar)
        {
            try { logId = await _repository.IniciarLogAsync(log, cancellationToken); }
            catch (Exception ex) { _logger.LogWarning("No se pudo registrar el historial de compras: {Mensaje}", ex.Message); }
        }

        async Task CerrarLogAsync(string estado, string mensaje, string? error)
        {
            if (logId == 0) return;
            log.Estado = estado;
            log.FechaFinEjecucion = DateTimeOffset.UtcNow;
            log.DuracionSegundos = (int)cronometro.Elapsed.TotalSeconds;
            log.Mensaje = mensaje.Length > 1000 ? mensaje[..1000] : mensaje;
            log.DetalleError = error;
            try { await _repository.FinalizarLogAsync(logId, log, CancellationToken.None); }
            catch (Exception ex) { _logger.LogWarning("No se pudo cerrar el historial de compras: {Mensaje}", ex.Message); }
        }

        try
        {
            var archivo = await _sire.DescargarPropuestaComprasAsync(request.Periodo?.Trim() ?? string.Empty, request.Ruc, cancellationToken, PtSunatSireJobScheduler.Etiqueta);
            var data = await _cxpCompras.CargarAsync(new CxcCargaSireRequestDto
            {
                NombreArchivo = $"SIRE_RCE_{archivo.Periodo}_{archivo.NumTicket}.txt",
                Contenido = archivo.Contenido,
                SoloAnalizar = request.SoloAnalizar
            }, UsuarioActual(), cancellationToken);
            log.CantidadRegistros = data.TotalFilas;
            log.CantidadNuevos = data.Insertados;
            log.CantidadExistentes = data.YaExisten + data.RepetidosEnArchivo;
            log.CantidadInvalidos = data.Invalidos;
            await CerrarLogAsync("COMPLETADO", $"{etiqueta}: {data.TotalFilas} filas, {data.Insertados} nuevas, {data.YaExisten} ya cargadas, {data.Invalidos} invalidas", null);
            return Ok(new { success = true, message = data.Mensaje, data });
        }
        catch (Exception ex) when (ex is ArgumentException or InvalidOperationException or TimeoutException)
        {
            _logger.LogWarning("Descarga SIRE compras fallo: {Mensaje}", ex.Message);
            await CerrarLogAsync("ERROR", $"{etiqueta}: fallo", $"{etiqueta}: {ex.Message}");
            return BadRequest(new { success = false, message = ex.Message });
        }
        catch (Microsoft.Data.SqlClient.SqlException ex) when (ex.Number == 208)
        {
            await CerrarLogAsync("ERROR", $"{etiqueta}: fallo", $"{etiqueta}: falta la tabla dbo.pt_CxpDocumentos (script Database/Finanzas/01_pt_Cxc_Cxp_Documentos.sql).");
            return StatusCode(500, new { success = false, message = "Falta la tabla dbo.pt_CxpDocumentos (script Database/Finanzas/01_pt_Cxc_Cxp_Documentos.sql)." });
        }
    }

    /// <summary>Resumen de compras del año por mes y por proveedor, separado por moneda (equivalente en soles con el TC del registro, en columna aparte).</summary>
    [HttpGet("compras/resumen")]
    public async Task<IActionResult> ResumenCompras([FromQuery] int? anio, [FromQuery] string? declaracion, CancellationToken cancellationToken)
    {
        if (!await TieneAccesoAsync(cancellationToken)) return Forbid();
        try
        {
            var data = await _cxpCompras.ObtenerResumenAsync(anio ?? DateTime.Now.Year, declaracion, cancellationToken);
            return Ok(new { success = true, data });
        }
        catch (ArgumentException ex)
        {
            return BadRequest(new { success = false, message = ex.Message });
        }
        catch (Microsoft.Data.SqlClient.SqlException ex) when (ex.Number == 208)
        {
            return StatusCode(500, new { success = false, message = "Falta la tabla dbo.pt_CxpDocumentos (script Database/Finanzas/01_pt_Cxc_Cxp_Documentos.sql)." });
        }
    }

    /// <summary>Detalle de comprobantes de compra de un periodo yyyyMM.</summary>
    [HttpGet("compras/documentos-periodo")]
    public async Task<IActionResult> DocumentosCompras([FromQuery] string periodo, CancellationToken cancellationToken)
    {
        if (!await TieneAccesoAsync(cancellationToken)) return Forbid();
        try
        {
            var data = await _cxpCompras.ListarDetallePeriodoAsync(periodo, cancellationToken);
            return Ok(new { success = true, data });
        }
        catch (ArgumentException ex)
        {
            return BadRequest(new { success = false, message = ex.Message });
        }
        catch (Microsoft.Data.SqlClient.SqlException ex) when (ex.Number == 207)
        {
            return StatusCode(500, new { success = false, message = "Falta ejecutar el script Database/Finanzas/01_pt_Cxc_Cxp_Documentos.sql (columnas de declaracion de pt_CxpDocumentos)." });
        }
        catch (Microsoft.Data.SqlClient.SqlException ex) when (ex.Number == 208)
        {
            return StatusCode(500, new { success = false, message = "Falta la tabla dbo.pt_CxpDocumentos (script Database/Finanzas/01_pt_Cxc_Cxp_Documentos.sql)." });
        }
    }

    /// <summary>Todos los documentos de compra pendientes de declarar, sea cual sea el periodo.</summary>
    [HttpGet("compras/documentos-pendientes")]
    public async Task<IActionResult> DocumentosPendientesDeclaracion(CancellationToken cancellationToken)
    {
        if (!await TieneAccesoAsync(cancellationToken)) return Forbid();
        try
        {
            var data = await _cxpCompras.ListarPendientesDeclaracionAsync(cancellationToken);
            return Ok(new { success = true, data });
        }
        catch (Microsoft.Data.SqlClient.SqlException ex) when (ex.Number is 207 or 208)
        {
            return StatusCode(500, new { success = false, message = "Falta ejecutar el script Database/Finanzas/01_pt_Cxc_Cxp_Documentos.sql (tabla y columnas de pt_CxpDocumentos)." });
        }
    }

    /// <summary>Marca o desmarca documentos de compra como declarados ante SUNAT (individual o masivo), con su periodo de declaracion (yyyyMM).</summary>
    [HttpPost("compras/declaracion")]
    public async Task<IActionResult> DeclararCompras([FromBody] CxpDeclaracionRequestDto request, CancellationToken cancellationToken)
    {
        if (!await TieneAccesoAsync(cancellationToken)) return Forbid();
        try
        {
            var data = await _cxpCompras.MarcarDeclaracionAsync(request, UsuarioActual(), cancellationToken);
            return Ok(new { success = true, message = data.Mensaje, data });
        }
        catch (ArgumentException ex)
        {
            return BadRequest(new { success = false, message = ex.Message });
        }
        catch (Microsoft.Data.SqlClient.SqlException ex) when (ex.Number is 207 or 208 or 547)
        {
            return StatusCode(500, new { success = false, message = "Falta ejecutar el script Database/Finanzas/01_pt_Cxc_Cxp_Documentos.sql (columnas de declaracion de pt_CxpDocumentos)." });
        }
    }

    /// <summary>Importa la lista de documentos pendientes de declarar: quedan pendientes (con observacion) y el resto hasta PeriodoHasta pasa a declarado con el mes de su documento.</summary>
    [HttpPost("compras/declaracion-importar")]
    public async Task<IActionResult> ImportarPendientesDeclaracion([FromBody] CxpImportarPendientesRequestDto request, CancellationToken cancellationToken)
    {
        // Solo rol 4 (ADMIN) o 5 (SISTEMAS): la importacion cambia masivamente el estado de declaracion.
        if (!EsAdmin()) return Forbid();
        if (!await TieneAccesoAsync(cancellationToken)) return Forbid();
        try
        {
            var data = await _cxpCompras.ImportarPendientesDeclaracionAsync(request, UsuarioActual(), cancellationToken);
            return Ok(new { success = true, message = data.Mensaje, data });
        }
        catch (ArgumentException ex)
        {
            return BadRequest(new { success = false, message = ex.Message });
        }
        catch (Microsoft.Data.SqlClient.SqlException ex) when (ex.Number is 207 or 208 or 547)
        {
            return StatusCode(500, new { success = false, message = "Falta ejecutar el script Database/Finanzas/01_pt_Cxc_Cxp_Documentos.sql (columnas de declaracion de pt_CxpDocumentos)." });
        }
    }

    /// <summary>Prueba: descarga la propuesta del periodo y la ANALIZA con la carga SIRE (SoloAnalizar = true): no graba nada.</summary>
    [HttpPost("probar-ventas")]
    public async Task<IActionResult> ProbarVentas([FromBody] SunatSireProbarRequestDto request, CancellationToken cancellationToken)
    {
        if (!await TieneAccesoAsync(cancellationToken)) return Forbid();

        try
        {
            var archivo = await _sire.DescargarPropuestaVentasAsync(request.Periodo?.Trim() ?? string.Empty, request.Ruc, cancellationToken, PtSunatSireJobScheduler.Etiqueta);
            var analisis = await _cxcCarga.CargarSireAsync(new CxcCargaSireRequestDto
            {
                NombreArchivo = $"SIRE_API_{archivo.Periodo}_{archivo.NumTicket}.txt",
                Contenido = archivo.Contenido,
                SoloAnalizar = true
            }, UsuarioActual(), cancellationToken);

            return Ok(new
            {
                success = true,
                message = "Prueba correcta. No se grabo nada (solo analisis).",
                data = new
                {
                    archivo.Periodo,
                    archivo.NumTicket,
                    archivo.NombreArchivo,
                    analisis.TotalFilas,
                    analisis.Nuevos,
                    analisis.YaExisten,
                    analisis.RepetidosEnArchivo,
                    analisis.Invalidos,
                    muestra = analisis.Filas.Take(5),
                    // Listado compacto completo (CAR SUNAT;total;moneda) para comparar contra un archivo bajado a mano del portal.
                    claves = analisis.Filas.Select(f => $"{f.CarSunat};{f.TotalCp.ToString(System.Globalization.CultureInfo.InvariantCulture)};{f.Moneda}")
                }
            });
        }
        catch (Exception ex) when (ex is ArgumentException or InvalidOperationException or TimeoutException)
        {
            _logger.LogWarning("Prueba SIRE ventas fallo: {Mensaje}", ex.Message);
            return BadRequest(new { success = false, message = ex.Message });
        }
    }

    private static bool PeriodoValido(string periodo) => Regex.IsMatch(periodo, @"^\d{4}(0[1-9]|1[0-2])$");

    private bool EsAdmin() => int.TryParse(User.FindFirstValue("IdRol"), out var idRol) && idRol is 4 or 5;

    private string UsuarioActual() =>
        User.FindFirstValue("IdUsuario")
        ?? User.FindFirstValue(ClaimTypes.Name)
        ?? User.Identity?.Name
        ?? "SISTEMA";

    /// <summary>Acceso: unicamente usuarios con la ruta /mantenimiento/sistemas/sire_pt en su menu. Cache 2 min por usuario.</summary>
    private async Task<bool> TieneAccesoAsync(CancellationToken cancellationToken)
    {
        static bool EsRuta(MenuDto o) =>
            o.Ruta?.Trim().TrimEnd('/') is { } ruta
            && (string.Equals(ruta, RutaMenu, StringComparison.OrdinalIgnoreCase) || ruta.StartsWith(RutaMenu + "/", StringComparison.OrdinalIgnoreCase));

        var usuario = UsuarioActual();
        var clave = $"sunatsirept:acceso:{usuario.ToUpperInvariant()}";
        if (_cache.TryGetValue(clave, out bool permitido)) return permitido;

        // SOLO con la pantalla SIRE_PT asignada en el menu del usuario (sin atajo por rol administrativo): son datos reservados de T&S.
        permitido = (await _menus.ListarMenuDinamicoAsync(usuario, null, null)).Any(EsRuta)
                    || (await _menus.ListarPorUsuarioAsync(usuario)).Any(EsRuta);

        _cache.Set(clave, permitido, TimeSpan.FromMinutes(2));
        return permitido;
    }
}
