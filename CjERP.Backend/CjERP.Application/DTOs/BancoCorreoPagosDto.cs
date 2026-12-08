namespace CjERP.Application.DTOs;

/// <summary>Configuración del job diario que lee los correos de pagos bancarios.</summary>
public sealed class BancoCorreoPagosConfigDto
{
    public string CodigoJob { get; set; } = "BANCO_CORREO_PAGOS";
    public bool Activo { get; set; }
    public string HoraEjecucion { get; set; } = "06:00";
    public string TimeZone { get; set; } = "SA Pacific Standard Time";
    public string CronExpression { get; set; } = "0 6 * * *";
    public int DiasIniciales { get; set; } = 30;
    public DateTimeOffset? UltimaEjecucion { get; set; }
    public string? UltimoEstado { get; set; }
    public string? Mensaje { get; set; }
    /// <summary>Solo informativo: si las credenciales de Gmail están cargadas en el servidor (nunca se envía su valor).</summary>
    public bool CredencialesConfiguradas { get; set; }
}

public sealed class BancoCorreoPagosConfigUpdateDto
{
    public bool Activo { get; set; }
    public string HoraEjecucion { get; set; } = "06:00";
    public int DiasIniciales { get; set; } = 30;
}

public sealed class BancoCorreoPagosEjecutarDto
{
    /// <summary>Opcional: vuelve a leer los correos entregados desde esta fecha (sirve para recuperar un periodo o hacer la carga inicial).</summary>
    public DateTime? Desde { get; set; }
    /// <summary>Opcional: ultima fecha del rango (inclusive). Requiere <see cref="Desde"/>; sin ella se lee hasta hoy.</summary>
    public DateTime? Hasta { get; set; }
}

public sealed class BancoCorreoPagosLogDto
{
    public long Id { get; set; }
    public string TipoEjecucion { get; set; } = string.Empty;
    public string Estado { get; set; } = string.Empty;
    public DateTime? DesdeFecha { get; set; }
    public int CorreosLeidos { get; set; }
    public int PagosNuevos { get; set; }
    public int Duplicados { get; set; }
    public int NoReconocidos { get; set; }
    public DateTimeOffset FechaInicioEjecucion { get; set; }
    public DateTimeOffset? FechaFinEjecucion { get; set; }
    public int DuracionSegundos { get; set; }
    public string? Usuario { get; set; }
    public string? Mensaje { get; set; }
    public string? DetalleError { get; set; }
}

/// <summary>Regla para reconocer el correo de un banco (viene de <c>BancoCorreoConfig</c>).</summary>
public sealed class BancoCorreoReglaDto
{
    public string Banco { get; set; } = string.Empty;
    /// <summary>ASUNTO o CUERPO.</summary>
    public string DondeBuscar { get; set; } = string.Empty;
    public string Patron { get; set; } = string.Empty;
}

/// <summary>Correo ya descargado, listo para clasificar e interpretar.</summary>
public sealed record BancoCorreoMensaje(
    string MessageId,
    DateTimeOffset Fecha,
    string Asunto,
    string? TextoPlano,
    string? Html);

/// <summary>Pago extraído del correo. Los montos están en la moneda real del recibo.</summary>
public sealed class BancoPagoParseadoDto
{
    public string Banco { get; set; } = string.Empty;
    public DateTime? FechaOperacion { get; set; }
    public string? NroOperacion { get; set; }
    public string? TipoOperacion { get; set; }
    public int? TipoMoneda { get; set; }
    public string? Moneda { get; set; }
    public decimal Monto { get; set; }
    public decimal? Comision { get; set; }
    public decimal? Itf { get; set; }
    public decimal? TotalCargado { get; set; }
    public string? CuentaOrigenTipo { get; set; }
    public string? CuentaOrigenNumero { get; set; }
    public string? DestinoNombre { get; set; }
    public string? DestinoCuenta { get; set; }
    public string? BeneficiarioNombre { get; set; }
    public string? BeneficiarioTelefono { get; set; }
    public string? Canal { get; set; }
    public string? Concepto { get; set; }
    /// <summary>TRANSFERENCIA | PAGO_SERVICIO | TARJETA_CREDITO | TARJETA_DEBITO | TARJETA (aun sin saber si es credito o debito).</summary>
    public string? MedioPago { get; set; }
    /// <summary>EMPRESA | PERSONAL: de quien es la cuenta o tarjeta con la que se pago.</summary>
    public string? Ambito { get; set; }
}

public sealed class BancoPagoDto
{
    public long Id { get; set; }
    public string Banco { get; set; } = string.Empty;
    public DateTime FechaPago { get; set; }
    public DateTime FechaCorreo { get; set; }
    public DateTime? FechaOperacion { get; set; }
    public string? NroOperacion { get; set; }
    public string? TipoOperacion { get; set; }
    public int? TipoMoneda { get; set; }
    public string? Moneda { get; set; }
    public decimal Monto { get; set; }
    public decimal? Comision { get; set; }
    public decimal? Itf { get; set; }
    public decimal? TotalCargado { get; set; }
    public string? CuentaOrigenTipo { get; set; }
    public string? CuentaOrigenNumero { get; set; }
    public string? DestinoNombre { get; set; }
    public string? DestinoCuenta { get; set; }
    public string? BeneficiarioNombre { get; set; }
    public string? BeneficiarioTelefono { get; set; }
    public string? Canal { get; set; }
    public string? Concepto { get; set; }
    /// <summary>Del correo, salvo que <c>BancoCuentaConfig</c> tenga una regla para la cuenta/tarjeta de origen.</summary>
    public string? MedioPago { get; set; }
    public string? Ambito { get; set; }
}

public sealed class BancoPagoFiltroDto
{
    public string? Banco { get; set; }
    public DateTime? Desde { get; set; }
    public DateTime? Hasta { get; set; }
    public int? TipoMoneda { get; set; }
    public string? MedioPago { get; set; }
    public string? Ambito { get; set; }
}

public sealed class BancoCorreoLecturaDto
{
    public long Id { get; set; }
    public string MessageId { get; set; } = string.Empty;
    public string Banco { get; set; } = string.Empty;
    public DateTime FechaCorreo { get; set; }
    public string? Asunto { get; set; }
    public string Estado { get; set; } = string.Empty;
    public string? Detalle { get; set; }
    public long? IdLog { get; set; }
    public DateTime FechaLectura { get; set; }
}

/// <summary>Lectura con su cuerpo, para volver a interpretarla (solo uso interno del reproceso).</summary>
public sealed class BancoCorreoLecturaCuerpoDto
{
    public long Id { get; set; }
    public string MessageId { get; set; } = string.Empty;
    public string Banco { get; set; } = string.Empty;
    public DateTime FechaCorreo { get; set; }
    public string? Asunto { get; set; }
    public string? CuerpoTexto { get; set; }
    public string? CuerpoHtml { get; set; }
}

/// <summary>Resultado de registrar un correo leído.</summary>
public enum BancoCorreoRegistroResultado
{
    PagoNuevo,
    Duplicado,
    NoReconocido,
    YaLeido
}
