namespace CjERP.Application.DTOs;

/// <summary>Póliza SCTR (dbo.SctrPoliza). Estado ya viene calculado: VIGENTE vencida por fecha se informa VENCIDA.</summary>
public sealed class SctrPolizaDto
{
    public int IdSctrPoliza { get; set; }
    public string TipoCobertura { get; set; } = string.Empty;
    public string Aseguradora { get; set; } = string.Empty;
    public string NroPoliza { get; set; } = string.Empty;
    public int? IdEmpresaCj { get; set; }
    public string? Empresa { get; set; }
    public DateTime VigenciaDesde { get; set; }
    public DateTime VigenciaHasta { get; set; }
    public string Estado { get; set; } = string.Empty;
    public int TotalAsegurados { get; set; }
    public string UsuarioCre { get; set; } = string.Empty;
    public DateTime FechaCre { get; set; }
}

public sealed class SctrPolizaGuardarDto
{
    public string TipoCobertura { get; set; } = string.Empty;
    public string Aseguradora { get; set; } = string.Empty;
    public string NroPoliza { get; set; } = string.Empty;
    public int? IdEmpresaCj { get; set; }
    public DateTime VigenciaDesde { get; set; }
    public DateTime VigenciaHasta { get; set; }
}

/// <summary>Persona cubierta por una póliza (empleado/externo de EmpleadoCj o contrata de ContrataPersona).</summary>
public sealed class SctrAseguradoDto
{
    public int IdSctrPolizaEmpleado { get; set; }
    public int? IdEmpleado { get; set; }
    public int? IdContrata { get; set; }
    public string TipoPersonal { get; set; } = string.Empty;
    public string Nombre { get; set; } = string.Empty;
    public string? TipoDocumento { get; set; }
    public string? NroDocumento { get; set; }
    public DateTime VigenciaDesde { get; set; }
    public DateTime VigenciaHasta { get; set; }
    public string Estado { get; set; } = string.Empty;
}

/// <summary>Fila de la lista general de asegurables (empleados, externos, contratas ACTIVOS).</summary>
public sealed class SctrAsegurableDto
{
    public string TipoPersonal { get; set; } = string.Empty;
    public int? IdEmpleado { get; set; }
    public int? IdContrata { get; set; }
    public string Nombre { get; set; } = string.Empty;
    public string? TipoDocumento { get; set; }
    public string? NroDocumento { get; set; }
    public bool TieneDniFrente { get; set; }
    public bool TieneDniReverso { get; set; }
    /// <summary>Activo y con DNI frente y reverso cargados.</summary>
    public bool PuedeAsegurarse { get; set; }
    public string? Motivo { get; set; }
    /// <summary>MES_ACTUAL | MES_ANTERIOR | SIN_POLIZA: cobertura VIGENTE que toca el mes en curso o el anterior.</summary>
    public string Cobertura { get; set; } = "SIN_POLIZA";
    public string? NroPolizaVigente { get; set; }
    public DateTime? VigenteHasta { get; set; }
}

public sealed class SctrAseguradoItemDto
{
    public int? IdEmpleado { get; set; }
    public int? IdContrata { get; set; }
}

public sealed class SctrAgregarAseguradosDto
{
    public List<SctrAseguradoItemDto> Personas { get; set; } = new();
    /// <summary>Opcional: por defecto la vigencia de la póliza.</summary>
    public DateTime? VigenciaDesde { get; set; }
    public DateTime? VigenciaHasta { get; set; }
}

public sealed class SctrAgregarAseguradosResultDto
{
    public int Agregados { get; set; }
    public List<string> Omitidos { get; set; } = new();
}
