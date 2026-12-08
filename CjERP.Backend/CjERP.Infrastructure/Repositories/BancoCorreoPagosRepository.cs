using CjERP.Application.DTOs;
using CjERP.Application.Interfaces.Repositories;
using CjERP.Infrastructure.Persistence.Sql;
using Dapper;
using Microsoft.Data.SqlClient;

namespace CjERP.Infrastructure.Repositories;

/// <summary>
/// Pagos bancarios leídos desde correo. Las tablas las crea el script <c>Database/Finanzas/20_BancoCorreoPagos.sql</c>
/// (PV: pendiente de ejecutar); a diferencia de otros jobs, el backend NO las autocrea.
/// </summary>
public sealed class BancoCorreoPagosRepository : IBancoCorreoPagosRepository
{
    private const string CodigoJob = "BANCO_CORREO_PAGOS";
    private const int MaxTexto = 2_000_000;   // tope defensivo para el cuerpo guardado (caracteres)
    private readonly ISqlCommandFactory _sqlCommandFactory;

    public BancoCorreoPagosRepository(ISqlCommandFactory sqlCommandFactory)
    {
        _sqlCommandFactory = sqlCommandFactory;
    }

    // ---------- Configuración y log del job ----------

    public async Task<BancoCorreoPagosConfigDto?> ObtenerConfiguracionAsync(CancellationToken cancellationToken = default)
    {
        await using var connection = _sqlCommandFactory.CreateConnection();
        return await connection.QuerySingleOrDefaultAsync<BancoCorreoPagosConfigDto>(new CommandDefinition(
            """
            SELECT TOP 1
                c.CodigoJob, c.Activo, c.HoraEjecucion, c.TimeZone, c.CronExpression, c.DiasIniciales,
                l.FechaInicioEjecucion AS UltimaEjecucion, l.Estado AS UltimoEstado, l.Mensaje
            FROM dbo.BancoCorreoPagosJobConfig c
            OUTER APPLY (
                SELECT TOP 1 FechaInicioEjecucion, Estado, Mensaje
                FROM dbo.BancoCorreoPagosLog
                ORDER BY Id DESC
            ) l
            WHERE c.CodigoJob = @CodigoJob;
            """,
            new { CodigoJob },
            cancellationToken: cancellationToken));
    }

    public async Task GuardarConfiguracionAsync(
        BancoCorreoPagosConfigDto configuracion,
        string usuario,
        CancellationToken cancellationToken = default)
    {
        await using var connection = _sqlCommandFactory.CreateConnection();
        await connection.ExecuteAsync(new CommandDefinition(
            """
            UPDATE dbo.BancoCorreoPagosJobConfig
            SET Activo = @Activo,
                HoraEjecucion = @HoraEjecucion,
                CronExpression = @CronExpression,
                TimeZone = @TimeZone,
                DiasIniciales = @DiasIniciales,
                UsuarioModificacion = @UsuarioModificacion,
                FechaModificacion = SYSUTCDATETIME()
            WHERE CodigoJob = @CodigoJob;
            """,
            new
            {
                CodigoJob,
                configuracion.Activo,
                configuracion.HoraEjecucion,
                configuracion.CronExpression,
                configuracion.TimeZone,
                configuracion.DiasIniciales,
                UsuarioModificacion = usuario
            },
            cancellationToken: cancellationToken));
    }

    public async Task<IReadOnlyList<BancoCorreoReglaDto>> ObtenerReglasAsync(CancellationToken cancellationToken = default)
    {
        await using var connection = _sqlCommandFactory.CreateConnection();
        var rows = await connection.QueryAsync<BancoCorreoReglaDto>(new CommandDefinition(
            "SELECT Banco, DondeBuscar, Patron FROM dbo.BancoCorreoConfig WHERE Activo = 1 ORDER BY Id;",
            cancellationToken: cancellationToken));
        return rows.AsList();
    }

    public async Task<string?> ObtenerClaveAccesoAsync(CancellationToken cancellationToken = default)
    {
        await using var connection = _sqlCommandFactory.CreateConnection();
        var clave = await connection.ExecuteScalarAsync<string?>(new CommandDefinition(
            "SELECT TOP (1) ValorIni FROM dbo.Constante WHERE Campo = 'clave_banco' ORDER BY Correlativo;",
            cancellationToken: cancellationToken));
        return string.IsNullOrWhiteSpace(clave) ? null : clave.Trim();
    }

