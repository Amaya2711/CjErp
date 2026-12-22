namespace CjERP.Application.DTOs;

/// <summary>Opcion de catalogo de la pestana Solicitud (forma de envio, entrega, solicitante, validador).</summary>
public class LogisticaSolicitudCatalogoDto
{
    /// <summary>FORMA_ENVIO, ENTREGA, SOLICITANTE o VALIDADOR.</summary>
    public string Tipo { get; set; } = string.Empty;
    public int Id { get; set; }
    public string? Nombre { get; set; }
    public string? Documento { get; set; }
    public string? Telefono { get; set; }
}

/// <summary>Linea de DetLogistica validada (estado 2) con saldo disponible para solicitar.</summary>
public class LogisticaSolicitudDisponibleDto
{
    public string Correlativo { get; set; } = string.Empty;
    public string? PedidoSap { get; set; }
    public string CodPap { get; set; } = string.Empty;
    public string? NombreMaterial { get; set; }
    public string? UnidadMedida { get; set; }
    public string? Serie { get; set; }
    public decimal CantSap { get; set; }
    public decimal Saldo { get; set; }
    public int? IdCliente { get; set; }
    public int? IdProyecto { get; set; }
    public string? IdSite { get; set; }
    public int? CorreSite { get; set; }
    public string? TipoTrabajo { get; set; }
    public string? NombreSite { get; set; }
    public string? NombreCliente { get; set; }
    public string? NombreProyecto { get; set; }
    public bool MismoSite { get; set; }
    public decimal StockDisponible { get; set; }
    /// <summary>Stock - Disponible del material (global), como el Listado antiguo.</summary>
    public decimal Utilizado { get; set; }
    public int? IdEstado { get; set; }
    public string? NomEstado { get; set; }
    public string? Region { get; set; }
    public string? IdSolicitud { get; set; }
    public string? NroGuia { get; set; }
    public decimal CantBloq { get; set; }
    public int? NroEnvio { get; set; }
}

/// <summary>Material consumible (cod. 30) con stock disponible, sin linea de origen.</summary>
public class LogisticaSolicitudConsumibleDto
{
    public string CodPap { get; set; } = string.Empty;
    public string? NombreMaterial { get; set; }
    public string? UnidadMedida { get; set; }
    public decimal Disponible { get; set; }
}

public class LogisticaSolicitudItemDto
{
    /// <summary>Linea de DetLogistica de origen; vacio = sale del stock disponible sin linea de origen.</summary>
    public string? Correlativo { get; set; }
    public string CodPap { get; set; } = string.Empty;
    public decimal Cantidad { get; set; }
}

public class LogisticaSolicitudRegistrarDto
{
    public int IdCliente { get; set; }
    public int IdProyecto { get; set; }
    public string IdSite { get; set; } = string.Empty;
    public int CorreSite { get; set; }
    public string TipoTrabajo { get; set; } = string.Empty;
    public int IdSolicitante { get; set; }
    public int FormaEnvio { get; set; }
    public int RazonSocial { get; set; }
    public string Ubigeo { get; set; } = string.Empty;
    public string Direccion { get; set; } = string.Empty;
    public string? Referencia { get; set; }
    public int IdConEntrega1 { get; set; }
    public int? IdConEntrega2 { get; set; }
    public string? ImagenSolicitud { get; set; }
    public List<LogisticaSolicitudItemDto> Items { get; set; } = new();
}

public class LogisticaSolicitudRegistrarResultDto
{
    public string NroSolicitud { get; set; } = string.Empty;
    /// <summary>9 = pendiente de aprobacion; 3 = sin aprobacion (pasa directo a despacho).</summary>
    public int IdEstado { get; set; }
    public bool CorreoEnviado { get; set; }
    public string? CorreoMensaje { get; set; }
    /// <summary>true = el correo se envia en segundo plano (el resultado queda en el log del servidor).</summary>
    public bool CorreoEnProceso { get; set; }
}

