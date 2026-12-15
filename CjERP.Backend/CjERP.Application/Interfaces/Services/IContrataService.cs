using CjERP.Application.DTOs;

namespace CjERP.Application.Interfaces.Services;

/// <summary>
/// Contratas: personas (dbo.ContrataPersona), contratistas (dbo.ContrataContratista) y registro mensual
/// (dbo.ContrataPeriodo). Tablas propias: NO usan Constante ni EmpleadoCj (Database/Mantenimiento/12).
/// Errores de negocio: InvalidOperationException.
/// </summary>
public interface IContrataService
{
    Task<IReadOnlyList<ContrataPersonaDto>> ListarPersonasAsync(bool soloActivas, CancellationToken ct = default);
    Task<ContrataPersonaDto?> ObtenerPersonaAsync(int idContrata, CancellationToken ct = default);
    Task<ContrataPersonaDto> CrearPersonaAsync(ContrataPersonaGuardarDto request, string usuario, CancellationToken ct = default);
    Task<ContrataPersonaDto?> ActualizarPersonaAsync(int idContrata, ContrataPersonaGuardarDto request, string usuario, CancellationToken ct = default);
    Task<bool> DarBajaPersonaAsync(int idContrata, string usuario, CancellationToken ct = default);

    Task<IReadOnlyList<ContrataContratistaDto>> ListarContratistasAsync(bool soloActivos, CancellationToken ct = default);
    Task<ContrataContratistaDto> CrearContratistaAsync(ContrataContratistaGuardarDto request, string usuario, CancellationToken ct = default);
    Task<ContrataContratistaDto?> ActualizarContratistaAsync(int idContratista, ContrataContratistaGuardarDto request, string usuario, CancellationToken ct = default);
    Task<bool> DarBajaContratistaAsync(int idContratista, string usuario, CancellationToken ct = default);

    Task<IReadOnlyList<ContrataPeriodoDto>> ListarPeriodoAsync(int periodo, CancellationToken ct = default);
    Task GuardarPeriodoAsync(ContrataPeriodoGuardarDto request, string usuario, CancellationToken ct = default);
    Task<bool> QuitarDelPeriodoAsync(int periodo, int idContrata, string usuario, CancellationToken ct = default);

    /// <summary>Copia las filas de <paramref name="origen"/> que aún no existen en <paramref name="destino"/> (solo personas activas). Devuelve cuántas copió.</summary>
    Task<int> CopiarPeriodoAsync(int origen, int destino, string usuario, CancellationToken ct = default);

    /// <summary>Reactiva una contrata dada de baja (en lugar de crear otra con el mismo documento).</summary>
    Task<ContrataPersonaDto?> ReactivarPersonaAsync(int idContrata, string usuario, CancellationToken ct = default);

    /// <summary>
    /// Alarga la vigencia de una contrata activa hasta el periodo indicado (yyyyMM): crea los meses faltantes
    /// copiando los datos de su último registro mensual. Devuelve cuántos meses agregó.
    /// </summary>
    Task<int> AmpliarVigenciaAsync(int idContrata, int hasta, string usuario, CancellationToken ct = default);
}
