using CjERP.Application.DTOs;

namespace CjERP.Application.Interfaces.Services;

/// <summary>Cliente de la API SIRE de SUNAT (manual "Servicios Web Api - SIRE Ventas v32").</summary>
public interface ISunatSireClient
{
    /// <summary>
    /// Pide a SUNAT la propuesta del RVIE (ventas) del periodo, espera a que el ticket termine y devuelve el TXT descomprimido.
    /// </summary>
    Task<SunatSireArchivoDto> DescargarPropuestaVentasAsync(string periodo, CancellationToken cancellationToken = default);
}
