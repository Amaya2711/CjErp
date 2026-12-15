using System.Data;
using System.Globalization;
using CjERP.Application.DTOs;
using CjERP.Application.Interfaces.Services;
using CjERP.Infrastructure.Persistence.Sql;
using Dapper;

namespace CjERP.Infrastructure.Services;

public sealed class ContrataService : IContrataService
{
    private readonly ISqlCommandFactory _sql;
    private readonly IAuditoriaCambiosService _auditoria;

    public ContrataService(ISqlCommandFactory sql, IAuditoriaCambiosService auditoria)
    {
        _sql = sql;
        _auditoria = auditoria;
    }

    // ------------------------------------------------------------------ personas

    private const string SelectPersona =
        """
        SELECT p.IdContrata, p.NombreContrata, p.IdDocumento, ISNULL(td.ValorIni, '') AS TipoDoc, p.NroDocumento,
               p.Telefono, p.Correo, p.Direccion, p.IdEmpleadoCj, p.Estado
        FROM dbo.ContrataPersona p
        OUTER APPLY (SELECT TOP (1) k.ValorIni FROM dbo.Constante k WHERE k.Campo = 'TIPO_DOC' AND k.Correlativo = p.IdDocumento ORDER BY k.Correlativo) td
        """;

    public async Task<IReadOnlyList<ContrataPersonaDto>> ListarPersonasAsync(bool soloActivas, CancellationToken ct = default)
    {
        await using var con = _sql.CreateConnection();
        var rows = await con.QueryAsync<ContrataPersonaDto>(_sql.Create(
            SelectPersona + " WHERE (@SoloActivas = 0 OR p.Estado = 1) ORDER BY p.NombreContrata, p.IdContrata;",
            new { SoloActivas = soloActivas }, CommandType.Text, ct));
        return rows.ToList();
    }

    public async Task<ContrataPersonaDto?> ObtenerPersonaAsync(int idContrata, CancellationToken ct = default)
    {
        await using var con = _sql.CreateConnection();
        return await ObtenerPersonaAsync(con, idContrata, ct);
    }

    public async Task<ContrataPersonaDto> CrearPersonaAsync(ContrataPersonaGuardarDto r, string usuario, CancellationToken ct = default)
    {
        ValidarPersona(r);
        await using var con = _sql.CreateConnection();
        await ValidarDocumentoUnicoAsync(con, r.NroDocumento.Trim(), null, ct);

        var id = await con.ExecuteScalarAsync<int>(_sql.Create(
            """
            INSERT INTO dbo.ContrataPersona (NombreContrata, IdDocumento, NroDocumento, Telefono, Correo, Direccion, Estado, UsuarioCre)
            VALUES (@Nombre, @IdDocumento, @NroDocumento, @Telefono, @Correo, @Direccion, 1, @Usuario);
            SELECT CAST(SCOPE_IDENTITY() AS INT);
            """,
            ParamsPersona(r, usuario), CommandType.Text, ct));

        var creada = (await ObtenerPersonaAsync(con, id, ct))!;
        await AuditarAsync("ContrataPersona", id.ToString(CultureInfo.InvariantCulture), "INSERT", CamposPersona(creada), null, usuario, ct);
        return creada;
    }

    public async Task<ContrataPersonaDto?> ActualizarPersonaAsync(int idContrata, ContrataPersonaGuardarDto r, string usuario, CancellationToken ct = default)
    {
        ValidarPersona(r);
        await using var con = _sql.CreateConnection();
        var antes = await ObtenerPersonaAsync(con, idContrata, ct);
        if (antes is null) return null;
        await ValidarDocumentoUnicoAsync(con, r.NroDocumento.Trim(), idContrata, ct);

        var p = ParamsPersona(r, usuario);
        await con.ExecuteAsync(_sql.Create(
            """
            UPDATE dbo.ContrataPersona
            SET NombreContrata = @Nombre, IdDocumento = @IdDocumento, NroDocumento = @NroDocumento, Telefono = @Telefono,
                Correo = @Correo, Direccion = @Direccion, Estado = @Estado, UsuarioMod = @Usuario, FechaMod = SYSDATETIME()
            WHERE IdContrata = @IdContrata;
            """,
            new { p.Nombre, p.IdDocumento, p.NroDocumento, p.Telefono, p.Correo, p.Direccion, Estado = r.Estado, p.Usuario, IdContrata = idContrata },
            CommandType.Text, ct));

        var despues = (await ObtenerPersonaAsync(con, idContrata, ct))!;
        await AuditarAsync("ContrataPersona", idContrata.ToString(CultureInfo.InvariantCulture), "UPDATE", CamposPersona(despues), CamposPersona(antes), usuario, ct);
        return despues;
    }

