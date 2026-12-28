using System.Data;
using CjERP.Application.DTOs;
using CjERP.Application.Interfaces.Services;
using CjERP.Infrastructure.Persistence.Sql;
using Dapper;

namespace CjERP.Infrastructure.Services;

/// <summary>Registra cambios en dbo.pt_AuditoriaCambios por dbo.sp_pt_AuditoriaCambios_Registrar (Database/Auditoria/01).</summary>
public sealed class PtAuditoriaCambiosService : IPtAuditoriaCambiosService
{
    private const string RegistrarSp = "dbo.sp_pt_AuditoriaCambios_Registrar";

    // Las altas (INSERT/CREAR) no se auditan; solo modificaciones y eliminaciones.
    private static readonly HashSet<string> AccionesAlta = new(StringComparer.OrdinalIgnoreCase)
    {
        "INSERT", "INSERTAR", "CREAR", "CREATE", "ALTA", "NUEVO", "AGREGAR"
    };

    private readonly ISqlCommandFactory _sqlCommandFactory;

    public PtAuditoriaCambiosService(ISqlCommandFactory sqlCommandFactory)
    {
        _sqlCommandFactory = sqlCommandFactory;
    }

    public Task RegistrarAsync(AuditoriaCambioDto cambio, CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(cambio);
        return RegistrarLoteAsync([cambio], cancellationToken);
    }

    public async Task RegistrarLoteAsync(IEnumerable<AuditoriaCambioDto> cambios, CancellationToken cancellationToken = default)
    {
        var lote = cambios
            .Where(static c => c is not null && !(!string.IsNullOrWhiteSpace(c.Accion) && AccionesAlta.Contains(c.Accion.Trim())))
            .Where(static c =>
                !string.IsNullOrWhiteSpace(c.Modulo) && !string.IsNullOrWhiteSpace(c.Entidad) &&
                !string.IsNullOrWhiteSpace(c.IdRegistro) && !string.IsNullOrWhiteSpace(c.Accion) &&
                !string.IsNullOrWhiteSpace(c.Campo) && !string.IsNullOrWhiteSpace(c.UsuarioAccion))
            .ToList();
        if (lote.Count == 0) return;

        await using var connection = _sqlCommandFactory.CreateConnection();
        await connection.OpenAsync(cancellationToken);
        foreach (var c in lote)
        {
            await connection.ExecuteAsync(_sqlCommandFactory.Create(
                RegistrarSp,
                new
                {
                    Modulo = c.Modulo.Trim(),
                    Entidad = c.Entidad.Trim(),
                    IdRegistro = c.IdRegistro.Trim(),
                    Accion = c.Accion.Trim().ToUpperInvariant(),
                    Seccion = Nulo(c.Seccion),
                    Campo = c.Campo.Trim(),
                    ValorAnterior = Nulo(c.ValorAnterior),
                    ValorNuevo = Nulo(c.ValorNuevo),
                    UsuarioAccion = c.UsuarioAccion.Trim(),
                    Observacion = Nulo(c.Observacion)
                },
                CommandType.StoredProcedure, cancellationToken));
        }
    }

    private static string? Nulo(string? v) => string.IsNullOrWhiteSpace(v) ? null : v.Trim();
}
