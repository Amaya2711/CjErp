using CjERP.Application.DTOs;

namespace CjERP.Application.Interfaces.Services;

/// <summary>Flujo de logistica de equipos (formulario Logistica_v1). Se amplia por fases, una etapa a la vez.</summary>
public interface ILogisticaEquiposService
{
    Task<IEnumerable<LogisticaMaterialDto>> ListarMaterialesAsync(
        string? texto,
        bool soloActivos,
        CancellationToken cancellationToken = default);

    Task<LogisticaMaterialDto> GuardarMaterialAsync(
        LogisticaMaterialGuardarDto material,
        string usuario,
        CancellationToken cancellationToken = default);

    Task EliminarMaterialAsync(
        string codPap,
        string usuario,
        CancellationToken cancellationToken = default);

    Task<IEnumerable<LogisticaStockDto>> ConsultarStockAsync(
        string? texto,
        bool soloConSaldo,
        CancellationToken cancellationToken = default);

    Task<IEnumerable<LogisticaStockDescuadreDto>> ConsultarDescuadresAsync(
        CancellationToken cancellationToken = default);

    // ---- Ingreso de equipos: Pedido, x Recepcionar, Series y x Validar ----
    Task<IEnumerable<LogisticaIngresoCatalogoDto>> ListarCatalogosIngresoAsync(CancellationToken cancellationToken = default);

    Task<IEnumerable<LogisticaIngresoLineaDto>> ConsultarIngresoAsync(
        LogisticaIngresoConsultaDto consulta,
        CancellationToken cancellationToken = default);

    Task<LogisticaIngresoCambioEstadoResultDto> RecepcionarAsync(
        LogisticaIngresoCambioEstadoDto request,
        string usuario,
        CancellationToken cancellationToken = default);

    Task<LogisticaIngresoCambioEstadoResultDto> ValidarAsync(
        LogisticaIngresoCambioEstadoDto request,
        string usuario,
        CancellationToken cancellationToken = default);

    Task ActualizarSerieAsync(
        LogisticaIngresoSerieDto request,
        string usuario,
        CancellationToken cancellationToken = default);

    Task<LogisticaIngresoCargaResultDto> ImportarSeriesAsync(
        LogisticaIngresoSerieMasivaDto request,
        string usuario,
        CancellationToken cancellationToken = default);

    Task<LogisticaIngresoGuiaResultDto> ActualizarGuiaAsync(
        LogisticaIngresoGuiaDto request,
        string usuario,
        CancellationToken cancellationToken = default);

    Task<LogisticaIngresoCargaResultDto> ImportarPedidoAsync(
        LogisticaPedidoImportarDto request,
        string usuario,
        int? idEmpleadoCj,
        CancellationToken cancellationToken = default);

    Task<LogisticaIngresoCargaResultDto> ImportarSecundarioAsync(
        LogisticaSecundarioImportarDto request,
        string usuario,
        CancellationToken cancellationToken = default);

    // ---- Solicitud y x Aprobar ----
    Task<IEnumerable<LogisticaSolicitudCatalogoDto>> ListarCatalogosSolicitudAsync(CancellationToken cancellationToken = default);

    Task<IEnumerable<LogisticaSolicitudDisponibleDto>> ListarDisponiblesSolicitudAsync(
        string? texto,
        string? idSite,
        int? correSite,
        int? idCliente,
        int? idProyecto,
        CancellationToken cancellationToken = default);

    Task<IEnumerable<LogisticaSolicitudConsumibleDto>> ListarConsumiblesSolicitudAsync(
        string? texto,
        CancellationToken cancellationToken = default);

    /// <summary>Registra la solicitud y mueve el stock. Devuelve el numero y el estado resultante (9 o 3).</summary>
    Task<LogisticaSolicitudRegistrarResultDto> RegistrarSolicitudAsync(
        LogisticaSolicitudRegistrarDto request,
        string usuario,
        int? idEmpleadoCj,
        CancellationToken cancellationToken = default);

    Task<IEnumerable<LogisticaSolicitudPorAprobarDto>> ListarPorAprobarAsync(
        LogisticaSolicitudPorAprobarConsultaDto consulta,
        CancellationToken cancellationToken = default);

    Task<IEnumerable<LogisticaSolicitudHistorialDto>> ListarHistorialSolicitudesAsync(
        LogisticaSolicitudHistorialConsultaDto consulta,
        CancellationToken cancellationToken = default);