    public async Task<bool> DarBajaPersonaAsync(int idContrata, string usuario, CancellationToken ct = default)
    {
        await using var con = _sql.CreateConnection();
        var antes = await ObtenerPersonaAsync(con, idContrata, ct);
        if (antes is null) return false;
        await con.ExecuteAsync(_sql.Create(
            "UPDATE dbo.ContrataPersona SET Estado = 0, UsuarioMod = @Usuario, FechaMod = SYSDATETIME() WHERE IdContrata = @IdContrata;",
            new { IdContrata = idContrata, Usuario = usuario }, CommandType.Text, ct));
        await AuditarAsync("ContrataPersona", idContrata.ToString(CultureInfo.InvariantCulture), "UPDATE",
            new() { ["Estado"] = "0" }, new() { ["Estado"] = antes.Estado ? "1" : "0" }, usuario, ct);
        return true;
    }

    private async Task<ContrataPersonaDto?> ObtenerPersonaAsync(IDbConnection con, int idContrata, CancellationToken ct) =>
        await con.QueryFirstOrDefaultAsync<ContrataPersonaDto>(_sql.Create(
            SelectPersona + " WHERE p.IdContrata = @IdContrata;", new { IdContrata = idContrata }, CommandType.Text, ct));

    private async Task ValidarDocumentoUnicoAsync(IDbConnection con, string nroDocumento, int? idContrata, CancellationToken ct)
    {
        var existe = await con.QueryFirstOrDefaultAsync<DocExistente>(_sql.Create(
            // Se compara sin espacios y sin ceros a la izquierda (09936006 = 9936006), porque el documento llega de Excel como número o texto.
            """
            SELECT TOP (1) NombreContrata, Estado FROM dbo.ContrataPersona
            WHERE (@Id IS NULL OR IdContrata <> @Id)
              AND (NroDocumento = @Doc
                   OR (@DocNorm <> '' AND SUBSTRING(REPLACE(LTRIM(RTRIM(NroDocumento)), ' ', ''),
                           PATINDEX('%[^0]%', REPLACE(LTRIM(RTRIM(NroDocumento)), ' ', '') + '.'), 100) = @DocNorm))
            ORDER BY Estado DESC;
            """,
            new { Doc = nroDocumento, DocNorm = NormalizarDocumento(nroDocumento), Id = idContrata }, CommandType.Text, ct));
        if (existe is not null)
        {
            throw new InvalidOperationException(existe.Estado
                ? $"Ya existe una contrata activa con ese documento ({existe.NombreContrata}): no se crea otra; amplíe su vigencia."
                : $"Ya existe una contrata dada de baja con ese documento ({existe.NombreContrata}): reactívela en lugar de crearla de nuevo.");
        }
    }

    /// <summary>Documento sin espacios y sin ceros a la izquierda, para comparar.</summary>
    private static string NormalizarDocumento(string doc)
    {
        var t = new string((doc ?? string.Empty).Where(c => !char.IsWhiteSpace(c)).ToArray()).TrimStart('0');
        return t.ToUpperInvariant();
    }

    private static void ValidarPersona(ContrataPersonaGuardarDto r)
    {
        if (string.IsNullOrWhiteSpace(r.NombreContrata)) throw new InvalidOperationException("El nombre de la contrata es obligatorio.");
        if (string.IsNullOrWhiteSpace(r.NroDocumento)) throw new InvalidOperationException("El número de documento es obligatorio.");
        if (!string.IsNullOrWhiteSpace(r.Correo) && !r.Correo.Contains('@')) throw new InvalidOperationException("El correo no es válido.");
    }

