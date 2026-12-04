namespace CjERP.Application.DTOs;

// ---- x Enviar ---- (script Database/Logistica/34; reglas en docs/mobile/despachos-reglas-legado.md)

public class LogisticaEnvioConsultaDto
{
    /// <summary>Numeros de solicitud separados por comas.</summary>
    public string? Solicitudes { get; set; }
    public int? IdCliente { get; set; }
    public int? IdProyecto { get; set; }
    public string? IdSite { get; set; }
    public int? CorreSite { get; set; }
}

public class LogisticaEnvioLineaDto
{
    public string NroSolicitud { get; set; } = string.Empty;
    public string? PedidoSap { get; set; }
    public string? Correlativo { get; set; }
    public string Posicion { get; set; } = string.Empty;
    public string? CodPap { get; set; }
    public string? NombreMaterial { get; set; }
    public string? UnidadMedida { get; set; }
    public bool EsEquipo { get; set; }
    /// <summary>Cantidad despachada (lo que se envia; en envio no hay cantidad parcial).</summary>
    public decimal CantSap { get; set; }
    public string? Serie { get; set; }
    public string? Observacion { get; set; }
    /// <summary>Foto del despacho: codigo numerico del gestor del sistema antiguo, o ruta de SharePoint (sistema nuevo).</summary>
    public string? RutaImagen { get; set; }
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
    public DateTime? FechaSolicitud { get; set; }
    public DateTime? FechaAprobar { get; set; }
    public DateTime? FechaDespacho { get; set; }
    public string? Solicitante { get; set; }
    public bool EsSistemaNuevo { get; set; }

    /// <summary>"ANTIGUO" (codigo numerico del gestor antiguo), "NUEVO" (ruta de SharePoint) o null si no hay foto.</summary>
    public string? OrigenImagen => LogisticaImagenOrigen.Detectar(RutaImagen);
}

public class LogisticaEnvioAgenciaDto
{
    public int IdAgencia { get; set; }
    public string Nombre { get; set; } = string.Empty;
    /// <summary>RUC de la agencia (ValorFin de Constante); null si no tiene.</summary>
    public string? Ruc { get; set; }
}

public class LogisticaEnvioAgenciaNuevaDto
{
    public string? Nombre { get; set; }
    /// <summary>Opcional; si se indica, 11 digitos.</summary>
    public string? Ruc { get; set; }
}

public class LogisticaEnvioItemDto
{
    public string NroSolicitud { get; set; } = string.Empty;
    public string Posicion { get; set; } = string.Empty;
    /// <summary>Foto de envío de esta línea (ruta SharePoint, máx. 300) → DetSolicitud.ImagenEnvio. Si no viene, queda NULL; la foto de la guía va aparte en ImagenGuia.</summary>
    public string? Imagen { get; set; }
}

public class LogisticaEnvioGrabarDto
{
    public List<LogisticaEnvioItemDto> Items { get; set; } = new();
    public string? NroGuia { get; set; }
    public int? IdAgencia { get; set; }
    public decimal? Monto { get; set; }
    /// <summary>Fecha del envio (solo la fecha cuenta).</summary>
    public DateTime? FechaEnvio { get; set; }
    /// <summary>Hora del envio, "HH:mm".</summary>
    public string? HoraEnvio { get; set; }
    public string? Descripcion { get; set; }
    /// <summary>Ruta de la imagen de la guia ya subida (obligatoria).</summary>
    public string? ImagenGuia { get; set; }
}

public class LogisticaEnvioGrabarResultDto
{
    public int Procesadas { get; set; }
}

/// <summary>Donde vive una imagen de logistica: el gestor del sistema antiguo (codigo solo de digitos) o SharePoint (ruta con carpeta/extension).</summary>
public static class LogisticaImagenOrigen
{
    public const string Antiguo = "ANTIGUO";
    public const string Nuevo = "NUEVO";

    public static string? Detectar(string? referencia)
    {
        var r = referencia?.Trim();
        if (string.IsNullOrEmpty(r)) return null;
        return r.All(char.IsDigit) ? Antiguo : Nuevo;
    }
}
