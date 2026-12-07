using System.Data;
using System.Text.Json;
using CjERP.Application.DTOs;
using CjERP.Application.Interfaces.Services;
using CjERP.Infrastructure.Persistence.Sql;
using Dapper;
using Microsoft.Data.SqlClient;

namespace CjERP.Infrastructure.Services;

/// <summary>Planta (migracion de FrmPlanta). Los SP (Database/Planta/01-08, PV: no ejecutados) validan y escriben en una transaccion; los errores de negocio (52xxx) llegan como InvalidOperationException.</summary>
public class PlantaService : IPlantaService
{
    private const string CatalogosSp = "dbo.sp_Planta_Catalogos";
    private const string ConsultarSp = "dbo.sp_Planta_Consultar";
    private const string AnexosSp = "dbo.sp_Planta_Anexo_Listar";
    private const string OrdenesCompraSp = "dbo.sp_Planta_OrdenCompra_Listar";
    private const string SolicitudRegistrarSp = "dbo.sp_Planta_Solicitud_Registrar";
    private const string LineaActualizarSp = "dbo.sp_Planta_Linea_Actualizar";
    private const string EtapaGrabarSp = "dbo.sp_Planta_Etapa_Grabar";
    private const string RechazarSp = "dbo.sp_Planta_Rechazar";
    private const string MaterialGuardarSp = "dbo.sp_Planta_Material_Guardar";
    private const string DashboardSp = "dbo.sp_Planta_Dashboard_Resumen";

    private static readonly JsonSerializerOptions JsonOptions = new() { PropertyNamingPolicy = JsonNamingPolicy.CamelCase };
    private static readonly HashSet<string> Etapas = new(StringComparer.OrdinalIgnoreCase)
    {
        "ASIGNAR", "REQUERIR", "COMPRAR", "RECEPCIONAR", "FABRICAR", "GALVANIZAR", "DESPACHAR", "REPORTE",
    };

    private readonly ISqlCommandFactory _sql;

    public PlantaService(ISqlCommandFactory sql) => _sql = sql;

    public async Task<IEnumerable<PlantaCatalogoDto>> ListarCatalogosAsync(CancellationToken cancellationToken = default)
    {
        await using var connection = _sql.CreateConnection();
        return await EjecutarAsync(() => connection.QueryAsync<PlantaCatalogoDto>(
            _sql.Create(CatalogosSp, null, CommandType.StoredProcedure, cancellationToken)));
    }

    public async Task<IEnumerable<PlantaLineaDto>> ConsultarAsync(PlantaConsultaDto consulta, CancellationToken cancellationToken = default)
    {
        var etapa = (consulta.Etapa ?? string.Empty).Trim().ToUpperInvariant();
        if (!Etapas.Contains(etapa)) throw new InvalidOperationException("Etapa de planta no valida.");

        var parametros = new DynamicParameters();
        parametros.Add("@Etapa", etapa, DbType.AnsiString, size: 20);
        parametros.Add("@NroSolicitud", NullIfWhiteSpace(consulta.NroSolicitud), DbType.String);
        parametros.Add("@Usuario", NullIfWhiteSpace(consulta.Usuario), DbType.String);
        parametros.Add("@IdResponsable", consulta.IdResponsable, DbType.Int32);
        parametros.Add("@IdCliente", consulta.IdCliente, DbType.Int32);
        parametros.Add("@IdProyecto", consulta.IdProyecto, DbType.Int32);
        parametros.Add("@IdSite", NullIfWhiteSpace(consulta.IdSite), DbType.String);
        parametros.Add("@CorreSite", consulta.CorreSite, DbType.Int32);
        parametros.Add("@Desde", consulta.Desde?.Date, DbType.Date);
        parametros.Add("@Hasta", consulta.Hasta?.Date, DbType.Date);

        await using var connection = _sql.CreateConnection();
        return await EjecutarAsync(() => connection.QueryAsync<PlantaLineaDto>(
            _sql.Create(ConsultarSp, parametros, CommandType.StoredProcedure, cancellationToken, commandTimeout: 120)));
    }

