namespace CjERP.Application.DTOs;

public sealed class SunatSireArchivoDto
{
    public string Periodo { get; set; } = string.Empty;
    public string NumTicket { get; set; } = string.Empty;
    public string NombreArchivo { get; set; } = string.Empty;
    /// <summary>Texto del TXT (separado por |) ya descomprimido.</summary>
    public string Contenido { get; set; } = string.Empty;
}

public sealed class SunatSireProbarRequestDto
{
    /// <summary>Periodo tributario yyyyMM, p. ej. 202612.</summary>
    public string Periodo { get; set; } = string.Empty;
    /// <summary>RUC de la empresa a consultar; vacío = la principal.</summary>
    public string? Ruc { get; set; }
}
