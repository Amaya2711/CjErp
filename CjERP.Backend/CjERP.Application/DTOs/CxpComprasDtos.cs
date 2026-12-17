namespace CjERP.Application.DTOs;

/// <summary>Una fila del archivo de compras (RCE) analizada. Estado: NUEVO | YA_EXISTE | REPETIDO_EN_ARCHIVO | INVALIDO.</summary>
public sealed class CxpCargaFilaDto
{
    public int Linea { get; set; }
    public string Estado { get; set; } = string.Empty;
    public string? Motivo { get; set; }
    /// <summary>Observaciones que no impiden grabar (descuadre de montos, fecha 01/01/0001, texto con entidades HTML, etc.).</summary>
    public string? Advertencia { get; set; }
    public string CarSunat { get; set; } = string.Empty;
    public string? RucComprador { get; set; }
    public DateTime? FechaEmision { get; set; }
    public string? TipoCp { get; set; }
    public string? SerieCp { get; set; }
    public string? NroCp { get; set; }
    public string? NroDocProveedor { get; set; }
    public string? RazonSocialProveedor { get; set; }
    public string? Moneda { get; set; }
    public decimal? TipoCambio { get; set; }
    public decimal TotalCp { get; set; }
}

/// <summary>Total del archivo por empresa compradora y moneda (nunca se suman monedas distintas).</summary>
public sealed class CxpCargaTotalDto
{
    public string RucComprador { get; set; } = string.Empty;
    public string Moneda { get; set; } = string.Empty;
    public int Comprobantes { get; set; }
    public decimal Total { get; set; }
}

public sealed class CxpCargaResponseDto
{
    public bool SoloAnalizar { get; set; }
    public bool Grabado { get; set; }
    public int TotalFilas { get; set; }
    public int Nuevos { get; set; }
    public int YaExisten { get; set; }
    public int RepetidosEnArchivo { get; set; }
    public int Invalidos { get; set; }
    public int Insertados { get; set; }
    public int ConAdvertencia { get; set; }
    public List<string> Periodos { get; set; } = new();
    public List<string> RucsComprador { get; set; } = new();
    public List<CxpCargaTotalDto> Totales { get; set; } = new();
    public string Mensaje { get; set; } = string.Empty;
    public List<CxpCargaFilaDto> Filas { get; set; } = new();
}

/// <summary>
/// Montos de compras en la moneda REAL del comprobante. BaseGravada = DG+DGNG+DNG; NoGravado = valor de adquisiciones no gravadas;
/// Igv = IGV de los tres; Otros = ISC, ICBPER y otros tributos (diferencia hasta el total).
/// TotalSoles = equivalente en soles con el tipo de cambio de cada registro (columna aparte; null si hay registros sin tipo de cambio).
/// </summary>
public class CxpResumenMontosDto
{
    public string Moneda { get; set; } = string.Empty;
    public string Empresa { get; set; } = "SIN CLASIFICAR";
    public int Comprobantes { get; set; }
    public decimal BaseGravada { get; set; }
    public decimal NoGravado { get; set; }
    public decimal Igv { get; set; }
    public decimal Otros { get; set; }
    public decimal Total { get; set; }
    public decimal? TotalSoles { get; set; }
}

public sealed class CxpResumenMesDto : CxpResumenMontosDto
{
    public string Periodo { get; set; } = string.Empty;
}

public sealed class CxpResumenProveedorDto : CxpResumenMontosDto
{
    public string Periodo { get; set; } = string.Empty;
    public string NroDocProveedor { get; set; } = string.Empty;
    public string RazonSocialProveedor { get; set; } = string.Empty;
}

public sealed class CxpResumenDto
{
    public int Anio { get; set; }
    public DateTime? UltimaCarga { get; set; }
    public List<CxpResumenMesDto> Meses { get; set; } = new();
    public List<CxpResumenProveedorDto> Proveedores { get; set; } = new();
}

