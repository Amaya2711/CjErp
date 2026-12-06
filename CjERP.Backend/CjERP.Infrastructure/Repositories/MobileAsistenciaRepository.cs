using System.Data;
using CjERP.Application.Interfaces.Repositories;
using CjERP.Infrastructure.Persistence.Sql;
using Dapper;
using Microsoft.Data.SqlClient;

namespace CjERP.Infrastructure.Repositories;

/// <summary>
/// Port a C# de backend/src/services/asistenciaService.js de la app Cj_Movil_Empleados (mismos SP y mismas tablas de tracking).
/// Las tablas AsistenciaTrackingSesion / AsistenciaTrackingPunto las crea Database/Mobile/Asistencia/01_tablas_tracking.sql
/// (el mismo DDL que ya usaba el backend Node; es idempotente).
/// </summary>
public sealed class MobileAsistenciaRepository : IMobileAsistenciaRepository
{
    private readonly ISqlCommandFactory _sql;

    public MobileAsistenciaRepository(ISqlCommandFactory sql) => _sql = sql;

    public async Task<IReadOnlyList<IDictionary<string, object?>>> ListarMesAsync(int idEmpleado, DateTime? fechaAsistencia, CancellationToken ct = default)
    {
        await using var connection = _sql.CreateConnection();
        // El SP recibe IdEmpleado como varchar(50) (el backend Node lo enviaba así).
        var parametros = new DynamicParameters();
        parametros.Add("IdEmpleado", idEmpleado.ToString(), DbType.AnsiString, size: 50);
        parametros.Add("FechaAsistencia", fechaAsistencia?.Date, DbType.Date);
        var rows = await connection.QueryAsync(_sql.Create("dbo.sp_Asistencia_ListarMes", parametros, CommandType.StoredProcedure, ct));
        return Materializar(rows);
    }

    public async Task<bool?> EmpleadoActivoAsync(int idEmpleadoCj, CancellationToken ct = default)
    {
        await using var connection = _sql.CreateConnection();
        var v = await connection.ExecuteScalarAsync<int?>(_sql.Create(
            "SELECT TOP (1) CASE WHEN ISNULL(IdActivo, 1) = 1 THEN 1 ELSE 0 END FROM dbo.EmpleadoCj WHERE IdEmpleado = @Id",
            new { Id = idEmpleadoCj }, cancellationToken: ct));
        return v is null ? null : v == 1;
    }

    public async Task<MobileAsistenciaMarcaResultado> MarcarAsync(MobileAsistenciaMarcaComando c, CancellationToken ct = default)
    {
        await using var connection = _sql.CreateConnection();
        await connection.OpenAsync(ct);
        await using var cmd = connection.CreateCommand();
        cmd.CommandText = "dbo.sp_Asistencia_Marcar";
        cmd.CommandType = CommandType.StoredProcedure;
        cmd.CommandTimeout = _sql.DefaultCommandTimeoutSeconds;

        cmd.Parameters.Add(new SqlParameter("@UsuarioAct", SqlDbType.Int) { Value = c.IdEmpleado });
        cmd.Parameters.Add(new SqlParameter("@pEnvio", SqlDbType.Int) { Value = c.EsSalida ? 2 : 1 });
        cmd.Parameters.Add(new SqlParameter("@Comentario", SqlDbType.NVarChar, 250) { Value = (object?)Recortar(c.Comentario, 250) ?? DBNull.Value });
        var imagen = (object?)Recortar(c.Imagen, 250) ?? DBNull.Value;
        if (c.EsSalida)
        {
            cmd.Parameters.Add(new SqlParameter("@ImagenSalida", SqlDbType.NVarChar, 250) { Value = imagen });
            cmd.Parameters.Add(Decimal6("@LatitudSalida", c.Latitud));
            cmd.Parameters.Add(Decimal6("@LongitudSalida", c.Longitud));
            cmd.Parameters.Add(new SqlParameter("@EstadoSalida", SqlDbType.Int) { Value = c.EstadoSalida });
        }
        else
        {
            cmd.Parameters.Add(new SqlParameter("@Imagen", SqlDbType.NVarChar, 250) { Value = imagen });
            cmd.Parameters.Add(Decimal6("@Latitud", c.Latitud));
            cmd.Parameters.Add(Decimal6("@Longitud", c.Longitud));
            cmd.Parameters.Add(new SqlParameter("@EstadoMarcacion", SqlDbType.Int) { Value = c.EstadoMarcacion });
        }

        // Igual que el backend Node: se considera registrada si el SP devolvió filas o afectó registros.
        var filasDevueltas = 0;
        int filasAfectadas;
        await using (var reader = await cmd.ExecuteReaderAsync(ct))
        {
            do
            {
                while (await reader.ReadAsync(ct)) filasDevueltas++;
            } while (await reader.NextResultAsync(ct));
            filasAfectadas = Math.Max(reader.RecordsAffected, 0);
        }

        return new MobileAsistenciaMarcaResultado(filasDevueltas > 0 || filasAfectadas > 0, filasDevueltas, filasAfectadas);
    }