    /// <summary>Busca una serie (parcial) en DetLogistica y DetSolicitud e indica si esta en stock o en curso.</summary>
    Task<IEnumerable<LogisticaSerieConsultaDto>> ConsultarSerieAsync(
        string serie,
        CancellationToken cancellationToken = default);

    Task<IEnumerable<LogisticaSolicitudDetalleDto>> ListarDetalleSolicitudAsync(
        string nroSolicitud,
        CancellationToken cancellationToken = default);

    Task<LogisticaSolicitudAprobarResultDto> RechazarSolicitudesAsync(
        LogisticaSolicitudRechazarDto request,
        string usuario,
        int? idEmpleadoCj,
        CancellationToken cancellationToken = default);

    Task<LogisticaSolicitudAprobarResultDto> AprobarSolicitudesAsync(
        LogisticaSolicitudAprobarDto request,
        string usuario,
        int? idEmpleadoCj,
        CancellationToken cancellationToken = default);

    Task<LogisticaSolicitudCorreoCabDto?> ObtenerCabeceraSolicitudAsync(
        string nroSolicitud,
        CancellationToken cancellationToken = default);

    // ---- Dashboard ----
    Task<LogisticaDashboardDto> ObtenerDashboardAsync(
        LogisticaDashboardConsultaDto consulta,
        CancellationToken cancellationToken = default);

    // ---- x Campo ----
    Task<IEnumerable<LogisticaCampoLineaDto>> ConsultarCampoAsync(
        LogisticaCampoConsultaDto consulta,
        CancellationToken cancellationToken = default);

    Task<LogisticaCampoGrabarResultDto> GrabarCampoAsync(
        LogisticaCampoGrabarDto request,
        string usuario,
        int? idEmpleadoCj,
        CancellationToken cancellationToken = default);

    /// <summary>Guarda uno o mas campos editados (observacion, serie, estado) de una linea pendiente de campo.</summary>
    Task ActualizarLineaCampoAsync(
        LogisticaCampoActualizarDto request,
        string usuario,
        int? idEmpleadoCj,
        CancellationToken cancellationToken = default);

    /// <summary>Actualiza DetSolicitud.Serie u Observacion de una linea de la pagina Cierre.</summary>
    Task ActualizarLineaCierreAsync(
        LogisticaCierreActualizarLineaDto request,
        string usuario,
        CancellationToken cancellationToken = default);

    /// <summary>Cambia el estado de una linea de x Cruzar / x Cerrar / x Foliar (stock, kardex y linea de excedente si hay diferencia).</summary>
    Task CambiarEstadoCierreAsync(
        LogisticaCierreCambiarEstadoDto request,
        string usuario,
        int? idEmpleadoCj,
        CancellationToken cancellationToken = default);

    // ---- x Despachar ---- (script Database/Logistica/25; reglas en docs/mobile/despachos-reglas-legado.md)
    Task<IEnumerable<LogisticaDespachoLineaDto>> ConsultarDespachoAsync(
        LogisticaDespachoConsultaDto consulta,
        CancellationToken cancellationToken = default);

    /// <summary>Series libres de un material (equipos 40) para asignar al despachar.</summary>
    Task<IEnumerable<LogisticaDespachoSerieDto>> ListarSeriesDespachoAsync(
        string codPap,
        string? buscar,
        CancellationToken cancellationToken = default);

    /// <summary>Validadores de logistica (sp_ListarValidadorLogistica); se excluye al que despacha.</summary>
    Task<IEnumerable<LogisticaDespachoValidadorDto>> ListarValidadoresDespachoAsync(
        string? buscar,
        int? excluirIdEmpleado,
        CancellationToken cancellationToken = default);

    /// <summary>Comprueba que el validador elegido este en sp_ListarValidadorLogistica (puede ser quien despacha). Lanza InvalidOperationException si no.</summary>
    Task ValidarValidadorDespachoAsync(
        int idValidador,
        int? idEmpleadoDespachador,
        CancellationToken cancellationToken = default);

    /// <summary>Despacha lineas (estado 3/4 -> 5): stock Despachado -> Enviado; la diferencia de cantidad vuelve a Disponible.</summary>
    Task<LogisticaDespachoGrabarResultDto> GrabarDespachoAsync(
        LogisticaDespachoGrabarDto request,
        string usuario,
        int? idEmpleadoCj,
        CancellationToken cancellationToken = default);

    /// <summary>Rechaza lineas en despacho (3/4 -> 6) con motivo obligatorio: stock Despachado -> Disponible y serie liberada.</summary>
    Task<LogisticaDespachoRechazarResultDto> RechazarDespachoAsync(
        LogisticaDespachoRechazarDto request,
        string usuario,
        int? idEmpleadoCj,
        CancellationToken cancellationToken = default);