/// <summary>Comprobante de compra cargado, con su moneda real y el equivalente en soles (TC del registro) en columna aparte.</summary>
public sealed class CxpDocumentoDetalleDto
{
    public string CarSunat { get; set; } = string.Empty;
    public string? Periodo { get; set; }
    public string Empresa { get; set; } = "SIN CLASIFICAR";
    public string? RucComprador { get; set; }
    public DateTime? FechaEmision { get; set; }
    public DateTime? FechaVencimiento { get; set; }
    public string? TipoCp { get; set; }
    public string? SerieCp { get; set; }
    public string? NroCp { get; set; }
    public string? NroDocProveedor { get; set; }
    public string? RazonSocialProveedor { get; set; }
    public decimal BaseGravada { get; set; }
    public decimal NoGravado { get; set; }
    public decimal Igv { get; set; }
    public decimal Otros { get; set; }
    public decimal Total { get; set; }
    public string? Moneda { get; set; }
    public decimal? TipoCambio { get; set; }
    public decimal? TotalSoles { get; set; }
    public string? EstadoComprobante { get; set; }
    public string? ArchivoOrigen { get; set; }
    public DateTime FechaCarga { get; set; }
    /// <summary>true = ya declarado ante SUNAT.</summary>
    public bool Declarada { get; set; }
    /// <summary>Mes-año (yyyyMM) en que se declaro el documento.</summary>
    public string? PeriodoDeclaracion { get; set; }
    public DateTime? FechaDeclaracion { get; set; }
    public string? UsuarioDeclaracion { get; set; }
    /// <summary>Nota visible sobre la declaracion (p. ej. ANULADO, RECHAZADO, PAGADO).</summary>
    public string? ObservacionDeclaracion { get; set; }
}

/// <summary>Documento de compra identificado por su clave unica (empresa compradora + CAR SUNAT).</summary>
public sealed class CxpDocumentoClaveDto
{
    public string RucComprador { get; set; } = string.Empty;
    public string CarSunat { get; set; } = string.Empty;
}

/// <summary>Marca (Declarada = true, con PeriodoDeclaracion) o desmarca (Declarada = false) documentos como declarados ante SUNAT.</summary>
public sealed class CxpDeclaracionRequestDto
{
    public List<CxpDocumentoClaveDto> Documentos { get; set; } = new();
    public bool Declarada { get; set; } = true;
    /// <summary>yyyyMM; obligatorio al declarar.</summary>
    public string? PeriodoDeclaracion { get; set; }
}

public sealed class CxpDeclaracionResultadoDto
{
    public int Solicitados { get; set; }
    public int Actualizados { get; set; }
    public int SinCambio { get; set; }
    public string Mensaje { get; set; } = string.Empty;
}

/// <summary>Fila de la lista de pendientes de declarar (copiada del Excel de control).</summary>
public sealed class CxpPendienteFilaDto
{
    public string? RucComprador { get; set; }
    public string? CarSunat { get; set; }
    public string? TipoCp { get; set; }
    public string? SerieCp { get; set; }
    public string? NroCp { get; set; }
    public string? NroDocProveedor { get; set; }
    public string? Periodo { get; set; }
    public string? Observacion { get; set; }
}

/// <summary>
/// Importa la lista de documentos PENDIENTES de declarar: los de la lista quedan pendientes (con su observacion) y el resto de los documentos
/// de esas empresas hasta PeriodoHasta pasa a declarado con PeriodoDeclaracion = mes del propio documento.
/// </summary>
public sealed class CxpImportarPendientesRequestDto
{
    public List<CxpPendienteFilaDto> Filas { get; set; } = new();
    /// <summary>true = solo informe, no graba.</summary>
    public bool SoloAnalizar { get; set; } = true;
    /// <summary>yyyyMM; por defecto el mayor periodo de la lista.</summary>
    public string? PeriodoHasta { get; set; }
}

public sealed class CxpImportarPendientesResultadoDto
{
    public int Recibidas { get; set; }
    public int Encontradas { get; set; }
    public int PorCarSunat { get; set; }
    public int PorSerieNumero { get; set; }
    /// <summary>Estaban declaradas y pasan a pendientes.</summary>
    public int RevertidasAPendiente { get; set; }
    public int YaPendientes { get; set; }
    /// <summary>Documentos pendientes que pasan a declarados (no estan en la lista, periodo <= PeriodoHasta).</summary>
    public int ADeclarar { get; set; }
    public string? PeriodoHasta { get; set; }
    public List<string> RucEmpresas { get; set; } = new();
    public List<string> NoEncontradas { get; set; } = new();
    public bool Grabado { get; set; }
    public string Mensaje { get; set; } = string.Empty;
}
