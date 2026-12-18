namespace CjERP.Application.DTOs;

public sealed class GreDetalleDto
{
    public int Item { get; set; }
    public decimal Cantidad { get; set; }
    /// <summary>Catalogo 03 de SUNAT (NIU = unidad).</summary>
    public string UnidadCodigo { get; set; } = "NIU";
    public string Descripcion { get; set; } = string.Empty;
    public string? CodigoBien { get; set; }
    public string? CodPap { get; set; }
    public int? Posicion { get; set; }
}

/// <summary>Datos que captura la pantalla (borrador). El numero se asigna al emitir.</summary>
public sealed class GreGuardarDto
{
    public int? IdGuia { get; set; }
    public string? RucEmisor { get; set; }
    public string Serie { get; set; } = string.Empty;
    public string FechaTraslado { get; set; } = string.Empty; // yyyy-MM-dd
    public string MotivoCodigo { get; set; } = "13";
    public string? MotivoDescripcion { get; set; }
    public string ModalidadCodigo { get; set; } = "01";
    public decimal PesoBrutoTotal { get; set; }
    public string UnidadPeso { get; set; } = "KGM";
    public string DestinatarioTipoDoc { get; set; } = "1";
    public string DestinatarioNroDoc { get; set; } = string.Empty;
    public string DestinatarioNombre { get; set; } = string.Empty;
    public string PartidaUbigeo { get; set; } = string.Empty;
    public string PartidaDireccion { get; set; } = string.Empty;
    public string LlegadaUbigeo { get; set; } = string.Empty;
    public string LlegadaDireccion { get; set; } = string.Empty;
    public string? TransportistaRuc { get; set; }
    public string? TransportistaNombre { get; set; }
    public string? TransportistaMtc { get; set; }
    public string? Observaciones { get; set; }
    public int? NroSolicitud { get; set; }
    public List<GreDetalleDto> Detalle { get; set; } = new();
}

public sealed class GreGuiaDto
{
    public int IdGuia { get; set; }
    public string RucEmisor { get; set; } = string.Empty;
    public string RazonSocialEmisor { get; set; } = string.Empty;
    public string Serie { get; set; } = string.Empty;
    public int? Numero { get; set; }
    public string NumeroCompleto { get; set; } = string.Empty;
    public DateTime? FechaEmision { get; set; }
    public string FechaTraslado { get; set; } = string.Empty;
    public string MotivoCodigo { get; set; } = string.Empty;
    public string? MotivoDescripcion { get; set; }
    public string ModalidadCodigo { get; set; } = string.Empty;
    public decimal PesoBrutoTotal { get; set; }
    public string UnidadPeso { get; set; } = "KGM";
    public string DestinatarioTipoDoc { get; set; } = string.Empty;
    public string DestinatarioNroDoc { get; set; } = string.Empty;
    public string DestinatarioNombre { get; set; } = string.Empty;
    public string PartidaUbigeo { get; set; } = string.Empty;
    public string PartidaDireccion { get; set; } = string.Empty;
    public string LlegadaUbigeo { get; set; } = string.Empty;
    public string LlegadaDireccion { get; set; } = string.Empty;
    public string? TransportistaRuc { get; set; }
    public string? TransportistaNombre { get; set; }
    public string? TransportistaMtc { get; set; }
    public string? Observaciones { get; set; }
    public int? NroSolicitud { get; set; }
    public string Estado { get; set; } = string.Empty;
    public string? Ambiente { get; set; }
    public string? Ticket { get; set; }
    public string? CodRespuesta { get; set; }
    public string? MensajeSunat { get; set; }
    public string? CertificadoInfo { get; set; }
    public bool TieneXml { get; set; }
    public bool TieneCdr { get; set; }
    public string? UsuarioCreacion { get; set; }
    public DateTime FechaCreacion { get; set; }
    public List<GreDetalleDto> Detalle { get; set; } = new();
}

public sealed class GreSerieDto
{
    public string Ruc { get; set; } = string.Empty;
    public string Serie { get; set; } = string.Empty;
    public int Ultimo { get; set; }
}

public sealed class GreConfigDto
{
    public bool EnvioHabilitado { get; set; }
    public bool CertificadoConfigurado { get; set; }
    public bool CertificadoAutofirmadoPermitido { get; set; }
    public string ApiBaseUrl { get; set; } = string.Empty;
    public List<GreEmisorDto> Emisores { get; set; } = new();
    public List<GreSerieDto> Series { get; set; } = new();
}

public sealed class GreEmisorDto
{
    public string Ruc { get; set; } = string.Empty;
    public string RazonSocial { get; set; } = string.Empty;
}

public sealed class GreEmitirResultadoDto
{
    public GreGuiaDto Guia { get; set; } = new();
    /// <summary>true si se llamo a SUNAT; false = solo se genero y firmo el XML (modo prueba).</summary>
    public bool EnviadoASunat { get; set; }
    public string Mensaje { get; set; } = string.Empty;
}

public sealed class GreArchivoDto
{
    public string NombreArchivo { get; set; } = string.Empty;
    public string ContentType { get; set; } = "application/octet-stream";
    public byte[] Contenido { get; set; } = Array.Empty<byte>();
}
