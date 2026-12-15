using System.Data;
using System.Globalization;
using CjERP.Application.DTOs;
using CjERP.Application.Interfaces.Services;
using CjERP.Infrastructure.Persistence.Sql;
using Dapper;
using Microsoft.Data.SqlClient;

namespace CjERP.Infrastructure.Services;

public sealed class SctrPolizaService : ISctrPolizaService
{
    private readonly ISqlCommandFactory _sql;
    private readonly IAuditoriaCambiosService _auditoria;

    public SctrPolizaService(ISqlCommandFactory sql, IAuditoriaCambiosService auditoria)
    {
        _sql = sql;
        _auditoria = auditoria;
    }

    // ------------------------------------------------------------------ pólizas

    private const string SelectPoliza =
        """
        SELECT p.IdSctrPoliza, p.TipoCobertura, p.Aseguradora, p.NroPoliza, p.IdEmpresaCj, emp.ValorIni AS Empresa,
               p.VigenciaDesde, p.VigenciaHasta,
               CASE WHEN p.Estado = 'VIGENTE' AND p.VigenciaHasta < CAST(SYSDATETIME() AS date) THEN 'VENCIDA' ELSE p.Estado END AS Estado,
               (SELECT COUNT(1) FROM dbo.SctrPolizaEmpleado pe WHERE pe.IdSctrPoliza = p.IdSctrPoliza AND pe.Estado = 'VIGENTE') AS TotalAsegurados,
               p.UsuarioCre, p.FechaCre
        FROM dbo.SctrPoliza p
        OUTER APPLY (SELECT TOP (1) k.ValorIni FROM dbo.Constante k WHERE k.Campo = 'EMPRESA_CJ' AND k.Correlativo = p.IdEmpresaCj ORDER BY k.Correlativo) emp
        """;

    public async Task<IReadOnlyList<SctrPolizaDto>> ListarAsync(string? estado, CancellationToken ct = default)
    {
        await using var con = _sql.CreateConnection();
        var rows = (await con.QueryAsync<SctrPolizaDto>(_sql.Create(
            SelectPoliza + " ORDER BY p.VigenciaHasta DESC, p.IdSctrPoliza DESC;", null, CommandType.Text, ct))).ToList();
        return string.IsNullOrWhiteSpace(estado)
            ? rows
            : rows.Where(r => string.Equals(r.Estado, estado.Trim(), StringComparison.OrdinalIgnoreCase)).ToList();
    }

    public async Task<SctrPolizaDto?> ObtenerAsync(int idPoliza, CancellationToken ct = default)
    {
        await using var con = _sql.CreateConnection();
        return await ObtenerAsync(con, idPoliza, ct);
    }

    public async Task<SctrPolizaDto> CrearAsync(SctrPolizaGuardarDto r, string usuario, CancellationToken ct = default)
    {
        Validar(r);
        await using var con = _sql.CreateConnection();
        int id;
        try
        {
            id = await con.ExecuteScalarAsync<int>(_sql.Create(
                """
                INSERT INTO dbo.SctrPoliza (TipoCobertura, Aseguradora, NroPoliza, IdEmpresaCj, VigenciaDesde, VigenciaHasta, UsuarioCre)
                VALUES (@TipoCobertura, @Aseguradora, @NroPoliza, @IdEmpresaCj, @VigenciaDesde, @VigenciaHasta, @Usuario);
                SELECT CAST(SCOPE_IDENTITY() AS INT);
                """,
                Parametros(r, usuario), CommandType.Text, ct));
        }
        catch (SqlException ex) when (ex.Number is 2627 or 2601)
        {
            throw new InvalidOperationException("Ya existe una póliza con la misma cobertura, aseguradora, número y fecha de inicio.");
        }

        var creada = (await ObtenerAsync(con, id, ct))!;
        await AuditarPolizaAsync(id, "INSERT", CamposPoliza(creada), null, usuario, ct);
        return creada;
    }

