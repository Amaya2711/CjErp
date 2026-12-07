namespace CjERP.Application.DTOs;

// ---- Planta (migracion de FrmPlanta). SP: Database/Planta/01-08 ----

/// <summary>Fila de catalogo (sp_Planta_Catalogos): Tipo = MATERIAL, RESPONSABLE, VALIDADOR, PROVEEDOR o un Campo de Constante.</summary>
public class PlantaCatalogoDto
{
    public string Tipo { get; set; } = string.Empty;
    public string Codigo { get; set; } = string.Empty;
    public string? Nombre { get; set; }
    /// <summary>MATERIAL: unidad de medida.</summary>
    public string? Extra { get; set; }
}

public class PlantaConsultaDto
{
    /// <summary>ASIGNAR | REQUERIR | COMPRAR | RECEPCIONAR | FABRICAR | GALVANIZAR | DESPACHAR | REPORTE.</summary>
    public string Etapa { get; set; } = string.Empty;
    public string? NroSolicitud { get; set; }
    public string? Usuario { get; set; }
    public int? IdResponsable { get; set; }
    public int? IdCliente { get; set; }
    public int? IdProyecto { get; set; }
    public string? IdSite { get; set; }
    public int? CorreSite { get; set; }
    public DateTime? Desde { get; set; }
    public DateTime? Hasta { get; set; }
}

/// <summary>Linea de DetPlanta con nombres (sp_Planta_Consultar). Clave: NroSolicitud + Posicion + IdOcRel.</summary>
public class PlantaLineaDto
{
    public string NroSolicitud { get; set; } = string.Empty;
    public string Posicion { get; set; } = string.Empty;
    public string? IdOcRel { get; set; }
    public int? CorrelativoRel { get; set; }
    public string? CodPap { get; set; }
    public string? NombreMaterial { get; set; }
    public string? UnidadMedida { get; set; }
    public decimal CantSap { get; set; }
    public int? IdCliente { get; set; }
    public string? NombreCliente { get; set; }
    public int? IdProyecto { get; set; }
    public string? NombreProyecto { get; set; }
    public string? IdSite { get; set; }
    public int? CorreSite { get; set; }
    public string? NombreSite { get; set; }
    public string? TipoTrabajo { get; set; }
    public int IdEstado { get; set; }
    public string? NomEstado { get; set; }
    public DateTime? FechaSolicitud { get; set; }
    public DateTime? FechaEntrega { get; set; }
    public int? DiasParaEntrega { get; set; }
    public string? UsuarioSolicitud { get; set; }
    public string? ObservacionLinea { get; set; }
    public string? Comentario { get; set; }
    public int? IdRespReq { get; set; }
    public string? Responsable { get; set; }
    public int? IdRespAprobar { get; set; }
    public string? Validador { get; set; }
    public int? IdRespCompra { get; set; }
    public string? Comprador { get; set; }
    public string? RutaPre { get; set; }
    public int CantImg { get; set; }
    public DateTime? FechaRecojo { get; set; }
    public int? IdEstAdicional { get; set; }
    public DateTime? FechaFab { get; set; }
    public DateTime? FechaFinFab { get; set; }
    public int? IdEstadoFab { get; set; }
    public decimal? PesoDet { get; set; }
    public string? NroGalvanizado { get; set; }
    public int? IdProveedorGal { get; set; }
    public DateTime? FechaGal { get; set; }
    public DateTime? FechaFinGal { get; set; }
    public string? ImgGuiaGal { get; set; }
    public string? ImgPckGal { get; set; }
    public DateTime? FechaDespacho { get; set; }
    public int? IdEstadoDespacho { get; set; }
    public string? ImgDespacho { get; set; }
    public string? DetalleOc { get; set; }
}

public class PlantaAnexoDto
{
    public string NroSolicitud { get; set; } = string.Empty;
    public string Posicion { get; set; } = string.Empty;
    public string? ImagenCarga { get; set; }
    public string? Usuario { get; set; }
    public DateTime? FechaCarga { get; set; }
}