    public async Task<IEnumerable<PlantaAnexoDto>> ListarAnexosAsync(string nroSolicitud, string posicion, CancellationToken cancellationToken = default)
    {
        await using var connection = _sql.CreateConnection();
        return await EjecutarAsync(() => connection.QueryAsync<PlantaAnexoDto>(
            _sql.Create(AnexosSp, new { NroSolicitud = nroSolicitud?.Trim(), Posicion = posicion?.Trim() }, CommandType.StoredProcedure, cancellationToken)));
    }

    public async Task<IEnumerable<PlantaOrdenCompraDto>> ListarOrdenesCompraAsync(
        string? idSite, int? correSite, string? tipoTrabajo, string? texto, CancellationToken cancellationToken = default)
    {
        var parametros = new DynamicParameters();
        parametros.Add("@IdSite", NullIfWhiteSpace(idSite), DbType.String);
        parametros.Add("@CorreSite", correSite, DbType.Int32);
        parametros.Add("@TipoTrabajo", NullIfWhiteSpace(tipoTrabajo), DbType.String);
        parametros.Add("@Texto", NullIfWhiteSpace(texto), DbType.String);

        await using var connection = _sql.CreateConnection();
        return await EjecutarAsync(() => connection.QueryAsync<PlantaOrdenCompraDto>(
            _sql.Create(OrdenesCompraSp, parametros, CommandType.StoredProcedure, cancellationToken, commandTimeout: 90)));
    }

    public async Task<PlantaSolicitudResultDto> RegistrarSolicitudAsync(
        PlantaSolicitudRegistrarDto request, string usuario, int? idSolicitante, int? idEmpleadoCj, CancellationToken cancellationToken = default)
    {
        if (request.Items.Count == 0) throw new InvalidOperationException("Agregue al menos un material.");

        var parametros = new DynamicParameters();
        parametros.Add("@IdCliente", request.IdCliente, DbType.Int32);
        parametros.Add("@IdProyecto", request.IdProyecto, DbType.Int32);
        parametros.Add("@IdSite", request.IdSite?.Trim(), DbType.String);
        parametros.Add("@CorreSite", request.CorreSite, DbType.Int32);
        parametros.Add("@TipoTrabajo", request.TipoTrabajo?.Trim(), DbType.String);
        parametros.Add("@Comentario", NullIfWhiteSpace(request.Comentario), DbType.String);
        parametros.Add("@Items", JsonSerializer.Serialize(request.Items, JsonOptions), DbType.String);
        parametros.Add("@Usuario", usuario, DbType.String);
        parametros.Add("@IdSolicitante", idSolicitante ?? idEmpleadoCj, DbType.Int32);
        parametros.Add("@IdEmpleadoCj", idEmpleadoCj, DbType.Int32);

        await using var connection = _sql.CreateConnection();
        return await EjecutarAsync(() => connection.QuerySingleAsync<PlantaSolicitudResultDto>(
            _sql.Create(SolicitudRegistrarSp, parametros, CommandType.StoredProcedure, cancellationToken, commandTimeout: 120)));
    }

    public async Task<PlantaProcesadasDto> ActualizarLineasAsync(
        PlantaLineaActualizarDto request, string usuario, int? idEmpleadoCj, CancellationToken cancellationToken = default)
    {
        var parametros = new DynamicParameters();
        parametros.Add("@Items", JsonSerializer.Serialize(request.Items, JsonOptions), DbType.String);
        parametros.Add("@Campo", request.Campo?.Trim(), DbType.AnsiString, size: 30);
        parametros.Add("@Valor", NullIfWhiteSpace(request.Valor), DbType.String);
        parametros.Add("@Usuario", usuario, DbType.String);
        parametros.Add("@IdEmpleadoCj", idEmpleadoCj, DbType.Int32);

        await using var connection = _sql.CreateConnection();
        return await EjecutarAsync(() => connection.QuerySingleAsync<PlantaProcesadasDto>(
            _sql.Create(LineaActualizarSp, parametros, CommandType.StoredProcedure, cancellationToken, commandTimeout: 120)));
    }