    private sealed record DatosPersona(string Nombre, int? IdDocumento, string NroDocumento, string? Telefono,
        string? Correo, string? Direccion, bool Estado, string Usuario);

    private sealed record DatosContratista(string Nombre, string? NroDocumento, string? Telefono, string? Correo,
        bool Estado, string Usuario);

    private sealed class DocExistente
    {
        public string NombreContrata { get; set; } = string.Empty;
        public bool Estado { get; set; }
    }

    private static DatosPersona ParamsPersona(ContrataPersonaGuardarDto r, string usuario) => new(
        r.NombreContrata.Trim().ToUpperInvariant(), r.IdDocumento, r.NroDocumento.Trim(),
        Limpiar(r.Telefono), Limpiar(r.Correo), Limpiar(r.Direccion), r.Estado, usuario);

    private static Dictionary<string, string?> CamposPersona(ContrataPersonaDto p) => new()
    {
        ["NombreContrata"] = p.NombreContrata,
        ["IdDocumento"] = Fmt(p.IdDocumento),
        ["NroDocumento"] = p.NroDocumento,
        ["Telefono"] = Limpiar(p.Telefono),
        ["Correo"] = Limpiar(p.Correo),
        ["Direccion"] = Limpiar(p.Direccion),
        ["Estado"] = p.Estado ? "1" : "0"
    };

    // ------------------------------------------------------------------ contratistas

    private const string SelectContratista =
        "SELECT IdContratista, Nombre, NroDocumento, Telefono, Correo, Estado FROM dbo.ContrataContratista";

    public async Task<IReadOnlyList<ContrataContratistaDto>> ListarContratistasAsync(bool soloActivos, CancellationToken ct = default)
    {
        await using var con = _sql.CreateConnection();
        var rows = await con.QueryAsync<ContrataContratistaDto>(_sql.Create(
            SelectContratista + " WHERE (@SoloActivos = 0 OR Estado = 1) ORDER BY Nombre;",
            new { SoloActivos = soloActivos }, CommandType.Text, ct));
        return rows.ToList();
    }

    public async Task<ContrataContratistaDto> CrearContratistaAsync(ContrataContratistaGuardarDto r, string usuario, CancellationToken ct = default)
    {
        ValidarContratista(r);
        await using var con = _sql.CreateConnection();
        await ValidarContratistaUnicoAsync(con, r, null, ct);

        var id = await con.ExecuteScalarAsync<int>(_sql.Create(
            """
            INSERT INTO dbo.ContrataContratista (Nombre, NroDocumento, Telefono, Correo, Estado, UsuarioCre)
            VALUES (@Nombre, @NroDocumento, @Telefono, @Correo, 1, @Usuario);
            SELECT CAST(SCOPE_IDENTITY() AS INT);
            """,
            ParamsContratista(r, usuario), CommandType.Text, ct));

        var creado = (await ObtenerContratistaAsync(con, id, ct))!;
        await AuditarAsync("ContrataContratista", id.ToString(CultureInfo.InvariantCulture), "INSERT", CamposContratista(creado), null, usuario, ct);
        return creado;
    }

    public async Task<ContrataContratistaDto?> ActualizarContratistaAsync(int idContratista, ContrataContratistaGuardarDto r, string usuario, CancellationToken ct = default)
    {
        ValidarContratista(r);
        await using var con = _sql.CreateConnection();
        var antes = await ObtenerContratistaAsync(con, idContratista, ct);
        if (antes is null) return null;
        await ValidarContratistaUnicoAsync(con, r, idContratista, ct);

        var p = ParamsContratista(r, usuario);
        await con.ExecuteAsync(_sql.Create(
            """
            UPDATE dbo.ContrataContratista
            SET Nombre = @Nombre, NroDocumento = @NroDocumento, Telefono = @Telefono, Correo = @Correo,
                Estado = @Estado, UsuarioMod = @Usuario, FechaMod = SYSDATETIME()
            WHERE IdContratista = @IdContratista;
            """,
            new { p.Nombre, p.NroDocumento, p.Telefono, p.Correo, Estado = r.Estado, p.Usuario, IdContratista = idContratista },
            CommandType.Text, ct));

        var despues = (await ObtenerContratistaAsync(con, idContratista, ct))!;
        await AuditarAsync("ContrataContratista", idContratista.ToString(CultureInfo.InvariantCulture), "UPDATE", CamposContratista(despues), CamposContratista(antes), usuario, ct);
        return despues;
    }