    public async Task<int> ActualizarRegistroPrincipalAsync(int idEmpleado, DateTime fechaAsistencia, DateTime horaLima, decimal? lat, decimal? lon, bool esSalida, CancellationToken ct = default)
    {
        await using var connection = _sql.CreateConnection();
        var horaTipo = (await connection.QueryFirstOrDefaultAsync<string?>(_sql.Create(
            @"SELECT TOP (1) t.name FROM sys.columns c INNER JOIN sys.types t ON c.user_type_id = t.user_type_id
              WHERE c.object_id = OBJECT_ID('dbo.Asistencia') AND c.name = 'Hora'",
            cancellationToken: ct)))?.ToLowerInvariant();

        // La columna Hora cambió de tipo entre versiones del esquema: se adapta la conversión (como hacía el Node).
        var horaExpr = horaTipo switch
        {
            "time" => "CONVERT(time(0), @HoraValue)",
            "date" => "CONVERT(date, @HoraValue)",
            _ => "CONVERT(datetime2(0), @HoraValue)"
        };

        var sql = $@"
UPDATE dbo.Asistencia
SET {(esSalida ? "HoraSalida = CONVERT(datetime2(0), @HoraValue), LatitudSalida = @Lat, LongitudSalida = @Lon"
                : $"Hora = {horaExpr}, Latitud = @Lat, Longitud = @Lon")}
WHERE (IdEmpleado = @IdEmpleado OR UsuarioAct = @IdEmpleado)
  AND FechaAsistencia = @FechaAsistencia";

        var p = new DynamicParameters();
        p.Add("IdEmpleado", idEmpleado, DbType.Int32);
        p.Add("FechaAsistencia", fechaAsistencia.Date, DbType.Date);
        p.Add("HoraValue", horaLima.ToString("yyyy-MM-dd HH:mm:ss"), DbType.AnsiString, size: 19);
        p.Add("Lat", lat, DbType.Decimal, precision: 18, scale: 6);
        p.Add("Lon", lon, DbType.Decimal, precision: 18, scale: 6);
        return await connection.ExecuteAsync(_sql.Create(sql, p, cancellationToken: ct));
    }

    public async Task<IReadOnlyList<IDictionary<string, object?>>> ListadoDiarioAsync(string usuarioCre, CancellationToken ct = default)
    {
        await using var connection = _sql.CreateConnection();
        var p = new DynamicParameters();
        p.Add("usuarioCre", usuarioCre, DbType.AnsiString, size: 50);
        return Materializar(await connection.QueryAsync(_sql.Create("dbo.sp_CargarListadoDiario", p, CommandType.StoredProcedure, ct)));
    }

    public async Task<IReadOnlyList<IDictionary<string, object?>>> ConstanteOficinasAsync(CancellationToken ct = default)
    {
        await using var connection = _sql.CreateConnection();
        return Materializar(await connection.QueryAsync(_sql.Create("dbo.sp_Constante_Oficinas", null, CommandType.StoredProcedure, ct)));
    }

    public async Task<MobileTrackingSesionResultado> IniciarSesionTrackingAsync(MobileTrackingInicio i, CancellationToken ct = default)
    {
        await using var connection = _sql.CreateConnection();

        var existente = await connection.QueryFirstOrDefaultAsync<long?>(_sql.Create(
            @"SELECT TOP (1) SesionId FROM dbo.AsistenciaTrackingSesion
              WHERE CodEmp = @CodEmp AND FechaAsistencia = @Fecha AND Estado = 'ACTIVO' ORDER BY SesionId DESC",
            new { i.CodEmp, Fecha = i.FechaAsistencia.Date }, cancellationToken: ct));
        if (existente is not null)
        {
            await connection.ExecuteAsync(_sql.Create(
                "UPDATE dbo.AsistenciaTrackingSesion SET UpdatedAt = SYSDATETIME() WHERE SesionId = @Id",
                new { Id = existente }, cancellationToken: ct));
            return new MobileTrackingSesionResultado(existente, true);
        }

        var p = new DynamicParameters();
        p.Add("CodEmp", i.CodEmp, DbType.AnsiString, size: 50);
        p.Add("UsuarioAct", i.UsuarioAct, DbType.Int32);
        p.Add("Fecha", i.FechaAsistencia.Date, DbType.Date);
        p.Add("Plataforma", Recortar(i.Plataforma, 20), DbType.AnsiString, size: 20);
        p.Add("Lat", i.LatitudIngreso, DbType.Decimal, precision: 18, scale: 6);
        p.Add("Lon", i.LongitudIngreso, DbType.Decimal, precision: 18, scale: 6);
        p.Add("Acc", i.AccuracyIngreso, DbType.Decimal, precision: 18, scale: 6);
        var id = await connection.QueryFirstOrDefaultAsync<long?>(_sql.Create(
            @"INSERT INTO dbo.AsistenciaTrackingSesion
                (CodEmp, UsuarioAct, FechaAsistencia, Plataforma, LatitudIngreso, LongitudIngreso, AccuracyIngreso, Estado, FechaHoraIngreso)
              OUTPUT INSERTED.SesionId
              VALUES (@CodEmp, @UsuarioAct, @Fecha, @Plataforma, @Lat, @Lon, @Acc, 'ACTIVO', SYSDATETIME())",
            p, cancellationToken: ct));
        return new MobileTrackingSesionResultado(id, false);
    }

