namespace CjERP.Application.DTOs;

/// <summary>Personal activo (EmpleadoCj) con la boleta de pago del periodo consultado, si existe.</summary>
public class PlanillaBoletaPersonalDto
{
    public int IdEmpleado { get; set; }
    public string NombreEmpleado { get; set; } = string.Empty;
    public string NroDocumento { get; set; } = string.Empty;
    public string Empresa { get; set; } = string.Empty;
    public int? IdBoleta { get; set; }
    public decimal? NetoPagar { get; set; }
}