    public async Task<bool> DarBajaContratistaAsync(int idContratista, string usuario, CancellationToken ct = default)
    {
        await using var con = _sql.CreateConnection();
        var antes = await ObtenerContratistaAsync(con, idContratista, ct);
        if (antes is null) return false;
        await con.ExecuteAsync(_sql.Create(
            "UPDATE dbo.ContrataContratista SET Estado = 0, UsuarioMod = @Usuario, FechaMod = SYSDATETIME() WHERE IdContratista = @IdContratista;",
            new { IdContratista = idContratista, Usuario = usuario }, CommandType.Text, ct));
        await AuditarAsync("ContrataContratista", idContratista.ToString(CultureInfo.InvariantCulture), "UPDATE",
            new() { ["Estado"] = "0" }, new() { ["Estado"] = antes.Estado ? "1" : "0" }, usuario, ct);
        return true;
    }

    private async Task<ContrataContratistaDto?> ObtenerContratistaAsync(IDbConnection con, int id, CancellationToken ct) =>
        await con.QueryFirstOrDefaultAsync<ContrataContratistaDto>(_sql.Create(
            SelectContratista + " WHERE IdContratista = @Id;", new { Id = id }, CommandType.Text, ct));

    private async Task ValidarContratistaUnicoAsync(IDbConnection con, ContrataContratistaGuardarDto r, int? id, CancellationToken ct)
    {
        var existe = await con.ExecuteScalarAsync<int>(_sql.Create(
            """
            SELECT COUNT(1) FROM dbo.ContrataContratista
            WHERE (@Id IS NULL OR IdContratista <> @Id)
              AND (Nombre = @Nombre OR (@Doc IS NOT NULL AND NroDocumento = @Doc));
            """,
            new { Id = id, Nombre = r.Nombre.Trim().ToUpperInvariant(), Doc = Limpiar(r.NroDocumento) }, CommandType.Text, ct));
        if (existe > 0) throw new InvalidOperationException("Ya existe una contratista con ese nombre o documento.");
    }

    private static void ValidarContratista(ContrataContratistaGuardarDto r)
    {
        if (string.IsNullOrWhiteSpace(r.Nombre)) throw new InvalidOperationException("El nombre de la contratista es obligatorio.");
        if (!string.IsNullOrWhiteSpace(r.Correo) && !r.Correo.Contains('@')) throw new InvalidOperationException("El correo no es válido.");
    }

    private static DatosContratista ParamsContratista(ContrataContratistaGuardarDto r, string usuario) => new(
        r.Nombre.Trim().ToUpperInvariant(), Limpiar(r.NroDocumento), Limpiar(r.Telefono), Limpiar(r.Correo), r.Estado, usuario);

    private static Dictionary<string, string?> CamposContratista(ContrataContratistaDto c) => new()
    {
        ["Nombre"] = c.Nombre,
        ["NroDocumento"] = Limpiar(c.NroDocumento),
        ["Telefono"] = Limpiar(c.Telefono),
        ["Correo"] = Limpiar(c.Correo),
        ["Estado"] = c.Estado ? "1" : "0"
    };

    // ------------------------------------------------------------------ registro mensual

    private const string SelectPeriodo =
        """
        SELECT cp.IdContrata, cp.Periodo, p.NombreContrata, p.NroDocumento,
               cp.IdContratista, ISNULL(ct.Nombre, '') AS Contratista,
               cp.IdClienteCj, ISNULL(cl.ValorIni, '') AS Cliente,
               cp.Proyecto, cp.Site, cp.Observacion
        FROM dbo.ContrataPeriodo cp
        INNER JOIN dbo.ContrataPersona p ON p.IdContrata = cp.IdContrata
        LEFT JOIN dbo.ContrataContratista ct ON ct.IdContratista = cp.IdContratista
        OUTER APPLY (SELECT TOP (1) k.ValorIni FROM dbo.Constante k WHERE k.Campo = 'CLIENTE_CJ' AND k.Correlativo = cp.IdClienteCj ORDER BY k.Correlativo) cl
        """;