public class LogisticaSolicitudPorAprobarConsultaDto
{
    public int? IdCliente { get; set; }
    public int? IdProyecto { get; set; }
    public string? IdSite { get; set; }
    public int? CorreSite { get; set; }
}

/// <summary>Filtros del historial de solicitudes. Sin fechas ni numero de solicitud el SP toma los ultimos 30 dias.</summary>
public class LogisticaSolicitudHistorialConsultaDto
{
    public DateTime? FechaIni { get; set; }
    public DateTime? FechaFin { get; set; }
    public string? NroSolicitud { get; set; }
    public int? IdEstado { get; set; }
    public int? IdCliente { get; set; }
    public int? IdProyecto { get; set; }
    public string? IdSite { get; set; }
    public int? CorreSite { get; set; }
    public string? Solicitante { get; set; }
    public string? Usuario { get; set; }
    public string? Serie { get; set; }
}

/// <summary>Una serie encontrada en DetLogistica (stock) y/o DetSolicitud (solicitudes), con su ubicacion.</summary>
public class LogisticaSerieConsultaDto
{
    public string Serie { get; set; } = string.Empty;
    public string? CodPap { get; set; }
    public string? NombreMaterial { get; set; }
    /// <summary>En stock, En curso, Por validar, Solo en solicitud u Otro estado.</summary>
    public string Ubicacion { get; set; } = string.Empty;
    public int? IdEstadoSerie { get; set; }
    public string? PedidoSap { get; set; }
    public string? IdSiteStock { get; set; }
    public string? NroSolicitud { get; set; }
    public string? Posicion { get; set; }
    public int? IdEstadoSolicitud { get; set; }
    public string? NomEstadoSolicitud { get; set; }
    public DateTime? FechaSolicitud { get; set; }
    public string? IdSite { get; set; }
    public string? NombreSite { get; set; }
}

public class LogisticaSolicitudHistorialDto : LogisticaSolicitudPorAprobarDto
{
    public string? NomEstado { get; set; }
}

public class LogisticaSolicitudPorAprobarDto
{
    public string NroSolicitud { get; set; } = string.Empty;
    public int? IdCliente { get; set; }
    public int? IdProyecto { get; set; }
    public string? IdSite { get; set; }
    public int? CorreSite { get; set; }
    public string? TipoTrabajo { get; set; }
    public string? NombreCliente { get; set; }
    public string? NombreProyecto { get; set; }
    public string? NombreSite { get; set; }
    public string? Usuario { get; set; }
    public DateTime? FechaCreacion { get; set; }
    public string? Solicitante { get; set; }
    public string? FormaEnvio { get; set; }
    public string? Direccion { get; set; }
    public string? Referencia { get; set; }
    public int Lineas { get; set; }
    public decimal Cantidad { get; set; }
    public int IdEstado { get; set; }
}

public class LogisticaSolicitudDetalleDto
{
    public string? Posicion { get; set; }
    public string? Correlativo { get; set; }
    public string? PedidoSap { get; set; }
    public string? CodPap { get; set; }
    public string? NombreMaterial { get; set; }
    public string? UnidadMedida { get; set; }
    public decimal CantSap { get; set; }
    public string? Serie { get; set; }
    public int IdEstado { get; set; }
    public string? NomEstado { get; set; }
    public string? IdSiteOrigen { get; set; }
    public string? NombreSiteOrigen { get; set; }
}

public class LogisticaSolicitudAprobarDto
{
    public List<string> Solicitudes { get; set; } = new();
    /// <summary>APROBAR (exige validador) u OBSERVAR (exige observacion).</summary>
    public string Accion { get; set; } = "APROBAR";
    public int? IdValidador { get; set; }
    public string? Observacion { get; set; }
}

public class LogisticaSolicitudRechazarDto
{
    public List<string> Solicitudes { get; set; } = new();
    /// <summary>Si viene, se rechaza solo esa posicion (exige una unica solicitud); si no, toda la solicitud.</summary>
    public string? Posicion { get; set; }
    /// <summary>Motivo del rechazo (obligatorio).</summary>
    public string? Observacion { get; set; }
}

