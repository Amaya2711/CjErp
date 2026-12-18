using CjERP.Application.DTOs;

namespace CjERP.Application.Interfaces.Services;

/// <summary>Guia de Remision Electronica remitente (tipo 09): borrador, emision (XML UBL 2.1 firmado), envio a SUNAT y consulta de ticket.</summary>
public interface IGuiaRemisionService
{
    Task<GreConfigDto> ObtenerConfiguracionAsync(CancellationToken ct = default);
    Task<IReadOnlyList<GreGuiaDto>> ListarAsync(string? estado, string? desde, string? hasta, CancellationToken ct = default);
    Task<GreGuiaDto?> ObtenerAsync(int idGuia, CancellationToken ct = default);
    Task<GreGuiaDto> GuardarAsync(GreGuardarDto dto, string usuario, CancellationToken ct = default);
    /// <summary>Asigna correlativo, genera y firma el XML y, si SunatGre:EnvioHabilitado, lo envia a SUNAT.</summary>
    Task<GreEmitirResultadoDto> EmitirAsync(int idGuia, string usuario, CancellationToken ct = default);
    /// <summary>Consulta el ticket pendiente en SUNAT y guarda el CDR.</summary>
    Task<GreEmitirResultadoDto> ConsultarTicketAsync(int idGuia, string usuario, CancellationToken ct = default);
    Task EliminarBorradorAsync(int idGuia, string usuario, CancellationToken ct = default);
    Task<GreArchivoDto> ObtenerXmlAsync(int idGuia, CancellationToken ct = default);
    Task<GreArchivoDto> ObtenerCdrAsync(int idGuia, CancellationToken ct = default);
    Task<GreArchivoDto> ObtenerPdfAsync(int idGuia, CancellationToken ct = default);
}