    public async Task<long> IniciarLogAsync(BancoCorreoPagosLogDto log, CancellationToken cancellationToken = default)
    {
        await using var connection = _sqlCommandFactory.CreateConnection();
        return await connection.ExecuteScalarAsync<long>(new CommandDefinition(
            """
            INSERT INTO dbo.BancoCorreoPagosLog (TipoEjecucion, Estado, DesdeFecha, FechaInicioEjecucion, Usuario, Mensaje)
            OUTPUT INSERTED.Id
            VALUES (@TipoEjecucion, @Estado, @DesdeFecha, @FechaInicioEjecucion, @Usuario, @Mensaje);
            """,
            log,
            cancellationToken: cancellationToken));
    }

    public async Task FinalizarLogAsync(long id, BancoCorreoPagosLogDto log, CancellationToken cancellationToken = default)
    {
        await using var connection = _sqlCommandFactory.CreateConnection();
        await connection.ExecuteAsync(new CommandDefinition(
            """
            UPDATE dbo.BancoCorreoPagosLog
            SET Estado = @Estado,
                DesdeFecha = @DesdeFecha,
                CorreosLeidos = @CorreosLeidos,
                PagosNuevos = @PagosNuevos,
                Duplicados = @Duplicados,
                NoReconocidos = @NoReconocidos,
                FechaFinEjecucion = @FechaFinEjecucion,
                DuracionSegundos = @DuracionSegundos,
                Mensaje = @Mensaje,
                DetalleError = @DetalleError
            WHERE Id = @Id;
            """,
            new
            {
                Id = id,
                log.Estado,
                log.DesdeFecha,
                log.CorreosLeidos,
                log.PagosNuevos,
                log.Duplicados,
                log.NoReconocidos,
                log.FechaFinEjecucion,
                log.DuracionSegundos,
                log.Mensaje,
                log.DetalleError
            },
            cancellationToken: cancellationToken));
    }

    public async Task<IReadOnlyList<BancoCorreoPagosLogDto>> ObtenerHistorialAsync(int top, CancellationToken cancellationToken = default)
    {
        await using var connection = _sqlCommandFactory.CreateConnection();
        var limit = Math.Clamp(top, 1, 500);
        var rows = await connection.QueryAsync<BancoCorreoPagosLogDto>(new CommandDefinition(
            $"SELECT TOP ({limit}) * FROM dbo.BancoCorreoPagosLog ORDER BY Id DESC;",
            cancellationToken: cancellationToken));
        return rows.AsList();
    }

    public async Task<DateTimeOffset?> ObtenerUltimaCorridaCorrectaAsync(CancellationToken cancellationToken = default)
    {
        await using var connection = _sqlCommandFactory.CreateConnection();
        return await connection.ExecuteScalarAsync<DateTimeOffset?>(new CommandDefinition(
            "SELECT MAX(FechaInicioEjecucion) FROM dbo.BancoCorreoPagosLog WHERE Estado = 'COMPLETADO';",
            cancellationToken: cancellationToken));
    }

    // ---------- Correos y pagos ----------

    public async Task<ISet<string>> ObtenerMessageIdsAsync(DateTime desde, CancellationToken cancellationToken = default)
    {
        await using var connection = _sqlCommandFactory.CreateConnection();
        var rows = await connection.QueryAsync<string>(new CommandDefinition(
            "SELECT MessageId FROM dbo.BancoCorreoLectura WHERE FechaCorreo >= @Desde;",
            new { Desde = desde },
            cancellationToken: cancellationToken));
        return new HashSet<string>(rows, StringComparer.Ordinal);
    }