public class LogisticaSolicitudAprobarResultDto
{
    public int Procesadas { get; set; }
    public int CorreosEnviados { get; set; }
    public string? CorreoMensaje { get; set; }
    /// <summary>true = los correos se envian en segundo plano (el resultado queda en el log del servidor).</summary>
    public bool CorreoEnProceso { get; set; }
}

/// <summary>Cabecera de la solicitud para el PDF y el correo.</summary>
public class LogisticaSolicitudCorreoCabDto
{
    public string NroSolicitud { get; set; } = string.Empty;
    public int IdEstado { get; set; }
    public string? NombreCliente { get; set; }
    public string? NombreProyecto { get; set; }
    public string? IdSite { get; set; }
    public string? NombreSite { get; set; }
    public string? TipoTrabajo { get; set; }
    public string? Solicitante { get; set; }
    public string? SolicitanteCorreo { get; set; }
    public int AreaCj { get; set; }
    public string? FormaEnvio { get; set; }
    public string? RazonSocial { get; set; }
    public string? Ubigeo { get; set; }
    public string? Direccion { get; set; }
    public string? Referencia { get; set; }
    public string? Observacion { get; set; }
    public DateTime? FechaCreacion { get; set; }
    public string? Usuario { get; set; }
    public string? Entrega1 { get; set; }
    public string? Entrega2 { get; set; }
    public string? Entrega1Documento { get; set; }
    public string? Entrega1Telefono { get; set; }
    public string? Entrega2Documento { get; set; }
    public string? Entrega2Telefono { get; set; }
}

/// <summary>
/// Vista previa del PDF de una solicitud AÚN NO GRABADA: la pantalla envía los textos tal como los muestra (nombres, no códigos).
/// No toca la base de datos; el PDF sale con la marca de agua "SIN VALIDEZ".
/// </summary>
public class LogisticaSolicitudPrevisualizarDto
{
    public LogisticaSolicitudCorreoCabDto Cabecera { get; set; } = new();
    public List<LogisticaSolicitudDetalleDto> Detalle { get; set; } = new();
}

// ---- x Campo ----

public class LogisticaCampoConsultaDto
{
    /// <summary>Numeros de solicitud separados por comas.</summary>
    public string? Solicitudes { get; set; }
    public DateTime? FechaIni { get; set; }
    public DateTime? FechaFin { get; set; }
    public int? IdRespCampo { get; set; }
    public int? IdCliente { get; set; }
    public int? IdProyecto { get; set; }
    public string? IdSite { get; set; }
    public int? CorreSite { get; set; }
    /// <summary>Estado de las lineas a consultar; vacio = 11 (pendientes de campo). La pestana Observadas usa 10.</summary>
    public int? IdEstado { get; set; }
    /// <summary>Lista de estados separada por comas (p. ej. "21,7,22"); tiene prioridad sobre IdEstado. Pagina Cierre.</summary>
    public string? Estados { get; set; }
    /// <summary>true = como el sistema antiguo: todas las lineas (cualquier estado) de las solicitudes con al menos una linea en Estados.</summary>
    public bool PorSolicitud { get; set; }
    /// <summary>true = solo materiales con CodPap que empieza con 10 o 40 (x Foliar).</summary>
    public bool SoloEquipos { get; set; }
    /// <summary>Filtro por serie (coincidencia parcial). Reporte de la pagina Aprobar.</summary>
    public string? Serie { get; set; }
}

public class LogisticaCampoLineaDto
{
    public string NroSolicitud { get; set; } = string.Empty;
    public string? PedidoSap { get; set; }
    public string? Correlativo { get; set; }
    public string Posicion { get; set; } = string.Empty;
    public string? CodPap { get; set; }
    public string? NombreMaterial { get; set; }
    public string? UnidadMedida { get; set; }
    public decimal CantSap { get; set; }
    public string? Serie { get; set; }
    public string? Observacion { get; set; }
    public string? RutaImagen { get; set; }
    public string? ImagenEnvio { get; set; }
    public string? NroGuia { get; set; }
    /// <summary>DetSolicitud.MontoEnvio (numeric(18,2)); la devuelve sp_Logistica_Campo_Consultar.</summary>
    public decimal? MontoEnvio { get; set; }

