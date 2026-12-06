namespace CjERP.Application.Interfaces.Repositories;

/// <summary>
/// Acceso a datos de la app móvil de asistencia (trabajadores de campo). Reutiliza los SP del sistema actual
/// (sp_Asistencia_ListarMes, sp_Asistencia_Marcar, sp_CargarListadoDiario, sp_Constante_Oficinas) y las tablas de tracking.
/// Las filas se devuelven como diccionarios para conservar los nombres de columna tal cual los entregan los SP.
/// </summary>
public interface IMobileAsistenciaRepository
{
    Task<IReadOnlyList<IDictionary<string, object?>>> ListarMesAsync(int idEmpleado, DateTime? fechaAsistencia, CancellationToken ct = default);

    /// <summary>EmpleadoCj.IdActivo (NULL = activo, como en Contratos). null si no existe la fila del empleado.</summary>
    Task<bool?> EmpleadoActivoAsync(int idEmpleadoCj, CancellationToken ct = default);

    Task<MobileAsistenciaMarcaResultado> MarcarAsync(MobileAsistenciaMarcaComando comando, CancellationToken ct = default);

    /// <summary>Actualiza Hora/Latitud/Longitud (o HoraSalida y coordenadas de salida) del registro principal del día, como hacía el backend Node.</summary>
    Task<int> ActualizarRegistroPrincipalAsync(int idEmpleado, DateTime fechaAsistencia, DateTime horaLima, decimal? lat, decimal? lon, bool esSalida, CancellationToken ct = default);

    Task<IReadOnlyList<IDictionary<string, object?>>> ListadoDiarioAsync(string usuarioCre, CancellationToken ct = default);

    Task<IReadOnlyList<IDictionary<string, object?>>> ConstanteOficinasAsync(CancellationToken ct = default);

    Task<MobileTrackingSesionResultado> IniciarSesionTrackingAsync(MobileTrackingInicio inicio, CancellationToken ct = default);

    Task<int> GuardarPuntosTrackingAsync(long sesionId, IReadOnlyList<MobileTrackingPunto> puntos, CancellationToken ct = default);

    /// <summary>Cierra la sesión indicada o, si no se indica, la activa del empleado (o la última del día).</summary>
    Task<MobileTrackingCierreResultado> CerrarSesionTrackingAsync(MobileTrackingCierre cierre, CancellationToken ct = default);
}

public sealed record MobileAsistenciaMarcaComando(
    int IdEmpleado,
    bool EsSalida,
    decimal? Latitud,
    decimal? Longitud,
    string? Comentario,
    int EstadoMarcacion,
    int EstadoSalida,
    string? Imagen);

/// <summary>Registrada = el SP devolvió filas o afectó registros.</summary>
public sealed record MobileAsistenciaMarcaResultado(bool Registrada, int FilasDevueltas, int FilasAfectadas);

public sealed record MobileTrackingInicio(
    string CodEmp,
    int? UsuarioAct,
    DateTime FechaAsistencia,
    string? Plataforma,
    decimal? LatitudIngreso,
    decimal? LongitudIngreso,
    decimal? AccuracyIngreso);

public sealed record MobileTrackingSesionResultado(long? SessionId, bool Reutilizada);

public sealed record MobileTrackingPunto(
    DateTime FechaHora,
    decimal Latitud,
    decimal Longitud,
    decimal? Accuracy,
    decimal? Speed,
    decimal? Heading,
    string? Source);

public sealed record MobileTrackingCierre(
    long? SessionId,
    string CodEmp,
    DateTime FechaHoy,
    decimal? LatitudSalida,
    decimal? LongitudSalida,
    decimal? AccuracySalida);

public sealed record MobileTrackingCierreResultado(bool Actualizada, long? SessionId);
