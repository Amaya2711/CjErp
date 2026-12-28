using CjERP.Application.DTOs;

namespace CjERP.Application.Interfaces.Repositories;

public interface IPtSunatSireJobRepository
{
    Task<SunatSireJobConfigDto?> ObtenerConfiguracionAsync(CancellationToken cancellationToken = default);
    Task GuardarConfiguracionAsync(SunatSireJobConfigDto configuracion, string usuario, CancellationToken cancellationToken = default);
    Task<long> IniciarLogAsync(SunatSireJobLogDto log, CancellationToken cancellationToken = default);
    Task FinalizarLogAsync(long id, SunatSireJobLogDto log, CancellationToken cancellationToken = default);
    Task<IReadOnlyList<SunatSireJobLogDto>> ObtenerHistorialAsync(int top, CancellationToken cancellationToken = default);

    /// <summary>Nombre por RUC: pt_Constante EMPRESA_cj (Adicional = RUC, ValorIni = nombre) o razon social mas reciente en pt_CxcDocumentos / pt_CxpDocumentos.</summary>
    Task<IReadOnlyDictionary<string, string>> ObtenerNombresEmpresasAsync(IEnumerable<string> rucs, CancellationToken cancellationToken = default);
}
