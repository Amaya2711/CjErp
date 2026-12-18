namespace CjERP.Application.DTOs;

public class OrdenCompraConsultaRequestDto
{
    public int? IdCliente { get; set; }
    public int? IdProyecto { get; set; }
    public string? IdSite { get; set; }
    public int? Correlativo { get; set; }
    public string? Ot { get; set; }
    public string? TipoTrabajo { get; set; }
    public int? IdSolicitante { get; set; }
    public int? IdResponsable { get; set; }
    public string? IdOc { get; set; }

    /// <summary>
    /// Solo cabeceras (<c>/oc/cabecera</c>): devuelve únicamente las OC pendientes de 1ra, 2da o 3ra validación
    /// (excluye aprobadas por completo y rechazadas). Se aplica antes de enriquecer y serializar para reducir
    /// el tiempo de respuesta y el tamaño de la bandeja de aprobación. Por defecto no filtra.
    /// </summary>
    public bool SoloPendientesAprobacion { get; set; }

    /// <summary>
    /// Solo cabeceras: rango de fecha de creación de la OC (inclusive, solo la parte de fecha). El SP no lo recibe,
    /// se aplica sobre su resultado antes de enriquecer y serializar. Opcional.
    /// </summary>
    public DateTime? FechaDesde { get; set; }
    public DateTime? FechaHasta { get; set; }
}

public class OrdenCompraCabeceraDto
{
    public int IdOc { get; set; }
    public int IdSolicitante { get; set; }
    public string Solicitante { get; set; } = string.Empty;
    public string? SolicitanteCabecera { get; set; }
    public int IdResponsable { get; set; }
    public string Responsable { get; set; } = string.Empty;
    public decimal Subtotal { get; set; }
    public decimal Igv { get; set; }
    public decimal Total { get; set; }
    public string Moneda { get; set; } = string.Empty;
    public string Comprobante { get; set; } = string.Empty;
    public int? IdAprobador1 { get; set; }
    public int? IdAprobador2 { get; set; }
    public int? IdAprobador3 { get; set; }
    // Nombres de los aprobadores 1, 2 y 3 (EmpleadoCj) tal como los devuelve sp_OrdenCompra_BuscarCabecera.
    public string? Nombre1 { get; set; }
    public string? Nombre2 { get; set; }
    public string? Nombre3 { get; set; }
    public int? IdValidador { get; set; }
    public string Validador { get; set; } = string.Empty;
    public string? ValidadorCabecera { get; set; }
    public string Validador2 { get; set; } = string.Empty;
    public string Validador3 { get; set; } = string.Empty;
    public string Estado { get; set; } = string.Empty;
    public string NroDocumento { get; set; } = string.Empty;
    public DateTime? Fecha { get; set; }
    public int? IdEstado { get; set; }
    public int? EstadoOc { get; set; }
    public string IdSite { get; set; } = string.Empty;
    public string NombreSite { get; set; } = string.Empty;
    public int? IdProyecto { get; set; }
    public string NombreCliente { get; set; } = string.Empty;
    public string NombreProyecto { get; set; } = string.Empty;

    /// <summary>
    /// Combinaciones distintas Cliente / Proyecto / Site / Tipo de trabajo / Tarea de todas las posiciones de la OC
    /// (una OC puede tener 1 a N). Se completa en BuscarCabeceraAsync; el SP solo devuelve la primera posición.
    /// </summary>
    public List<OrdenCompraCabeceraOtDto> Ots { get; set; } = new();

    /// <summary>Resumen de cada posición de la OC (columna Detalle de la bandeja de aprobación).</summary>
    public List<OrdenCompraCabeceraDetalleDto> DetallePosiciones { get; set; } = new();
}

public class OrdenCompraCabeceraDetalleDto
{
    public int Fila { get; set; }
    public string Cliente { get; set; } = string.Empty;
    public string Proyecto { get; set; } = string.Empty;
    public string Site { get; set; } = string.Empty;
    public string TipoTrabajo { get; set; } = string.Empty;
    public string Ot { get; set; } = string.Empty;
    public string Tarea { get; set; } = string.Empty;
    public string Detalle { get; set; } = string.Empty;
}

public class OrdenCompraCabeceraOtDto
{
    public string Cliente { get; set; } = string.Empty;
    public string Proyecto { get; set; } = string.Empty;
    public string Site { get; set; } = string.Empty;
    public string TipoTrabajo { get; set; } = string.Empty;
    public string Tarea { get; set; } = string.Empty;
}

