using CjERP.Application.DTOs;

namespace CjERP.Application.Interfaces.Repositories;

public interface IBancoCorreoPagosRepository
{
    Task<BancoCorreoPagosConfigDto?> ObtenerConfiguracionAsync(CancellationToken cancellationToken = default);
    Task GuardarConfiguracionAsync(BancoCorreoPagosConfigDto configuracion, string usuario, CancellationToken cancellationToken = default);
    Task<IReadOnlyList<BancoCorreoReglaDto>> ObtenerReglasAsync(CancellationToken cancellationToken = default);
    /// <summary>Clave de acceso a la pantalla: Constante Campo = clave_banco (ValorIni). Null si no esta registrada.</summary>
    Task<string?> ObtenerClaveAccesoAsync(CancellationToken cancellationToken = default);

    Task<long> IniciarLogAsync(BancoCorreoPagosLogDto log, CancellationToken cancellationToken = default);
    Task FinalizarLogAsync(long id, BancoCorreoPagosLogDto log, CancellationToken cancellationToken = default);
    Task<IReadOnlyList<BancoCorreoPagosLogDto>> ObtenerHistorialAsync(int top, CancellationToken cancellationToken = default);
    /// <summary>Inicio de la última corrida terminada correctamente; null si aún no hay ninguna.</summary>
    Task<DateTimeOffset?> ObtenerUltimaCorridaCorrectaAsync(CancellationToken cancellationToken = default);

    /// <summary>MessageId ya registrados para correos desde la fecha dada (evita descargarlos otra vez).</summary>
    Task<ISet<string>> ObtenerMessageIdsAsync(DateTime desde, CancellationToken cancellationToken = default);

    /// <summary>
    /// Guarda el correo leído y, si trae un pago, el pago. <paramref name="pago"/> null = correo del banco que no se pudo
    /// interpretar (queda como NO_RECONOCIDO con su cuerpo para reprocesarlo). Un pago con el mismo banco y número de
    /// operación ya registrado queda como DUPLICADO y no se inserta.
    /// </summary>
    Task<BancoCorreoRegistroResultado> RegistrarAsync(
        BancoCorreoMensaje mensaje,
        string banco,
        BancoPagoParseadoDto? pago,
        string? detalle,
        long idLog,
        CancellationToken cancellationToken = default);

    Task<IReadOnlyList<BancoPagoDto>> ListarPagosAsync(BancoPagoFiltroDto filtro, CancellationToken cancellationToken = default);
    Task<IReadOnlyList<BancoCorreoLecturaDto>> ListarLecturasAsync(string? estado, int top, CancellationToken cancellationToken = default);
    Task<IReadOnlyList<BancoCorreoLecturaCuerpoDto>> ObtenerNoReconocidosAsync(int top, CancellationToken cancellationToken = default);
    /// <summary>Convierte una lectura NO_RECONOCIDO en PROCESADO con su pago (reproceso). Devuelve false si ya no aplica.</summary>
    Task<bool> PromoverLecturaAsync(long idLectura, BancoPagoParseadoDto pago, long idLog, CancellationToken cancellationToken = default);
}
