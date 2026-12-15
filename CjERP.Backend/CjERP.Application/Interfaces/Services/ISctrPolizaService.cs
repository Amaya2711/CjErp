using CjERP.Application.DTOs;

namespace CjERP.Application.Interfaces.Services;

/// <summary>
/// SCTR - pestaña Pólizas. Cobertura sobre empleados/externos (EmpleadoCj) y contratas (ContrataPersona).
/// Regla: solo se asegura a personas ACTIVAS con el DNI (frente y reverso) cargado (Database/Recursoshumanos/22).
/// Errores de negocio: InvalidOperationException.
/// </summary>
public interface ISctrPolizaService
{
    Task<IReadOnlyList<SctrPolizaDto>> ListarAsync(string? estado, CancellationToken ct = default);
    Task<SctrPolizaDto?> ObtenerAsync(int idPoliza, CancellationToken ct = default);
    Task<SctrPolizaDto> CrearAsync(SctrPolizaGuardarDto request, string usuario, CancellationToken ct = default);
    Task<SctrPolizaDto?> ActualizarAsync(int idPoliza, SctrPolizaGuardarDto request, string usuario, CancellationToken ct = default);
    Task<bool> AnularAsync(int idPoliza, string usuario, CancellationToken ct = default);

    Task<IReadOnlyList<SctrAseguradoDto>> ListarAseguradosAsync(int idPoliza, CancellationToken ct = default);
    Task<SctrAgregarAseguradosResultDto> AgregarAseguradosAsync(int idPoliza, SctrAgregarAseguradosDto request, string usuario, CancellationToken ct = default);
    Task<bool> QuitarAseguradoAsync(int idPoliza, int idSctrPolizaEmpleado, string usuario, CancellationToken ct = default);

    /// <summary>Lista general de personas ACTIVAS; excluye las ya cubiertas por <paramref name="idPoliza"/> si se indica.</summary>
    Task<IReadOnlyList<SctrAsegurableDto>> ListarAsegurablesAsync(string? tipoPersonal, string? busqueda, int? idPoliza, CancellationToken ct = default);
}