    /// <summary>DetSolicitud.Usuario (quien registro la linea); la devuelve sp_Logistica_Campo_Consultar.</summary>
    public string? Usuario { get; set; }
    public int IdEstado { get; set; }
    public string? NomEstado { get; set; }
    public int? IdCliente { get; set; }
    public int? IdProyecto { get; set; }
    public string? IdSite { get; set; }
    public int? CorreSite { get; set; }
    public string? TipoTrabajo { get; set; }
    public string? NombreSite { get; set; }
    public string? NombreProyecto { get; set; }
    public string? NombreCliente { get; set; }
    public DateTime? FechaCreacion { get; set; }
}

public class LogisticaCampoItemDto
{
    public string NroSolicitud { get; set; } = string.Empty;
    public string Posicion { get; set; } = string.Empty;
    public string? Correlativo { get; set; }
    /// <summary>14 (x cruzar) o 10 (observada); vacio = 14.</summary>
    public int? IdEstado { get; set; }
    /// <summary>Cantidad conforme (0..cantidad enviada).</summary>
    public decimal? Cantidad { get; set; }
    public string? Observacion { get; set; }
}

/// <summary>Edicion directa de una linea de x Campo. Campos indica que se cambia: observacion, serie, estado.</summary>
public class LogisticaCampoActualizarDto
{
    public string NroSolicitud { get; set; } = string.Empty;
    public string Posicion { get; set; } = string.Empty;
    public string? Correlativo { get; set; }
    public List<string> Campos { get; set; } = new();
    public string? Observacion { get; set; }
    public string? Serie { get; set; }
    public string? NroGuia { get; set; }
    /// <summary>Cantidad real (DetSolicitud.CantSap); solo con Campos = cantsap.</summary>
    public decimal? CantSap { get; set; }
    /// <summary>14 (conforme / x cruzar) o 10 (observada); ejecuta el flujo completo de sp_Logistica_Campo_Grabar.</summary>
    public int? IdEstado { get; set; }
    public decimal? Cantidad { get; set; }
}

/// <summary>Cambio de estado de UNA linea desde la pagina Cierre (x Cruzar / x Cerrar / x Foliar), con stock y kardex.</summary>
public class LogisticaCierreCambiarEstadoDto
{
    public string NroSolicitud { get; set; } = string.Empty;
    public string Posicion { get; set; } = string.Empty;
    public string? Correlativo { get; set; }
    /// <summary>Estado elegido: x Cruzar 21/17/10; x Cerrar 16/20/17/10; x Foliar 20/10.</summary>
    public int IdEstado { get; set; }
    /// <summary>Cantidad conforme (0..cantidad de la linea). Si es menor, la diferencia pasa a una linea nueva en estado 17.</summary>
    public decimal? Cantidad { get; set; }
    public string? Observacion { get; set; }
}

/// <summary>Edicion directa de la serie o la observacion de UNA linea desde la pagina Cierre (cualquier estado).</summary>
public class LogisticaCierreActualizarLineaDto
{
    public string NroSolicitud { get; set; } = string.Empty;
    public string Posicion { get; set; } = string.Empty;
    public string? Correlativo { get; set; }
    /// <summary>"serie" u "observacion".</summary>
    public string Campo { get; set; } = string.Empty;
    /// <summary>Nuevo valor; vacio = limpiar el campo.</summary>
    public string? Valor { get; set; }
}

public class LogisticaCampoGrabarDto
{
    public List<LogisticaCampoItemDto> Items { get; set; } = new();
}

public class LogisticaCampoGrabarResultDto
{
    public int Procesadas { get; set; }
    public int ConDiferencia { get; set; }
}
