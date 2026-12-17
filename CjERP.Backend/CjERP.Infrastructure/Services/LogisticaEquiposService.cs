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
    private const string MaterialGuardarSp = "dbo.sp_Logistica_Material_Guardar";
    private const string MaterialEliminarSp = "dbo.sp_Logistica_Material_Eliminar";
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
    private const string DespachoStockFaltanteSp = "dbo.sp_Logistica_Despacho_StockFaltante";
    private const string DespachoActualizarStockSp = "dbo.sp_Logistica_Despacho_ActualizarStock";
    private const string EnvioConsultarSp = "dbo.sp_Logistica_Envio_Consultar";
    private const string EnvioGrabarSp = "dbo.sp_Logistica_Envio_Grabar";
    private const string AgenciaListarSp = "dbo.sp_Logistica_Agencia_Listar";
    private const string AgenciaCrearSp = "dbo.sp_Logistica_Agencia_Crear";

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

    public async Task<LogisticaMaterialDto> GuardarMaterialAsync(
        LogisticaMaterialGuardarDto material,
        string usuario,
        CancellationToken cancellationToken = default)
    {
        var parametros = new DynamicParameters();
        parametros.Add("@CodPap", NullIfWhiteSpace(material.CodPap), DbType.String);
        parametros.Add("@NombreMaterial", NullIfWhiteSpace(material.NombreMaterial), DbType.String);
        parametros.Add("@UnidadMedida", NullIfWhiteSpace(material.UnidadMedida), DbType.String);
        parametros.Add("@Usuario", usuario, DbType.String);

        await using var connection = _sqlCommandFactory.CreateConnection();
        return await EjecutarAsync(() => connection.QuerySingleAsync<LogisticaMaterialDto>(
            _sqlCommandFactory.Create(MaterialGuardarSp, parametros, CommandType.StoredProcedure, cancellationToken, commandTimeout: 30)));
    }

    public async Task EliminarMaterialAsync(
        string codPap,
        string usuario,
        CancellationToken cancellationToken = default)
    {
        var parametros = new DynamicParameters();
        parametros.Add("@CodPap", NullIfWhiteSpace(codPap), DbType.String);
        parametros.Add("@Usuario", usuario, DbType.String);

        await using var connection = _sqlCommandFactory.CreateConnection();
        await EjecutarAsync(() => connection.ExecuteAsync(
            _sqlCommandFactory.Create(MaterialEliminarSp, parametros, CommandType.StoredProcedure, cancellationToken, commandTimeout: 30)));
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
                    Serie = NullIfWhiteSpace(consulta.Serie),
                },
                CommandType.StoredProcedure,
                cancellationToken,
                commandTimeout: 120));
    }

    public async Task<IEnumerable<LogisticaSerieConsultaDto>> ConsultarSerieAsync(
        string serie,
        CancellationToken cancellationToken = default)
    {
        await using var connection = _sqlCommandFactory.CreateConnection();
        return await connection.QueryAsync<LogisticaSerieConsultaDto>(
            _sqlCommandFactory.Create(
                "dbo.sp_Logistica_Serie_Consultar",
                new { Serie = NullIfWhiteSpace(serie) },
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
        // Solo se envia cuando se pide (requiere el script 20 actualizado con @Serie).
        if (NullIfWhiteSpace(consulta.Serie) is { } serie)
            parametros.Add("@Serie", serie);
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
        // La lista sale SOLO de dbo.sp_ListarValidadorLogistica (empleados con el perfil de validador de logistica).
        await using var connection = _sqlCommandFactory.CreateConnection();
        var parametros = new DynamicParameters();
        parametros.Add("@IdEmpleado", null, DbType.Int32);
        var lista = await EjecutarAsync(() => connection.QueryAsync<LogisticaDespachoValidadorDto>(
            _sqlCommandFactory.Create(ValidadoresSp, parametros, CommandType.StoredProcedure, cancellationToken, commandTimeout: 30)));

        var texto = NullIfWhiteSpace(buscar);
        return lista
            .Where(v => !excluirIdEmpleado.HasValue || v.IdEmpleado != excluirIdEmpleado.Value)
            .Where(v => texto is null || v.NombreEmpleado.Contains(texto, StringComparison.OrdinalIgnoreCase))
            .OrderBy(v => v.NombreEmpleado)
            .ToList();
    }

    private const string ValidadoresSp = "dbo.sp_ListarValidadorLogistica";

    public async Task ValidarValidadorDespachoAsync(
        int idValidador,
        int? idEmpleadoDespachador,
        CancellationToken cancellationToken = default)
    {
        if (idValidador <= 0)
            throw new InvalidOperationException("Debe elegir al validador.");
        // Decision 2026-12-14: quien despacha PUEDE ser su propio validador (ya no se exige una persona distinta).

        // El validador se identifica por su IdEmpleado (sin clave) y debe estar en el resultado de sp_ListarValidadorLogistica:
        // no se acepta un id cualquiera.
        await using var connection = _sqlCommandFactory.CreateConnection();
        var habilitados = new DynamicParameters();
        habilitados.Add("@IdEmpleado", idValidador, DbType.Int32);
        var esValidador = (await EjecutarAsync(() => connection.QueryAsync<LogisticaDespachoValidadorDto>(
            _sqlCommandFactory.Create(ValidadoresSp, habilitados, CommandType.StoredProcedure, cancellationToken, commandTimeout: 30))))
            .Any(v => v.IdEmpleado == idValidador);
        if (!esValidador)
            throw new InvalidOperationException("La persona elegida no es un validador de logística.");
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

    public async Task<IEnumerable<LogisticaDespachoStockFaltanteDto>> ConsultarStockFaltanteDespachoAsync(
        LogisticaDespachoStockConsultaDto request,
        CancellationToken cancellationToken = default)
    {
        if (request.Items is null || request.Items.Count == 0)
            throw new InvalidOperationException("No hay registros seleccionados.");

        var parametros = new DynamicParameters();
        parametros.Add("@Items", JsonSerializer.Serialize(request.Items, JsonOptions), DbType.String);

        await using var connection = _sqlCommandFactory.CreateConnection();
        return await EjecutarAsync(() => connection.QueryAsync<LogisticaDespachoStockFaltanteDto>(
            _sqlCommandFactory.Create(DespachoStockFaltanteSp, parametros, CommandType.StoredProcedure, cancellationToken, commandTimeout: 60)));
    }

    public async Task<LogisticaDespachoStockActualizarResultDto> ActualizarStockDespachoAsync(
        LogisticaDespachoStockActualizarDto request,
        string usuario,
        int? idEmpleadoCj,
        CancellationToken cancellationToken = default)
    {
        if (request.Items is null || request.Items.Count == 0)
            throw new InvalidOperationException("No hay registros seleccionados.");
        var motivo = NullIfWhiteSpace(request.Motivo) ?? throw new InvalidOperationException("Debe indicar el motivo de la actualización de stock.");
        if (motivo.Length > 300) throw new InvalidOperationException("El motivo admite hasta 300 caracteres.");
        if (request.Reales is null || request.Reales.Any(r => string.IsNullOrWhiteSpace(r.CodPap) || r.StockReal < 0))
            throw new InvalidOperationException("El stock real debe ser un número mayor o igual a cero.");

        var parametros = new DynamicParameters();
        parametros.Add("@Items", JsonSerializer.Serialize(request.Items, JsonOptions), DbType.String);
        parametros.Add("@Reales", JsonSerializer.Serialize(request.Reales, JsonOptions), DbType.String);
        parametros.Add("@Motivo", motivo, DbType.String);
        parametros.Add("@Usuario", usuario, DbType.String);
        parametros.Add("@IdEmpleadoCj", idEmpleadoCj, DbType.Int32);
        parametros.Add("@Procesados", dbType: DbType.Int32, direction: ParameterDirection.Output);

        await using var connection = _sqlCommandFactory.CreateConnection();
        await EjecutarAsync(() => connection.ExecuteAsync(
            _sqlCommandFactory.Create(DespachoActualizarStockSp, parametros, CommandType.StoredProcedure, cancellationToken, commandTimeout: 120)));

        return new LogisticaDespachoStockActualizarResultDto { Procesados = parametros.Get<int?>("@Procesados") ?? 0 };
    }


    // ---- x Enviar ----

    public async Task<IEnumerable<LogisticaEnvioLineaDto>> ConsultarEnvioAsync(
        LogisticaEnvioConsultaDto consulta,
        CancellationToken cancellationToken = default)
    {
        await using var connection = _sqlCommandFactory.CreateConnection();
        var parametros = new DynamicParameters();
        parametros.Add("@Solicitudes", NullIfWhiteSpace(consulta.Solicitudes));
        parametros.Add("@IdCliente", consulta.IdCliente);
        parametros.Add("@IdProyecto", consulta.IdProyecto);
        parametros.Add("@IdSite", NullIfWhiteSpace(consulta.IdSite));
        parametros.Add("@CorreSite", consulta.CorreSite);
        return await EjecutarAsync(() => connection.QueryAsync<LogisticaEnvioLineaDto>(
            _sqlCommandFactory.Create(EnvioConsultarSp, parametros, CommandType.StoredProcedure, cancellationToken, commandTimeout: 120)));
    }

    public async Task<IEnumerable<LogisticaEnvioAgenciaDto>> ListarAgenciasEnvioAsync(CancellationToken cancellationToken = default)
    {
        await using var connection = _sqlCommandFactory.CreateConnection();
        return await EjecutarAsync(() => connection.QueryAsync<LogisticaEnvioAgenciaDto>(
            _sqlCommandFactory.Create(AgenciaListarSp, null, CommandType.StoredProcedure, cancellationToken, commandTimeout: 30)));
    }

    public async Task<LogisticaEnvioAgenciaDto> CrearAgenciaEnvioAsync(
        LogisticaEnvioAgenciaNuevaDto agencia,
        string usuario,
        CancellationToken cancellationToken = default)
    {
        var parametros = new DynamicParameters();
        parametros.Add("@Nombre", NullIfWhiteSpace(agencia.Nombre), DbType.String);
        parametros.Add("@Ruc", NullIfWhiteSpace(agencia.Ruc), DbType.String);
        parametros.Add("@Usuario", usuario, DbType.String);

        await using var connection = _sqlCommandFactory.CreateConnection();
        return await EjecutarAsync(() => connection.QuerySingleAsync<LogisticaEnvioAgenciaDto>(
            _sqlCommandFactory.Create(AgenciaCrearSp, parametros, CommandType.StoredProcedure, cancellationToken, commandTimeout: 30)));
    }

    public async Task<LogisticaEnvioGrabarResultDto> GrabarEnvioAsync(
        LogisticaEnvioGrabarDto request,
        string usuario,
        int? idEmpleadoCj,
        CancellationToken cancellationToken = default)
    {
        if (request.Items is null || request.Items.Count == 0)
            throw new InvalidOperationException("No hay registros seleccionados.");
        var nroGuia = NullIfWhiteSpace(request.NroGuia) ?? throw new InvalidOperationException("Debe ingresar el número de la guía.");
        if (nroGuia.Length > 100) throw new InvalidOperationException("El número de guía admite hasta 100 caracteres.");
        var imagen = NullIfWhiteSpace(request.ImagenGuia) ?? throw new InvalidOperationException("Debe adjuntar la imagen de la guía.");
        // DetSolicitud.ImagenGuia e ImagenEnvio son nvarchar(300) (script 36).
        if (imagen.Length > 300) throw new InvalidOperationException("La ruta de la imagen de la guía supera los 300 caracteres que admite DetSolicitud.ImagenGuia.");
        if (request.Items.Any(i => (i.Imagen?.Trim().Length ?? 0) > 300))
            throw new InvalidOperationException("La ruta de una foto de envío supera los 300 caracteres que admite DetSolicitud.ImagenEnvio.");
        if (request.IdAgencia is null or < 0) throw new InvalidOperationException("Debe seleccionar la agencia.");
        if (request.Monto is null or < 0) throw new InvalidOperationException("Debe ingresar el valor de la guía (cero o mayor).");
        if (request.FechaEnvio is null || !TimeSpan.TryParse(request.HoraEnvio, out var hora))
            throw new InvalidOperationException("Debe indicar la fecha y la hora del envío.");

        var fecha = request.FechaEnvio.Value.Date;
        var parametros = new DynamicParameters();
        parametros.Add("@Items", JsonSerializer.Serialize(request.Items, JsonOptions), DbType.String);
        parametros.Add("@NroGuia", nroGuia, DbType.String);
        parametros.Add("@IdAgencia", request.IdAgencia, DbType.Int32);
        parametros.Add("@Monto", request.Monto, DbType.Decimal);
        parametros.Add("@FechaEnvio", fecha, DbType.Date);
        parametros.Add("@HoraEnvio", fecha + hora, DbType.DateTime);
        parametros.Add("@Descripcion", NullIfWhiteSpace(request.Descripcion), DbType.String);
        parametros.Add("@ImagenGuia", imagen, DbType.String);
        parametros.Add("@Usuario", usuario, DbType.String);
        parametros.Add("@IdEmpleadoCj", idEmpleadoCj, DbType.Int32);
        parametros.Add("@IdResponsable", idEmpleadoCj, DbType.Int32);
        parametros.Add("@Procesadas", dbType: DbType.Int32, direction: ParameterDirection.Output);

        await using var connection = _sqlCommandFactory.CreateConnection();
        await EjecutarAsync(() => connection.ExecuteAsync(
            _sqlCommandFactory.Create(EnvioGrabarSp, parametros, CommandType.StoredProcedure, cancellationToken, commandTimeout: 180)));

        return new LogisticaEnvioGrabarResultDto { Procesadas = parametros.Get<int?>("@Procesadas") ?? 0 };
    }

    // ---- Excedente ----

    public async Task<IEnumerable<LogisticaEnvioLineaDto>> ConsultarExcedenteAsync(
        LogisticaEnvioConsultaDto consulta,
        CancellationToken cancellationToken = default)
    {
        await using var connection = _sqlCommandFactory.CreateConnection();
        var parametros = new DynamicParameters();
        parametros.Add("@Solicitudes", NullIfWhiteSpace(consulta.Solicitudes));
        parametros.Add("@IdCliente", consulta.IdCliente);
        parametros.Add("@IdProyecto", consulta.IdProyecto);
        parametros.Add("@IdSite", NullIfWhiteSpace(consulta.IdSite));
        parametros.Add("@CorreSite", consulta.CorreSite);
        return await EjecutarAsync(() => connection.QueryAsync<LogisticaEnvioLineaDto>(
            _sqlCommandFactory.Create("dbo.sp_Logistica_Excedente_Consultar", parametros, CommandType.StoredProcedure, cancellationToken, commandTimeout: 120)));
    }

    public async Task<LogisticaEnvioGrabarResultDto> GrabarExcedenteAsync(
        LogisticaExcedenteGrabarDto request,
        string usuario,
        int? idEmpleadoCj,
        CancellationToken cancellationToken = default)
    {
        if (request.Items is null || request.Items.Count == 0)
            throw new InvalidOperationException("No hay registros seleccionados.");
        var nroGuia = NullIfWhiteSpace(request.NroGuia) ?? throw new InvalidOperationException("Debe ingresar el número de la guía de retorno.");
        // DetSolicitud.NroGuiaExce es nvarchar(50) e ImagenExcedente nvarchar(250).
        if (nroGuia.Length > 50) throw new InvalidOperationException("El número de guía admite hasta 50 caracteres.");
        var imagen = NullIfWhiteSpace(request.ImagenExcedente);
        if (imagen is { Length: > 250 } || request.Items.Any(i => (i.Imagen?.Trim().Length ?? 0) > 250))
            throw new InvalidOperationException("La ruta de una imagen supera los 250 caracteres que admite DetSolicitud.ImagenExcedente.");
        if (imagen is null && request.Items.Any(i => string.IsNullOrWhiteSpace(i.Imagen)))
            throw new InvalidOperationException("Hay líneas sin foto del excedente: cargue la foto de cada línea o una general.");
        if (request.IdAgencia is null or < 0) throw new InvalidOperationException("Debe seleccionar la agencia de retorno.");

        var parametros = new DynamicParameters();
        parametros.Add("@Items", JsonSerializer.Serialize(request.Items.Select(i => new { i.NroSolicitud, i.Posicion, i.Imagen }), JsonOptions), DbType.String);
        parametros.Add("@NroGuia", nroGuia, DbType.String);
        parametros.Add("@IdAgencia", request.IdAgencia, DbType.Int32);
        parametros.Add("@ImagenExcedente", imagen, DbType.String);
        parametros.Add("@Usuario", usuario, DbType.String);
        parametros.Add("@IdEmpleadoCj", idEmpleadoCj, DbType.Int32);
        parametros.Add("@IdResponsable", idEmpleadoCj, DbType.Int32);
        parametros.Add("@Procesadas", dbType: DbType.Int32, direction: ParameterDirection.Output);

        await using var connection = _sqlCommandFactory.CreateConnection();
        await EjecutarAsync(() => connection.ExecuteAsync(
            _sqlCommandFactory.Create("dbo.sp_Logistica_Excedente_Grabar", parametros, CommandType.StoredProcedure, cancellationToken, commandTimeout: 120)));

        return new LogisticaEnvioGrabarResultDto { Procesadas = parametros.Get<int?>("@Procesadas") ?? 0 };
    }

    // ---- Recojer ----

    public async Task<IEnumerable<LogisticaEnvioLineaDto>> ConsultarRecojerAsync(
        LogisticaEnvioConsultaDto consulta,
        CancellationToken cancellationToken = default)
    {
        await using var connection = _sqlCommandFactory.CreateConnection();
        var parametros = new DynamicParameters();
        parametros.Add("@Solicitudes", NullIfWhiteSpace(consulta.Solicitudes));
        parametros.Add("@IdCliente", consulta.IdCliente);
        parametros.Add("@IdProyecto", consulta.IdProyecto);
        parametros.Add("@IdSite", NullIfWhiteSpace(consulta.IdSite));
        parametros.Add("@CorreSite", consulta.CorreSite);
        return await EjecutarAsync(() => connection.QueryAsync<LogisticaEnvioLineaDto>(
            _sqlCommandFactory.Create("dbo.sp_Logistica_Recojer_Consultar", parametros, CommandType.StoredProcedure, cancellationToken, commandTimeout: 120)));
    }

    public async Task<LogisticaEnvioGrabarResultDto> GrabarRecojerAsync(
        LogisticaRecojerGrabarDto request,
        string usuario,
        int? idEmpleadoCj,
        CancellationToken cancellationToken = default)
    {
        if (request.Items is null || request.Items.Count == 0)
            throw new InvalidOperationException("No hay registros seleccionados.");
        var observacion = NullIfWhiteSpace(request.Observacion);
        if (observacion is { Length: > 500 })
            throw new InvalidOperationException("La observación admite hasta 500 caracteres.");
        // DetSolicitud.ImagenRecojo es nvarchar(300) (script 39).
        var imagen = NullIfWhiteSpace(request.ImagenRecojo);
        if (imagen is { Length: > 300 } || request.Items.Any(i => (i.Imagen?.Trim().Length ?? 0) > 300))
            throw new InvalidOperationException("La ruta de una imagen supera los 300 caracteres que admite DetSolicitud.ImagenRecojo.");
        if (imagen is null && request.Items.Any(i => string.IsNullOrWhiteSpace(i.Imagen)))
            throw new InvalidOperationException("Hay líneas sin foto del recojo: cargue la foto de cada línea o una general.");

        var parametros = new DynamicParameters();
        parametros.Add("@Items", JsonSerializer.Serialize(request.Items.Select(i => new { i.NroSolicitud, i.Posicion, i.Imagen }), JsonOptions), DbType.String);
        parametros.Add("@Observacion", observacion, DbType.String);
        parametros.Add("@ImagenRecojo", imagen, DbType.String);
        parametros.Add("@Usuario", usuario, DbType.String);
        parametros.Add("@IdEmpleadoCj", idEmpleadoCj, DbType.Int32);
        parametros.Add("@IdResponsable", idEmpleadoCj, DbType.Int32);
        parametros.Add("@Procesadas", dbType: DbType.Int32, direction: ParameterDirection.Output);

        await using var connection = _sqlCommandFactory.CreateConnection();
        await EjecutarAsync(() => connection.ExecuteAsync(
            _sqlCommandFactory.Create("dbo.sp_Logistica_Recojer_Grabar", parametros, CommandType.StoredProcedure, cancellationToken, commandTimeout: 180)));

        return new LogisticaEnvioGrabarResultDto { Procesadas = parametros.Get<int?>("@Procesadas") ?? 0 };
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