    public async Task<BancoCorreoRegistroResultado> RegistrarAsync(
        BancoCorreoMensaje mensaje,
        string banco,
        BancoPagoParseadoDto? pago,
        string? detalle,
        long idLog,
        CancellationToken cancellationToken = default)
    {
        await using var connection = _sqlCommandFactory.CreateConnection();
        await connection.OpenAsync(cancellationToken);
        await using var transaction = await connection.BeginTransactionAsync(cancellationToken);

        var existe = await connection.ExecuteScalarAsync<int>(new CommandDefinition(
            "SELECT COUNT(1) FROM dbo.BancoCorreoLectura WITH (UPDLOCK, HOLDLOCK) WHERE MessageId = @MessageId;",
            new { mensaje.MessageId },
            transaction,
            cancellationToken: cancellationToken));
        if (existe > 0)
        {
            await transaction.RollbackAsync(cancellationToken);
            return BancoCorreoRegistroResultado.YaLeido;
        }

        var duplicado = pago?.NroOperacion is not null && await connection.ExecuteScalarAsync<int>(new CommandDefinition(
            "SELECT COUNT(1) FROM dbo.BancoPago WHERE Banco = @Banco AND NroOperacion = @NroOperacion;",
            new { pago.Banco, pago.NroOperacion },
            transaction,
            cancellationToken: cancellationToken)) > 0;

        var estado = pago is null ? "NO_RECONOCIDO" : duplicado ? "DUPLICADO" : "PROCESADO";
        var idLectura = await connection.ExecuteScalarAsync<long>(new CommandDefinition(
            """
            INSERT INTO dbo.BancoCorreoLectura
                (MessageId, Banco, FechaCorreo, Asunto, Estado, Detalle, CuerpoTexto, CuerpoHtml, IdLog)
            OUTPUT INSERTED.Id
            VALUES (@MessageId, @Banco, @FechaCorreo, @Asunto, @Estado, @Detalle, @CuerpoTexto, @CuerpoHtml, @IdLog);
            """,
            new
            {
                mensaje.MessageId,
                Banco = banco,
                FechaCorreo = HoraLima(mensaje.Fecha),
                Asunto = Recortar(mensaje.Asunto, 500),
                Estado = estado,
                Detalle = Recortar(detalle ?? (duplicado ? "Número de operación ya registrado." : null), 1000),
                CuerpoTexto = Recortar(mensaje.TextoPlano, MaxTexto),
                CuerpoHtml = Recortar(mensaje.Html, MaxTexto),
                IdLog = idLog
            },
            transaction,
            cancellationToken: cancellationToken));

        if (pago is not null && !duplicado)
        {
            await InsertarPagoAsync(connection, transaction, idLectura, mensaje, pago, cancellationToken);
        }

        await transaction.CommitAsync(cancellationToken);
        return pago is null
            ? BancoCorreoRegistroResultado.NoReconocido
            : duplicado ? BancoCorreoRegistroResultado.Duplicado : BancoCorreoRegistroResultado.PagoNuevo;
    }

    public async Task<bool> PromoverLecturaAsync(
        long idLectura,
        BancoPagoParseadoDto pago,
        long idLog,
        CancellationToken cancellationToken = default)
    {
        await using var connection = _sqlCommandFactory.CreateConnection();
        await connection.OpenAsync(cancellationToken);
        await using var transaction = await connection.BeginTransactionAsync(cancellationToken);

        var lectura = await connection.QuerySingleOrDefaultAsync<LecturaEstado>(
            new CommandDefinition(
                "SELECT MessageId, FechaCorreo, Estado FROM dbo.BancoCorreoLectura WITH (UPDLOCK) WHERE Id = @Id;",
                new { Id = idLectura },
                transaction,
                cancellationToken: cancellationToken));
        if (lectura is null || lectura.Estado != "NO_RECONOCIDO")
        {
            await transaction.RollbackAsync(cancellationToken);
            return false;
        }

        var duplicado = pago.NroOperacion is not null && await connection.ExecuteScalarAsync<int>(new CommandDefinition(
            "SELECT COUNT(1) FROM dbo.BancoPago WHERE Banco = @Banco AND NroOperacion = @NroOperacion;",
            new { pago.Banco, pago.NroOperacion },
            transaction,
            cancellationToken: cancellationToken)) > 0;

        await connection.ExecuteAsync(new CommandDefinition(
            "UPDATE dbo.BancoCorreoLectura SET Estado = @Estado, Detalle = @Detalle, IdLog = @IdLog WHERE Id = @Id;",
            new
            {
                Id = idLectura,
                Estado = duplicado ? "DUPLICADO" : "PROCESADO",
                Detalle = duplicado ? "Número de operación ya registrado." : "Reprocesado.",
                IdLog = idLog
            },
            transaction,
            cancellationToken: cancellationToken));

        if (!duplicado)
        {
            await InsertarPagoAsync(
                connection, transaction, idLectura,
                new BancoCorreoMensaje(lectura.MessageId, DateTimeOffset.MinValue, string.Empty, null, null),
                pago, cancellationToken, lectura.FechaCorreo);
        }

        await transaction.CommitAsync(cancellationToken);
        return !duplicado;
    }