public class OrdenCompraDetalleDto
{
    public int IdOc { get; set; }
    public int? IdSolicitante { get; set; }
    public string Solicitante { get; set; } = string.Empty;
    public int? IdResponsable { get; set; }
    public string Responsable { get; set; } = string.Empty;
    public int? IdMoneda { get; set; }
    public string Moneda { get; set; } = string.Empty;
    public int? IdCliente { get; set; }
    public string NombreCliente { get; set; } = string.Empty;
    public int? IdProyecto { get; set; }
    public string NombreProyecto { get; set; } = string.Empty;
    public string IdSite { get; set; } = string.Empty;
    public string NombreSite { get; set; } = string.Empty;
    public string TipoTrabajo { get; set; } = string.Empty;
    public int? IdTarea { get; set; }
    public string Tarea { get; set; } = string.Empty;
    public string Detalle { get; set; } = string.Empty;
    public decimal Cantidad { get; set; }
    public decimal PrecioUnitario { get; set; }
    public string Ot { get; set; } = string.Empty;
    public decimal SubtotalD { get; set; }
    public decimal IgvD { get; set; }
    public decimal TotalD { get; set; }
    public string OcAdela { get; set; } = string.Empty;
    public string OcPor { get; set; } = string.Empty;
    public int? Fila { get; set; }
    public int? Correlativo { get; set; }
    public string Cuenta { get; set; } = string.Empty;
    public string CuentaInter { get; set; } = string.Empty;
    public string NombreCta { get; set; } = string.Empty;
    public string Banco { get; set; } = string.Empty;
    public int? IdBanco { get; set; }
    public int? IdComprobante { get; set; }
    public decimal OcAdeMon { get; set; }
    public decimal OcPorAde { get; set; }
    public int? IdAprobador1 { get; set; }
    public int? IdAprobador2 { get; set; }
    public int? IdAprobador3 { get; set; }
    // Nombres de los aprobadores 1, 2 y 3 tal como los devuelve sp_OrdenCompra_BuscarDetalle.
    public string? Nombre1 { get; set; }
    public string? Nombre2 { get; set; }
    public string? Nombre3 { get; set; }
    public decimal MonFic { get; set; }
    public decimal PorFict { get; set; }
    public string RutaImagen { get; set; } = string.Empty;
    public string ImgOc { get; set; } = string.Empty;
    public string ImgPresupuesto { get; set; } = string.Empty;
    public string Estado { get; set; } = string.Empty;
    public int? IdValidador { get; set; }
    public int? IdGestor { get; set; }
    public string Gestor { get; set; } = string.Empty;
    // DetOrdenCompra.IdEstado de la posición (6 = rechazada). Lo completa el servicio; el SP no lo devuelve.
    public int? IdEstadoDetalle { get; set; }
}

public class OrdenCompraInsertDetalleDto
{
    // Se conserva al editar una OC ya registrada. Si no viene, la posición es nueva.
    public int? Fila { get; set; }
    public int IdCliente { get; set; }
    public int IdProyecto { get; set; }
    public string IdSite { get; set; } = string.Empty;
    public int? Correlativo { get; set; }
    public string TipoTrabajo { get; set; } = string.Empty;
    public int? IdTarea { get; set; }
    public string Ot { get; set; } = string.Empty;
    public string Detalle { get; set; } = string.Empty;
    public decimal Cantidad { get; set; }
    public decimal PrecioUnitario { get; set; }
    public int? IdComprobante { get; set; }
    public string ImgOc { get; set; } = string.Empty;
    public string ImgPresupuesto { get; set; } = string.Empty;
    public decimal Peso { get; set; }
    // Opcional: si viene, se fuerza DetOrdenCompra.IdEstado al insertar (carga masiva = 1).
    // Sin valor se conserva lo que asigne el store.
    public int? IdEstadoDetalle { get; set; }
}

public class OrdenCompraInsertRequestDto
{
    public int IdSolicitante { get; set; }
    public int IdResponsable { get; set; }
    public int IdWeb { get; set; }
    public DateTime FechaOrden { get; set; }
    public string Observacion { get; set; } = string.Empty;
    public string UsuarioCreacion { get; set; } = string.Empty;
    public DateTime FechaCreacion { get; set; }
    public TimeSpan HoraCreacion { get; set; }
    public int IdMoneda { get; set; }
    public int IdComprobante { get; set; }
    public int IdEstado { get; set; }
    public int IdValidador { get; set; }
    public int IdGestor { get; set; }
    public int IdFormaPago { get; set; }
    public int DiasPago { get; set; }
    public decimal Peso { get; set; }
    public List<OrdenCompraInsertDetalleDto> Detalle { get; set; } = [];
}

