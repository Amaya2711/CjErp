namespace CjERP.Application.DTOs;

/// <summary>Fila de dbo.vw_Sctr_PersonalAsegurable (una por empleado EmpleadoCj con IdCargo 50/51/52).</summary>
public sealed class SctrPersonalDto
{
    public int IdEmpleado { get; set; }
    public string? NombreEmpleado { get; set; }
    public int? IdTipoDocumento { get; set; }
    public string? TipoDocumento { get; set; }
    public string? NroDocumento { get; set; }
    public DateTime? FechaNacimiento { get; set; }
    public int IdCargo { get; set; }
    /// <summary>PROPIO (50) | EXTERNO (51) | CONTRATA (52).</summary>
    public string? TipoPersonal { get; set; }
    public bool? IdActivo { get; set; }
    /// <summary>Vigente = IdActivo = 1.</summary>
    public bool EsVigente { get; set; }
    public int? IdEstado { get; set; }
    public DateTime? FechaIniLaboral { get; set; }
    public DateTime? FechaFinLaboral { get; set; }
    public int? IdEmpresaCj { get; set; }
    public string? Empresa { get; set; }
    public int? IdSctrEmpleadoContrata { get; set; }
    public int? IdContratista { get; set; }
    public string? Contratista { get; set; }
    public string? RucContratista { get; set; }
    public int? IdClienteCj { get; set; }
    public string? Cliente { get; set; }
    public int? IdAreaCj { get; set; }
    public string? Area { get; set; }
    public int? IdUbicacionCj { get; set; }
    public string? Ubicacion { get; set; }
    public int? IdResponsableCj { get; set; }
    public string? Responsable { get; set; }
    public int? IdSexo { get; set; }
    public string? Telefono { get; set; }
    public string? Correo { get; set; }
    public string? Direccion { get; set; }
}

/// <summary>Fila encontrada por documento en TODA EmpleadoCj (cualquier cargo/estado).</summary>
public sealed class SctrDocumentoEncontradoDto
{
    public int IdEmpleado { get; set; }
    public string? NombreEmpleado { get; set; }
    public int IdCargo { get; set; }
    /// <summary>PROPIO | EXTERNO | CONTRATA | OTRO (cargo fuera de SCTR).</summary>
    public string? TipoPersonal { get; set; }
    public string? CargoDescripcion { get; set; }
    public int? IdTipoDocumento { get; set; }
    public string? NroDocumento { get; set; }
    public bool? IdActivo { get; set; }
    public int? IdEstado { get; set; }
    public DateTime? FechaIniLaboral { get; set; }
    public DateTime? FechaFinLaboral { get; set; }
    public string? Empresa { get; set; }
}

/// <summary>Resolución de identidad por documento (ver sp_Sctr_Empleado_BuscarDocumento).</summary>
public sealed class SctrResolucionDocumentoDto
{
    public string? NroDocumentoNormalizado { get; set; }
    /// <summary>ENCONTRADO | MULTIPLES_VIGENTES | SOLO_HISTORICO | SOLO_OTRO_CARGO | NO_EXISTE.</summary>
    public string? Resultado { get; set; }
    public int? IdEmpleadoResuelto { get; set; }
    public int TotalFilas { get; set; }
    public int VigentesSctr { get; set; }
    public int HistoricosSctr { get; set; }
    public int OtrosCargos { get; set; }
    public bool PuedeRegistrarContrata { get; set; }
    public string? Mensaje { get; set; }
}

public sealed class SctrBuscarDocumentoResultDto
{
    public SctrResolucionDocumentoDto Resolucion { get; set; } = new();
    public IReadOnlyList<SctrDocumentoEncontradoDto> Coincidencias { get; set; } = [];
}

public sealed class SctrContrataRegistrarRequestDto
{
    public string NombreEmpleado { get; set; } = string.Empty;
    public int IdDocumento { get; set; }
    public string NroDocumento { get; set; } = string.Empty;
    public DateTime? FechaNacimiento { get; set; }
    public int IdContratista { get; set; }
    public int? IdSexo { get; set; }
    public string? Telefono { get; set; }
    public string? Correo { get; set; }
    public string? Direccion { get; set; }
    public DateTime? FechaInicio { get; set; }
    public int? IdEmpresaCj { get; set; }
}

public sealed class SctrContrataRegistrarResultDto
{
    public int IdEmpleado { get; set; }
    public int IdSctrEmpleadoContrata { get; set; }
    public int IdCargo { get; set; }
    public string? TipoPersonal { get; set; }
}

public sealed class SctrAsignacionRequestDto
{
    public int IdContratista { get; set; }
    public DateTime? FechaInicio { get; set; }
}

public sealed class SctrFinalizarAsignacionRequestDto
{
    public DateTime? FechaFin { get; set; }
}

public sealed class SctrAsignacionResultDto
{
    public int? IdSctrEmpleadoContrata { get; set; }
    public int? IdAsignacionCerrada { get; set; }
    public DateTime? FechaFin { get; set; }
}