    public async Task<IReadOnlyList<ContrataPeriodoDto>> ListarPeriodoAsync(int periodo, CancellationToken ct = default)
    {
        ValidarPeriodo(periodo);
        await using var con = _sql.CreateConnection();
        var rows = await con.QueryAsync<ContrataPeriodoDto>(_sql.Create(
            SelectPeriodo + " WHERE cp.Periodo = @Periodo ORDER BY p.NombreContrata, cp.IdContrata;",
            new { Periodo = periodo }, CommandType.Text, ct));
        return rows.ToList();
    }

    public async Task GuardarPeriodoAsync(ContrataPeriodoGuardarDto r, string usuario, CancellationToken ct = default)
    {
        ValidarPeriodo(r.Periodo);
        await using var con = _sql.CreateConnection();

        var persona = await ObtenerPersonaAsync(con, r.IdContrata, ct);
        if (persona is null || !persona.Estado) throw new InvalidOperationException("La contrata no existe o está dada de baja.");
        if (r.IdContratista is > 0)
        {
            var ok = await con.ExecuteScalarAsync<int>(_sql.Create(
                "SELECT COUNT(1) FROM dbo.ContrataContratista WHERE IdContratista = @Id AND Estado = 1;",
                new { Id = r.IdContratista }, CommandType.Text, ct));
            if (ok == 0) throw new InvalidOperationException("La contratista no existe o está dada de baja.");
        }

        var antes = (await con.QueryAsync<ContrataPeriodoDto>(_sql.Create(
            SelectPeriodo + " WHERE cp.Periodo = @Periodo AND cp.IdContrata = @IdContrata;",
            new { r.Periodo, r.IdContrata }, CommandType.Text, ct))).FirstOrDefault();

        await con.ExecuteAsync(_sql.Create(
            """
            IF EXISTS (SELECT 1 FROM dbo.ContrataPeriodo WHERE IdContrata = @IdContrata AND Periodo = @Periodo)
                UPDATE dbo.ContrataPeriodo
                SET IdContratista = @IdContratista, IdClienteCj = @IdClienteCj, Proyecto = @Proyecto,
                    Site = @Site, Observacion = @Observacion, UsuarioMod = @Usuario, FechaMod = SYSDATETIME()
                WHERE IdContrata = @IdContrata AND Periodo = @Periodo;
            ELSE
                INSERT INTO dbo.ContrataPeriodo (IdContrata, Periodo, IdContratista, IdClienteCj, Proyecto, Site, Observacion, UsuarioCre)
                VALUES (@IdContrata, @Periodo, @IdContratista, @IdClienteCj, @Proyecto, @Site, @Observacion, @Usuario);
            """,
            new
            {
                r.IdContrata,
                r.Periodo,
                IdContratista = r.IdContratista is > 0 ? r.IdContratista : null,
                IdClienteCj = r.IdClienteCj is > 0 ? r.IdClienteCj : null,
                Proyecto = Limpiar(r.Proyecto),
                Site = Limpiar(r.Site),
                Observacion = Limpiar(r.Observacion),
                Usuario = usuario
            }, CommandType.Text, ct));

        var nuevo = new Dictionary<string, string?>
        {
            ["IdContratista"] = Fmt(r.IdContratista is > 0 ? r.IdContratista : null),
            ["IdClienteCj"] = Fmt(r.IdClienteCj is > 0 ? r.IdClienteCj : null),
            ["Proyecto"] = Limpiar(r.Proyecto),
            ["Site"] = Limpiar(r.Site),
            ["Observacion"] = Limpiar(r.Observacion)
        };
        var previo = antes is null ? null : new Dictionary<string, string?>
        {
            ["IdContratista"] = Fmt(antes.IdContratista),
            ["IdClienteCj"] = Fmt(antes.IdClienteCj),
            ["Proyecto"] = Limpiar(antes.Proyecto),
            ["Site"] = Limpiar(antes.Site),
            ["Observacion"] = Limpiar(antes.Observacion)
        };
        await AuditarAsync("ContrataPeriodo", $"{r.IdContrata}-{r.Periodo}", antes is null ? "INSERT" : "UPDATE", nuevo, previo, usuario, ct);
    }

