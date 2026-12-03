using System.Data;
using CjERP.Application.DTOs;
using CjERP.Application.Interfaces.Services;
using CjERP.Infrastructure.Persistence.Sql;
using System.Text.Json;
using Dapper;
using Microsoft.Data.SqlClient;

namespace CjERP.Infrastructure.Services;

public class LogisticaEquiposService : ILogisticaEquiposService
{
    private const string MaterialListarSp = "dbo.sp_Logistica_Material_Listar";
    private const string StockConsultarSp = "dbo.sp_Logistica_Stock_Consultar";
    private const string StockDescuadresSp = "dbo.sp_Logistica_Stock_Descuadres";
    private const string IngresoCatalogosSp = "dbo.sp_Logistica_Ingreso_Catalogos";
    private const string IngresoConsultarSp = "dbo.sp_Logistica_Ingreso_Consultar";
    private const string IngresoRecepcionarSp = "dbo.sp_Logistica_Ingreso_Recepcionar";
    private const string IngresoValidarSp = "dbo.sp_Logistica_Ingreso_Validar";
    private const string IngresoSerieActualizarSp = "dbo.sp_Logistica_Ingreso_SerieActualizar";
    private const string IngresoSerieImportarSp = "dbo.sp_Logistica_Ingreso_SerieImportar";
    private const string IngresoGuiaActualizarSp = "dbo.sp_Logistica_Ingreso_GuiaActualizar";
    private const string PedidoImportarSp = "dbo.sp_Logistica_Pedido_Importar";
    private const string PedidoImportarSecundarioSp = "dbo.sp_Logistica_Pedido_ImportarSecundario";

    private const string SolicitudCatalogosSp = "dbo.sp_Logistica_Solicitud_Catalogos";
    private const string SolicitudDisponibleSp = "dbo.sp_Logistica_Solicitud_Disponible";
    private const string SolicitudConsumibleSp = "dbo.sp_Logistica_Solicitud_Consumible";
    private const string SolicitudRegistrarSp = "dbo.sp_Logistica_Solicitud_Registrar";
    private const string SolicitudPorAprobarSp = "dbo.sp_Logistica_Solicitud_PorAprobar";
    private const string SolicitudDetalleSp = "dbo.sp_Logistica_Solicitud_Detalle";
    private const string SolicitudRechazarSp = "dbo.sp_Logistica_Solicitud_Rechazar";
    private const string SolicitudHistorialSp = "dbo.sp_Logistica_Solicitud_Historial";
    private const string SolicitudAprobarSp = "dbo.sp_Logistica_Solicitud_Aprobar";
    private const string SolicitudCorreoSp = "dbo.sp_Logistica_Solicitud_Correo";
    private const string CampoConsultarSp = "dbo.sp_Logistica_Campo_Consultar";
    private const string CampoGrabarSp = "dbo.sp_Logistica_Campo_Grabar";
    private const string CampoActualizarSp = "dbo.sp_Logistica_Campo_ActualizarLinea";
    private const string CierreCambiarEstadoSp = "dbo.sp_Logistica_Cierre_CambiarEstado";
    private const string CierreActualizarLineaSp = "dbo.sp_Logistica_Cierre_ActualizarLinea";
    private const string DashboardSp = "dbo.sp_Logistica_Dashboard_Resumen";
    private const string DespachoConsultarSp = "dbo.sp_Logistica_Despacho_Consultar";
    private const string DespachoSeriesSp = "dbo.sp_Logistica_Despacho_Series";
    private const string DespachoGrabarSp = "dbo.sp_Logistica_Despacho_Grabar";
    private const string DespachoRechazarSp = "dbo.sp_Logistica_Despacho_Rechazar";

    private static readonly JsonSerializerOptions JsonOptions = new() { PropertyNamingPolicy = JsonNamingPolicy.CamelCase };

    private readonly ISqlCommandFactory _sqlCommandFactory;

    public LogisticaEquiposService(ISqlCommandFactory sqlCommandFactory)
    {
        _sqlCommandFactory = sqlCommandFactory;
    }

    public async Task<IEnumerable<LogisticaMaterialDto>> ListarMaterialesAsync(
        string? texto,
        bool soloActivos,
        CancellationToken cancellationToken = default)
    {
        await using var connection = _sqlCommandFactory.CreateConnection();
        return await connection.QueryAsync<LogisticaMaterialDto>(
            _sqlCommandFactory.Create(
                MaterialListarSp,
                new { Texto = NullIfWhiteSpace(texto), SoloActivos = soloActivos },
                CommandType.StoredProcedure,
                cancellationToken,
                commandTimeout: 60));
    }

    public async Task<IEnumerable<LogisticaStockDto>> ConsultarStockAsync(
        string? texto,
        bool soloConSaldo,
        CancellationToken cancellationToken = default)
    {
        await using var connection = _sqlCommandFactory.CreateConnection();
        return await connection.QueryAsync<LogisticaStockDto>(
            _sqlCommandFactory.Create(
                StockConsultarSp,
                new { Texto = NullIfWhiteSpace(texto), SoloConSaldo = soloConSaldo },
                CommandType.StoredProcedure,
                cancellationToken,
                commandTimeout: 120));
    }

    public async Task<IEnumerable<LogisticaStockDescuadreDto>> ConsultarDescuadresAsync(
        CancellationToken cancellationToken = default)
    {
        await using var connection = _sqlCommandFactory.CreateConnection();
        return await connection.QueryAsync<LogisticaStockDescuadreDto>(
            _sqlCommandFactory.Create(
                StockDescuadresSp,
                null,
                CommandType.StoredProcedure,
                cancellationToken,
                commandTimeout: 120));
    }