    public async Task<SctrPolizaDto?> ActualizarAsync(int idPoliza, SctrPolizaGuardarDto r, string usuario, CancellationToken ct = default)
    {
        Validar(r);
        await using var con = _sql.CreateConnection();
        var antes = await ObtenerAsync(con, idPoliza, ct);
        if (antes is null) return null;
        if (antes.Estado == "ANULADA") throw new InvalidOperationException("La póliza está anulada y no se puede modificar.");

        // La vigencia no puede dejar fuera a los asegurados ya registrados.
        var fuera = await con.ExecuteScalarAsync<int>(_sql.Create(
            """
            SELECT COUNT(1) FROM dbo.SctrPolizaEmpleado
            WHERE IdSctrPoliza = @Id AND Estado = 'VIGENTE' AND (VigenciaDesde < @Desde OR VigenciaHasta > @Hasta);
            """,
            new { Id = idPoliza, Desde = r.VigenciaDesde.Date, Hasta = r.VigenciaHasta.Date }, CommandType.Text, ct));
        if (fuera > 0) throw new InvalidOperationException("Hay asegurados con vigencia fuera del nuevo rango de la póliza.");

        try
        {
            var p = Parametros(r, usuario);
            await con.ExecuteAsync(_sql.Create(
                """
                UPDATE dbo.SctrPoliza
                SET TipoCobertura = @TipoCobertura, Aseguradora = @Aseguradora, NroPoliza = @NroPoliza, IdEmpresaCj = @IdEmpresaCj,
                    VigenciaDesde = @VigenciaDesde, VigenciaHasta = @VigenciaHasta
                WHERE IdSctrPoliza = @IdSctrPoliza;
                """,
                new { p.TipoCobertura, p.Aseguradora, p.NroPoliza, p.IdEmpresaCj, p.VigenciaDesde, p.VigenciaHasta, IdSctrPoliza = idPoliza },
                CommandType.Text, ct));
        }
        catch (SqlException ex) when (ex.Number is 2627 or 2601)
        {
            throw new InvalidOperationException("Ya existe una póliza con la misma cobertura, aseguradora, número y fecha de inicio.");
        }

        var despues = (await ObtenerAsync(con, idPoliza, ct))!;
        await AuditarPolizaAsync(idPoliza, "UPDATE", CamposPoliza(despues), CamposPoliza(antes), usuario, ct);
        return despues;
    }

    public async Task<bool> AnularAsync(int idPoliza, string usuario, CancellationToken ct = default)
    {
        await using var con = _sql.CreateConnection();
        var antes = await ObtenerAsync(con, idPoliza, ct);
        if (antes is null) return false;
        await con.ExecuteAsync(_sql.Create(
            "UPDATE dbo.SctrPoliza SET Estado = 'ANULADA' WHERE IdSctrPoliza = @Id;", new { Id = idPoliza }, CommandType.Text, ct));
        await AuditarPolizaAsync(idPoliza, "UPDATE", new() { ["Estado"] = "ANULADA" }, new() { ["Estado"] = antes.Estado }, usuario, ct);
        return true;
    }

    private async Task<SctrPolizaDto?> ObtenerAsync(IDbConnection con, int idPoliza, CancellationToken ct) =>
        await con.QueryFirstOrDefaultAsync<SctrPolizaDto>(_sql.Create(
            SelectPoliza + " WHERE p.IdSctrPoliza = @Id;", new { Id = idPoliza }, CommandType.Text, ct));

    private static void Validar(SctrPolizaGuardarDto r)
    {
        var cobertura = r.TipoCobertura?.Trim().ToUpperInvariant();
        if (cobertura is not ("SALUD" or "PENSION")) throw new InvalidOperationException("La cobertura debe ser SALUD o PENSION.");
        if (string.IsNullOrWhiteSpace(r.Aseguradora)) throw new InvalidOperationException("La aseguradora es obligatoria.");
        if (string.IsNullOrWhiteSpace(r.NroPoliza)) throw new InvalidOperationException("El número de póliza es obligatorio.");
        if (r.VigenciaHasta.Date < r.VigenciaDesde.Date) throw new InvalidOperationException("La vigencia final no puede ser menor que la inicial.");
    }

    private static PolizaParametros Parametros(SctrPolizaGuardarDto r, string usuario) => new(
        r.TipoCobertura.Trim().ToUpperInvariant(), r.Aseguradora.Trim(), r.NroPoliza.Trim(),
        r.IdEmpresaCj is > 0 ? r.IdEmpresaCj : null, r.VigenciaDesde.Date, r.VigenciaHasta.Date, usuario);