    public async Task<bool> QuitarDelPeriodoAsync(int periodo, int idContrata, string usuario, CancellationToken ct = default)
    {
        ValidarPeriodo(periodo);
        await using var con = _sql.CreateConnection();
        var filas = await con.ExecuteAsync(_sql.Create(
            "DELETE FROM dbo.ContrataPeriodo WHERE Periodo = @Periodo AND IdContrata = @IdContrata;",
            new { Periodo = periodo, IdContrata = idContrata }, CommandType.Text, ct));
        if (filas == 0) return false;

        await _auditoria.RegistrarLoteAsync(new[]
        {
            Entrada("ContrataPeriodo", $"{idContrata}-{periodo}", "DELETE", "Periodo", Fmt(periodo), null, usuario, null)
        }, ct);
        return true;
    }

    public async Task<int> CopiarPeriodoAsync(int origen, int destino, string usuario, CancellationToken ct = default)
    {
        ValidarPeriodo(origen);
        ValidarPeriodo(destino);
        if (origen == destino) throw new InvalidOperationException("El periodo origen y destino deben ser distintos.");

        await using var con = _sql.CreateConnection();
        var copiados = (await con.QueryAsync<int>(_sql.Create(
            """
            INSERT INTO dbo.ContrataPeriodo (IdContrata, Periodo, IdContratista, IdClienteCj, Proyecto, Site, Observacion, UsuarioCre)
            OUTPUT INSERTED.IdContrata
            SELECT o.IdContrata, @Destino, o.IdContratista, o.IdClienteCj, o.Proyecto, o.Site, o.Observacion, @Usuario
            FROM dbo.ContrataPeriodo o
            INNER JOIN dbo.ContrataPersona p ON p.IdContrata = o.IdContrata
            WHERE o.Periodo = @Origen
              AND p.Estado = 1
              AND NOT EXISTS (SELECT 1 FROM dbo.ContrataPeriodo d WHERE d.IdContrata = o.IdContrata AND d.Periodo = @Destino);
            """,
            new { Origen = origen, Destino = destino, Usuario = usuario }, CommandType.Text, ct))).ToList();

        if (copiados.Count > 0)
        {
            await _auditoria.RegistrarLoteAsync(
                copiados.Select(id => Entrada("ContrataPeriodo", $"{id}-{destino}", "INSERT", "Periodo", null, Fmt(destino), usuario, $"Copiado desde {origen}.")),
                ct);
        }

        return copiados.Count;
    }

    public async Task<ContrataPersonaDto?> ReactivarPersonaAsync(int idContrata, string usuario, CancellationToken ct = default)
    {
        await using var con = _sql.CreateConnection();
        var antes = await ObtenerPersonaAsync(con, idContrata, ct);
        if (antes is null) return null;
        if (antes.Estado) return antes;
        await con.ExecuteAsync(_sql.Create(
            "UPDATE dbo.ContrataPersona SET Estado = 1, UsuarioMod = @Usuario, FechaMod = SYSDATETIME() WHERE IdContrata = @IdContrata;",
            new { IdContrata = idContrata, Usuario = usuario }, CommandType.Text, ct));
        await AuditarAsync("ContrataPersona", idContrata.ToString(CultureInfo.InvariantCulture), "UPDATE",
            new() { ["Estado"] = "1" }, new() { ["Estado"] = "0" }, usuario, ct);
        return await ObtenerPersonaAsync(con, idContrata, ct);
    }