    public async Task<PlantaProcesadasDto> GrabarEtapaAsync(
        PlantaEtapaGrabarDto request, string usuario, int? idEmpleadoCj, CancellationToken cancellationToken = default)
    {
        var etapa = (request.Etapa ?? string.Empty).Trim().ToUpperInvariant();
        if (!Etapas.Contains(etapa) || etapa == "REPORTE") throw new InvalidOperationException("Etapa de planta no valida.");

        var parametros = new DynamicParameters();
        parametros.Add("@Etapa", etapa, DbType.AnsiString, size: 20);
        parametros.Add("@Items", JsonSerializer.Serialize(request.Items, JsonOptions), DbType.String);
        parametros.Add("@Ocs", request.Ocs is { Count: > 0 } ? JsonSerializer.Serialize(request.Ocs, JsonOptions) : null, DbType.String);
        parametros.Add("@IdValidador", request.IdValidador, DbType.Int32);
        parametros.Add("@Usuario", usuario, DbType.String);
        parametros.Add("@IdEmpleadoCj", idEmpleadoCj, DbType.Int32);

        await using var connection = _sql.CreateConnection();
        return await EjecutarAsync(() => connection.QuerySingleAsync<PlantaProcesadasDto>(
            _sql.Create(EtapaGrabarSp, parametros, CommandType.StoredProcedure, cancellationToken, commandTimeout: 180)));
    }

    public async Task<PlantaProcesadasDto> RechazarAsync(
        PlantaRechazarDto request, string usuario, int? idEmpleadoCj, CancellationToken cancellationToken = default)
    {
        var parametros = new DynamicParameters();
        parametros.Add("@Solicitudes", JsonSerializer.Serialize(request.Solicitudes, JsonOptions), DbType.String);
        parametros.Add("@Observacion", NullIfWhiteSpace(request.Observacion), DbType.String);
        parametros.Add("@Usuario", usuario, DbType.String);
        parametros.Add("@IdEmpleadoCj", idEmpleadoCj, DbType.Int32);

        await using var connection = _sql.CreateConnection();
        return await EjecutarAsync(() => connection.QuerySingleAsync<PlantaProcesadasDto>(
            _sql.Create(RechazarSp, parametros, CommandType.StoredProcedure, cancellationToken, commandTimeout: 120)));
    }

    public async Task<PlantaMaterialResultDto> GuardarMaterialAsync(
        PlantaMaterialGuardarDto request, string usuario, CancellationToken cancellationToken = default)
    {
        var parametros = new DynamicParameters();
        parametros.Add("@CodPap", NullIfWhiteSpace(request.CodPap), DbType.String);
        parametros.Add("@NombreMaterial", request.NombreMaterial?.Trim(), DbType.String);
        parametros.Add("@UnidadMedida", NullIfWhiteSpace(request.UnidadMedida) ?? "UND", DbType.String);
        parametros.Add("@Usuario", usuario, DbType.String);

        await using var connection = _sql.CreateConnection();
        return await EjecutarAsync(() => connection.QuerySingleAsync<PlantaMaterialResultDto>(
            _sql.Create(MaterialGuardarSp, parametros, CommandType.StoredProcedure, cancellationToken)));
    }

    public async Task<IEnumerable<PlantaDashboardFilaDto>> ObtenerDashboardAsync(
        DateTime? desde, DateTime? hasta, CancellationToken cancellationToken = default)
    {
        var parametros = new DynamicParameters();
        parametros.Add("@Desde", desde?.Date, DbType.Date);
        parametros.Add("@Hasta", hasta?.Date, DbType.Date);

        await using var connection = _sql.CreateConnection();
        return await EjecutarAsync(() => connection.QueryAsync<PlantaDashboardFilaDto>(
            _sql.Create(DashboardSp, parametros, CommandType.StoredProcedure, cancellationToken, commandTimeout: 120)));
    }

    /// <summary>Errores de negocio de los SP de planta (THROW 52000-52999) se muestran tal cual al usuario.</summary>
    private static async Task<T> EjecutarAsync<T>(Func<Task<T>> accion)
    {
        try
        {
            return await accion();
        }
        catch (SqlException ex) when (ex.Number is >= 52000 and <= 52999)
        {
            throw new InvalidOperationException(ex.Message, ex);
        }
    }

    private static string? NullIfWhiteSpace(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();
}