/// <summary>Resultado de eliminar una posición (fila de DetOrdenCompra) de una orden de compra.</summary>
public class OrdenCompraEliminarDetalleResultDto
{
    public int IdOc { get; set; }
    public int Fila { get; set; }
    public string? IdSite { get; set; }
    public string? Detalle { get; set; }
    public decimal Cantidad { get; set; }
    public decimal PrecioUnitario { get; set; }
    public int PosicionesRestantes { get; set; }
    public decimal Subtotal { get; set; }
    public decimal Igv { get; set; }
    public decimal Total { get; set; }
}

/// <summary>Rechazo (no eliminación) de una o más posiciones de una OC: DetOrdenCompra.IdEstado = 6.</summary>
public class OrdenCompraRechazarDetalleRequestDto
{
    public List<int> Filas { get; set; } = [];
    public string Observacion { get; set; } = string.Empty;
}

public class OrdenCompraRechazarDetalleResultDto
{
    public int IdOc { get; set; }
    public List<int> FilasRechazadas { get; set; } = [];
    public bool OcRechazada { get; set; }
    public decimal Subtotal { get; set; }
    public decimal Igv { get; set; }
    public decimal Total { get; set; }
}

public class OrdenCompraActualizarRequestDto : OrdenCompraInsertRequestDto
{
    public int IdOc { get; set; }
}

public class OrdenCompraEdicionDto
{
    public int IdOc { get; set; }
    public int IdSolicitante { get; set; }
    public int IdResponsable { get; set; }
    public int IdValidador { get; set; }
    public int IdGestor { get; set; }
    public int IdMoneda { get; set; }
    public int IdComprobante { get; set; }
    public int IdFormaPago { get; set; }
    public int DiasPago { get; set; }
    public decimal Peso { get; set; }
    public DateTime? FechaOrden { get; set; }
    public string Observacion { get; set; } = string.Empty;
    public List<OrdenCompraDetalleDto> Detalle { get; set; } = [];
}

public class OrdenCompraRechazoMasivoRequestDto
{
    public List<int> IdsOc { get; set; } = [];
    public string Observacion { get; set; } = string.Empty;
    public int? IdAprobador { get; set; }

    /// <summary>
    /// Si es true, no se rechaza ninguna OC con recibos asociados (Planilla.IdOc) que no estén rechazados
    /// (Planilla.Estado = 3); los recibos rechazados no la bloquean. Lo usa la pestaña
    /// Relación de Seguimiento de pagos; la bandeja de aprobación conserva su comportamiento anterior.
    /// </summary>
    public bool SoloSinRecibos { get; set; }
}

public class OrdenCompraAprobarRequestDto
{
    public List<int> IdsOc { get; set; } = [];
    public int? Nivel { get; set; }
    public int? IdAprobador { get; set; }
    public string Observacion { get; set; } = string.Empty;

    /// <summary>
    /// Códigos del usuario autenticado (IdUsuario y CodEmp del JWT) para compararlos con Constante "permiso_oc".
    /// Lo completa el controlador; el cliente no puede enviarlo.
    /// </summary>
    [System.Text.Json.Serialization.JsonIgnore]
    public List<string> CodigosUsuario { get; set; } = [];
}

public class OrdenCompraEditarDetalleRequestDto
{
    public int IdOc { get; set; }
    public string IdSite { get; set; } = string.Empty;
    public int? Correlativo { get; set; }
    public int? Fila { get; set; }
    public string Campo { get; set; } = string.Empty;
    public string? Valor { get; set; }
    public int? IdUsuario { get; set; }
    public string UsuarioAccion { get; set; } = string.Empty;
}

public class OrdenCompraRecibosRequestDto
{
    public int IdOc { get; set; }
    public int? Fila { get; set; }
}

public class OrdenCompraReciboDto
{
    public int Correlativo { get; set; }
    public DateTime? FecIngreso { get; set; }
    public decimal Subtotal { get; set; }
    public decimal Igv { get; set; }
    public decimal Total { get; set; }
    public string Moneda { get; set; } = string.Empty;
    public string Detalle { get; set; } = string.Empty;
    public string RutaImagen { get; set; } = string.Empty;
    public int? IdCliente { get; set; }
    public int? IdProyecto { get; set; }
    public string IdSite { get; set; } = string.Empty;
    public int? CorreSite { get; set; }
    public string TipoTrabajo { get; set; } = string.Empty;
    public string Comprobante { get; set; } = string.Empty;
    public string TipoPago { get; set; } = string.Empty;
    public string Responsable { get; set; } = string.Empty;
    public string Gestor { get; set; } = string.Empty;
    public string Validador { get; set; } = string.Empty;
    public string NroDocumento { get; set; } = string.Empty;
    public string Estado { get; set; } = string.Empty;
    public string Tarea { get; set; } = string.Empty;
    public int? Fila { get; set; }
    public int? IdOc { get; set; }
}

