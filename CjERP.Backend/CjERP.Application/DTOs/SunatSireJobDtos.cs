namespace CjERP.Application.DTOs;

/// <summary>Configuración del job diario que descarga el RVIE (ventas) de la API SIRE de SUNAT y lo graba en dbo.CxcDocumentos.</summary>
public sealed class SunatSireJobConfigDto
{
    public string CodigoJob { get; set; } = "SUNAT_SIRE_VENTAS";
    public bool Activo { get; set; }
    public string HoraEjecucion { get; set; } = "06:00";
    public string TimeZone { get; set; } = "SA Pacific Standard Time";
    public string CronExpression { get; set; } = "0 6 * * *";
    public DateTimeOffset? UltimaEjecucion { get; set; }
    public string? UltimoEstado { get; set; }
    public int? UltimaCantidadRegistros { get; set; }
    public int? UltimaCantidadNuevos { get; set; }
    public string? Mensaje { get; set; }
    /// <summary>Solo informativo: true si las credenciales Sunat:* están cargadas en el servidor (no se muestran).</summary>
    public bool CredencialesConfiguradas { get; set; }
}

public sealed class SunatSireJobConfigUpdateDto
{
    public bool Activo { get; set; }
    public string HoraEjecucion { get; set; } = "06:00";
}

public sealed class SunatSireJobEjecutarDto
{
    /// <summary>Periodo yyyyMM opcional. Vacío = periodo actual (y el anterior durante los primeros días del mes).</summary>
    public string? Periodo { get; set; }
    /// <summary>RUC de una sola empresa; vacío = todas las configuradas.</summary>
    public string? Ruc { get; set; }
}

public sealed class SunatSireJobLogDto
{
    public long Id { get; set; }
    public string TipoEjecucion { get; set; } = string.Empty;
    public string Periodos { get; set; } = string.Empty;
    public int CantidadRegistros { get; set; }
    public int CantidadNuevos { get; set; }
    public int CantidadExistentes { get; set; }
    public int CantidadInvalidos { get; set; }
    public string Estado { get; set; } = string.Empty;
    public DateTimeOffset FechaInicioEjecucion { get; set; }
    public DateTimeOffset? FechaFinEjecucion { get; set; }
    public int DuracionSegundos { get; set; }
    public string? Usuario { get; set; }
    public string? Mensaje { get; set; }
    public string? DetalleError { get; set; }
}