    private sealed record PolizaParametros(string TipoCobertura, string Aseguradora, string NroPoliza, int? IdEmpresaCj,
        DateTime VigenciaDesde, DateTime VigenciaHasta, string Usuario);

    private static Dictionary<string, string?> CamposPoliza(SctrPolizaDto p) => new()
    {
        ["TipoCobertura"] = p.TipoCobertura,
        ["Aseguradora"] = p.Aseguradora,
        ["NroPoliza"] = p.NroPoliza,
        ["IdEmpresaCj"] = p.IdEmpresaCj?.ToString(CultureInfo.InvariantCulture),
        ["VigenciaDesde"] = p.VigenciaDesde.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
        ["VigenciaHasta"] = p.VigenciaHasta.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
        ["Estado"] = p.Estado
    };

    // ------------------------------------------------------------------ asegurados

    private sealed class CoberturaExistente
    {
        public int Id { get; set; }
        public string Estado { get; set; } = string.Empty;
    }

    private static CommandDefinition CreateTx(SqlTransaction tx, string sql, object? parameters, CancellationToken ct) =>
        new(sql, parameters, transaction: tx, commandType: CommandType.Text, cancellationToken: ct);

    public async Task<IReadOnlyList<SctrAseguradoDto>> ListarAseguradosAsync(int idPoliza, CancellationToken ct = default)
    {
        await using var con = _sql.CreateConnection();
        var rows = await con.QueryAsync<SctrAseguradoDto>(_sql.Create(
            """
            SELECT pe.IdSctrPolizaEmpleado, pe.IdEmpleado, pe.IdContrata, pe.TipoPersonalHist AS TipoPersonal,
                   ISNULL(e.NombreEmpleado, c.NombreContrata) AS Nombre,
                   ISNULL(tde.ValorIni, tdc.ValorIni) AS TipoDocumento,
                   ISNULL(e.NroDocumento, c.NroDocumento) AS NroDocumento,
                   pe.VigenciaDesde, pe.VigenciaHasta, pe.Estado
            FROM dbo.SctrPolizaEmpleado pe
            LEFT JOIN dbo.EmpleadoCj e ON e.IdEmpleado = pe.IdEmpleado
            LEFT JOIN dbo.ContrataPersona c ON c.IdContrata = pe.IdContrata
            OUTER APPLY (SELECT TOP (1) k.ValorIni FROM dbo.Constante k WHERE k.Campo = 'TIPO_DOC' AND k.Correlativo = e.IdDocumento ORDER BY k.Correlativo) tde
            OUTER APPLY (SELECT TOP (1) k.ValorIni FROM dbo.Constante k WHERE k.Campo = 'TIPO_DOC' AND k.Correlativo = c.IdDocumento ORDER BY k.Correlativo) tdc
            WHERE pe.IdSctrPoliza = @Id
            ORDER BY CASE pe.Estado WHEN 'VIGENTE' THEN 0 ELSE 1 END, Nombre;
            """,
            new { Id = idPoliza }, CommandType.Text, ct));
        return rows.ToList();
    }

