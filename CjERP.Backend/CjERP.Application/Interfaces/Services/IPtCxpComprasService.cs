using CjERP.Application.DTOs;

namespace CjERP.Application.Interfaces.Services;

/// <summary>Compras (RCE) de la propuesta SIRE en dbo.pt_CxpDocumentos, separadas de las ventas (dbo.pt_CxcDocumentos).</summary>
public interface IPtCxpComprasService
{
    /// <summary>Valida el formato y, si SoloAnalizar = false, graba solo los registros nuevos (clave RucComprador + CAR SUNAT).</summary>
    Task<CxpCargaResponseDto> CargarAsync(CxcCargaSireRequestDto request, string? usuario, CancellationToken cancellationToken = default);

    Task<CxpResumenDto> ObtenerResumenAsync(int anio, string? declaracion, CancellationToken cancellationToken = default);

    Task<List<CxpDocumentoDetalleDto>> ListarDetallePeriodoAsync(string periodo, CancellationToken cancellationToken = default);

    /// <summary>Marca o desmarca como declarados ante SUNAT los documentos indicados (individual o masivo); audita cada cambio. Requiere el script Finanzas/26.</summary>
    Task<List<CxpDocumentoDetalleDto>> ListarPendientesDeclaracionAsync(CancellationToken cancellationToken = default);
    Task<CxpImportarPendientesResultadoDto> ImportarPendientesDeclaracionAsync(CxpImportarPendientesRequestDto request, string usuario, CancellationToken cancellationToken = default);
    Task<CxpDeclaracionResultadoDto> MarcarDeclaracionAsync(CxpDeclaracionRequestDto request, string usuario, CancellationToken cancellationToken = default);
}