    public async Task<IEnumerable<LogisticaIngresoCatalogoDto>> ListarCatalogosIngresoAsync(
        CancellationToken cancellationToken = default)
    {
        await using var connection = _sqlCommandFactory.CreateConnection();
        return await connection.QueryAsync<LogisticaIngresoCatalogoDto>(
            _sqlCommandFactory.Create(IngresoCatalogosSp, null, CommandType.StoredProcedure, cancellationToken, commandTimeout: 60));
    }

    public async Task<IEnumerable<LogisticaIngresoLineaDto>> ConsultarIngresoAsync(
        LogisticaIngresoConsultaDto consulta,
        CancellationToken cancellationToken = default)
    {
        await using var connection = _sqlCommandFactory.CreateConnection();
        return await EjecutarAsync(() => connection.QueryAsync<LogisticaIngresoLineaDto>(
            _sqlCommandFactory.Create(
                IngresoConsultarSp,
                new
                {
                    Etapa = consulta.Etapa?.Trim().ToUpperInvariant() ?? string.Empty,
                    Pedidos = NullIfWhiteSpace(consulta.Pedidos),
                    Solicitudes = NullIfWhiteSpace(consulta.Solicitudes),
                    FechaIni = consulta.FechaIni?.Date,
                    FechaFin = consulta.FechaFin?.Date,
                    consulta.IdUbicacion,
                },
                CommandType.StoredProcedure,
                cancellationToken,
                commandTimeout: 120)));
    }

    public Task<LogisticaIngresoCambioEstadoResultDto> RecepcionarAsync(
        LogisticaIngresoCambioEstadoDto request,
        string usuario,
        CancellationToken cancellationToken = default)
    {
        return CambiarEstadoAsync(IngresoRecepcionarSp, request, usuario, false, cancellationToken);
    }

    public Task<LogisticaIngresoCambioEstadoResultDto> ValidarAsync(
        LogisticaIngresoCambioEstadoDto request,
        string usuario,
        CancellationToken cancellationToken = default)
    {
        return CambiarEstadoAsync(IngresoValidarSp, request, usuario, true, cancellationToken);
    }

    private async Task<LogisticaIngresoCambioEstadoResultDto> CambiarEstadoAsync(
        string procedimiento,
        LogisticaIngresoCambioEstadoDto request,
        string usuario,
        bool conZona,
        CancellationToken cancellationToken)
    {
        var parametros = new DynamicParameters();
        parametros.Add("@Items", JsonSerializer.Serialize(request.Items, JsonOptions), DbType.String);
        parametros.Add("@Usuario", usuario, DbType.String);
        if (conZona) parametros.Add("@IdZonaAlmacen", request.IdZonaAlmacen, DbType.Int32);
        parametros.Add("@Actualizadas", dbType: DbType.Int32, direction: ParameterDirection.Output);
        parametros.Add("@PedidosCompletos", dbType: DbType.Int32, direction: ParameterDirection.Output);

        await using var connection = _sqlCommandFactory.CreateConnection();
        await EjecutarAsync(() => connection.ExecuteAsync(
            _sqlCommandFactory.Create(procedimiento, parametros, CommandType.StoredProcedure, cancellationToken, commandTimeout: 120)));

        return new LogisticaIngresoCambioEstadoResultDto
        {
            Actualizadas = parametros.Get<int?>("@Actualizadas") ?? 0,
            PedidosCompletos = parametros.Get<int?>("@PedidosCompletos") ?? 0,
        };
    }

    public async Task ActualizarSerieAsync(
        LogisticaIngresoSerieDto request,
        string usuario,
        CancellationToken cancellationToken = default)
    {
        if (!Guid.TryParse(request.Correlativo, out var correlativo))
            throw new InvalidOperationException("Correlativo no valido.");

        await using var connection = _sqlCommandFactory.CreateConnection();
        await EjecutarAsync(() => connection.ExecuteAsync(
            _sqlCommandFactory.Create(
                IngresoSerieActualizarSp,
                new { Correlativo = correlativo, Usuario = usuario, request.Serie, request.Comentario },
                CommandType.StoredProcedure,
                cancellationToken,
                commandTimeout: 60)));
    }

    public async Task<LogisticaIngresoCargaResultDto> ImportarSeriesAsync(
        LogisticaIngresoSerieMasivaDto request,
        string usuario,
        CancellationToken cancellationToken = default)
    {
        return await EjecutarCargaAsync(
            IngresoSerieImportarSp,
            JsonSerializer.Serialize(request.Items, JsonOptions),
            usuario,
            request.SoloValidar,
            idEmpleadoCj: null,
            incluirEmpleado: false,
            cancellationToken);
    }