    public async Task<SctrAgregarAseguradosResultDto> AgregarAseguradosAsync(
        int idPoliza, SctrAgregarAseguradosDto request, string usuario, CancellationToken ct = default)
    {
        if (request.Personas.Count == 0) throw new InvalidOperationException("Seleccione al menos una persona.");

        await using var con = _sql.CreateConnection();
        var poliza = await ObtenerAsync(con, idPoliza, ct) ?? throw new InvalidOperationException("La póliza no existe.");
        if (poliza.Estado is "ANULADA" or "VENCIDA") throw new InvalidOperationException($"La póliza está {poliza.Estado.ToLowerInvariant()}: no se pueden agregar asegurados.");

        var desde = (request.VigenciaDesde ?? poliza.VigenciaDesde).Date;
        var hasta = (request.VigenciaHasta ?? poliza.VigenciaHasta).Date;
        if (hasta < desde) throw new InvalidOperationException("La vigencia final no puede ser menor que la inicial.");
        if (desde < poliza.VigenciaDesde.Date || hasta > poliza.VigenciaHasta.Date)
            throw new InvalidOperationException("La vigencia del asegurado debe estar dentro de la vigencia de la póliza.");

        var resultado = new SctrAgregarAseguradosResultDto();
        var auditoria = new List<AuditoriaCambioDto>();

        await con.OpenAsync(ct);
        await using var tx = (SqlTransaction)await con.BeginTransactionAsync(ct);

        try
        {
            foreach (var item in request.Personas)
            {
                var esContrata = item.IdContrata is > 0;
                if (!esContrata && item.IdEmpleado is not > 0) { resultado.Omitidos.Add("Registro sin identificador."); continue; }

                var persona = await con.QueryFirstOrDefaultAsync<SctrAsegurableDto>(CreateTx(tx, 
                    """
                    SELECT TipoPersonal, IdEmpleado, IdContrata, Nombre, TipoDocumento, NroDocumento, EsActivo, TieneDniFrente, TieneDniReverso
                    FROM dbo.vw_Sctr_Asegurables
                    WHERE (@IdContrata IS NOT NULL AND IdContrata = @IdContrata) OR (@IdContrata IS NULL AND IdEmpleado = @IdEmpleado);
                    """,
                    new { IdContrata = esContrata ? item.IdContrata : null, IdEmpleado = esContrata ? null : item.IdEmpleado }, ct));
                if (persona is null) { resultado.Omitidos.Add($"No existe la persona {(esContrata ? "contrata " + item.IdContrata : "empleado " + item.IdEmpleado)}."); continue; }

                var motivo = MotivoNoAsegurable(persona);
                if (motivo is not null) { resultado.Omitidos.Add($"{persona.Nombre}: {motivo}."); continue; }

                var existente = await con.QueryFirstOrDefaultAsync<CoberturaExistente>(CreateTx(tx, 
                    """
                    SELECT TOP (1) IdSctrPolizaEmpleado AS Id, Estado FROM dbo.SctrPolizaEmpleado
                    WHERE IdSctrPoliza = @IdPoliza AND ((@IdContrata IS NOT NULL AND IdContrata = @IdContrata) OR (@IdContrata IS NULL AND IdEmpleado = @IdEmpleado));
                    """,
                    new { IdPoliza = idPoliza, IdContrata = esContrata ? item.IdContrata : null, IdEmpleado = esContrata ? null : item.IdEmpleado }, ct));

                if (existente is not null && existente.Estado == "VIGENTE") { resultado.Omitidos.Add($"{persona.Nombre}: ya está en la póliza."); continue; }

                if (existente is not null)
                {
                    await con.ExecuteAsync(CreateTx(tx, 
                        "UPDATE dbo.SctrPolizaEmpleado SET Estado = 'VIGENTE', VigenciaDesde = @Desde, VigenciaHasta = @Hasta WHERE IdSctrPolizaEmpleado = @Id;",
                        new { Id = existente.Id, Desde = desde, Hasta = hasta }, ct));
                    auditoria.Add(Entrada("SctrPolizaEmpleado", existente.Id.ToString(CultureInfo.InvariantCulture), "UPDATE", "Estado", existente.Estado, "VIGENTE", usuario, $"Reactivado en póliza {idPoliza}."));
                }
                else
                {
                    var idPe = await con.ExecuteScalarAsync<int>(CreateTx(tx, 
                        """
                        DECLARE @ContratistaHist INT = NULL, @ContrataContratistaHist INT = NULL;
                        IF @IdContrata IS NOT NULL
                            SELECT TOP (1) @ContrataContratistaHist = IdContratista FROM dbo.ContrataPeriodo
                            WHERE IdContrata = @IdContrata AND IdContratista IS NOT NULL ORDER BY Periodo DESC;
                        ELSE
                            SELECT TOP (1) @ContratistaHist = IdContratista FROM dbo.SctrEmpleadoContrata
                            WHERE IdEmpleado = @IdEmpleado AND Estado = 1 AND FechaFin IS NULL ORDER BY FechaInicio DESC;

                        INSERT INTO dbo.SctrPolizaEmpleado
                            (IdSctrPoliza, IdEmpleado, IdContrata, VigenciaDesde, VigenciaHasta, IdCargoHist, TipoPersonalHist,
                             IdContratistaHist, IdContrataContratistaHist, UsuarioCre)
                        VALUES
                            (@IdPoliza, @IdEmpleado, @IdContrata, @Desde, @Hasta, @IdCargo, @TipoPersonal,
                             @ContratistaHist, @ContrataContratistaHist, @Usuario);
                        SELECT CAST(SCOPE_IDENTITY() AS INT);
                        """,
                        new
                        {
                            IdPoliza = idPoliza,
                            IdEmpleado = esContrata ? (int?)null : item.IdEmpleado,
                            IdContrata = esContrata ? item.IdContrata : null,
                            Desde = desde,
                            Hasta = hasta,
                            IdCargo = persona.TipoPersonal == "EXTERNO" ? 51 : persona.TipoPersonal == "CONTRATA" ? 52 : 50,
                            persona.TipoPersonal,
                            Usuario = usuario
                        }, ct));
                    auditoria.Add(Entrada("SctrPolizaEmpleado", idPe.ToString(CultureInfo.InvariantCulture), "INSERT", "Persona", null,
                        $"{persona.TipoPersonal}:{persona.NroDocumento}", usuario, $"Alta en póliza {idPoliza}."));
                }

                resultado.Agregados++;
            }

            await tx.CommitAsync(ct);
        }
        catch
        {
            await tx.RollbackAsync(ct);
            throw;
        }

        if (auditoria.Count > 0) await _auditoria.RegistrarLoteAsync(auditoria, ct);
        return resultado;
    }

