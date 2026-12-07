using CjERP.Application.DTOs;

namespace CjERP.Application.Interfaces.Services;

/// <summary>Planta (migracion de FrmPlanta): solicitud y seguimiento de materiales de planta. Todo acceso a datos va por stored procedure (Database/Planta).</summary>
public interface IPlantaService
{
    Task<IEnumerable<PlantaCatalogoDto>> ListarCatalogosAsync(CancellationToken cancellationToken = default);

    Task<IEnumerable<PlantaLineaDto>> ConsultarAsync(PlantaConsultaDto consulta, CancellationToken cancellationToken = default);

    Task<IEnumerable<PlantaAnexoDto>> ListarAnexosAsync(string nroSolicitud, string posicion, CancellationToken cancellationToken = default);

    Task<IEnumerable<PlantaOrdenCompraDto>> ListarOrdenesCompraAsync(
        string? idSite, int? correSite, string? tipoTrabajo, string? texto, CancellationToken cancellationToken = default);

    Task<PlantaSolicitudResultDto> RegistrarSolicitudAsync(
        PlantaSolicitudRegistrarDto request, string usuario, int? idSolicitante, int? idEmpleadoCj, CancellationToken cancellationToken = default);

    Task<PlantaProcesadasDto> ActualizarLineasAsync(
        PlantaLineaActualizarDto request, string usuario, int? idEmpleadoCj, CancellationToken cancellationToken = default);

    Task<PlantaProcesadasDto> GrabarEtapaAsync(
        PlantaEtapaGrabarDto request, string usuario, int? idEmpleadoCj, CancellationToken cancellationToken = default);

    Task<PlantaProcesadasDto> RechazarAsync(
        PlantaRechazarDto request, string usuario, int? idEmpleadoCj, CancellationToken cancellationToken = default);

    Task<PlantaMaterialResultDto> GuardarMaterialAsync(
        PlantaMaterialGuardarDto request, string usuario, CancellationToken cancellationToken = default);

    Task<IEnumerable<PlantaDashboardFilaDto>> ObtenerDashboardAsync(DateTime? desde, DateTime? hasta, CancellationToken cancellationToken = default);
}
