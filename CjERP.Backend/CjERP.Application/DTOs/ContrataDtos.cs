namespace CjERP.Application.DTOs;

/// <summary>Persona contrata (dbo.ContrataPersona).</summary>
public sealed class ContrataPersonaDto
{
    public int IdContrata { get; set; }
    public string NombreContrata { get; set; } = string.Empty;
    public int? IdDocumento { get; set; }
    public string TipoDoc { get; set; } = string.Empty;
    public string NroDocumento { get; set; } = string.Empty;
    public string? Telefono { get; set; }
    public string? Correo { get; set; }
    public string? Direccion { get; set; }
    public int? IdEmpleadoCj { get; set; }
    public bool Estado { get; set; }
}

public sealed class ContrataPersonaGuardarDto
{
    public string NombreContrata { get; set; } = string.Empty;
    public int? IdDocumento { get; set; }
    public string NroDocumento { get; set; } = string.Empty;
    public string? Telefono { get; set; }
    public string? Correo { get; set; }
    public string? Direccion { get; set; }
    public bool Estado { get; set; } = true;
}

/// <summary>Contratista (dbo.ContrataContratista).</summary>
public sealed class ContrataContratistaDto
{
    public int IdContratista { get; set; }
    public string Nombre { get; set; } = string.Empty;
    public string? NroDocumento { get; set; }
    public string? Telefono { get; set; }
    public string? Correo { get; set; }
    public bool Estado { get; set; }
}

public sealed class ContrataContratistaGuardarDto
{
    public string Nombre { get; set; } = string.Empty;
    public string? NroDocumento { get; set; }
    public string? Telefono { get; set; }
    public string? Correo { get; set; }
    public bool Estado { get; set; } = true;
}

/// <summary>Registro mensual de una contrata (dbo.ContrataPeriodo).</summary>
public sealed class ContrataPeriodoDto
{
    public int IdContrata { get; set; }
    public int Periodo { get; set; }
    public string NombreContrata { get; set; } = string.Empty;
    public string NroDocumento { get; set; } = string.Empty;
    public int? IdContratista { get; set; }
    public string Contratista { get; set; } = string.Empty;
    public int? IdClienteCj { get; set; }
    public string Cliente { get; set; } = string.Empty;
    public string? Proyecto { get; set; }
    public string? Site { get; set; }
    public string? Observacion { get; set; }
}

public sealed class ContrataPeriodoGuardarDto
{
    public int IdContrata { get; set; }
    public int Periodo { get; set; }
    public int? IdContratista { get; set; }
    public int? IdClienteCj { get; set; }
    public string? Proyecto { get; set; }
    public string? Site { get; set; }
    public string? Observacion { get; set; }
}