    public async Task<int> AmpliarVigenciaAsync(int idContrata, int hasta, string usuario, CancellationToken ct = default)
    {
        ValidarPeriodo(hasta);
        await using var con = _sql.CreateConnection();
        var persona = await ObtenerPersonaAsync(con, idContrata, ct);
        if (persona is null || !persona.Estado) throw new InvalidOperationException("La contrata no existe o está dada de baja: reactívela primero.");

        var ultimo = await con.QueryFirstOrDefaultAsync<ContrataPeriodoGuardarDto>(_sql.Create(
            """
            SELECT TOP (1) IdContrata, Periodo, IdContratista, IdClienteCj, Proyecto, Site, Observacion
            FROM dbo.ContrataPeriodo WHERE IdContrata = @IdContrata ORDER BY Periodo DESC;
            """,
            new { IdContrata = idContrata }, CommandType.Text, ct));
        if (ultimo is null) throw new InvalidOperationException("La contrata no tiene registro mensual: agréguela primero en Registro mensual.");
        if (hasta <= ultimo.Periodo) throw new InvalidOperationException($"La vigencia ya llega hasta {ultimo.Periodo}: elija un mes posterior.");

        var meses = new List<int>();
        var p = ultimo.Periodo;
        while (p < hasta)
        {
            p = p % 100 == 12 ? (p / 100 + 1) * 100 + 1 : p + 1;
            meses.Add(p);
            if (meses.Count > 24) throw new InvalidOperationException("Solo se puede ampliar hasta 24 meses a la vez.");
        }

        foreach (var m in meses)
        {
            await con.ExecuteAsync(_sql.Create(
                """
                IF NOT EXISTS (SELECT 1 FROM dbo.ContrataPeriodo WHERE IdContrata = @IdContrata AND Periodo = @Periodo)
                    INSERT INTO dbo.ContrataPeriodo (IdContrata, Periodo, IdContratista, IdClienteCj, Proyecto, Site, Observacion, UsuarioCre)
                    VALUES (@IdContrata, @Periodo, @IdContratista, @IdClienteCj, @Proyecto, @Site, @Observacion, @Usuario);
                """,
                new { IdContrata = idContrata, Periodo = m, ultimo.IdContratista, ultimo.IdClienteCj, ultimo.Proyecto, ultimo.Site, ultimo.Observacion, Usuario = usuario },
                CommandType.Text, ct));
        }

        await _auditoria.RegistrarLoteAsync(
            meses.Select(m => Entrada("ContrataPeriodo", $"{idContrata}-{m}", "INSERT", "Periodo", null, Fmt(m), usuario, $"Vigencia ampliada desde {ultimo.Periodo}.")), ct);
        return meses.Count;
    }

    // ------------------------------------------------------------------ utilidades

    private static void ValidarPeriodo(int periodo)
    {
        var mes = periodo % 100;
        if (periodo < 200001 || periodo > 209912 || mes < 1 || mes > 12)
            throw new InvalidOperationException("Periodo inválido: use el formato yyyyMM.");
    }

    private Task AuditarAsync(string entidad, string idRegistro, string accion, Dictionary<string, string?> nuevo,
        Dictionary<string, string?>? previo, string usuario, CancellationToken ct)
    {
        var cambios = new List<AuditoriaCambioDto>();
        foreach (var (campo, valor) in nuevo)
        {
            string? anterior = null;
            previo?.TryGetValue(campo, out anterior);
            if (string.Equals(anterior, valor, StringComparison.Ordinal)) continue;
            cambios.Add(Entrada(entidad, idRegistro, accion, campo, anterior, valor, usuario, null));
        }
        return cambios.Count == 0 ? Task.CompletedTask : _auditoria.RegistrarLoteAsync(cambios, ct);
    }

    private static AuditoriaCambioDto Entrada(string entidad, string idRegistro, string accion, string campo,
        string? anterior, string? nuevo, string usuario, string? observacion) => new()
    {
        Modulo = "Mantenimiento",
        Entidad = entidad,
        IdRegistro = idRegistro,
        Accion = accion,
        Seccion = "Contrata",
        Campo = campo,
        ValorAnterior = anterior,
        ValorNuevo = nuevo,
        UsuarioAccion = usuario,
        Observacion = observacion ?? "Mantenimiento de contratas."
    };

    private static string? Limpiar(string? valor) => string.IsNullOrWhiteSpace(valor) ? null : valor.Trim();

    private static string? Fmt(int? valor) => valor?.ToString(CultureInfo.InvariantCulture);
}
