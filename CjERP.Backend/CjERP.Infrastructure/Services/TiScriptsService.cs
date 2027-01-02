using System.Data;
using System.Globalization;
using CjERP.Application.DTOs;
using CjERP.Application.Interfaces.Services;
using CjERP.Infrastructure.Persistence.Sql;
using Dapper;
using Microsoft.Data.SqlClient;

namespace CjERP.Infrastructure.Services;

public sealed class TiScriptsService : ITiScriptsService
{
    private const int MaxItemsEstado = 50;
    private const int EstadoPagado = 4;
    private const decimal Tolerancia = 0.02m;

    private readonly ISqlCommandFactory _sql;
    private readonly IAuditoriaCambiosService _auditoria;

    public TiScriptsService(ISqlCommandFactory sql, IAuditoriaCambiosService auditoria)
    {
        _sql = sql;
        _auditoria = auditoria;
    }

    private const string SelectPlanilla =
        """
        SELECT TOP (20) p.Correlativo, p.IdSite, ISNULL(p.Estado, 0) AS Estado, ISNULL(e.ValorIni, '') AS EstadoNombre,
               p.TipoMoneda, p.IdComprobante, p.Subtotal, p.IGV AS Igv, p.Total, p.MontoRetencion, p.TotalPagar, p.IdTarea, p.Tarea
        FROM dbo.Planilla p
        OUTER APPLY (SELECT TOP (1) k.ValorIni FROM dbo.Constante k WHERE k.Campo = 'estado' AND k.Correlativo = p.Estado ORDER BY k.Correlativo) e
        """;

    public async Task<IReadOnlyList<TiPlanillaDto>> BuscarPlanillaAsync(decimal correlativo, CancellationToken ct = default)
    {
        if (correlativo <= 0) throw new InvalidOperationException("Ingrese un correlativo válido.");
        await using var con = _sql.CreateConnection();
        var rows = await con.QueryAsync<TiPlanillaDto>(_sql.Create(
            SelectPlanilla + " WHERE p.Correlativo = @Correlativo ORDER BY p.IdSite;",
            new { Correlativo = correlativo }, CommandType.Text, ct));
        return rows.ToList();
    }

    // ------------------------------------------------------------------ estados

    public async Task<IReadOnlyList<TiEstadoCatalogoDto>> ListarEstadosAsync(CancellationToken ct = default)
    {
        await using var con = _sql.CreateConnection();
        var rows = await con.QueryAsync<TiEstadoCatalogoDto>(_sql.Create(
            "SELECT Correlativo AS Codigo, ValorIni AS Nombre FROM dbo.Constante WHERE Campo = 'estado' ORDER BY Correlativo;",
            null, CommandType.Text, ct));
        return rows.ToList();
    }

    public async Task<IReadOnlyList<TiCambiarEstadoItemResultadoDto>> CambiarEstadoAsync(TiCambiarEstadoRequest request, string usuario, CancellationToken ct = default)
    {
        var motivo = (request.Motivo ?? string.Empty).Trim();
        if (motivo.Length < 5) throw new InvalidOperationException("Indique el motivo del cambio (mínimo 5 caracteres).");
        if (motivo.Length > 900) throw new InvalidOperationException("El motivo es demasiado largo.");
        if (request.Items is null || request.Items.Count == 0) throw new InvalidOperationException("Seleccione al menos un registro.");
        if (request.Items.Count > MaxItemsEstado) throw new InvalidOperationException($"Máximo {MaxItemsEstado} registros por operación.");
        if (request.NuevoEstado == EstadoPagado)
            throw new InvalidOperationException("El estado PAGADO (4) solo lo fija el flujo de pago de tesorería; no se puede asignar desde TI.");

        await using var con = _sql.CreateConnection();
        var existe = await con.ExecuteScalarAsync<int>(_sql.Create(
            "SELECT COUNT(*) FROM dbo.Constante WHERE Campo = 'estado' AND Correlativo = @E;", new { E = request.NuevoEstado }, CommandType.Text, ct));
        if (existe == 0) throw new InvalidOperationException("El estado indicado no existe en el catálogo.");

        var resultados = new List<TiCambiarEstadoItemResultadoDto>();
        var auditoria = new List<AuditoriaCambioDto>();
        foreach (var item in request.Items.DistinctBy(i => (i.Correlativo, i.IdSite)))
        {
            var r = new TiCambiarEstadoItemResultadoDto { Correlativo = item.Correlativo, IdSite = item.IdSite };
            try
            {
                // Reutiliza el SP del cambio manual de pagos_v2 (no toca aprobadores, rechaza PAGADOS y deja MovEstadosPagos). Cada registro en su transacción.
                var fila = await con.QueryFirstOrDefaultAsync<(int EstadoAnterior, int EstadoNuevo)>(_sql.Create(
                    "dbo.sp_Planilla_CambiarEstadoManual",
                    new { Correlativo = (int)item.Correlativo, IdSite = item.IdSite, NuevoEstado = request.NuevoEstado, Observacion = $"[TI] {motivo}", Usuario = usuario },
                    CommandType.StoredProcedure, ct));
                r.Ok = true;
                r.EstadoAnterior = fila.EstadoAnterior;
                auditoria.Add(new AuditoriaCambioDto
                {
                    Modulo = "TI", Entidad = "Planilla", IdRegistro = $"{item.Correlativo:0}-{item.IdSite}", Accion = "UPDATE", Seccion = "ESTADO",
                    Campo = "Estado", ValorAnterior = fila.EstadoAnterior.ToString(CultureInfo.InvariantCulture),
                    ValorNuevo = request.NuevoEstado.ToString(CultureInfo.InvariantCulture), UsuarioAccion = usuario, Observacion = motivo
                });
            }
            catch (SqlException ex)
            {
                r.Ok = false;
                r.Mensaje = ex.Message;
            }
            resultados.Add(r);
        }

        if (auditoria.Count > 0) await _auditoria.RegistrarLoteAsync(auditoria, ct);
        return resultados;
    }