    public async Task<bool> QuitarAseguradoAsync(int idPoliza, int idSctrPolizaEmpleado, string usuario, CancellationToken ct = default)
    {
        await using var con = _sql.CreateConnection();
        var filas = await con.ExecuteAsync(_sql.Create(
            "UPDATE dbo.SctrPolizaEmpleado SET Estado = 'ANULADA' WHERE IdSctrPolizaEmpleado = @Id AND IdSctrPoliza = @IdPoliza AND Estado <> 'ANULADA';",
            new { Id = idSctrPolizaEmpleado, IdPoliza = idPoliza }, CommandType.Text, ct));
        if (filas == 0) return false;
        await _auditoria.RegistrarLoteAsync(new[]
        {
            Entrada("SctrPolizaEmpleado", idSctrPolizaEmpleado.ToString(CultureInfo.InvariantCulture), "UPDATE", "Estado", "VIGENTE", "ANULADA", usuario, $"Baja de póliza {idPoliza}.")
        }, ct);
        return true;
    }

    // ------------------------------------------------------------------ asegurables

    public async Task<IReadOnlyList<SctrAsegurableDto>> ListarAsegurablesAsync(string? tipoPersonal, string? busqueda, int? idPoliza, CancellationToken ct = default)
    {
        await using var con = _sql.CreateConnection();
        // Mes en curso y anterior según la hora de Lima.
        TimeZoneInfo zona;
        try { zona = TimeZoneInfo.FindSystemTimeZoneById("SA Pacific Standard Time"); }
        catch { try { zona = TimeZoneInfo.FindSystemTimeZoneById("America/Lima"); } catch { zona = TimeZoneInfo.Utc; } }
        var hoy = TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow, zona).Date;
        var inicioActual = new DateTime(hoy.Year, hoy.Month, 1);
        var inicioAnterior = inicioActual.AddMonths(-1);
        var finActual = inicioActual.AddMonths(1).AddDays(-1);