    private static Task InsertarPagoAsync(
        SqlConnection connection,
        System.Data.Common.DbTransaction transaction,
        long idLectura,
        BancoCorreoMensaje mensaje,
        BancoPagoParseadoDto pago,
        CancellationToken cancellationToken,
        DateTime? fechaCorreoLima = null)
    {
        return connection.ExecuteAsync(new CommandDefinition(
            """
            INSERT INTO dbo.BancoPago
                (IdLectura, Banco, FechaCorreo, FechaOperacion, NroOperacion, TipoOperacion, TipoMoneda, Moneda, Monto,
                 Comision, Itf, TotalCargado, CuentaOrigenTipo, CuentaOrigenNumero, DestinoNombre, DestinoCuenta,
                 BeneficiarioNombre, BeneficiarioTelefono, Canal, Concepto, MedioPago, Ambito)
            VALUES
                (@IdLectura, @Banco, @FechaCorreo, @FechaOperacion, @NroOperacion, @TipoOperacion, @TipoMoneda, @Moneda, @Monto,
                 @Comision, @Itf, @TotalCargado, @CuentaOrigenTipo, @CuentaOrigenNumero, @DestinoNombre, @DestinoCuenta,
                 @BeneficiarioNombre, @BeneficiarioTelefono, @Canal, @Concepto, @MedioPago, @Ambito);
            """,
            new
            {
                IdLectura = idLectura,
                pago.Banco,
                FechaCorreo = fechaCorreoLima ?? HoraLima(mensaje.Fecha),
                pago.FechaOperacion,
                NroOperacion = Recortar(pago.NroOperacion, 50),
                TipoOperacion = Recortar(pago.TipoOperacion, 200),
                pago.TipoMoneda,
                Moneda = Recortar(pago.Moneda, 30),
                pago.Monto,
                pago.Comision,
                pago.Itf,
                pago.TotalCargado,
                CuentaOrigenTipo = Recortar(pago.CuentaOrigenTipo, 100),
                CuentaOrigenNumero = Recortar(pago.CuentaOrigenNumero, 100),
                DestinoNombre = Recortar(pago.DestinoNombre, 300),
                DestinoCuenta = Recortar(pago.DestinoCuenta, 100),
                BeneficiarioNombre = Recortar(pago.BeneficiarioNombre, 300),
                BeneficiarioTelefono = Recortar(pago.BeneficiarioTelefono, 50),
                Canal = Recortar(pago.Canal, 100),
                Concepto = Recortar(pago.Concepto, 500),
                MedioPago = Recortar(pago.MedioPago, 20),
                Ambito = Recortar(pago.Ambito, 10)
            },
            transaction,
            cancellationToken: cancellationToken));
    }

    // ---------- Consultas ----------

