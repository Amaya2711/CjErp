namespace CjERP.Application.DTOs;

/// <summary>Fila de dbo.PagoWhatsappLog (un recibo avisado o intentado) con datos del recibo para el monitor.</summary>
public sealed class PagoWhatsappLogDto
{
    public long Id { get; set; }
    public int Correlativo { get; set; }
    public int? IdSolicitante { get; set; }
    public string? Solicitante { get; set; }
    public string? Telefono { get; set; }
    public string Estado { get; set; } = string.Empty;
    public string? Mensaje { get; set; }
    public string? Plantilla { get; set; }
    public DateTime FechaCreacion { get; set; }
    public decimal? TotalPagar { get; set; }
    public string? Moneda { get; set; }
}

/// <summary>Parametros del job de resumen diario/aviso de pagos por WhatsApp (solo lectura, sin secretos).</summary>
public sealed class PagoWhatsappMonitorConfigDto
{
    public bool ResumenActivo { get; set; }
    public string Hora { get; set; } = string.Empty;
    public string PlantillaAviso { get; set; } = string.Empty;
    public string PlantillaResumen { get; set; } = string.Empty;
    public bool LogDisponible { get; set; }
}