    /// <summary>Materiales de las lineas marcadas (sistema nuevo) cuyo stock no alcanza en el libro. Vacio = nada que actualizar (script 43).</summary>
    Task<IEnumerable<LogisticaDespachoStockFaltanteDto>> ConsultarStockFaltanteDespachoAsync(
        LogisticaDespachoStockConsultaDto request,
        CancellationToken cancellationToken = default);

    /// <summary>Actualiza el stock del libro con el stock real declarado (movimiento ACTUALIZAR_STOCK) para poder despachar o rechazar (script 43).</summary>
    Task<LogisticaDespachoStockActualizarResultDto> ActualizarStockDespachoAsync(
        LogisticaDespachoStockActualizarDto request,
        string usuario,
        int? idEmpleadoCj,
        CancellationToken cancellationToken = default);

    // ---- x Enviar ---- (script Database/Logistica/34)

    /// <summary>Lineas pendientes de enviar (estado 5).</summary>
    Task<IEnumerable<LogisticaEnvioLineaDto>> ConsultarEnvioAsync(
        LogisticaEnvioConsultaDto consulta,
        CancellationToken cancellationToken = default);

    /// <summary>Agencias de envio vigentes (Constante AGENCIA, sin las eliminadas): sp_Logistica_Agencia_Listar.</summary>
    Task<IEnumerable<LogisticaEnvioAgenciaDto>> ListarAgenciasEnvioAsync(
        CancellationToken cancellationToken = default);

    /// <summary>Crea una agencia nueva (sp_Logistica_Agencia_Crear) y la devuelve con su id.</summary>
    Task<LogisticaEnvioAgenciaDto> CrearAgenciaEnvioAsync(
        LogisticaEnvioAgenciaNuevaDto agencia,
        string usuario,
        CancellationToken cancellationToken = default);

    /// <summary>Registra la guia de remision de las lineas indicadas (5 -> 11): stock Enviado -> Campo. Sin validador.</summary>
    Task<LogisticaEnvioGrabarResultDto> GrabarEnvioAsync(
        LogisticaEnvioGrabarDto request,
        string usuario,
        int? idEmpleadoCj,
        CancellationToken cancellationToken = default);

    // ---- Excedente ---- (script Database/Logistica/37)

    /// <summary>Lineas con excedente pendiente de registrar el retorno (estados 15, 17, 25).</summary>
    Task<IEnumerable<LogisticaEnvioLineaDto>> ConsultarExcedenteAsync(
        LogisticaEnvioConsultaDto consulta,
        CancellationToken cancellationToken = default);

    /// <summary>Registra guia de retorno, agencia de retorno y foto de las lineas indicadas (15/17/25 -> 28). No mueve stock.</summary>
    Task<LogisticaEnvioGrabarResultDto> GrabarExcedenteAsync(
        LogisticaExcedenteGrabarDto request,
        string usuario,
        int? idEmpleadoCj,
        CancellationToken cancellationToken = default);

    // ---- Recojer ---- (script Database/Logistica/38)

    /// <summary>Lineas en RECOJO EXCEDENTES (estado 28) pendientes de conformidad.</summary>
    Task<IEnumerable<LogisticaEnvioLineaDto>> ConsultarRecojerAsync(
        LogisticaEnvioConsultaDto consulta,
        CancellationToken cancellationToken = default);

    /// <summary>Conformidad del recojo (28 -> 19): mueve el stock Excedente -> Disponible.</summary>
    Task<LogisticaEnvioGrabarResultDto> GrabarRecojerAsync(
        LogisticaRecojerGrabarDto request,
        string usuario,
        int? idEmpleadoCj,
        CancellationToken cancellationToken = default);
}

/// <summary>PDF y correo de la solicitud de equipos (Constante correo_logistica / correo_logistica_impl).</summary>
public interface ILogisticaSolicitudCorreoService
{
    /// <summary>Genera el PDF de la solicitud y lo envia. Un fallo no debe revertir la operacion de negocio: devuelve (false, mensaje).</summary>
    Task<(bool Enviado, string Mensaje)> EnviarSolicitudAsync(
        string nroSolicitud,
        string titulo,
        CancellationToken cancellationToken = default);

    /// <summary>PDF de vista previa de una solicitud sin grabar, con marca de agua "SIN VALIDEZ". No consulta ni escribe en la base.</summary>
    byte[] GenerarVistaPrevia(LogisticaSolicitudPrevisualizarDto solicitud, string usuario);
}