    public async Task<LogisticaIngresoGuiaResultDto> ActualizarGuiaAsync(
        LogisticaIngresoGuiaDto request,
        string usuario,
        CancellationToken cancellationToken = default)
    {
        var parametros = new DynamicParameters();
        parametros.Add("@Pedidos", JsonSerializer.Serialize(request.Pedidos, JsonOptions), DbType.String);
        parametros.Add("@Guia", request.Guia, DbType.String);
        parametros.Add("@FecIngreso", request.FecIngreso.Date, DbType.Date);
        parametros.Add("@Usuario", usuario, DbType.String);
        parametros.Add("@Reasignar", request.Reasignar, DbType.Boolean);
        parametros.Add("@IdCliente", request.IdCliente, DbType.Int32);
        parametros.Add("@IdProyecto", request.IdProyecto, DbType.Int32);
        parametros.Add("@TipoTrabajo", NullIfWhiteSpace(request.TipoTrabajo), DbType.String);
        parametros.Add("@IdSite", NullIfWhiteSpace(request.IdSite), DbType.String);
        parametros.Add("@CorreSite", request.CorreSite, DbType.Int32);
        parametros.Add("@PedidosActualizados", dbType: DbType.Int32, direction: ParameterDirection.Output);
        parametros.Add("@LineasActualizadas", dbType: DbType.Int32, direction: ParameterDirection.Output);

        await using var connection = _sqlCommandFactory.CreateConnection();
        await EjecutarAsync(() => connection.ExecuteAsync(
            _sqlCommandFactory.Create(IngresoGuiaActualizarSp, parametros, CommandType.StoredProcedure, cancellationToken, commandTimeout: 120)));

        return new LogisticaIngresoGuiaResultDto
        {
            PedidosActualizados = parametros.Get<int?>("@PedidosActualizados") ?? 0,
            LineasActualizadas = parametros.Get<int?>("@LineasActualizadas") ?? 0,
        };
    }

    public async Task<LogisticaIngresoCargaResultDto> ImportarPedidoAsync(
        LogisticaPedidoImportarDto request,
        string usuario,
        int? idEmpleadoCj,
        CancellationToken cancellationToken = default)
    {
        return await EjecutarCargaAsync(
            PedidoImportarSp,
            JsonSerializer.Serialize(request.Items, JsonOptions),
            usuario,
            request.SoloValidar,
            idEmpleadoCj,
            incluirEmpleado: true,
            cancellationToken);
    }

    public async Task<LogisticaIngresoCargaResultDto> ImportarSecundarioAsync(
        LogisticaSecundarioImportarDto request,
        string usuario,
        CancellationToken cancellationToken = default)
    {
        return await EjecutarCargaAsync(
            PedidoImportarSecundarioSp,
            JsonSerializer.Serialize(request.Items, JsonOptions),
            usuario,
            request.SoloValidar,
            idEmpleadoCj: null,
            incluirEmpleado: false,
            cancellationToken);
    }

    private async Task<LogisticaIngresoCargaResultDto> EjecutarCargaAsync(
        string procedimiento,
        string itemsJson,
        string usuario,
        bool soloValidar,
        int? idEmpleadoCj,
        bool incluirEmpleado,
        CancellationToken cancellationToken)
    {
        var parametros = new DynamicParameters();
        parametros.Add("@Items", itemsJson, DbType.String);
        parametros.Add("@Usuario", usuario, DbType.String);
        if (incluirEmpleado) parametros.Add("@IdEmpleadoCj", idEmpleadoCj, DbType.Int32);
        parametros.Add("@SoloValidar", soloValidar, DbType.Boolean);
        parametros.Add("@Aplicado", dbType: DbType.Boolean, direction: ParameterDirection.Output);

        await using var connection = _sqlCommandFactory.CreateConnection();
        var lineas = await EjecutarAsync(() => connection.QueryAsync<LogisticaIngresoLineaResultadoDto>(
            _sqlCommandFactory.Create(procedimiento, parametros, CommandType.StoredProcedure, cancellationToken, commandTimeout: 300)));

        return new LogisticaIngresoCargaResultDto
        {
            Aplicado = parametros.Get<bool?>("@Aplicado") ?? false,
            Lineas = lineas.ToList(),
        };
    }

    // ---- Solicitud y x Aprobar ----

    public async Task<IEnumerable<LogisticaSolicitudCatalogoDto>> ListarCatalogosSolicitudAsync(
        CancellationToken cancellationToken = default)
    {
        await using var connection = _sqlCommandFactory.CreateConnection();
        return await connection.QueryAsync<LogisticaSolicitudCatalogoDto>(
            _sqlCommandFactory.Create(SolicitudCatalogosSp, null, CommandType.StoredProcedure, cancellationToken, commandTimeout: 60));
    }

    public async Task<IEnumerable<LogisticaSolicitudDisponibleDto>> ListarDisponiblesSolicitudAsync(
        string? texto,
        string? idSite,
        int? correSite,
        int? idCliente,
        int? idProyecto,
        CancellationToken cancellationToken = default)
    {
        await using var connection = _sqlCommandFactory.CreateConnection();
        return await EjecutarAsync(() => connection.QueryAsync<LogisticaSolicitudDisponibleDto>(
            _sqlCommandFactory.Create(
                SolicitudDisponibleSp,
                new
                {
                    Texto = NullIfWhiteSpace(texto),
                    IdSite = NullIfWhiteSpace(idSite),
                    CorreSite = correSite,
                    IdCliente = idCliente,
                    IdProyecto = idProyecto,
                },
                CommandType.StoredProcedure,
                cancellationToken,
                commandTimeout: 120)));
    }

    public async Task<IEnumerable<LogisticaSolicitudConsumibleDto>> ListarConsumiblesSolicitudAsync(
        string? texto,
        CancellationToken cancellationToken = default)
    {
        await using var connection = _sqlCommandFactory.CreateConnection();
        return await connection.QueryAsync<LogisticaSolicitudConsumibleDto>(
            _sqlCommandFactory.Create(
                SolicitudConsumibleSp,
                new { Texto = NullIfWhiteSpace(texto) },
                CommandType.StoredProcedure,
                cancellationToken,
                commandTimeout: 60));
    }