    // ------------------------------------------------------------------ tareas

    public async Task<IReadOnlyList<TiTareaDto>> ListarTareasAsync(CancellationToken ct = default)
    {
        await using var con = _sql.CreateConnection();
        var rows = await con.QueryAsync<TiTareaDto>(_sql.Create(
            "SELECT Correlativo AS Codigo, ValorIni AS Nombre FROM dbo.Constante WHERE Campo = 'TAREA' ORDER BY ValorIni;",
            null, CommandType.Text, ct));
        return rows.ToList();
    }

    public async Task<TiTareaDto> CrearTareaAsync(string nombre, string usuario, CancellationToken ct = default)
    {
        nombre = (nombre ?? string.Empty).Trim();
        if (nombre.Length < 3) throw new InvalidOperationException("El nombre de la tarea debe tener al menos 3 caracteres.");
        if (nombre.Length > 100) throw new InvalidOperationException("El nombre de la tarea admite hasta 100 caracteres.");

        await using var con = _sql.CreateConnection();
        await con.OpenAsync(ct);
        await using var tx = (SqlTransaction)await con.BeginTransactionAsync(ct);

        var duplicada = await con.ExecuteScalarAsync<int>(new CommandDefinition(
            "SELECT COUNT(*) FROM dbo.Constante WITH (UPDLOCK, HOLDLOCK) WHERE Campo = 'TAREA' AND UPPER(LTRIM(RTRIM(ValorIni))) = UPPER(@N);",
            new { N = nombre }, tx, cancellationToken: ct));
        if (duplicada > 0) throw new InvalidOperationException("Ya existe una tarea con ese nombre.");

        // Correlativo = máximo + 1 dentro de la misma transacción con bloqueo (igual que el resto del catálogo Constante).
        var nuevo = await con.ExecuteScalarAsync<int>(new CommandDefinition(
            """
            DECLARE @Id INT = (SELECT ISNULL(MAX(Correlativo), 0) + 1 FROM dbo.Constante WITH (UPDLOCK, HOLDLOCK) WHERE Campo = 'TAREA');
            INSERT dbo.Constante (Sociedad, Programa, Campo, Correlativo, ValorIni, ValorFin, Detalle, Adicional)
            VALUES (N'PE01', N'PLANTILLA', N'TAREA', @Id, @Nombre, N'', NULL, NULL);
            SELECT @Id;
            """,
            new { Nombre = nombre }, tx, cancellationToken: ct));
        await tx.CommitAsync(ct);

        await _auditoria.RegistrarAsync(new AuditoriaCambioDto
        {
            Modulo = "TI", Entidad = "Constante", IdRegistro = $"TAREA-{nuevo}", Accion = "INSERT", Seccion = "TAREA",
            Campo = "ValorIni", ValorAnterior = null, ValorNuevo = nombre, UsuarioAccion = usuario, Observacion = "Alta de tarea desde app TI."
        }, ct);

        return new TiTareaDto { Codigo = nuevo, Nombre = nombre };
    }

    // ------------------------------------------------------------------ montos