public class PlantaOrdenCompraDto
{
    public string IdOc { get; set; } = string.Empty;
    public int? Correlativo { get; set; }
    public string? NombreCliente { get; set; }
    public string? NombreProyecto { get; set; }
    public string? IdSite { get; set; }
    public string? NombreSite { get; set; }
    public string? TipoTrabajo { get; set; }
    /// <summary>Importes en la moneda real de la OC (Moneda); no se convierten.</summary>
    public decimal? Subtotal { get; set; }
    public decimal? Igv { get; set; }
    public decimal? Total { get; set; }
    public string? Moneda { get; set; }
    public string? Usuario { get; set; }
    public string? FormaPago { get; set; }
    public string? Comprobante { get; set; }
    public DateTime? FechaCreacion { get; set; }
    public string? Responsable { get; set; }
    public int? IdEstado { get; set; }
}

public class PlantaSolicitudItemDto
{
    public string CodPap { get; set; } = string.Empty;
    public decimal Cantidad { get; set; }
    /// <summary>yyyy-MM-dd.</summary>
    public string? FechaEntrega { get; set; }
    public string? Observacion { get; set; }
    public List<string> Anexos { get; set; } = new();
}

public class PlantaSolicitudRegistrarDto
{
    public int IdCliente { get; set; }
    public int IdProyecto { get; set; }
    public string IdSite { get; set; } = string.Empty;
    public int CorreSite { get; set; }
    public string TipoTrabajo { get; set; } = string.Empty;
    public string? Comentario { get; set; }
    public List<PlantaSolicitudItemDto> Items { get; set; } = new();
}

public class PlantaSolicitudResultDto
{
    public string NroSolicitud { get; set; } = string.Empty;
    public int Lineas { get; set; }
}

/// <summary>Clave de una linea. IdOcRel solo desde Recepcionar (una fila por OC); antes va vacio.</summary>
public class PlantaLineaClaveDto
{
    public string NroSolicitud { get; set; } = string.Empty;
    public string Posicion { get; set; } = string.Empty;
    public string? IdOcRel { get; set; }
}

public class PlantaLineaActualizarDto
{
    public List<PlantaLineaClaveDto> Items { get; set; } = new();
    /// <summary>Lista blanca de sp_Planta_Linea_Actualizar (p. ej. FechaFab, IdEstadoFab, RutaPre).</summary>
    public string Campo { get; set; } = string.Empty;
    /// <summary>Texto; fechas yyyy-MM-dd; vacio = NULL.</summary>
    public string? Valor { get; set; }
}

public class PlantaOcSeleccionDto
{
    public string IdOc { get; set; } = string.Empty;
    public int? Correlativo { get; set; }
}

public class PlantaEtapaGrabarDto
{
    public string Etapa { get; set; } = string.Empty;
    public List<PlantaLineaClaveDto> Items { get; set; } = new();
    /// <summary>Solo COMPRAR.</summary>
    public List<PlantaOcSeleccionDto>? Ocs { get; set; }
    /// <summary>Solo ASIGNAR (EmpleadoCj con perfil 16).</summary>
    public int? IdValidador { get; set; }
}

public class PlantaRechazarDto
{
    public List<string> Solicitudes { get; set; } = new();
    public string Observacion { get; set; } = string.Empty;
}

public class PlantaMaterialGuardarDto
{
    /// <summary>Vacio = crear.</summary>
    public string? CodPap { get; set; }
    public string NombreMaterial { get; set; } = string.Empty;
    public string? UnidadMedida { get; set; }
}

public class PlantaMaterialResultDto
{
    public string CodPap { get; set; } = string.Empty;
    public bool Creado { get; set; }
}

public class PlantaProcesadasDto
{
    public int Procesadas { get; set; }
}

public class PlantaDashboardFilaDto
{
    /// <summary>KPI | ESTADO | TRABAJO | CLIENTE.</summary>
    public string Dimension { get; set; } = string.Empty;
    public string Etiqueta { get; set; } = string.Empty;
    public int Orden { get; set; }
    public int Lineas { get; set; }
    public decimal Unidades { get; set; }
    public int Vencidas { get; set; }
}
