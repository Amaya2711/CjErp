using CjERP.Application.DTOs;
using CjERP.Application.Interfaces.Repositories;
using CjERP.Infrastructure.Persistence.Sql;
using Dapper;
using Microsoft.Data.SqlClient;

namespace CjERP.Infrastructure.Repositories;

/// <summary>Configuración e historial del job SIRE de SUNAT. Las tablas se crean solas si faltan (como los otros jobs); nace INACTIVO.</summary>
public sealed class SunatSireJobRepository : ISunatSireJobRepository
{
    private const string CodigoJob = "SUNAT_SIRE_VENTAS";
    private readonly ISqlCommandFactory _sqlCommandFactory;

    public SunatSireJobRepository(ISqlCommandFactory sqlCommandFactory)
    {
        _sqlCommandFactory = sqlCommandFactory;
    }

    public async Task<SunatSireJobConfigDto?> ObtenerConfiguracionAsync(CancellationToken cancellationToken = default)
    {
        await using var connection = _sqlCommandFactory.CreateConnection();
        await EnsureSchemaAsync(connection, cancellationToken);

        return await connection.QuerySingleOrDefaultAsync<SunatSireJobConfigDto>(new CommandDefinition(
            """
            SELECT TOP 1
                c.CodigoJob, c.Activo, c.HoraEjecucion, c.TimeZone, c.CronExpression,
                l.FechaInicioEjecucion AS UltimaEjecucion,
                l.Estado AS UltimoEstado,
                l.CantidadRegistros AS UltimaCantidadRegistros,
                l.CantidadNuevos AS UltimaCantidadNuevos,
                l.Mensaje
            FROM dbo.SunatSireJobConfig c
            OUTER APPLY (
                SELECT TOP 1 FechaInicioEjecucion, Estado, CantidadRegistros, CantidadNuevos, Mensaje
                FROM dbo.SunatSireJobLog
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
        await EnsureSchemaAsync(connection, cancellationToken);

        await connection.ExecuteAsync(new CommandDefinition(
            """
            UPDATE dbo.SunatSireJobConfig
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
        await EnsureSchemaAsync(connection, cancellationToken);

        return await connection.ExecuteScalarAsync<long>(new CommandDefinition(
            """
            INSERT INTO dbo.SunatSireJobLog (TipoEjecucion, Periodos, Estado, FechaInicioEjecucion, Usuario, Mensaje)
            OUTPUT INSERTED.Id
            VALUES (@TipoEjecucion, @Periodos, @Estado, @FechaInicioEjecucion, @Usuario, @Mensaje);
            """,
            log,
            cancellationToken: cancellationToken));
    }

    public async Task FinalizarLogAsync(long id, SunatSireJobLogDto log, CancellationToken cancellationToken = default)
    {
        await using var connection = _sqlCommandFactory.CreateConnection();
        await EnsureSchemaAsync(connection, cancellationToken);

        await connection.ExecuteAsync(new CommandDefinition(
            """
            UPDATE dbo.SunatSireJobLog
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
        await EnsureSchemaAsync(connection, cancellationToken);
        var limit = Math.Clamp(top, 1, 500);

        var rows = await connection.QueryAsync<SunatSireJobLogDto>(new CommandDefinition(
            $"SELECT TOP ({limit}) * FROM dbo.SunatSireJobLog ORDER BY Id DESC;",
            cancellationToken: cancellationToken));
        return rows.AsList();
    }

    // Versión versionada: Database/Reportes/07_SunatSireJob.sql. Debe coincidir con este esquema.
    private static async Task EnsureSchemaAsync(SqlConnection connection, CancellationToken cancellationToken)
    {
        await connection.ExecuteAsync(new CommandDefinition(
            """
            IF OBJECT_ID(N'dbo.SunatSireJobConfig', N'U') IS NULL
            BEGIN
                CREATE TABLE dbo.SunatSireJobConfig
                (
                    Id INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_SunatSireJobConfig PRIMARY KEY,
                    CodigoJob VARCHAR(100) NOT NULL CONSTRAINT UQ_SunatSireJobConfig_Codigo UNIQUE,
                    Activo BIT NOT NULL CONSTRAINT DF_SunatSireJobConfig_Activo DEFAULT (0),
                    HoraEjecucion VARCHAR(5) NOT NULL CONSTRAINT DF_SunatSireJobConfig_Hora DEFAULT ('06:00'),
                    CronExpression VARCHAR(100) NOT NULL CONSTRAINT DF_SunatSireJobConfig_Cron DEFAULT ('0 6 * * *'),
                    TimeZone VARCHAR(100) NOT NULL CONSTRAINT DF_SunatSireJobConfig_TimeZone DEFAULT ('SA Pacific Standard Time'),
                    UsuarioModificacion VARCHAR(200) NULL,
                    FechaModificacion DATETIME2(0) NOT NULL CONSTRAINT DF_SunatSireJobConfig_Fecha DEFAULT (SYSUTCDATETIME())
                );
            END;
            IF NOT EXISTS (SELECT 1 FROM dbo.SunatSireJobConfig WHERE CodigoJob = 'SUNAT_SIRE_VENTAS')
            BEGIN
                INSERT INTO dbo.SunatSireJobConfig (CodigoJob, Activo, HoraEjecucion, CronExpression, TimeZone)
                VALUES ('SUNAT_SIRE_VENTAS', 0, '06:00', '0 6 * * *', 'SA Pacific Standard Time');
            END;
            IF OBJECT_ID(N'dbo.SunatSireJobLog', N'U') IS NULL
            BEGIN
                CREATE TABLE dbo.SunatSireJobLog
                (
                    Id BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT PK_SunatSireJobLog PRIMARY KEY,
                    TipoEjecucion VARCHAR(20) NOT NULL,
                    Periodos VARCHAR(100) NOT NULL CONSTRAINT DF_SunatSireJobLog_Per DEFAULT (''),
                    CantidadRegistros INT NOT NULL CONSTRAINT DF_SunatSireJobLog_Cant DEFAULT (0),
                    CantidadNuevos INT NOT NULL CONSTRAINT DF_SunatSireJobLog_Nue DEFAULT (0),
                    CantidadExistentes INT NOT NULL CONSTRAINT DF_SunatSireJobLog_Exi DEFAULT (0),
                    CantidadInvalidos INT NOT NULL CONSTRAINT DF_SunatSireJobLog_Inv DEFAULT (0),
                    Estado VARCHAR(20) NOT NULL,
                    FechaInicioEjecucion DATETIMEOFFSET(0) NOT NULL,
                    FechaFinEjecucion DATETIMEOFFSET(0) NULL,
                    DuracionSegundos INT NOT NULL CONSTRAINT DF_SunatSireJobLog_Dur DEFAULT (0),
                    Usuario VARCHAR(200) NULL,
                    Mensaje NVARCHAR(1000) NULL,
                    DetalleError NVARCHAR(MAX) NULL
                );
            END;
            """,
            cancellationToken: cancellationToken));
    }
}