    public async Task<TiModificarMontosResultadoDto> ModificarMontosAsync(TiModificarMontosRequest r, string usuario, CancellationToken ct = default)
    {
        var motivo = (r.Motivo ?? string.Empty).Trim();
        if (motivo.Length < 5) throw new InvalidOperationException("Indique el motivo de la modificación (mínimo 5 caracteres).");
        if (motivo.Length > 900) throw new InvalidOperationException("El motivo es demasiado largo.");
        if (r.Correlativo <= 0 || string.IsNullOrWhiteSpace(r.IdSite)) throw new InvalidOperationException("Indique correlativo y site del recibo.");

        var nuevos = new (string Campo, decimal? Valor)[]
        {
            ("Subtotal", r.Subtotal), ("IGV", r.Igv), ("Total", r.Total), ("MontoRetencion", r.MontoRetencion), ("TotalPagar", r.TotalPagar)
        };
        if (nuevos.All(n => n.Valor is null)) throw new InvalidOperationException("Indique al menos un monto a modificar.");
        foreach (var (campo, valor) in nuevos)
        {
            if (valor is null) continue;
            if (valor < 0 || valor >= 1_000_000_000_000m) throw new InvalidOperationException($"{campo}: el monto debe estar entre 0 y 999,999,999,999.");
            if (decimal.Round(valor.Value, 4) != valor.Value) throw new InvalidOperationException($"{campo}: admite hasta 4 decimales.");
        }

        await using var con = _sql.CreateConnection();
        await con.OpenAsync(ct);
        await using var tx = (SqlTransaction)await con.BeginTransactionAsync(ct);

        var antes = await con.QueryFirstOrDefaultAsync<TiPlanillaDto>(new CommandDefinition(
            SelectPlanilla.Replace("FROM dbo.Planilla p", "FROM dbo.Planilla p WITH (UPDLOCK, HOLDLOCK)").Replace("TOP (20)", "TOP (1)")
                + " WHERE p.Correlativo = @C AND p.IdSite = @S;",
            new { C = r.Correlativo, S = r.IdSite.Trim() }, tx, cancellationToken: ct));
        if (antes is null) throw new InvalidOperationException("No se encontró el recibo en Planilla.");
        if (antes.Estado == EstadoPagado) throw new InvalidOperationException("El recibo está PAGADO (estado 4): no se pueden modificar sus montos.");

        var despues = new TiPlanillaDto
        {
            Correlativo = antes.Correlativo, IdSite = antes.IdSite, Estado = antes.Estado, EstadoNombre = antes.EstadoNombre,
            TipoMoneda = antes.TipoMoneda, IdComprobante = antes.IdComprobante, IdTarea = antes.IdTarea, Tarea = antes.Tarea,
            Subtotal = r.Subtotal ?? antes.Subtotal, Igv = r.Igv ?? antes.Igv, Total = r.Total ?? antes.Total,
            MontoRetencion = r.MontoRetencion ?? antes.MontoRetencion, TotalPagar = r.TotalPagar ?? antes.TotalPagar
        };

        var res = new TiModificarMontosResultadoDto { Antes = antes, Despues = despues };

        // Coherencia (advertencias, no bloquean si se confirman). PV: TotalPagar puede incluir otros descuentos (p. ej. detracción).
        if ((r.Subtotal is not null || r.Igv is not null || r.Total is not null)
            && Math.Abs((despues.Subtotal ?? 0) + (despues.Igv ?? 0) - (despues.Total ?? 0)) > Tolerancia)
            res.Advertencias.Add($"Subtotal + IGV ({(despues.Subtotal ?? 0) + (despues.Igv ?? 0):N2}) no coincide con Total ({despues.Total ?? 0:N2}).");
        if ((r.Total is not null || r.MontoRetencion is not null || r.TotalPagar is not null)
            && Math.Abs((despues.Total ?? 0) - (despues.MontoRetencion ?? 0) - (despues.TotalPagar ?? 0)) > Tolerancia)
            res.Advertencias.Add($"Total − Monto retención ({(despues.Total ?? 0) - (despues.MontoRetencion ?? 0):N2}) no coincide con Total a pagar ({despues.TotalPagar ?? 0:N2}).");

        if (res.Advertencias.Count > 0 && !r.ConfirmarAdvertencias)
        {
            await tx.RollbackAsync(ct);
            return res; // Aplicado = false: la app muestra las advertencias y pide confirmar
        }

        await con.ExecuteAsync(new CommandDefinition(
            """
            UPDATE dbo.Planilla
            SET Subtotal = @Subtotal, IGV = @Igv, Total = @Total, MontoRetencion = @MontoRetencion, TotalPagar = @TotalPagar
            WHERE Correlativo = @C AND IdSite = @S;
            """,
            new { despues.Subtotal, despues.Igv, despues.Total, despues.MontoRetencion, despues.TotalPagar, C = antes.Correlativo, S = antes.IdSite },
            tx, cancellationToken: ct));
        await tx.CommitAsync(ct);

        var id = $"{antes.Correlativo:0}-{antes.IdSite}";
        var cambios = new List<AuditoriaCambioDto>();
        void Anota(string campo, decimal? a, decimal? n)
        {
            if (a == n) return;
            cambios.Add(new AuditoriaCambioDto
            {
                Modulo = "TI", Entidad = "Planilla", IdRegistro = id, Accion = "UPDATE", Seccion = "MONTOS", Campo = campo,
                ValorAnterior = a?.ToString("0.####", CultureInfo.InvariantCulture), ValorNuevo = n?.ToString("0.####", CultureInfo.InvariantCulture),
                UsuarioAccion = usuario, Observacion = motivo
            });
        }
        Anota("Subtotal", antes.Subtotal, despues.Subtotal);
        Anota("IGV", antes.Igv, despues.Igv);
        Anota("Total", antes.Total, despues.Total);
        Anota("MontoRetencion", antes.MontoRetencion, despues.MontoRetencion);
        Anota("TotalPagar", antes.TotalPagar, despues.TotalPagar);
        if (cambios.Count > 0) await _auditoria.RegistrarLoteAsync(cambios, ct);

        res.Aplicado = true;
        return res;
    }
}