    public async Task<LogisticaSolicitudRegistrarResultDto> RegistrarSolicitudAsync(
        LogisticaSolicitudRegistrarDto request,
        string usuario,
        int? idEmpleadoCj,
        CancellationToken cancellationToken = default)
    {
        var parametros = new DynamicParameters();
        parametros.Add("@IdCliente", request.IdCliente, DbType.Int32);
        parametros.Add("@IdProyecto", request.IdProyecto, DbType.Int32);
        parametros.Add("@IdSite", request.IdSite, DbType.String);
        parametros.Add("@CorreSite", request.CorreSite, DbType.Int32);
        parametros.Add("@TipoTrabajo", request.TipoTrabajo, DbType.String);
        parametros.Add("@IdSolicitante", request.IdSolicitante, DbType.Int32);
        parametros.Add("@FormaEnvio", request.FormaEnvio, DbType.Int32);
        parametros.Add("@RazonSocial", request.RazonSocial, DbType.Int32);
        parametros.Add("@Ubigeo", request.Ubigeo, DbType.String);
        parametros.Add("@Direccion", request.Direccion, DbType.String);
        parametros.Add("@Referencia", NullIfWhiteSpace(request.Referencia), DbType.String);
        parametros.Add("@IdConEntrega1", request.IdConEntrega1, DbType.Int32);
        parametros.Add("@IdConEntrega2", request.IdConEntrega2, DbType.Int32);
        parametros.Add("@ImagenSolicitud", NullIfWhiteSpace(request.ImagenSolicitud), DbType.String);
        parametros.Add("@Items", JsonSerializer.Serialize(request.Items, JsonOptions), DbType.String);
        parametros.Add("@Usuario", usuario, DbType.String);
        parametros.Add("@IdEmpleadoCj", idEmpleadoCj, DbType.Int32);
        parametros.Add("@NroSolicitud", dbType: DbType.String, size: 50, direction: ParameterDirection.Output);
        parametros.Add("@IdEstado", dbType: DbType.Int32, direction: ParameterDirection.Output);

        await using var connection = _sqlCommandFactory.CreateConnection();
        await EjecutarAsync(() => connection.ExecuteAsync(
            _sqlCommandFactory.Create(SolicitudRegistrarSp, parametros, CommandType.StoredProcedure, cancellationToken, commandTimeout: 180)));

        return new LogisticaSolicitudRegistrarResultDto
        {
            NroSolicitud = parametros.Get<string?>("@NroSolicitud") ?? string.Empty,
            IdEstado = parametros.Get<int?>("@IdEstado") ?? 0,
        };
    }

    public async Task<IEnumerable<LogisticaSolicitudPorAprobarDto>> ListarPorAprobarAsync(
        LogisticaSolicitudPorAprobarConsultaDto consulta,
        CancellationToken cancellationToken = default)
    {
        await using var connection = _sqlCommandFactory.CreateConnection();
        return await connection.QueryAsync<LogisticaSolicitudPorAprobarDto>(
            _sqlCommandFactory.Create(
                SolicitudPorAprobarSp,
                new { consulta.IdCliente, consulta.IdProyecto, IdSite = NullIfWhiteSpace(consulta.IdSite), consulta.CorreSite },
                CommandType.StoredProcedure,
                cancellationToken,
                commandTimeout: 120));
    }

    public async Task<IEnumerable<LogisticaSolicitudHistorialDto>> ListarHistorialSolicitudesAsync(
        LogisticaSolicitudHistorialConsultaDto consulta,
        CancellationToken cancellationToken = default)
    {
        await using var connection = _sqlCommandFactory.CreateConnection();
        return await connection.QueryAsync<LogisticaSolicitudHistorialDto>(
            _sqlCommandFactory.Create(
                SolicitudHistorialSp,
                new
                {
                    FechaIni = consulta.FechaIni?.Date,
                    FechaFin = consulta.FechaFin?.Date,
                    NroSolicitud = NullIfWhiteSpace(consulta.NroSolicitud),
                    consulta.IdEstado,
                    consulta.IdCliente,
                    consulta.IdProyecto,
                    IdSite = NullIfWhiteSpace(consulta.IdSite),
                    consulta.CorreSite,
                    Solicitante = NullIfWhiteSpace(consulta.Solicitante),
                    Usuario = NullIfWhiteSpace(consulta.Usuario),
                },
                CommandType.StoredProcedure,
                cancellationToken,
                commandTimeout: 120));
    }

    public async Task<IEnumerable<LogisticaSolicitudDetalleDto>> ListarDetalleSolicitudAsync(
        string nroSolicitud,
        CancellationToken cancellationToken = default)
    {
        await using var connection = _sqlCommandFactory.CreateConnection();
        return await connection.QueryAsync<LogisticaSolicitudDetalleDto>(
            _sqlCommandFactory.Create(
                SolicitudDetalleSp,
                new { NroSolicitud = nroSolicitud.Trim() },
                CommandType.StoredProcedure,
                cancellationToken,
                commandTimeout: 60));
    }

