using CjERP.Application.DTOs;

namespace CjERP.Application.Interfaces.Services;

/// <summary>
/// Acciones de soporte de la app móvil TI sobre datos operativos: cambio de estado de Planilla, alta de tareas (Constante TAREA) y corrección de montos.
/// Toda escritura exige motivo, corre en transacción y deja constancia en AuditoriaCambios (Modulo TI).
/// Las excepciones <see cref="InvalidOperationException"/> llevan un mensaje de negocio apto para mostrar al usuario.
/// </summary>
public interface ITiScriptsService
{
    Task<IReadOnlyList<TiPlanillaDto>> BuscarPlanillaAsync(decimal correlativo, CancellationToken ct = default);
    Task<IReadOnlyList<TiEstadoCatalogoDto>> ListarEstadosAsync(CancellationToken ct = default);
    Task<IReadOnlyList<TiCambiarEstadoItemResultadoDto>> CambiarEstadoAsync(TiCambiarEstadoRequest request, string usuario, CancellationToken ct = default);
    Task<IReadOnlyList<TiTareaDto>> ListarTareasAsync(CancellationToken ct = default);
    Task<TiTareaDto> CrearTareaAsync(string nombre, string usuario, CancellationToken ct = default);
    Task<TiModificarMontosResultadoDto> ModificarMontosAsync(TiModificarMontosRequest request, string usuario, CancellationToken ct = default);
}