    public async Task<IReadOnlyList<BancoPagoDto>> ListarPagosAsync(BancoPagoFiltroDto filtro, CancellationToken cancellationToken = default)
    {
        await using var connection = _sqlCommandFactory.CreateConnection();
        var rows = await connection.QueryAsync<BancoPagoDto>(new CommandDefinition(
            """
            SELECT TOP (5000)
                p.Id, p.Banco, p.FechaPago, p.FechaCorreo, p.FechaOperacion, p.NroOperacion, p.TipoOperacion, p.TipoMoneda, p.Moneda, p.Monto,
                p.Comision, p.Itf, p.TotalCargado, p.CuentaOrigenTipo, p.CuentaOrigenNumero, p.DestinoNombre, p.DestinoCuenta,
                p.BeneficiarioNombre, p.BeneficiarioTelefono, p.Canal, p.Concepto,
                -- Si la cuenta/tarjeta de origen esta en BancoCuentaConfig manda esa regla (credito/debito, empresa/personal).
                COALESCE(c.Medio, p.MedioPago) AS MedioPago,
                COALESCE(c.Ambito, p.Ambito) AS Ambito
            FROM dbo.BancoPago p
            OUTER APPLY (
                SELECT TOP (1) cc.Medio, cc.Ambito
                FROM dbo.BancoCuentaConfig cc
                WHERE cc.Activo = 1 AND cc.Banco = p.Banco
                  AND RIGHT(p.CuentaOrigenNumero, LEN(cc.Referencia)) = cc.Referencia
                ORDER BY LEN(cc.Referencia) DESC, cc.Id
            ) c
            WHERE (@Banco IS NULL OR p.Banco = @Banco)
              AND (@Desde IS NULL OR p.FechaPago >= @Desde)
              AND (@HastaExclusivo IS NULL OR p.FechaPago < @HastaExclusivo)
              AND (@TipoMoneda IS NULL OR p.TipoMoneda = @TipoMoneda)
              AND (@MedioPago IS NULL OR COALESCE(c.Medio, p.MedioPago) = @MedioPago)
              AND (@Ambito IS NULL OR COALESCE(c.Ambito, p.Ambito) = @Ambito)
            ORDER BY p.FechaPago DESC, p.Id DESC;
            """,
            new
            {
                Banco = string.IsNullOrWhiteSpace(filtro.Banco) ? null : filtro.Banco.Trim().ToUpperInvariant(),
                Desde = filtro.Desde?.Date,
                HastaExclusivo = filtro.Hasta?.Date.AddDays(1),
                filtro.TipoMoneda,
                MedioPago = string.IsNullOrWhiteSpace(filtro.MedioPago) ? null : filtro.MedioPago.Trim().ToUpperInvariant(),
                Ambito = string.IsNullOrWhiteSpace(filtro.Ambito) ? null : filtro.Ambito.Trim().ToUpperInvariant()
            },
            cancellationToken: cancellationToken));
        return rows.AsList();
    }

    public async Task<IReadOnlyList<BancoCorreoLecturaDto>> ListarLecturasAsync(string? estado, int top, CancellationToken cancellationToken = default)
    {
        await using var connection = _sqlCommandFactory.CreateConnection();
        var limit = Math.Clamp(top, 1, 1000);
        var rows = await connection.QueryAsync<BancoCorreoLecturaDto>(new CommandDefinition(
            $"""
            SELECT TOP ({limit}) Id, MessageId, Banco, FechaCorreo, Asunto, Estado, Detalle, IdLog, FechaLectura
            FROM dbo.BancoCorreoLectura
            WHERE (@Estado IS NULL OR Estado = @Estado)
            ORDER BY FechaCorreo DESC, Id DESC;
            """,
            new { Estado = string.IsNullOrWhiteSpace(estado) ? null : estado.Trim().ToUpperInvariant() },
            cancellationToken: cancellationToken));
        return rows.AsList();
    }

    public async Task<IReadOnlyList<BancoCorreoLecturaCuerpoDto>> ObtenerNoReconocidosAsync(int top, CancellationToken cancellationToken = default)
    {
        await using var connection = _sqlCommandFactory.CreateConnection();
        var limit = Math.Clamp(top, 1, 1000);
        var rows = await connection.QueryAsync<BancoCorreoLecturaCuerpoDto>(new CommandDefinition(
            $"""
            SELECT TOP ({limit}) Id, MessageId, Banco, FechaCorreo, Asunto, CuerpoTexto, CuerpoHtml
            FROM dbo.BancoCorreoLectura
            WHERE Estado = 'NO_RECONOCIDO'
            ORDER BY FechaCorreo DESC, Id DESC;
            """,
            cancellationToken: cancellationToken));
        return rows.AsList();
    }

    private sealed class LecturaEstado
    {
        public string MessageId { get; set; } = string.Empty;
        public DateTime FechaCorreo { get; set; }
        public string Estado { get; set; } = string.Empty;
    }

    // Perú no tiene horario de verano: la hora de Lima es UTC-5 todo el año.
    private static DateTime HoraLima(DateTimeOffset fecha) =>
        fecha.ToOffset(TimeSpan.FromHours(-5)).DateTime;

    private static string? Recortar(string? valor, int max) =>
        valor is null ? null : valor.Length <= max ? valor : valor[..max];
}