    public async Task<LogisticaSolicitudAprobarResultDto> AprobarSolicitudesAsync(
        LogisticaSolicitudAprobarDto request,
        string usuario,
        int? idEmpleadoCj,
        CancellationToken cancellationToken = default)
    {
        var items = request.Solicitudes.Select(nro => new { nroSolicitud = nro });
        var parametros = new DynamicParameters();
        parametros.Add("@Items", JsonSerializer.Serialize(items, JsonOptions), DbType.String);
        parametros.Add("@Accion", request.Accion?.Trim().ToUpperInvariant() ?? string.Empty, DbType.String);
        parametros.Add("@IdValidador", request.IdValidador, DbType.Int32);
        parametros.Add("@Observacion", NullIfWhiteSpace(request.Observacion), DbType.String);
        parametros.Add("@Usuario", usuario, DbType.String);
        parametros.Add("@IdEmpleadoCj", idEmpleadoCj, DbType.Int32);
        parametros.Add("@Procesadas", dbType: DbType.Int32, direction: ParameterDirection.Output);

        await using var connection = _sqlCommandFactory.CreateConnection();
        await EjecutarAsync(() => connection.ExecuteAsync(
            _sqlCommandFactory.Create(SolicitudAprobarSp, parametros, CommandType.StoredProcedure, cancellationToken, commandTimeout: 180)));

        return new LogisticaSolicitudAprobarResultDto { Procesadas = parametros.Get<int?>("@Procesadas") ?? 0 };
    }

    public async Task<LogisticaSolicitudAprobarResultDto> RechazarSolicitudesAsync(
        LogisticaSolicitudRechazarDto request,
        string usuario,
        int? idEmpleadoCj,
        CancellationToken cancellationToken = default)
    {
        var posicion = NullIfWhiteSpace(request.Posicion);
        if (posicion != null && request.Solicitudes.Count != 1)
            throw new InvalidOperationException("Para rechazar una posicion indique una unica solicitud.");
        var items = request.Solicitudes.Select(nro => new { nroSolicitud = nro, posicion });
        var parametros = new DynamicParameters();
        parametros.Add("@Items", JsonSerializer.Serialize(items, JsonOptions), DbType.String);
        parametros.Add("@Observacion", NullIfWhiteSpace(request.Observacion), DbType.String);
        parametros.Add("@Usuario", usuario, DbType.String);
        parametros.Add("@IdEmpleadoCj", idEmpleadoCj, DbType.Int32);
        parametros.Add("@Procesadas", dbType: DbType.Int32, direction: ParameterDirection.Output);

        await using var connection = _sqlCommandFactory.CreateConnection();
        await EjecutarAsync(() => connection.ExecuteAsync(
            _sqlCommandFactory.Create(SolicitudRechazarSp, parametros, CommandType.StoredProcedure, cancellationToken, commandTimeout: 180)));

        return new LogisticaSolicitudAprobarResultDto { Procesadas = parametros.Get<int?>("@Procesadas") ?? 0 };
    }

    public async Task<LogisticaSolicitudCorreoCabDto?> ObtenerCabeceraSolicitudAsync(
        string nroSolicitud,
        CancellationToken cancellationToken = default)
    {
        await using var connection = _sqlCommandFactory.CreateConnection();
        return await connection.QueryFirstOrDefaultAsync<LogisticaSolicitudCorreoCabDto>(
            _sqlCommandFactory.Create(
                SolicitudCorreoSp,
                new { NroSolicitud = nroSolicitud.Trim() },
                CommandType.StoredProcedure,
                cancellationToken,
                commandTimeout: 60));
    }

    // ---- Dashboard ----

    public async Task<LogisticaDashboardDto> ObtenerDashboardAsync(
        LogisticaDashboardConsultaDto consulta,
        CancellationToken cancellationToken = default)
    {
        await using var connection = _sqlCommandFactory.CreateConnection();
        var parametros = new DynamicParameters();
        parametros.Add("@IdCliente", consulta.IdCliente);
        parametros.Add("@IdProyecto", consulta.IdProyecto);
        parametros.Add("@IdSite", NullIfWhiteSpace(consulta.IdSite));
        parametros.Add("@CorreSite", consulta.CorreSite);

        return await EjecutarAsync(async () =>
        {
            using var multi = await connection.QueryMultipleAsync(
                _sqlCommandFactory.Create(DashboardSp, parametros, CommandType.StoredProcedure, cancellationToken, commandTimeout: 120));
            return new LogisticaDashboardDto
            {
                Resumen = (await multi.ReadAsync<LogisticaDashboardResumenDto>()).FirstOrDefault() ?? new LogisticaDashboardResumenDto(),
                Estados = (await multi.ReadAsync<LogisticaDashboardEstadoDto>()).ToList(),
                Antiguedad = (await multi.ReadAsync<LogisticaDashboardAntiguedadDto>()).ToList(),
                Tendencia = (await multi.ReadAsync<LogisticaDashboardTendenciaDto>()).ToList(),
                Proyectos = (await multi.ReadAsync<LogisticaDashboardProyectoDto>()).ToList(),
                Antiguas = (await multi.ReadAsync<LogisticaDashboardAntiguaDto>()).ToList(),
            };
        });
    }

    // ---- x Campo ----

