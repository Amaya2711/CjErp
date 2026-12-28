using CjERP.Application.DTOs;

namespace CjERP.Application.Interfaces.Services;

public interface IPtCxcCargaService
{
    Task<CxcCargaSireResponseDto> CargarSireAsync(CxcCargaSireRequestDto request, string? usuario, CancellationToken cancellationToken = default);

    Task<List<CxcDocumentoDto>> ListarDocumentosAsync(string? periodo, CancellationToken cancellationToken = default);

    /// <summary>Comprobantes cargados de un periodo (yyyyMM) con sus montos, para cotejarlos contra el SIRE (solo lectura).</summary>
    Task<List<CxcDocumentoDetalleDto>> ListarDetallePeriodoAsync(string periodo, CancellationToken cancellationToken = default);

    /// <summary>Resumen de ventas del año por periodo y por cliente, separado por moneda (solo lectura).</summary>
    Task<CxcResumenVentasDto> ObtenerResumenVentasAsync(int anio, CancellationToken cancellationToken = default);
}
