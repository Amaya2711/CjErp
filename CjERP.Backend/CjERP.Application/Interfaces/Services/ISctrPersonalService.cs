using CjERP.Application.DTOs;

namespace CjERP.Application.Interfaces.Services;

/// <summary>
/// SCTR - personal asegurable. El maestro es dbo.EmpleadoCj (IdCargo 50 propio, 51 externo, 52 contrata);
/// no existe maestro propio de personas. Detalle: AGENTS.md (sección SCTR) y Database/Recursoshumanos/13-18.
/// </summary>
public interface ISctrPersonalService
{
    Task<SctrBuscarDocumentoResultDto> BuscarDocumentoAsync(string nroDocumento, CancellationToken cancellationToken = default);

    Task<IReadOnlyList<SctrPersonalDto>> ListarAsync(string? tipoPersonal, bool soloVigentes, string? busqueda, CancellationToken cancellationToken = default);

    Task<SctrPersonalDto?> ObtenerAsync(int idEmpleado, CancellationToken cancellationToken = default);

    Task<IReadOnlyList<IReadOnlyDictionary<string, object?>>> ConsultarDuplicadosAsync(string? nroDocumento, CancellationToken cancellationToken = default);

    /// <summary>Solicitudes, pólizas, descuentos e incidencias (4 conjuntos, claves camelCase).</summary>
    Task<IReadOnlyList<IReadOnlyList<IReadOnlyDictionary<string, object?>>>> ConsultarHistorialAsync(int idEmpleado, CancellationToken cancellationToken = default);

    Task<IReadOnlyList<IReadOnlyDictionary<string, object?>>> ConsultarCoberturaAsync(int idEmpleado, DateTime desde, DateTime hasta, CancellationToken cancellationToken = default);

    /// <summary>Documentos de identidad y de póliza (2 conjuntos, claves camelCase).</summary>
    Task<IReadOnlyList<IReadOnlyList<IReadOnlyDictionary<string, object?>>>> ConsultarDocumentosAsync(int idEmpleado, CancellationToken cancellationToken = default);

    /// <summary>Asignaciones laborales, historial de contratistas y proyecto/site por solicitud (3 conjuntos).</summary>
    Task<IReadOnlyList<IReadOnlyList<IReadOnlyDictionary<string, object?>>>> ConsultarAsignacionesAsync(int idEmpleado, CancellationToken cancellationToken = default);

    Task<SctrContrataRegistrarResultDto> RegistrarContrataAsync(SctrContrataRegistrarRequestDto request, string usuario, CancellationToken cancellationToken = default);

    Task<SctrAsignacionResultDto> RegistrarAsignacionAsync(int idEmpleado, SctrAsignacionRequestDto request, string usuario, CancellationToken cancellationToken = default);

    Task<SctrAsignacionResultDto> FinalizarAsignacionAsync(int idEmpleado, DateTime? fechaFin, string usuario, CancellationToken cancellationToken = default);
}