    public async Task<IEnumerable<LogisticaCampoLineaDto>> ConsultarCampoAsync(
        LogisticaCampoConsultaDto consulta,
        CancellationToken cancellationToken = default)
    {
        await using var connection = _sqlCommandFactory.CreateConnection();
        var parametros = new DynamicParameters();
        parametros.Add("@Solicitudes", NullIfWhiteSpace(consulta.Solicitudes));
        parametros.Add("@FechaIni", consulta.FechaIni?.Date);
        parametros.Add("@FechaFin", consulta.FechaFin?.Date);
        parametros.Add("@IdRespCampo", consulta.IdRespCampo);
        parametros.Add("@IdCliente", consulta.IdCliente);
        parametros.Add("@IdProyecto", consulta.IdProyecto);
        parametros.Add("@IdSite", NullIfWhiteSpace(consulta.IdSite));
        parametros.Add("@CorreSite", consulta.CorreSite);
        // @IdEstado solo se envia cuando no es el 11 de siempre: asi el SP anterior (sin el parametro) sigue funcionando para x Campo.
        if (consulta.IdEstado is { } idEstado && idEstado != 11)
            parametros.Add("@IdEstado", idEstado);
        // @Estados solo se envia cuando se pide (pagina Cierre): el SP anterior sigue funcionando para el resto de pestanas.
        if (NullIfWhiteSpace(consulta.Estados) is { } estados)
            parametros.Add("@Estados", estados);
        // Igual que @Estados: solo se envian cuando se piden (script 20 / 09 actualizado).
        if (consulta.PorSolicitud)
            parametros.Add("@PorSolicitud", true);
        if (consulta.SoloEquipos)
            parametros.Add("@SoloEquipos", true);
        return await EjecutarAsync(() => connection.QueryAsync<LogisticaCampoLineaDto>(
            _sqlCommandFactory.Create(
                CampoConsultarSp,
                parametros,
                CommandType.StoredProcedure,
                cancellationToken,
                commandTimeout: 120)));
    }

    public async Task<LogisticaCampoGrabarResultDto> GrabarCampoAsync(
        LogisticaCampoGrabarDto request,
        string usuario,
        int? idEmpleadoCj,
        CancellationToken cancellationToken = default)
    {
        var parametros = new DynamicParameters();
        parametros.Add("@Items", JsonSerializer.Serialize(request.Items, JsonOptions), DbType.String);
        parametros.Add("@Usuario", usuario, DbType.String);
        parametros.Add("@IdEmpleadoCj", idEmpleadoCj, DbType.Int32);
        parametros.Add("@IdResponsable", idEmpleadoCj, DbType.Int32);
        parametros.Add("@Procesadas", dbType: DbType.Int32, direction: ParameterDirection.Output);
        parametros.Add("@ConDiferencia", dbType: DbType.Int32, direction: ParameterDirection.Output);

        await using var connection = _sqlCommandFactory.CreateConnection();
        await EjecutarAsync(() => connection.ExecuteAsync(
            _sqlCommandFactory.Create(CampoGrabarSp, parametros, CommandType.StoredProcedure, cancellationToken, commandTimeout: 180)));

        return new LogisticaCampoGrabarResultDto
        {
            Procesadas = parametros.Get<int?>("@Procesadas") ?? 0,
            ConDiferencia = parametros.Get<int?>("@ConDiferencia") ?? 0,
        };
    }

    public async Task ActualizarLineaCampoAsync(
        LogisticaCampoActualizarDto request,
        string usuario,
        int? idEmpleadoCj,
        CancellationToken cancellationToken = default)
    {
        await using var connection = _sqlCommandFactory.CreateConnection();
        var parametros = new DynamicParameters();
        parametros.Add("@NroSolicitud", request.NroSolicitud);
        parametros.Add("@Posicion", request.Posicion);
        parametros.Add("@Correlativo", NullIfWhiteSpace(request.Correlativo));
        parametros.Add("@Campos", string.Join(",", request.Campos));
        parametros.Add("@Observacion", request.Observacion);
        parametros.Add("@Serie", request.Serie);
        parametros.Add("@IdEstado", request.IdEstado);
        parametros.Add("@Cantidad", request.Cantidad);
        parametros.Add("@Usuario", usuario);
        parametros.Add("@IdEmpleadoCj", idEmpleadoCj);
        // @NroGuia solo se envía al editar ese campo: así el SP anterior (sin el parámetro) sigue funcionando para el resto.
        if (request.Campos.Any(c => string.Equals(c, "nroguia", StringComparison.OrdinalIgnoreCase)))
            parametros.Add("@NroGuia", request.NroGuia);
        if (request.Campos.Any(c => string.Equals(c, "cantsap", StringComparison.OrdinalIgnoreCase)))
            parametros.Add("@CantSap", request.CantSap);
        await EjecutarAsync(() => connection.ExecuteAsync(
            _sqlCommandFactory.Create(
                CampoActualizarSp,
                parametros,
                CommandType.StoredProcedure,
                cancellationToken,
                commandTimeout: 180)));
    }

    public async Task ActualizarLineaCierreAsync(
        LogisticaCierreActualizarLineaDto request,
        string usuario,
        CancellationToken cancellationToken = default)
    {
        await using var connection = _sqlCommandFactory.CreateConnection();
        var parametros = new DynamicParameters();
        parametros.Add("@NroSolicitud", request.NroSolicitud);
        parametros.Add("@Posicion", request.Posicion);
        parametros.Add("@Correlativo", NullIfWhiteSpace(request.Correlativo));
        parametros.Add("@Campo", request.Campo);
        parametros.Add("@Valor", NullIfWhiteSpace(request.Valor));
        parametros.Add("@Usuario", usuario);
        await EjecutarAsync(() => connection.ExecuteAsync(
            _sqlCommandFactory.Create(
                CierreActualizarLineaSp,
                parametros,
                CommandType.StoredProcedure,
                cancellationToken,
                commandTimeout: 60)));
    }

