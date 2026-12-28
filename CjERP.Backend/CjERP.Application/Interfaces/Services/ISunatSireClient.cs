using CjERP.Application.DTOs;

namespace CjERP.Application.Interfaces.Services;

/// <summary>Cliente de la API SIRE de SUNAT (manual "Servicios Web Api - SIRE Ventas v32").</summary>
public interface ISunatSireClient
{
    /// <summary>
    /// <paramref name="ruc"/>: empresa a consultar (vacío = la principal). Pide a SUNAT la propuesta del RVIE (ventas) del periodo, espera a que el ticket termine y devuelve el TXT descomprimido.
    /// </summary>
    Task<SunatSireArchivoDto> DescargarPropuestaVentasAsync(string periodo, string? ruc = null, CancellationToken cancellationToken = default, string? etiqueta = null);

    // <paramref name="etiqueta"/> (p. ej. "PT"): busca el RUC SOLO entre las empresas reservadas con esa etiqueta; sin etiqueta, solo entre las no reservadas.

    /// <summary>
    /// Igual que ventas pero para la propuesta del RCE (compras), manual "Servicios Web Api - SIRE Compras v29" 5.34 + 5.31 + 5.32 (libro 080000).
    /// </summary>
    Task<SunatSireArchivoDto> DescargarPropuestaComprasAsync(string periodo, string? ruc = null, CancellationToken cancellationToken = default, string? etiqueta = null);
}
