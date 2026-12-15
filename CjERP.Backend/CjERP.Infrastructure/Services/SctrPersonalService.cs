using System.Data;
using System.Globalization;
using CjERP.Application.DTOs;
using CjERP.Application.Interfaces.Services;
using CjERP.Infrastructure.Persistence.Sql;
using Dapper;
using Microsoft.Extensions.Logging;

namespace CjERP.Infrastructure.Services;

/// <summary>
/// SCTR - personal asegurable. Todo el acceso a datos va por los SP de Database/Recursoshumanos/16 y 17:
/// el maestro es dbo.EmpleadoCj (cargos 50/51/52) y NO se escribe nada en él salvo el alta de contrata
/// (sp_Sctr_EmpleadoContrata_Registrar). Los errores de negocio llegan como THROW 53xxx (SqlException).
/// </summary>
public sealed class SctrPersonalService : ISctrPersonalService
{
    private readonly ISqlCommandFactory _sql;
    private readonly IAuditoriaCambiosService _auditoria;
    private readonly ILogger<SctrPersonalService> _logger;

    public SctrPersonalService(ISqlCommandFactory sql, IAuditoriaCambiosService auditoria, ILogger<SctrPersonalService> logger)
    {
        _sql = sql;
        _auditoria = auditoria;
        _logger = logger;
    }

    public async Task<SctrBuscarDocumentoResultDto> BuscarDocumentoAsync(string nroDocumento, CancellationToken cancellationToken = default)
    {
        await using var connection = _sql.CreateConnection();
        using var grid = await connection.QueryMultipleAsync(
            _sql.Create("dbo.sp_Sctr_Empleado_BuscarDocumento", new { NroDocumento = nroDocumento }, CommandType.StoredProcedure, cancellationToken));

        var coincidencias = (await grid.ReadAsync<SctrDocumentoEncontradoDto>()).ToList();
        var resolucion = await grid.ReadFirstAsync<SctrResolucionDocumentoDto>();
        return new SctrBuscarDocumentoResultDto { Resolucion = resolucion, Coincidencias = coincidencias };
    }

    public async Task<IReadOnlyList<SctrPersonalDto>> ListarAsync(string? tipoPersonal, bool soloVigentes, string? busqueda, CancellationToken cancellationToken = default)
    {
        await using var connection = _sql.CreateConnection();
        var rows = await connection.QueryAsync<SctrPersonalDto>(
            _sql.Create(
                "dbo.sp_Sctr_Empleado_Listar",
                new { TipoPersonal = tipoPersonal, SoloVigentes = soloVigentes, Busqueda = busqueda },
                CommandType.StoredProcedure,
                cancellationToken));
        return rows.ToList();
    }

    public async Task<SctrPersonalDto?> ObtenerAsync(int idEmpleado, CancellationToken cancellationToken = default)
    {
        await using var connection = _sql.CreateConnection();
        return await connection.QueryFirstOrDefaultAsync<SctrPersonalDto>(
            _sql.Create("dbo.sp_Sctr_Empleado_Obtener", new { IdEmpleado = idEmpleado }, CommandType.StoredProcedure, cancellationToken));
    }

    public async Task<IReadOnlyList<IReadOnlyDictionary<string, object?>>> ConsultarDuplicadosAsync(string? nroDocumento, CancellationToken cancellationToken = default)
    {
        await using var connection = _sql.CreateConnection();
        var rows = await connection.QueryAsync(
            _sql.Create("dbo.sp_Sctr_Empleado_ConsultarDuplicados", new { NroDocumento = nroDocumento }, CommandType.StoredProcedure, cancellationToken));
        return ToRows(rows);
    }

    public Task<IReadOnlyList<IReadOnlyList<IReadOnlyDictionary<string, object?>>>> ConsultarHistorialAsync(int idEmpleado, CancellationToken cancellationToken = default) =>
        LeerConjuntosAsync("dbo.sp_Sctr_Empleado_ConsultarHistorial", new { IdEmpleado = idEmpleado }, 4, cancellationToken);

    public async Task<IReadOnlyList<IReadOnlyDictionary<string, object?>>> ConsultarCoberturaAsync(int idEmpleado, DateTime desde, DateTime hasta, CancellationToken cancellationToken = default)
    {
        await using var connection = _sql.CreateConnection();
        var rows = await connection.QueryAsync(
            _sql.Create(
                "dbo.sp_Sctr_Empleado_ConsultarCobertura",
                new { IdEmpleado = idEmpleado, FechaDesde = desde.Date, FechaHasta = hasta.Date },
                CommandType.StoredProcedure,
                cancellationToken));
        return ToRows(rows);
    }

    public Task<IReadOnlyList<IReadOnlyList<IReadOnlyDictionary<string, object?>>>> ConsultarDocumentosAsync(int idEmpleado, CancellationToken cancellationToken = default) =>
        LeerConjuntosAsync("dbo.sp_Sctr_Empleado_ConsultarDocumentos", new { IdEmpleado = idEmpleado }, 2, cancellationToken);

    public Task<IReadOnlyList<IReadOnlyList<IReadOnlyDictionary<string, object?>>>> ConsultarAsignacionesAsync(int idEmpleado, CancellationToken cancellationToken = default) =>
        LeerConjuntosAsync("dbo.sp_Sctr_Empleado_ConsultarAsignaciones", new { IdEmpleado = idEmpleado }, 3, cancellationToken);

