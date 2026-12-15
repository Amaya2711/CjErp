namespace CjERP.Application.DTOs;

public sealed class CxcCargaSireRequestDto
{
    public string NombreArchivo { get; set; } = string.Empty;
    public string Contenido { get; set; } = string.Empty;
    /// <summary>true = solo analiza y no graba; false = graba unicamente los registros nuevos.</summary>
    public bool SoloAnalizar { get; set; } = true;
}

public sealed class CxcCargaSireFilaDto
{
    public int Linea { get; set; }
    /// <summary>NUEVO | YA_EXISTE | REPETIDO_EN_ARCHIVO | INVALIDO</summary>
    public string Estado { get; set; } = string.Empty;
    public string? Motivo { get; set; }
    public string CarSunat { get; set; } = string.Empty;
    public DateTime? FechaEmision { get; set; }
    public string? TipoCp { get; set; }
    public string? SerieCp { get; set; }
    public string? NroCp { get; set; }
    public string? NroDocIdentidad { get; set; }
    public string? RazonSocialCliente { get; set; }
    public string? Moneda { get; set; }
    public decimal TotalCp { get; set; }
}

public sealed class CxcCargaSireResponseDto
{
    public bool SoloAnalizar { get; set; }
    public bool Grabado { get; set; }
    public int TotalFilas { get; set; }
    public int Nuevos { get; set; }
    public int YaExisten { get; set; }
    public int RepetidosEnArchivo { get; set; }
    public int Invalidos { get; set; }
    public int Insertados { get; set; }
    public string Mensaje { get; set; } = string.Empty;
    public List<CxcCargaSireFilaDto> Filas { get; set; } = new();
}

/// <summary>
/// Resumen de ventas (RVIE) de un año, agrupado por periodo y por cliente, SIEMPRE por moneda (nunca se convierte ni se suman monedas distintas).
/// Afecto = BI gravada; Inafecto = inafecto + exonerado; Otros = lo que falta para llegar al total (exportación, ISC, ICBPER, otros tributos...).
/// </summary>
public sealed class CxcResumenVentasDto
{
    public int Anio { get; set; }
    public DateTime? UltimaCarga { get; set; }
    public List<CxcResumenVentasMesDto> Meses { get; set; } = new();
    public List<CxcResumenVentasClienteDto> Clientes { get; set; } = new();
}

public class CxcResumenVentasMontosDto
{
    public string Moneda { get; set; } = string.Empty;
    /// <summary>Empresa del grupo según dbo.SunatClienteEmpresa; 'SIN CLASIFICAR' si el RUC no está.</summary>
    public string Empresa { get; set; } = "SIN CLASIFICAR";
    public int Comprobantes { get; set; }
    public decimal Afecto { get; set; }
    public decimal Inafecto { get; set; }
    public decimal Igv { get; set; }
    public decimal Otros { get; set; }
    public decimal Total { get; set; }
}

public sealed class CxcResumenVentasMesDto : CxcResumenVentasMontosDto
{
    /// <summary>yyyyMM</summary>
    public string Periodo { get; set; } = string.Empty;
}

public sealed class CxcResumenVentasClienteDto : CxcResumenVentasMontosDto
{
    /// <summary>yyyyMM; el cliente viene por periodo para poder filtrar por mes en pantalla.</summary>
    public string Periodo { get; set; } = string.Empty;
    public string NroDocIdentidad { get; set; } = string.Empty;
    public string RazonSocialCliente { get; set; } = string.Empty;
}

/// <summary>Comprobante cargado con sus montos, para cotejar un periodo contra el registro del SIRE. Monto en la moneda real (sin convertir).</summary>
public sealed class CxcDocumentoDetalleDto
{
    public string CarSunat { get; set; } = string.Empty;
    public string? Periodo { get; set; }
    public DateTime? FechaEmision { get; set; }
    public DateTime? FechaVencimiento { get; set; }
    public string? TipoCp { get; set; }
    public string? SerieCp { get; set; }
    public string? NroCp { get; set; }
    public string? NroDocIdentidad { get; set; }
    public string? RazonSocialCliente { get; set; }
    public decimal Afecto { get; set; }
    public decimal Inafecto { get; set; }
    public decimal Igv { get; set; }
    public decimal Otros { get; set; }
    public decimal Total { get; set; }
    public string? Moneda { get; set; }
    public string Empresa { get; set; } = "SIN CLASIFICAR";
    public decimal? TipoCambio { get; set; }
    public string? EstadoComprobante { get; set; }
    public string? ArchivoOrigen { get; set; }
    public DateTime FechaCarga { get; set; }
}

public sealed class CxcDocumentoDto
{
    public int IdDocumento { get; set; }
    public string CarSunat { get; set; } = string.Empty;
    public string? Periodo { get; set; }
    public DateTime? FechaEmision { get; set; }
    public DateTime? FechaVencimiento { get; set; }
    public string? TipoCp { get; set; }
    public string? SerieCp { get; set; }
    public string? NroCp { get; set; }
    public string? NroDocIdentidad { get; set; }
    public string? RazonSocialCliente { get; set; }
    public decimal TotalCp { get; set; }
    public string? Moneda { get; set; }
    public decimal? TipoCambio { get; set; }
    public string? ArchivoOrigen { get; set; }
    public DateTime FechaCarga { get; set; }
    public string? UsuarioCarga { get; set; }
}
