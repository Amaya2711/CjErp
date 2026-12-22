using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.Threading;
using System.Threading.Tasks;
using CjERP.Application.DTOs;
using CjERP.Application.Interfaces.Services;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

namespace CjERP.Api.Services
{
    /// <summary>Singleton. Ver <see cref="IPagosV3ConsultaCache"/>.</summary>
    public sealed class PagosV3ConsultaCache : IPagosV3ConsultaCache
    {
        private static readonly TimeSpan Ttl = TimeSpan.FromSeconds(45);
        // Maximo de consultas pesadas ejecutandose a la vez contra Planilla; el resto espera en cola
        // (evita deadlocks y timeouts cuando muchos usuarios abren la pantalla juntos).
        private const int MaxConsultasSimultaneas = 3;

        private static readonly SemaphoreSlim Semaforo = new(MaxConsultasSimultaneas, MaxConsultasSimultaneas);

        private readonly IMemoryCache _cache;
        private readonly IServiceScopeFactory _scopeFactory;
        private readonly ILogger<PagosV3ConsultaCache> _logger;
        // Ejecuciones en curso por clave: varios usuarios con la misma clave comparten una sola.
        private readonly ConcurrentDictionary<string, Lazy<Task<object>>> _enCurso = new();
        private long _version;

        public PagosV3ConsultaCache(
            IMemoryCache cache,
            IServiceScopeFactory scopeFactory,
            ILogger<PagosV3ConsultaCache> logger)
        {
            _cache = cache;
            _scopeFactory = scopeFactory;
            _logger = logger;
        }

        public void Invalidar()
        {
            Interlocked.Increment(ref _version);
        }

        public Task<PagosV3CachedResult<PagosV3KpisDto>> ObtenerKpisAsync(
            string? fechaInicio, string? fechaFin, string? idEmpleado, string? idCargo, CancellationToken cancellationToken)
        {
            // El resumen por estado solo depende de las fechas, pero los conteos de estado 7 y Aprobar
            // dependen del alcance del usuario (IdEmpleado/IdCargo): la clave los incluye.
            var clave = $"kpis|{fechaInicio}|{fechaFin}|{idEmpleado}|{idCargo}";
            return ObtenerAsync(clave, cancellationToken, async scope =>
            {
                var consultas = scope.ServiceProvider.GetRequiredService<IPlanillaConsultaService>();
                var fechas = new List<PlanillaConsultaParametroDto>();
                if (!string.IsNullOrWhiteSpace(fechaInicio)) fechas.Add(Param("FechaInicio", fechaInicio!, "date"));
                if (!string.IsNullOrWhiteSpace(fechaFin)) fechas.Add(Param("FechaFin", fechaFin!, "date"));

                var kpis = new PagosV3KpisDto();

                // 1) Resumen por estado (sin fechas: cuenta todo).
                var resumen = await consultas.ConsultarEstadosAsync(
                    new List<PlanillaConsultaParametroDto>(), "pagos-v1-resumen", null, null, null, CancellationToken.None);
                foreach (var row in resumen.Rows)
                {
                    var estado = LeerEntero(row, "Estado", "IdEstado");
                    var cantidad = LeerEntero(row, "Cantidad", "Total", "Conteo") ?? 0;
                    if (estado == 0) kpis.Aprobar = cantidad;
                    else if (estado == 6) kpis.Reaprobar = cantidad;
                    else if (estado == 10) kpis.Hormiga = cantidad;
                    else if (estado == 2) kpis.Observadas = cantidad;
                    kpis.Resumen += cantidad;
                }

                // 2) Estado 7 (observada administrativa): el resumen no lo agrupa; se suma a Observadas.
                var total7 = await ContarAsync(consultas, "7", new List<PlanillaConsultaParametroDto>(), idEmpleado, idCargo);
                kpis.Observadas += total7;
                kpis.Resumen += total7;

                // 3) Aprobar se acota por el rango de fechas del filtro.
                kpis.Aprobar = await ContarAsync(consultas, "0", fechas, idEmpleado, idCargo);
                return kpis;
            });
        }

