using System.Threading;
using System.Threading.Tasks;
using CjERP.Application.DTOs;

namespace CjERP.Application.Interfaces.Services
{
    /// <summary>
    /// Resultado de una consulta de pagos_v3 con datos de diagnostico de la cache del servidor.
    /// </summary>
    public sealed class PagosV3CachedResult<T>
    {
        public T Data { get; set; } = default!;
        /// <summary>HIT = cache, SHARED = esperó una ejecución en curso de otro usuario, MISS = ejecutó SQL.</summary>
        public string Origen { get; set; } = "MISS";
        public long ElapsedMs { get; set; }
    }

    public sealed class PagosV3KpisDto
    {
        public int Aprobar { get; set; }
        public int Reaprobar { get; set; }
        public int Hormiga { get; set; }
        public int Observadas { get; set; }
        public int Resumen { get; set; }
    }

    /// <summary>
    /// Cache compartida entre usuarios (en memoria del servidor) para las consultas de solo lectura de pagos_v3:
    /// conteos de bandejas y suma por responsable. Deduplica ejecuciones simultaneas y limita la concurrencia SQL.
    /// </summary>
    public interface IPagosV3ConsultaCache
    {
        Task<PagosV3CachedResult<PagosV3KpisDto>> ObtenerKpisAsync(
            string? fechaInicio, string? fechaFin, string? idEmpleado, string? idCargo, CancellationToken cancellationToken);

        Task<PagosV3CachedResult<PlanillaConsultaEstadosResponseDto>> ObtenerSumaResponsableAsync(
            string estados, string? fechaInicio, string? fechaFin, string? idEmpleado, string? idCargo, CancellationToken cancellationToken);

        /// <summary>Descarta KPIs y sumas guardados (llamar tras aprobar, observar, rechazar o cambiar estado).</summary>
        void Invalidar();
    }
}