    public async Task CambiarEstadoCierreAsync(
        LogisticaCierreCambiarEstadoDto request,
        string usuario,
        int? idEmpleadoCj,
        CancellationToken cancellationToken = default)
    {
        await using var connection = _sqlCommandFactory.CreateConnection();
        var parametros = new DynamicParameters();
        parametros.Add("@NroSolicitud", request.NroSolicitud);
        parametros.Add("@Posicion", request.Posicion);
        parametros.Add("@Correlativo", NullIfWhiteSpace(request.Correlativo));
        parametros.Add("@IdEstado", request.IdEstado);
        parametros.Add("@Cantidad", request.Cantidad);
        parametros.Add("@Observacion", NullIfWhiteSpace(request.Observacion));
        parametros.Add("@Usuario", usuario);
        parametros.Add("@IdEmpleadoCj", idEmpleadoCj);
        await EjecutarAsync(() => connection.ExecuteAsync(
            _sqlCommandFactory.Create(
                CierreCambiarEstadoSp,
                parametros,
                CommandType.StoredProcedure,
                cancellationToken,
                commandTimeout: 180)));
    }

    // ---- x Despachar ----

    public async Task<IEnumerable<LogisticaDespachoLineaDto>> ConsultarDespachoAsync(
        LogisticaDespachoConsultaDto consulta,
        CancellationToken cancellationToken = default)
    {
        await using var connection = _sqlCommandFactory.CreateConnection();
        var parametros = new DynamicParameters();
        parametros.Add("@Solicitudes", NullIfWhiteSpace(consulta.Solicitudes));
        parametros.Add("@FechaIni", consulta.FechaIni?.Date);
        parametros.Add("@FechaFin", consulta.FechaFin?.Date);
        parametros.Add("@IdCliente", consulta.IdCliente);
        parametros.Add("@IdProyecto", consulta.IdProyecto);
        parametros.Add("@IdSite", NullIfWhiteSpace(consulta.IdSite));
        parametros.Add("@CorreSite", consulta.CorreSite);
        var origen = NullIfWhiteSpace(consulta.Origen)?.ToUpperInvariant();
        if (origen is not null && origen is not ("NUEVO" or "ANTIGUO"))
            throw new InvalidOperationException("El origen debe ser NUEVO o ANTIGUO.");
        parametros.Add("@Origen", origen);
        return await EjecutarAsync(() => connection.QueryAsync<LogisticaDespachoLineaDto>(
            _sqlCommandFactory.Create(
                DespachoConsultarSp,
                parametros,
                CommandType.StoredProcedure,
                cancellationToken,
                commandTimeout: 120)));
    }

    public async Task<IEnumerable<LogisticaDespachoSerieDto>> ListarSeriesDespachoAsync(
        string codPap,
        string? buscar,
        CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(codPap))
            throw new InvalidOperationException("Debe indicar el material.");