    public async Task<int> GuardarPuntosTrackingAsync(long sesionId, IReadOnlyList<MobileTrackingPunto> puntos, CancellationToken ct = default)
    {
        await using var connection = _sql.CreateConnection();
        await connection.OpenAsync(ct);
        await using var tx = await connection.BeginTransactionAsync(ct);
        try
        {
            var insertados = 0;
            foreach (var pt in puntos)
            {
                var p = new DynamicParameters();
                p.Add("SesionId", sesionId, DbType.Int64);
                p.Add("FechaHora", pt.FechaHora, DbType.DateTime2);
                p.Add("Lat", pt.Latitud, DbType.Decimal, precision: 18, scale: 6);
                p.Add("Lon", pt.Longitud, DbType.Decimal, precision: 18, scale: 6);
                p.Add("Acc", pt.Accuracy, DbType.Decimal, precision: 18, scale: 6);
                p.Add("Speed", pt.Speed, DbType.Decimal, precision: 18, scale: 6);
                p.Add("Heading", pt.Heading, DbType.Decimal, precision: 18, scale: 6);
                p.Add("Source", Recortar(string.IsNullOrWhiteSpace(pt.Source) ? "background-task" : pt.Source, 50), DbType.AnsiString, size: 50);
                await connection.ExecuteAsync(new CommandDefinition(
                    @"INSERT INTO dbo.AsistenciaTrackingPunto (SesionId, FechaHora, Latitud, Longitud, Accuracy, Speed, Heading, Source)
                      VALUES (@SesionId, @FechaHora, @Lat, @Lon, @Acc, @Speed, @Heading, @Source)",
                    p, tx, _sql.DefaultCommandTimeoutSeconds, cancellationToken: ct));
                insertados++;
            }
            await tx.CommitAsync(ct);
        }
        catch
        {
            await tx.RollbackAsync(CancellationToken.None);
            throw;
        }

        await connection.ExecuteAsync(_sql.Create(
            "UPDATE dbo.AsistenciaTrackingSesion SET UpdatedAt = SYSDATETIME() WHERE SesionId = @Id",
            new { Id = sesionId }, cancellationToken: ct));
        return puntos.Count;
    }

    public async Task<MobileTrackingCierreResultado> CerrarSesionTrackingAsync(MobileTrackingCierre c, CancellationToken ct = default)
    {
        await using var connection = _sql.CreateConnection();
        var sesionId = c.SessionId;

        sesionId ??= await connection.QueryFirstOrDefaultAsync<long?>(_sql.Create(
            "SELECT TOP (1) SesionId FROM dbo.AsistenciaTrackingSesion WHERE CodEmp = @CodEmp AND Estado = 'ACTIVO' ORDER BY SesionId DESC",
            new { c.CodEmp }, cancellationToken: ct));
        sesionId ??= await connection.QueryFirstOrDefaultAsync<long?>(_sql.Create(
            "SELECT TOP (1) SesionId FROM dbo.AsistenciaTrackingSesion WHERE CodEmp = @CodEmp AND FechaAsistencia = @Fecha ORDER BY SesionId DESC",
            new { c.CodEmp, Fecha = c.FechaHoy.Date }, cancellationToken: ct));
        if (sesionId is null) return new MobileTrackingCierreResultado(false, null);

        var p = new DynamicParameters();
        p.Add("Id", sesionId, DbType.Int64);
        p.Add("Lat", c.LatitudSalida, DbType.Decimal, precision: 18, scale: 6);
        p.Add("Lon", c.LongitudSalida, DbType.Decimal, precision: 18, scale: 6);
        p.Add("Acc", c.AccuracySalida, DbType.Decimal, precision: 18, scale: 6);
        await connection.ExecuteAsync(_sql.Create(
            @"UPDATE dbo.AsistenciaTrackingSesion
              SET FechaHoraSalida = SYSDATETIME(), LatitudSalida = @Lat, LongitudSalida = @Lon, AccuracySalida = @Acc,
                  Estado = 'FINALIZADO', UpdatedAt = SYSDATETIME()
              WHERE SesionId = @Id", p, cancellationToken: ct));
        return new MobileTrackingCierreResultado(true, sesionId);
    }

    private static IReadOnlyList<IDictionary<string, object?>> Materializar(IEnumerable<dynamic> rows)
        => rows.Select(r => (IDictionary<string, object?>)new Dictionary<string, object?>((IDictionary<string, object>)r)).ToList();

    private static string? Recortar(string? valor, int max)
        => valor is null ? null : (valor.Length > max ? valor[..max] : valor);

    private static SqlParameter Decimal6(string nombre, decimal? valor)
        => new(nombre, SqlDbType.Decimal) { Precision = 18, Scale = 6, Value = (object?)valor ?? DBNull.Value };
}
