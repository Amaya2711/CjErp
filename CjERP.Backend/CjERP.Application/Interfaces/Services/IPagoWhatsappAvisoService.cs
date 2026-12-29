namespace CjERP.Application.Interfaces.Services;

/// <summary>Avisa por WhatsApp (plantilla de Meta) al solicitante que su recibo fue pagado.</summary>
public interface IPagoWhatsappAvisoService
{
    /// <summary>
    /// Envia el aviso de los recibos que pasaron a PAGADO hace poco y aun no se avisaron.
    /// Nunca lanza por un fallo de envio: lo deja en dbo.PagoWhatsappLog. Devuelve cuantos avisos se enviaron.
    /// </summary>
    Task<int> EnviarAsync(IReadOnlyCollection<int> correlativos, CancellationToken cancellationToken = default);

    /// <summary>
    /// Envia el resumen de los recibos pagados un dia (por defecto el dia anterior, hora de Lima), un mensaje por solicitante,
    /// agrupado por moneda. Omite los recibos que ya tienen un ENVIADO en dbo.PagoWhatsappLog (p. ej. los de monto alto, avisados al instante).
    /// Devuelve cuantos mensajes se enviaron.
    /// </summary>
    Task<int> EnviarResumenAsync(DateTime? dia = null, CancellationToken cancellationToken = default);

    /// <summary>Lee dbo.PagoWhatsappLog (solo lectura) para el monitor. Sin tabla devuelve lista vacia. Fechas inclusivas, por FechaCreacion.</summary>
    Task<(bool LogDisponible, IReadOnlyList<CjERP.Application.DTOs.PagoWhatsappLogDto> Filas)> ListarLogAsync(
        DateTime desde, DateTime hasta, string? estado, int top, CancellationToken cancellationToken = default);
}