    public async Task<SctrContrataRegistrarResultDto> RegistrarContrataAsync(SctrContrataRegistrarRequestDto request, string usuario, CancellationToken cancellationToken = default)
    {
        await using var connection = _sql.CreateConnection();
        // El SP vuelve a buscar el documento en TODA EmpleadoCj (con bloqueo por documento) y no crea nada si existe.
        return await connection.QueryFirstAsync<SctrContrataRegistrarResultDto>(
            _sql.Create(
                "dbo.sp_Sctr_EmpleadoContrata_Registrar",
                new
                {
                    request.NombreEmpleado,
                    request.IdDocumento,
                    request.NroDocumento,
                    FechaNacimiento = request.FechaNacimiento?.Date,
                    request.IdContratista,
                    UsuarioAccion = usuario,
                    request.IdSexo,
                    request.Telefono,
                    request.Correo,
                    request.Direccion,
                    FechaInicio = request.FechaInicio?.Date,
                    request.IdEmpresaCj
                },
                CommandType.StoredProcedure,
                cancellationToken));
    }

    public async Task<SctrAsignacionResultDto> RegistrarAsignacionAsync(int idEmpleado, SctrAsignacionRequestDto request, string usuario, CancellationToken cancellationToken = default)
    {
        await using var connection = _sql.CreateConnection();
        var anterior = await ContratistaVigenteAsync(connection, idEmpleado, cancellationToken);

        var result = await connection.QueryFirstAsync<SctrAsignacionResultDto>(
            _sql.Create(
                "dbo.sp_Sctr_EmpleadoContrata_RegistrarAsignacion",
                new { IdEmpleado = idEmpleado, request.IdContratista, UsuarioAccion = usuario, FechaInicio = request.FechaInicio?.Date },
                CommandType.StoredProcedure,
                cancellationToken));

        await AuditarAsync(idEmpleado, "IdContratista", anterior?.ToString(CultureInfo.InvariantCulture), request.IdContratista.ToString(CultureInfo.InvariantCulture), usuario, "Cambio de empresa contratista.");
        return result;
    }

    public async Task<SctrAsignacionResultDto> FinalizarAsignacionAsync(int idEmpleado, DateTime? fechaFin, string usuario, CancellationToken cancellationToken = default)
    {
        await using var connection = _sql.CreateConnection();
        var anterior = await ContratistaVigenteAsync(connection, idEmpleado, cancellationToken);

        var result = await connection.QueryFirstAsync<SctrAsignacionResultDto>(
            _sql.Create(
                "dbo.sp_Sctr_EmpleadoContrata_FinalizarAsignacion",
                new { IdEmpleado = idEmpleado, FechaFin = fechaFin?.Date },
                CommandType.StoredProcedure,
                cancellationToken));

        await AuditarAsync(
            idEmpleado,
            "FechaFinAsignacion",
            anterior is null ? null : $"Contratista {anterior}",
            result.FechaFin?.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
            usuario,
            "Fin de asignación a contratista.");
        return result;
    }

    private async Task<int?> ContratistaVigenteAsync(Microsoft.Data.SqlClient.SqlConnection connection, int idEmpleado, CancellationToken cancellationToken)
    {
        var rows = await connection.QueryAsync(
            _sql.Create(
                "dbo.sp_Sctr_EmpleadoContrata_ListarAsignaciones",
                new { IdEmpleado = idEmpleado, IdContratista = (int?)null, SoloVigentes = true },
                CommandType.StoredProcedure,
                cancellationToken));
        var fila = rows.FirstOrDefault() as IDictionary<string, object>;
        return fila is not null && fila.TryGetValue("IdContratista", out var valor) && valor is not null
            ? Convert.ToInt32(valor, CultureInfo.InvariantCulture)
            : null;
    }

    private async Task AuditarAsync(int idEmpleado, string campo, string? anterior, string? nuevo, string usuario, string observacion)
    {
        try
        {
            await _auditoria.RegistrarAsync(new AuditoriaCambioDto
            {
                Modulo = "RRHH",
                Entidad = "SctrEmpleadoContrata",
                IdRegistro = idEmpleado.ToString(CultureInfo.InvariantCulture),
                Accion = "UPDATE",
                Seccion = "SCTR",
                Campo = campo,
                ValorAnterior = anterior,
                ValorNuevo = nuevo,
                UsuarioAccion = usuario,
                Observacion = observacion
            });
        }
        catch (Exception ex)
        {
            // La auditoría no debe revertir un cambio ya confirmado en SQL.
            _logger.LogWarning(ex, "No se pudo registrar la auditoría SCTR del empleado {IdEmpleado}.", idEmpleado);
        }
    }

    private async Task<IReadOnlyList<IReadOnlyList<IReadOnlyDictionary<string, object?>>>> LeerConjuntosAsync(
        string procedimiento,
        object parametros,
        int conjuntos,
        CancellationToken cancellationToken)
    {
        await using var connection = _sql.CreateConnection();
        using var grid = await connection.QueryMultipleAsync(_sql.Create(procedimiento, parametros, CommandType.StoredProcedure, cancellationToken));
        var resultado = new List<IReadOnlyList<IReadOnlyDictionary<string, object?>>>();
        for (var i = 0; i < conjuntos; i++)
        {
            resultado.Add(ToRows(await grid.ReadAsync()));
        }

        return resultado;
    }

    /// <summary>Filas dinámicas de Dapper a diccionarios con claves camelCase (JSON uniforme con el resto de la API).</summary>
    private static IReadOnlyList<IReadOnlyDictionary<string, object?>> ToRows(IEnumerable<dynamic> rows)
    {
        var lista = new List<IReadOnlyDictionary<string, object?>>();
        foreach (var row in rows)
        {
            var origen = (IDictionary<string, object>)row;
            var destino = new Dictionary<string, object?>(origen.Count);
            foreach (var par in origen)
            {
                var clave = par.Key.Length > 0 ? char.ToLowerInvariant(par.Key[0]) + par.Key[1..] : par.Key;
                destino[clave] = par.Value;
            }

            lista.Add(destino);
        }

        return lista;
    }
}
