using CjERP.Application.DTOs;
using CjERP.Application.Interfaces.Repositories;
using CjERP.Infrastructure.Persistence.Sql;
using Dapper;

namespace CjERP.Infrastructure.Repositories;

/// <summary>Configuración e historial del job SIRE de SUNAT. Tablas en Database/Reportes/01_pt_SunatSireJob.sql; nace INACTIVO.</summary>
public sealed class PtSunatSireJobRepository : IPtSunatSireJobRepository
{
    private const string CodigoJob = "SUNAT_SIRE_VENTAS";
    private readonly ISqlCommandFactory _sqlCommandFactory;

    public PtSunatSireJobRepository(ISqlCommandFactory sqlCommandFactory)
    {
        _sqlCommandFactory = sqlCommandFactory;
    }

    public async Task<SunatSireJobConfigDto?> ObtenerConfiguracionAsync(CancellationToken cancellationToken = default)
    {
        await using var connection = _sqlCommandFactory.CreateConnection();

        return await connection.QuerySingleOrDefaultAsync<SunatSireJobConfigDto>(new CommandDefinition(
            """
            SELECT TOP 1
                c.CodigoJob, c.Activo, c.HoraEjecucion, c.TimeZone, c.CronExpression,
                l.FechaInicioEjecucion AS UltimaEjecucion,
                l.Estado AS UltimoEstado,
                l.CantidadRegistros AS UltimaCantidadRegistros,
                l.CantidadNuevos AS UltimaCantidadNuevos,
                l.Mensaje
            FROM dbo.pt_SunatSireJobConfig c
            OUTER APPLY (
                SELECT TOP 1 FechaInicioEjecucion, Estado, CantidadRegistros, CantidadNuevos, Mensaje
                FROM dbo.pt_SunatSireJobLog
                ORDER BY Id DESC
            ) l
            WHERE c.CodigoJob = @CodigoJob;
            """,
            new { CodigoJob },
            cancellationToken: cancellationToken));
    }

    public async Task GuardarConfiguracionAsync(SunatSireJobConfigDto configuracion, string usuario, CancellationToken cancellationToken = default)
    {
        await using var connection = _sqlCommandFactory.CreateConnection();

        await connection.ExecuteAsync(new CommandDefinition(
            """
            UPDATE dbo.pt_SunatSireJobConfig
            SET Activo = @Activo, HoraEjecucion = @HoraEjecucion, CronExpression = @CronExpression, TimeZone = @TimeZone,
                UsuarioModificacion = @UsuarioModificacion, FechaModificacion = SYSUTCDATETIME()
            WHERE CodigoJob = @CodigoJob;
            """,
            new
            {
                CodigoJob,
                configuracion.Activo,
                configuracion.HoraEjecucion,
                configuracion.CronExpression,
                configuracion.TimeZone,
                UsuarioModificacion = usuario
            },
            cancellationToken: cancellationToken));
    }

    public async Task<long> IniciarLogAsync(SunatSireJobLogDto log, CancellationToken cancellationToken = default)
    {
        await using var connection = _sqlCommandFactory.CreateConnection();

        return await connection.ExecuteScalarAsync<long>(new CommandDefinition(
            """
            INSERT INTO dbo.pt_SunatSireJobLog (TipoEjecucion, Periodos, Estado, FechaInicioEjecucion, Usuario, Mensaje)
            OUTPUT INSERTED.Id
            VALUES (@TipoEjecucion, @Periodos, @Estado, @FechaInicioEjecucion, @Usuario, @Mensaje);
            """,
            log,
            cancellationToken: cancellationToken));
    }

    public async Task FinalizarLogAsync(long id, SunatSireJobLogDto log, CancellationToken cancellationToken = default)
    {
        await using var connection = _sqlCommandFactory.CreateConnection();

        await connection.ExecuteAsync(new CommandDefinition(
            """
            UPDATE dbo.pt_SunatSireJobLog
            SET CantidadRegistros = @CantidadRegistros, CantidadNuevos = @CantidadNuevos, CantidadExistentes = @CantidadExistentes,
                CantidadInvalidos = @CantidadInvalidos, Estado = @Estado, FechaFinEjecucion = @FechaFinEjecucion,
                DuracionSegundos = @DuracionSegundos, Mensaje = @Mensaje, DetalleError = @DetalleError
            WHERE Id = @Id;
            """,
            new
            {
                Id = id,
                log.CantidadRegistros,
                log.CantidadNuevos,
                log.CantidadExistentes,
                log.CantidadInvalidos,
                log.Estado,
                log.FechaFinEjecucion,
                log.DuracionSegundos,
                log.Mensaje,
                log.DetalleError
            },
            cancellationToken: cancellationToken));
    }

    public async Task<IReadOnlyList<SunatSireJobLogDto>> ObtenerHistorialAsync(int top, CancellationToken cancellationToken = default)
    {
        await using var connection = _sqlCommandFactory.CreateConnection();
        var limit = Math.Clamp(top, 1, 500);

        var rows = await connection.QueryAsync<SunatSireJobLogDto>(new CommandDefinition(
            $"SELECT TOP ({limit}) * FROM dbo.pt_SunatSireJobLog ORDER BY Id DESC;",
            cancellationToken: cancellationToken));
        return rows.AsList();
    }

    public async Task<IReadOnlyDictionary<string, string>> ObtenerNombresEmpresasAsync(IEnumerable<string> rucs, CancellationToken cancellationToken = default)
    {
        var lista = rucs.Select(r => r.Trim()).Where(r => r.Length > 0).Distinct().ToList();
        var resultado = new Dictionary<string, string>();
        if (lista.Count == 0) return resultado;

        await using var connection = _sqlCommandFactory.CreateConnection();
        var filas = await connection.QueryAsync<(string Ruc, string? Nombre)>(new CommandDefinition(
            """
            SELECT r.Ruc,
                   COALESCE(
                       (SELECT TOP (1) NULLIF(LTRIM(RTRIM(c.ValorIni)), '') FROM dbo.pt_Constante c
                         WHERE c.Campo = 'EMPRESA_cj' AND LTRIM(RTRIM(c.Adicional)) = r.Ruc ORDER BY c.Correlativo),
                       (SELECT TOP (1) NULLIF(LTRIM(RTRIM(x.RazonSocialEmisor)), '') FROM dbo.pt_CxcDocumentos x
                         WHERE x.RucEmisor = r.Ruc AND NULLIF(LTRIM(RTRIM(x.RazonSocialEmisor)), '') IS NOT NULL ORDER BY x.FechaCarga DESC, x.IdDocumento DESC),
                       (SELECT TOP (1) NULLIF(LTRIM(RTRIM(y.RazonSocialComprador)), '') FROM dbo.pt_CxpDocumentos y
                         WHERE y.RucComprador = r.Ruc AND NULLIF(LTRIM(RTRIM(y.RazonSocialComprador)), '') IS NOT NULL ORDER BY y.FechaCarga DESC, y.IdDocumento DESC)
                   ) AS Nombre
            FROM (SELECT DISTINCT LTRIM(RTRIM(value)) AS Ruc FROM STRING_SPLIT(@Rucs, ',')) r;
            """,
            new { Rucs = string.Join(",", lista) },
            cancellationToken: cancellationToken));
        foreach (var (ruc, nombre) in filas)
        {
            if (!string.IsNullOrWhiteSpace(nombre)) resultado[ruc] = nombre!;
        }

        return resultado;
    }
}
