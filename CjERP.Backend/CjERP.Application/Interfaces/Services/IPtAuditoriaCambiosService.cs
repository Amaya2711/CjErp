using CjERP.Application.DTOs;

namespace CjERP.Application.Interfaces.Services;

/// <summary>Auditoria de cambios de T&S (dbo.pt_AuditoriaCambios via dbo.sp_pt_AuditoriaCambios_Registrar).</summary>
public interface IPtAuditoriaCambiosService
{
    Task RegistrarAsync(AuditoriaCambioDto cambio, CancellationToken cancellationToken = default);

    Task RegistrarLoteAsync(IEnumerable<AuditoriaCambioDto> cambios, CancellationToken cancellationToken = default);
}