public class OrdenCompraAsociarRecibosRequestDto
{
    public int IdOc { get; set; }
    public int? Fila { get; set; }
    public int? Nivel { get; set; }
    public List<int> Correlativos { get; set; } = [];
}

public class OrdenCompraAsociarRecibosResultDto
{
    public int IdOc { get; set; }
    public int Solicitados { get; set; }
    public int Asociados { get; set; }
}

/// <summary>Desasocia recibos de una OC: Planilla.IdOc = NULL y Planilla.Fila = NULL por correlativo.</summary>
public class OrdenCompraDesasociarRecibosRequestDto
{
    public int IdOc { get; set; }
    public List<int> Correlativos { get; set; } = [];
}

public class OrdenCompraDesasociarRecibosResultDto
{
    public int IdOc { get; set; }
    public int Solicitados { get; set; }
    public int Desasociados { get; set; }
    /// <summary>Correlativos que se desasociaron (para auditoría).</summary>
    public List<OrdenCompraReciboDesasociadoDto> Recibos { get; set; } = [];
}

public class OrdenCompraReciboDesasociadoDto
{
    public int Correlativo { get; set; }
    public int? Fila { get; set; }
}

public sealed class OrdenCompraGenerarPagoNuevoRequestDto
{
    public int IdOc { get; set; }
    public int Fila { get; set; }
    public int IdTarea { get; set; }
    public int IdComprobante { get; set; }
    public decimal Monto { get; set; }
    public string Cuenta { get; set; } = string.Empty;
    public string CuentaInter { get; set; } = string.Empty;
    public string NombreCta { get; set; } = string.Empty;
}

public sealed class OrdenCompraGenerarPagoNuevoResultDto
{
    public int Correlativo { get; set; }
    public int IdOc { get; set; }
    public int Fila { get; set; }
    public decimal Subtotal { get; set; }
    public decimal Igv { get; set; }
    public decimal Total { get; set; }
}

public sealed class OrdenCompraGenerarPagoNuevoMasivoRequestDto
{
    public List<OrdenCompraGenerarPagoNuevoRequestDto> Items { get; set; } = [];
}

public sealed class OrdenCompraGenerarPagoNuevoMasivoItemResultDto
{
    public int IdOc { get; set; }
    public int Fila { get; set; }
    public bool Success { get; set; }
    public int? Correlativo { get; set; }
    public string? Message { get; set; }
}

public class OrdenCompraMontoOcDto
{
    public int? IdOc { get; set; }
    public DateTime? FechaOc { get; set; }
    public int? IdCliente { get; set; }
    public int? IdProyecto { get; set; }
    public int? Correlativo { get; set; }
    public string NombreCliente { get; set; } = string.Empty;
    public string NombreProyecto { get; set; } = string.Empty;
    public string TipoTrabajo { get; set; } = string.Empty;
    public string IdSite { get; set; } = string.Empty;
    public string NombreSite { get; set; } = string.Empty;
    public decimal MontoOc { get; set; }
    public decimal PagadoFic { get; set; }
    public decimal AvanceFic { get; set; }
    public decimal Pagado { get; set; }
    public decimal Avance { get; set; }
    public decimal Saldo { get; set; }
    public string Detalle { get; set; } = string.Empty;
    public string Estado { get; set; } = string.Empty;
    public int? Fila { get; set; }
    public string Solicitante { get; set; } = string.Empty;
}

public class OrdenCompraConsumoDto
{
    public int IdOc { get; set; }
    public int? Fila { get; set; }
    public decimal TotalOc { get; set; }
    public decimal PagadoOc { get; set; }
}

public class OrdenCompraPdfMetadataDto
{
    public DateTime? FechaOrden { get; set; }
    public string FormaPago { get; set; } = string.Empty;
    public int? DiasPago { get; set; }
    public bool EsRechazada { get; set; }
}

public class OrdenCompraPdfResultDto
{
    public byte[] Content { get; set; } = [];
    public string FileName { get; set; } = string.Empty;
}

public class OrdenCompraAprobacionResultDto
{
    public int IdOc { get; set; }
    public int Nivel { get; set; }
    public int IdAprobador { get; set; }
}

public sealed class OrdenCompraCorreoAprobacionResultDto
{
    public int IdOc { get; set; }
    public bool Enviado { get; set; }
    public int Destinatarios { get; set; }
    public string Mensaje { get; set; } = string.Empty;
}

public class OrdenCompraEditarDetalleResultDto
{
    public int IdOc { get; set; }
    public string IdSite { get; set; } = string.Empty;
    public int? Correlativo { get; set; }
    public int? Fila { get; set; }
    public string Campo { get; set; } = string.Empty;
    public string? ValorAnterior { get; set; }
    public string? ValorNuevo { get; set; }
}