        public Task<PagosV3CachedResult<PlanillaConsultaEstadosResponseDto>> ObtenerSumaResponsableAsync(
            string estados, string? fechaInicio, string? fechaFin, string? idEmpleado, string? idCargo, CancellationToken cancellationToken)
        {
            var clave = $"suma|{estados}|{fechaInicio}|{fechaFin}|{idEmpleado}|{idCargo}";
            return ObtenerAsync(clave, cancellationToken, async scope =>
            {
                var consultas = scope.ServiceProvider.GetRequiredService<IPlanillaConsultaService>();
                var parametros = new List<PlanillaConsultaParametroDto>
                {
                    Param("Estados", estados, "string"),
                    Param("SoloSumaResp", "true", "bool"),
                };
                if (!string.IsNullOrWhiteSpace(fechaInicio)) parametros.Add(Param("FechaInicio", fechaInicio!, "date"));
                if (!string.IsNullOrWhiteSpace(fechaFin)) parametros.Add(Param("FechaFin", fechaFin!, "date"));
                AgregarAlcance(parametros, idEmpleado, idCargo);
                return await consultas.ConsultarEstadosAsync(parametros, "pagos-v1", null, null, null, CancellationToken.None);
            });
        }

        // ---- infraestructura ----

        private async Task<PagosV3CachedResult<T>> ObtenerAsync<T>(
            string clave, CancellationToken cancellationToken, Func<IServiceScope, Task<T>> ejecutar) where T : class
        {
            var sw = Stopwatch.StartNew();
            var claveVersion = $"{Interlocked.Read(ref _version)}|{clave}";
            var cacheKey = "pagosv3|" + claveVersion;

            if (_cache.TryGetValue(cacheKey, out T? guardado) && guardado is not null)
            {
                return new PagosV3CachedResult<T> { Data = guardado, Origen = "HIT", ElapsedMs = sw.ElapsedMilliseconds };
            }

            var creada = false;
            var lazy = _enCurso.GetOrAdd(claveVersion, _ =>
            {
                creada = true;
                return new Lazy<Task<object>>(() => EjecutarAsync(cacheKey, claveVersion, ejecutar));
            });

            // El llamador puede cancelar su espera sin cancelar la ejecución compartida.
            var resultado = (T)await lazy.Value.WaitAsync(cancellationToken);
            return new PagosV3CachedResult<T>
            {
                Data = resultado,
                Origen = creada ? "MISS" : "SHARED",
                ElapsedMs = sw.ElapsedMilliseconds
            };
        }

        private async Task<object> EjecutarAsync<T>(string cacheKey, string claveVersion, Func<IServiceScope, Task<T>> ejecutar) where T : class
        {
            try
            {
                await Semaforo.WaitAsync();
                try
                {
                    // Scope propio: la ejecución no depende de la petición HTTP que la inició.
                    using var scope = _scopeFactory.CreateScope();
                    var inicio = Stopwatch.StartNew();
                    var datos = await ejecutar(scope);
                    _logger.LogInformation("[PagosV3Cache] {Clave} ejecutado en {Ms} ms", claveVersion, inicio.ElapsedMilliseconds);
                    _cache.Set(cacheKey, datos, Ttl);
                    return datos;
                }
                finally
                {
                    Semaforo.Release();
                }
            }
            finally
            {
                _enCurso.TryRemove(claveVersion, out _);
            }
        }

        private static async Task<int> ContarAsync(
            IPlanillaConsultaService consultas, string estados, List<PlanillaConsultaParametroDto> baseParams, string? idEmpleado, string? idCargo)
        {
            var parametros = new List<PlanillaConsultaParametroDto>(baseParams)
            {
                Param("ModoLiviano", "true", "bool"),
                Param("Estados", estados, "string"),
            };
            AgregarAlcance(parametros, idEmpleado, idCargo);
            // Solo interesa TotalRows: no se transfiere la grilla.
            var r = await consultas.ConsultarEstadosAsync(parametros, "pagos-v1", 1, null, null, CancellationToken.None);
            return r.TotalRows;
        }

        private static void AgregarAlcance(List<PlanillaConsultaParametroDto> parametros, string? idEmpleado, string? idCargo)
        {
            // Igual que PlanillaConsultaController: el alcance del usuario sale de sus claims.
            if (!string.IsNullOrWhiteSpace(idEmpleado)) parametros.Add(Param("IdEmpleado", idEmpleado!, "int"));
            if (!string.IsNullOrWhiteSpace(idCargo)) parametros.Add(Param("IdCargo", idCargo!, "int"));
        }

        private static PlanillaConsultaParametroDto Param(string nombre, string valor, string tipo)
            => new() { Nombre = nombre, Valor = valor, Tipo = tipo };

        private static int? LeerEntero(Dictionary<string, object?> row, params string[] nombres)
        {
            foreach (var nombre in nombres)
            {
                foreach (var par in row)
                {
                    if (string.Equals(par.Key, nombre, StringComparison.OrdinalIgnoreCase)
                        && par.Value is not null
                        && int.TryParse(Convert.ToString(par.Value, System.Globalization.CultureInfo.InvariantCulture), out var n))
                    {
                        return n;
                    }
                }
            }
            return null;
        }
    }
}