        var rows = (await con.QueryAsync<SctrAsegurableDto>(_sql.Create(
            """
            SELECT a.TipoPersonal, a.IdEmpleado, a.IdContrata, a.Nombre, a.TipoDocumento, a.NroDocumento,
                   a.TieneDniFrente, a.TieneDniReverso,
                   CASE WHEN c.Actual = 1 THEN 'MES_ACTUAL' WHEN c.Anterior = 1 THEN 'MES_ANTERIOR' ELSE 'SIN_POLIZA' END AS Cobertura,
                   c.NroPoliza AS NroPolizaVigente, c.VigenteHasta
            FROM dbo.vw_Sctr_Asegurables a
            OUTER APPLY (
                SELECT MAX(CASE WHEN pe.VigenciaDesde <= @FinActual AND pe.VigenciaHasta >= @IniActual THEN 1 ELSE 0 END) AS Actual,
                       MAX(CASE WHEN pe.VigenciaDesde <= @FinAnterior AND pe.VigenciaHasta >= @IniAnterior THEN 1 ELSE 0 END) AS Anterior,
                       MAX(p.NroPoliza) AS NroPoliza, MAX(pe.VigenciaHasta) AS VigenteHasta
                FROM dbo.SctrPolizaEmpleado pe
                JOIN dbo.SctrPoliza p ON p.IdSctrPoliza = pe.IdSctrPoliza AND p.Estado <> 'ANULADA'
                WHERE pe.Estado = 'VIGENTE'
                  AND pe.VigenciaDesde <= @FinActual AND pe.VigenciaHasta >= @IniAnterior
                  AND ((a.IdContrata IS NOT NULL AND pe.IdContrata = a.IdContrata) OR (a.IdContrata IS NULL AND pe.IdEmpleado = a.IdEmpleado))
            ) c
            WHERE a.EsActivo = 1
              AND (@Tipo IS NULL OR a.TipoPersonal = @Tipo)
              AND (@Busqueda IS NULL OR a.Nombre LIKE '%' + @Busqueda + '%' OR a.NroDocumento LIKE '%' + @Busqueda + '%')
              AND (@IdPoliza IS NULL OR NOT EXISTS (
                    SELECT 1 FROM dbo.SctrPolizaEmpleado pe
                    WHERE pe.IdSctrPoliza = @IdPoliza AND pe.Estado = 'VIGENTE'
                      AND ((a.IdContrata IS NOT NULL AND pe.IdContrata = a.IdContrata) OR (a.IdContrata IS NULL AND pe.IdEmpleado = a.IdEmpleado))))
            ORDER BY a.Nombre, a.TipoPersonal;
            """,
            new
            {
                IniActual = inicioActual, FinActual = finActual,
                IniAnterior = inicioAnterior, FinAnterior = inicioActual.AddDays(-1),
                Tipo = string.IsNullOrWhiteSpace(tipoPersonal) ? null : tipoPersonal.Trim().ToUpperInvariant(),
                Busqueda = string.IsNullOrWhiteSpace(busqueda) ? null : busqueda.Trim(),
                IdPoliza = idPoliza
            }, CommandType.Text, ct))).ToList();

        foreach (var r in rows)
        {
            r.Motivo = MotivoNoAsegurable(r);
            r.PuedeAsegurarse = r.Motivo is null;
        }

        return rows;
    }

    /// <summary>La vista solo trae activos; aquí se valida además el DNI (frente y reverso).</summary>
    private static string? MotivoNoAsegurable(SctrAsegurableDto p)
    {
        var faltan = new List<string>();
        if (!p.TieneDniFrente) faltan.Add("frente");
        if (!p.TieneDniReverso) faltan.Add("reverso");
        return faltan.Count == 0 ? null : $"falta el DNI ({string.Join(" y ", faltan)})";
    }

    // ------------------------------------------------------------------ auditoría

    private Task AuditarPolizaAsync(int idPoliza, string accion, Dictionary<string, string?> nuevo,
        Dictionary<string, string?>? previo, string usuario, CancellationToken ct)
    {
        var cambios = new List<AuditoriaCambioDto>();
        foreach (var (campo, valor) in nuevo)
        {
            string? anterior = null;
            previo?.TryGetValue(campo, out anterior);
            if (string.Equals(anterior, valor, StringComparison.Ordinal)) continue;
            cambios.Add(Entrada("SctrPoliza", idPoliza.ToString(CultureInfo.InvariantCulture), accion, campo, anterior, valor, usuario, null));
        }
        return cambios.Count == 0 ? Task.CompletedTask : _auditoria.RegistrarLoteAsync(cambios, ct);
    }

    private static AuditoriaCambioDto Entrada(string entidad, string idRegistro, string accion, string campo,
        string? anterior, string? nuevo, string usuario, string? observacion) => new()
    {
        Modulo = "RRHH",
        Entidad = entidad,
        IdRegistro = idRegistro,
        Accion = accion,
        Seccion = "SCTR",
        Campo = campo,
        ValorAnterior = anterior,
        ValorNuevo = nuevo,
        UsuarioAccion = usuario,
        Observacion = observacion ?? "Pólizas SCTR."
    };
}