        await using var connection = _sqlCommandFactory.CreateConnection();
        var parametros = new DynamicParameters();
        parametros.Add("@CodPap", codPap.Trim());
        parametros.Add("@Buscar", NullIfWhiteSpace(buscar));
        return await EjecutarAsync(() => connection.QueryAsync<LogisticaDespachoSerieDto>(
            _sqlCommandFactory.Create(
                DespachoSeriesSp,
                parametros,
                CommandType.StoredProcedure,
                cancellationToken,
                commandTimeout: 60)));
    }

    public async Task<IEnumerable<LogisticaDespachoValidadorDto>> ListarValidadoresDespachoAsync(
        string? buscar,
        int? excluirIdEmpleado,
        CancellationToken cancellationToken = default)
    {
        const string sql = @"
            SELECT TOP (50) e.IdEmpleado, e.NombreEmpleado
            FROM dbo.EmpleadoCj e
            WHERE ISNULL(e.IdEstado, 1) = 1
              AND EXISTS (SELECT 1 FROM dbo.Usuario u WHERE u.IdEmpleado = e.IdEmpleado AND u.IdEstado = 1)
              AND (@Buscar IS NULL OR e.NombreEmpleado LIKE N'%' + @Buscar + N'%')
              AND (@Excluir IS NULL OR e.IdEmpleado <> @Excluir)
            ORDER BY e.NombreEmpleado;";

        await using var connection = _sqlCommandFactory.CreateConnection();
        var parametros = new DynamicParameters();
        parametros.Add("@Buscar", NullIfWhiteSpace(buscar), DbType.String);
        parametros.Add("@Excluir", excluirIdEmpleado, DbType.Int32);
        return await EjecutarAsync(() => connection.QueryAsync<LogisticaDespachoValidadorDto>(
            _sqlCommandFactory.Create(sql, parametros, CommandType.Text, cancellationToken, commandTimeout: 30)));
    }

    // Intentos fallidos con la clave del validador por (quien despacha, validador): evita probar claves una tras otra.
    private static readonly System.Collections.Concurrent.ConcurrentDictionary<string, (int Fallos, DateTime Desde)> IntentosValidador = new();
    private const int MaxFallosValidador = 5;
    private static readonly TimeSpan VentanaValidador = TimeSpan.FromMinutes(10);

    public async Task ValidarValidadorDespachoAsync(
        int idValidador,
        string? clave,
        int? idEmpleadoDespachador,
        CancellationToken cancellationToken = default)
    {
        if (idValidador <= 0)
            throw new InvalidOperationException("Debe elegir al validador.");
        if (idEmpleadoDespachador.HasValue && idEmpleadoDespachador.Value == idValidador)
            throw new InvalidOperationException("El validador debe ser una persona distinta a quien despacha.");
        if (string.IsNullOrEmpty(clave))
            throw new InvalidOperationException("Ingrese la clave del validador.");

        var llave = $"{idEmpleadoDespachador}:{idValidador}";
        if (IntentosValidador.TryGetValue(llave, out var previo))
        {
            if (DateTime.UtcNow - previo.Desde > VentanaValidador)
                IntentosValidador.TryRemove(llave, out _);
            else if (previo.Fallos >= MaxFallosValidador)
                throw new InvalidOperationException("Demasiados intentos con la clave del validador. Espere unos minutos e intente de nuevo.");
        }

        // Misma comparacion que el login (clave en Usuario, collation de la base). Mensaje unico: no revela si el usuario existe.
        const string sql = @"
            SELECT COUNT(1)
            FROM dbo.Usuario u
            INNER JOIN dbo.EmpleadoCj e ON e.IdEmpleado = u.IdEmpleado
            WHERE u.IdEmpleado = @IdEmpleado AND u.IdEstado = 1 AND ISNULL(e.IdEstado, 1) = 1 AND u.Clave = @Clave;";

        await using var connection = _sqlCommandFactory.CreateConnection();
        var parametros = new DynamicParameters();
        parametros.Add("@IdEmpleado", idValidador, DbType.Int32);
        parametros.Add("@Clave", clave, DbType.String, size: 50);
        var coincidencias = await connection.ExecuteScalarAsync<int>(
            _sqlCommandFactory.Create(sql, parametros, CommandType.Text, cancellationToken, commandTimeout: 30));

        if (coincidencias == 0)
        {
            IntentosValidador.AddOrUpdate(llave, (1, DateTime.UtcNow), (_, actual) => (actual.Fallos + 1, actual.Desde));
            throw new InvalidOperationException("La clave del validador no es correcta.");
        }

        IntentosValidador.TryRemove(llave, out _);
    }

    public async Task<LogisticaDespachoGrabarResultDto> GrabarDespachoAsync(
        LogisticaDespachoGrabarDto request,
        string usuario,
        int? idEmpleadoCj,
        CancellationToken cancellationToken = default)
    {
        var parametros = new DynamicParameters();
        parametros.Add("@Items", JsonSerializer.Serialize(request.Items, JsonOptions), DbType.String);
        parametros.Add("@Usuario", usuario, DbType.String);
        parametros.Add("@IdEmpleadoCj", idEmpleadoCj, DbType.Int32);
        parametros.Add("@IdResponsable", idEmpleadoCj, DbType.Int32);
        parametros.Add("@IdValidador", request.IdValidador, DbType.Int32);
        parametros.Add("@Procesadas", dbType: DbType.Int32, direction: ParameterDirection.Output);
        parametros.Add("@ConDiferencia", dbType: DbType.Int32, direction: ParameterDirection.Output);

        await using var connection = _sqlCommandFactory.CreateConnection();
        await EjecutarAsync(() => connection.ExecuteAsync(
            _sqlCommandFactory.Create(DespachoGrabarSp, parametros, CommandType.StoredProcedure, cancellationToken, commandTimeout: 180)));

        return new LogisticaDespachoGrabarResultDto
        {
            Procesadas = parametros.Get<int?>("@Procesadas") ?? 0,
            ConDiferencia = parametros.Get<int?>("@ConDiferencia") ?? 0,
        };
    }

    public async Task<LogisticaDespachoRechazarResultDto> RechazarDespachoAsync(
        LogisticaDespachoRechazarDto request,
        string usuario,
        int? idEmpleadoCj,
        CancellationToken cancellationToken = default)
    {
        var parametros = new DynamicParameters();
        parametros.Add("@Items", JsonSerializer.Serialize(request.Items, JsonOptions), DbType.String);
        parametros.Add("@Observacion", NullIfWhiteSpace(request.Observacion), DbType.String);
        parametros.Add("@Usuario", usuario, DbType.String);
        parametros.Add("@IdEmpleadoCj", idEmpleadoCj, DbType.Int32);
        parametros.Add("@Procesadas", dbType: DbType.Int32, direction: ParameterDirection.Output);

        await using var connection = _sqlCommandFactory.CreateConnection();
        await EjecutarAsync(() => connection.ExecuteAsync(
            _sqlCommandFactory.Create(DespachoRechazarSp, parametros, CommandType.StoredProcedure, cancellationToken, commandTimeout: 180)));

        return new LogisticaDespachoRechazarResultDto { Procesadas = parametros.Get<int?>("@Procesadas") ?? 0 };
    }

    /// <summary>Los errores de negocio de los SP (THROW 51xxx) se informan al usuario como InvalidOperationException.</summary>
    private static async Task<T> EjecutarAsync<T>(Func<Task<T>> accion)
    {
        try
        {
            return await accion();
        }
        catch (SqlException ex) when (ex.Number is >= 51000 and <= 51999)
        {
            throw new InvalidOperationException(ex.Message, ex);
        }
    }

    private static string? NullIfWhiteSpace(string? value)
    {
        return string.IsNullOrWhiteSpace(value) ? null : value.Trim();
    }
}
