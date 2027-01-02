namespace CjERP.Application.DTOs;

/// <summary>Fila de dbo.Planilla (recibo/gasto) con los campos que toca la app móvil TI. Montos en la moneda REAL del recibo (nunca convertidos).</summary>
public sealed class TiPlanillaDto
{
    public decimal Correlativo { get; set; }
    public string IdSite { get; set; } = string.Empty;
    public int Estado { get; set; }
    public string EstadoNombre { get; set; } = string.Empty;
    public int? TipoMoneda { get; set; }
    public int? IdComprobante { get; set; }
    public decimal? Subtotal { get; set; }
    public decimal? Igv { get; set; }
    public decimal? Total { get; set; }
    public decimal? MontoRetencion { get; set; }
    public decimal? TotalPagar { get; set; }
    public int? IdTarea { get; set; }
    public string? Tarea { get; set; }
}

public sealed class TiEstadoCatalogoDto
{
    public int Codigo { get; set; }
    public string Nombre { get; set; } = string.Empty;
}

public sealed class TiPlanillaClaveDto
{
    public decimal Correlativo { get; set; }
    public string IdSite { get; set; } = string.Empty;
}

public sealed class TiCambiarEstadoRequest
{
    public List<TiPlanillaClaveDto> Items { get; set; } = new();
    public int NuevoEstado { get; set; }
    public string? Motivo { get; set; }
}

public sealed class TiCambiarEstadoItemResultadoDto
{
    public decimal Correlativo { get; set; }
    public string IdSite { get; set; } = string.Empty;
    public bool Ok { get; set; }
    public int? EstadoAnterior { get; set; }
    public string? Mensaje { get; set; }
}

public sealed class TiTareaDto
{
    public int Codigo { get; set; }
    public string Nombre { get; set; } = string.Empty;
}

public sealed class TiCrearTareaRequest
{
    public string? Nombre { get; set; }
}

/// <summary>Campos nulos = no se modifican. Motivo obligatorio. Si hay advertencias y no se confirman, no se aplica nada.</summary>
public sealed class TiModificarMontosRequest
{
    public decimal Correlativo { get; set; }
    public string IdSite { get; set; } = string.Empty;
    public decimal? Subtotal { get; set; }
    public decimal? Igv { get; set; }
    public decimal? Total { get; set; }
    public decimal? MontoRetencion { get; set; }
    public decimal? TotalPagar { get; set; }
    public string? Motivo { get; set; }
    public bool ConfirmarAdvertencias { get; set; }
}

public sealed class TiModificarMontosResultadoDto
{
    public bool Aplicado { get; set; }
    public List<string> Advertencias { get; set; } = new();
    public TiPlanillaDto? Antes { get; set; }
    public TiPlanillaDto? Despues { get; set; }
}
