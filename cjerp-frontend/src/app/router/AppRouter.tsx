import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { createElement, Suspense, lazy } from "react";
import PrivateRoute from "./PrivateRoute";
import AutoSecurityRoute from "./AutoSecurityRoute";
import SessionManager from "../session/SessionManager";
import MainLayout from "../../layouts/MainLayout";

import LoginPage from "../../features/auth/pages/LoginPage";
const DashboardPage = lazy(() => import("../../features/admin/DashboardPage"));
const MobileCommunicationMonitorPage = lazy(() => import("../../features/admin/MobileCommunicationMonitorPage"));
const MobileCommunicationComposerPage = lazy(() => import("../../features/admin/MobileCommunicationComposerPage"));
const DynamicMenuRoutePage = lazy(() => import("../../pages/DynamicMenuRoutePage"));
const SeguridadUsuariosPage = lazy(() => import("../../features/seguridad/pages/usuarios"));
const SeguridadPerfilesPage = lazy(() => import("../../features/seguridad/pages/perfiles"));
const SeguridadRolesPage = lazy(() => import("../../features/seguridad/pages/roles"));
const SeguridadMenuPage = lazy(() => import("../../features/seguridad/pages/menu"));
const SeguridadPermisosPage = lazy(() => import("../../features/seguridad/pages/menu/permisos"));
const PerfilRolMenuPage = lazy(() => import("../../features/seguridad/pages/perfil-rol-menu"));
const UsuarioPerfilRolMenu = lazy(() => import("../../features/seguridad/pages/usuario-perfil-rol-menu"));
const UsuarioRolPage = lazy(() => import("../../features/seguridad/pages/usuariorol"));
const AsistenciaPage = lazy(() => import("../../features/administracion/AsistenciaPage"));
const exportacionasistnciasharepointpage = lazy(() => import("../../features/administracion/exportacionasistnciasharepointpage"));
const MarcacionPage = lazy(() => import("../../features/administracion/MarcacionPage"));
const PendientesPage = lazy(() => import("../../features/administracion/pendientes"));
const SolicitudAdministracionPage = lazy(() => import("../../features/administracion/solicitudadministracion"));
const VacacionesPage = lazy(() => import("../../features/recursoshumanos/vacacionespage"));
const BeneficioPage = lazy(() => import("../../features/recursoshumanos/beneficio"));
const SctrPage = lazy(() => import("../../features/recursoshumanos/sctr"));
const DescansoMedicoPage = lazy(() => import("../../features/recursoshumanos/descansomedico"));
const AlmacenPage = lazy(() => import("../../features/logistica/almacen/almacen"));
const InventarioPage = lazy(() => import("../../features/logistica/almacen/inventario"));
const CrucePage = lazy(() => import("../../features/logistica/gestionequipos/cruce"));
const DesmontadoPage = lazy(() => import("../../features/logistica/gestionequipos/desmontado"));
const RecojoPage = lazy(() => import("../../features/logistica/gestionequipos/recojo"));
const IngresoEquipoPage = lazy(() => import("../../features/logistica/gestionequipos/ingresoequipo"));
const GestionEquiposDemoPage = lazy(() => import("../../features/logistica/gestionequipos/demo"));
const GestionEquiposAllPage = lazy(() => import("../../features/logistica/gestionequipos/all"));
const CampoEquipoPage = lazy(() => import("../../features/logistica/gestionequipos/campoequipo"));
const AprobarEquipoPage = lazy(() => import("../../features/logistica/gestionequipos/aprobar"));
const DespachoEquipoPage = lazy(() => import("../../features/logistica/gestionequipos/despacho"));
const GuiaRemisionPage = lazy(() => import("../../features/logistica/gestionequipos/guiaremision"));
const CierreEquipoPage =lazy(() => import("../../features/logistica/gestionequipos/cierre"));
const ReporteResponsablePage = lazy(() => import("../../features/reportes/gerencial/responsable"));
const SolicitudEquipoPage = lazy(() => import("../../features/logistica/gestionequipos/solicitudequipo"));
const TesoreriaDepositoPage = lazy(() => import("../../features/finanzas/tesoreria/deposito"));
const TesoreriaChequesPage = lazy(() => import("../../features/finanzas/tesoreria/cheques"));
const TesoreriaGastosPage = lazy(() => import("../../features/finanzas/tesoreria/gastos"));
const TesoreriaViaticosPage = lazy(() => import("../../features/finanzas/tesoreria/viaticos"));
const TesoreriaGastosAprobarPage = lazy(() => import("../../features/finanzas/tesoreria/gastosaprobar"));
const TesoreriaPagosV1Page = lazy(() => import("../../features/finanzas/tesoreria/pagos_v1"));
const TesoreriaPagosV2Page = lazy(() => import("../../features/finanzas/tesoreria/pagos_v2"));
const TesoreriaPagosV3Page = lazy(() => import("../../features/finanzas/tesoreria/pagos_v3"));
const TesoreriaPagosBancoPage = lazy(() => import("../../features/finanzas/tesoreria/pagosbanco"));
const TesoreriaPagarPage = lazy(() => import("../../features/finanzas/tesoreria/pagartesoreria"));
const TesoreriaPagarV1Page = lazy(() => import("../../features/finanzas/tesoreria/pagartesoreria_v1"));
const TesoreriaPagarV2Page = lazy(() => import("../../features/finanzas/tesoreria/pagartesoreria_v2"));
const TesoreriaPagosDevPage = lazy(() => import("../../features/finanzas/tesoreria/pagos_dev"));
const ConciliacionBcpPage = lazy(() => import("../../features/finanzas/conciliacion"));
const ConciliacionBcpV1Page = lazy(() => import("../../features/finanzas/conciliacion_v1"));
const ActFacturaPage = lazy(() => import("../../features/finanzas/facturacionfinanciera/actfactura"));
const OcPage = lazy(() => import("../../features/finanzas/facturacionfinanciera/oc"));
const OcV1Page = lazy(() => import("../../features/finanzas/facturacionfinanciera/oc_v1"));
const OcV2Page = lazy(() => import("../../features/finanzas/facturacionfinanciera/oc_v2"));
const OcMasivoV1Page = lazy(() => import("../../features/finanzas/facturacionfinanciera/oc_masivo_v1"));
const AsientosPage = lazy(() => import("../../features/finanzas/contabilidad/asientos"));
const CierreContablePage = lazy(() => import("../../features/finanzas/contabilidad/cierrecontable"));
const LibroDiarioPage = lazy(() => import("../../features/finanzas/contabilidad/librodiario"));
const LibroMayorPage = lazy(() => import("../../features/finanzas/contabilidad/libromayor"));
const CapitalizacionPage = lazy(() => import("../../features/operaciones/capitalizacion"));
const OperacionPage = lazy(() => import("../../features/operaciones/operacion"));
const AsignacionPage = lazy(() => import("../../features/operaciones/asignacion"));
const ReembolsoPage = lazy(() => import("../../features/operaciones/operacion/reembolso"));
const SuministroPage = lazy(() => import("../../features/operaciones/operacion/suministro"));
const AprobarCampoPage = lazy(() => import("../../features/operaciones/operacion/aprobarcampo"));
const SeguimientoEmpleadoPage = lazy(() => import("../../features/operaciones/operacion/seguimientoempleado"));
const ClientePage = lazy(() => import("../../features/comercial/cliente"));
const FacturacionPage = lazy(() => import("../../features/comercial/facturacion"));
const CobranzasPage = lazy(() => import("../../features/comercial/cobranzas"));
const SolicitudesPage = lazy(() => import("../../features/compras/solicitudes"));
const OrdenCompraPage = lazy(() => import("../../features/compras/ordencompra"));
const PersonalPage = lazy(() => import("../../features/recursoshumanos/personal"));
const FichaPage = lazy(() => import("../../features/recursoshumanos/ficha"));
const ContratosPage = lazy(() => import("../../features/recursoshumanos/contratos"));
const AntiguedadPage = lazy(() => import("../../features/recursoshumanos/antiguedad"));
const RecursosHumanosAsistenciaPage = lazy(() => import("../../features/recursoshumanos/asistencia"));
const CompensacionRealPage = lazy(() => import("../../features/recursoshumanos/compensacionreal"));
const ImportarPlanillaXmlPage = lazy(() => import("../../features/recursoshumanos/planillas"));
const RecursosHumanosVacacionesPage = lazy(() => import("../../features/recursoshumanos/vacaciones"));
const ConsultaPage = lazy(() => import("../../features/mantenimiento/consulta/consulta"));
const ModificacionesPage = lazy(() => import("../../features/mantenimiento/consulta/modificaciones"));
const MigracionPage = lazy(() => import("../../features/mantenimiento/migracion"));
const MigracionImportPage = lazy(() => import("../../features/mantenimiento/migracion/m_importar"));
const MigracionImportNewPage = lazy(() => import("../../features/mantenimiento/migracion/importar"));
const MantenimientoPage = lazy(() => import("../../features/mantenimiento/mantenimiento"));
const MantenimientoEmpleadosPage = lazy(() => import("../../features/mantenimiento/empleados"));
const MantenimientoExternoPage = lazy(() => import("../../features/mantenimiento/externo"));
const MantenimientoContrataPage = lazy(() => import("../../features/mantenimiento/contrata"));
const MantenimientoEmpleadoFichaPage = lazy(() => import("../../features/mantenimiento/mantenimiento/m_empleado"));
const MantenimientoResponsablePage = lazy(() => import("../../features/mantenimiento/responsable"));
const RptWupPage = lazy(() => import("../../features/mantenimiento/sistemas/rptwup"));
const RptWupV1Page = lazy(() => import("../../features/mantenimiento/sistemas/rptwup_v1"));
const RptSunatPage = lazy(() => import("../../features/mantenimiento/sistemas/rptsunat"));
const SirePtPage = lazy(() => import("../../features/mantenimiento/sistemas/sire_pt/SirePtPage"));
const RptWupGerencialPage = lazy(() => import("../../features/mantenimiento/sistemas/rptwupgerencial"));
const RptBoletaPage = lazy(() => import("../../features/mantenimiento/sistemas/rptboleta"));
const IndicadoresGerencialesPage = lazy(() => import("../../features/inicio/indicadoresgerenciales"));
const PanelPrincipalPage = lazy(() => import("../../features/inicio/panelprincipal"));
const AlertasPage = lazy(() => import("../../features/inicio/alertas"));
const NoticiasGerencialesPage = lazy(() => import("../../features/inicio/noticias"));
const EnvioMensajesPage = lazy(() => import("../../features/inicio/enviomensajes"));
const PlantaPrincipalPage = lazy(() => import("../../features/planta/principal"));
const EppsPage = lazy(() => import("../../features/planta/epps"));
const OperativoPage = lazy(() => import("../../pages/reporte/operativo"));
const FinancieroPage = lazy(() => import("../../pages/reporte/financiero"));
const GerencialPage = lazy(() => import("../../pages/reporte/gerencial"));
const DashboardCjPage = lazy(() => import("../../features/reportes/gerencial/dashboardcj"));
const Dashboard1Page = lazy(() => import("../../features/reportes/gerencial/dashboard1"));
const Dashboard3Page = lazy(() => import("../../features/reportes/gerencial/dashboard3"));
const BacklogPage = lazy(() => import("../../features/reportes/gerencial/backlog"));
const VentasSunatPage = lazy(() => import("../../features/reportes/gerencial/ventassunat"));
const VentasGastosPage = lazy(() => import("../../features/reportes/gerencial/ventasgastos"));
const VentasGastosV2Page = lazy(() => import("../../features/reportes/gerencial/ventasgastos_v2"));
const IngresosEgresosPage = lazy(() => import("../../features/reportes/gerencial/ingresosegresos"));
const AnalisisPage = lazy(() => import("../../features/reportes/gerencial/analisis"));
const AnalisisProyectoPage = lazy(() => import("../../features/reportes/gerencial/analisisproyecto"));
const MapaSitePage = lazy(() => import("../../features/reportes/gerencial/mapasite"));
const SqlMonitorPage = lazy(() => import("../../features/sqlmonitor/pages/sqlmonitor"));
const RptAsistenciaPage = lazy(() => import("../../features/reportes/rptasistencia"));
const RptAsistenciaEmpleadoPage = lazy(() => import("../../features/reportes/rptasistenciaempleado"));
const ClaudeiaPage = lazy(() => import("../../features/reportes/administrativo/claudeia"));
const IaChatPage = lazy(() => import("../../features/reportes/administrativo/iachat"));
const CjIntelligencePage = lazy(() => import("../../features/cj-intelligence/CjIntelligencePage"));
const KnowledgePage = lazy(() => import("../../features/cj-intelligence/knowledge/KnowledgePage"));
const ArrendamientosDashboardPage = lazy(() => import("../../features/arrendamientos/pages/dashboard"));
const ArrendamientosMaestrosPage = lazy(() => import("../../features/arrendamientos/pages/maestros"));
const ArrendamientosArrendadoresPage = lazy(() => import("../../features/arrendamientos/pages/arrendadores"));
const ArrendamientosInquilinosPage = lazy(() => import("../../features/arrendamientos/pages/inquilinos"));
const ArrendamientosInmueblesPage = lazy(() => import("../../features/arrendamientos/pages/inmuebles"));
const ArrendamientosUnidadesPage = lazy(() => import("../../features/arrendamientos/pages/unidades"));
const ArrendamientosContratosPage = lazy(() => import("../../features/arrendamientos/pages/contratos"));
const ArrendamientosObligacionesPage = lazy(() => import("../../features/arrendamientos/pages/obligaciones"));
const ArrendamientosPagosPage = lazy(() => import("../../features/arrendamientos/pages/pagos"));
const ArrendamientosDshPagosPage = lazy(() => import("../../features/arrendamientos/pages/dshpagos"));
const ArrendamientosPagosDshPage = lazy(() => import("../../features/arrendamientos/pages/dshpagos"));
const ArrendamientosFraccionamientosPage = lazy(() => import("../../features/arrendamientos/pages/fraccionamientos"));
const ArrendamientosGarantiasPage = lazy(() => import("../../features/arrendamientos/pages/garantias"));
const ArrendamientosArbitriosPage = lazy(() => import("../../features/arrendamientos/pages/arbitrios"));
const ArrendamientosEstadoCuentaPage = lazy(() => import("../../features/arrendamientos/pages/estado-cuenta"));
const ArrendamientosCobranzaPage = lazy(() => import("../../features/arrendamientos/pages/cobranza"));
const ArrendamientosTiposCambioPage = lazy(() => import("../../features/arrendamientos/pages/tipos-cambio"));
const ArrendamientosDocumentosPage = lazy(() => import("../../features/arrendamientos/pages/documentos"));
const ArrendamientosReportesPage = lazy(() => import("../../features/arrendamientos/pages/reportes"));
const ArrendamientosAuditoriaPage = lazy(() => import("../../features/arrendamientos/pages/auditoria"));
const ArrendamientosConfiguracionPage = lazy(() => import("../../features/arrendamientos/pages/configuracion"));

export default function AppRouter() {
  return (
    <BrowserRouter>
      <SessionManager />
      <Suspense fallback={<div style={{ padding: 24 }}>Cargando modulo...</div>}>
        <Routes>
          <Route path="/" element={<LoginPage />} />

          <Route element={<PrivateRoute />}>
            <Route element={<MainLayout />}>
            <Route path="/admin/DashboardPage" element={<DashboardPage />} />
            <Route path="/administracion/monitor-comunicaciones" element={<MobileCommunicationMonitorPage />} />
            <Route path="/administracion/comunicaciones" element={<MobileCommunicationComposerPage />} />

            <Route path="/administracion/asistencia" element={<AsistenciaPage />} />
            <Route path="/administracion/exportacion-asistencia" element={createElement(exportacionasistnciasharepointpage)} />
            <Route path="/administracion/exportacionasistenciasharepointpage" element={createElement(exportacionasistnciasharepointpage)} />
            <Route path="/administracion/pendientes" element={<PendientesPage />} />
            <Route
              path="/administracion/solicitudadministracion"
              element={<SolicitudAdministracionPage />}
            />
            <Route path="/administracion/marcacion" element={<MarcacionPage />} />
            <Route path="/administracion/vacaciones" element={<VacacionesPage />} />
            <Route path="/recursoshumanos/vacacionespage" element={<VacacionesPage />} />
            <Route path="/recursoshumanos/beneficio" element={<BeneficioPage />} />
            <Route path="/recursoshumanos/sctr/*" element={<SctrPage />} />
            <Route path="/recursoshumanos/descansomedico" element={<DescansoMedicoPage />} />

            <Route path="/operaciones/capitalizacion" element={<CapitalizacionPage />} />
            <Route path="/operaciones/operacion" element={<OperacionPage />} />
            <Route path="/operaciones/operacion/reembolso" element={<ReembolsoPage />} />
            <Route path="/operaciones/operacion/suministro" element={<SuministroPage />} />
            <Route path="/operaciones/operacion/aprobarcampo" element={<AprobarCampoPage />} />
            <Route path="/operaciones/operacion/seguimientoempleado" element={<SeguimientoEmpleadoPage />} />
            <Route path="/operaciones/asignacion" element={<AsignacionPage />} />

            <Route path="/comercial/cliente" element={<ClientePage />} />
            <Route path="/comercial/facturacion" element={<FacturacionPage />} />
            <Route path="/comercial/cobranzas" element={<CobranzasPage />} />

            <Route path="/arrendamientos" element={<Navigate to="/arrendamientos/dashboard" replace />} />
            <Route path="/arrendamientos/dashboard" element={<ArrendamientosDashboardPage />} />
            <Route path="/arrendamientos/maestros" element={<ArrendamientosMaestrosPage />} />
            <Route path="/arrendamientos/arrendadores" element={<ArrendamientosArrendadoresPage />} />
            <Route path="/arrendamientos/inquilinos" element={<ArrendamientosInquilinosPage />} />
            <Route path="/arrendamientos/inmuebles" element={<ArrendamientosInmueblesPage />} />
            <Route path="/arrendamientos/unidades" element={<ArrendamientosUnidadesPage />} />
            <Route path="/arrendamientos/contratos" element={<ArrendamientosContratosPage />} />
            <Route path="/arrendamientos/obligaciones" element={<ArrendamientosObligacionesPage />} />
            <Route path="/arrendamientos/pagos" element={<ArrendamientosPagosPage />} />
            <Route path="/arrendamientos/pagosdsh" element={<ArrendamientosPagosDshPage />} />
            <Route path="/arrendamientos/dshpagos" element={<ArrendamientosDshPagosPage />} />
            <Route path="/arrendamientos/fraccionamientos" element={<ArrendamientosFraccionamientosPage />} />
            <Route path="/arrendamientos/garantias" element={<ArrendamientosGarantiasPage />} />
            <Route path="/arrendamientos/arbitrios" element={<ArrendamientosArbitriosPage />} />
            <Route path="/arrendamientos/estado-cuenta" element={<ArrendamientosEstadoCuentaPage />} />
            <Route path="/arrendamientos/cobranza" element={<ArrendamientosCobranzaPage />} />
            <Route path="/arrendamientos/tipos-cambio" element={<ArrendamientosTiposCambioPage />} />
            <Route path="/arrendamientos/documentos" element={<ArrendamientosDocumentosPage />} />
            <Route path="/arrendamientos/reportes" element={<ArrendamientosReportesPage />} />
            <Route path="/arrendamientos/auditoria" element={<ArrendamientosAuditoriaPage />} />
            <Route path="/arrendamientos/configuracion" element={<ArrendamientosConfiguracionPage />} />

            <Route path="/compras/solicitudes" element={<SolicitudesPage />} />
            <Route path="/compras/ordencompra" element={<OrdenCompraPage />} />

            <Route path="/recursoshumanos/personal" element={<PersonalPage />} />
            <Route path="/recursoshumanos/ficha" element={<FichaPage />} />
            <Route path="/recursoshumanos/contratos" element={<ContratosPage />} />
            <Route path="/recursoshumanos/antiguedad" element={<AntiguedadPage />} />
            <Route
              path="/recursoshumanos/asistencia"
              element={<RecursosHumanosAsistenciaPage />}
            />
            <Route
              path="/recursoshumanos/compensacionreal"
              element={<CompensacionRealPage />}
            />
            <Route
              path="/recursoshumanos/compensacion"
              element={<CompensacionRealPage />}
            />
            <Route
              path="/recursoshumanos/planillas"
              element={<ImportarPlanillaXmlPage />}
            />
            <Route
              path="/recursoshumanos/vacaciones"
              element={<RecursosHumanosVacacionesPage />}
            />

            <Route path="/mantenimiento/consulta" element={<ConsultaPage />} />
            <Route path="/mantenimiento/consulta/modificaciones" element={<ModificacionesPage />} />
            <Route path="/mantenimiento/modificaciones" element={<ModificacionesPage />} />
            <Route path="/mantenimiento/empleados" element={<MantenimientoEmpleadosPage />} />
            <Route path="/mantenimiento/externo" element={<MantenimientoExternoPage />} />
            <Route path="/mantenimiento/contrata" element={<MantenimientoContrataPage />} />
            <Route path="/mantenimiento/mantenimiento/m_empleado" element={<MantenimientoEmpleadoFichaPage />} />
            <Route path="/mantenimiento/responsable" element={<MantenimientoResponsablePage />} />
            <Route path="/mantenimiento/migracion" element={<MigracionPage />} />
            <Route path="/mantenimiento/migracion/m_importar" element={<MigracionImportPage />} />
            <Route path="/mantenimiento/migracion/importar" element={<MigracionImportNewPage />} />
            <Route path="/mantenimiento/mantenimiento" element={<MantenimientoPage />} />
            <Route path="/mantenimiento/sistemas/rptwup" element={<RptWupPage />} />
            <Route path="/mantenimiento/sistemas/rptwup_v1" element={<RptWupV1Page />} />
            <Route path="/mantenimiento/sistemas/rptsunat" element={<RptSunatPage />} />
            <Route path="/mantenimiento/sistemas/sire_pt" element={<SirePtPage />} />
            <Route path="/mantenimiento/sistemas/rptwupgerencial" element={<RptWupGerencialPage />} />
            <Route path="/mantenimiento/sistemas/rptboleta" element={<RptBoletaPage />} />

            <Route
              path="/inicio/indicadoresgerenciales"
              element={<IndicadoresGerencialesPage />}
            />
            <Route path="/inicio/panelprincipal" element={<PanelPrincipalPage />} />
            <Route path="/inicio/alertas" element={<AlertasPage />} />
            <Route path="/inicio/noticias" element={<NoticiasGerencialesPage />} />
            <Route path="/inicio/enviomensajes" element={<EnvioMensajesPage />} />

            <Route path="/planta/principal" element={<PlantaPrincipalPage />} />
            <Route path="/planta/epps" element={<EppsPage />} />

            <Route path="/reporte/operativo" element={<OperativoPage />} />
            <Route path="/reporte/administrativo/claudeia" element={<ClaudeiaPage />} />
            <Route path="/reportes/administrativo/claudeia" element={<ClaudeiaPage />} />
            <Route path="/reporte/administrativo/iachat" element={<IaChatPage />} />
            <Route path="/reportes/administrativo/iachat" element={<IaChatPage />} />
            <Route path="/cj-intelligence" element={<CjIntelligencePage />} />
            <Route path="/cj-intelligence/CjIntelligencePage" element={<CjIntelligencePage />} />
            <Route path="/cj-intelligence/knowledge" element={<KnowledgePage />} />
            <Route path="/reporte/financiero" element={<FinancieroPage />} />
            <Route path="/reporte/gerencial" element={<GerencialPage />} />
            <Route path="/gerencial/dashboard1" element={<Dashboard1Page />} />
            <Route path="/reportes/gerencial/dashboard3" element={<Dashboard3Page />} />
            <Route path="/reportes/gerencial/backlog" element={<BacklogPage />} />
            <Route path="/reportes/gerencial/ventassunat" element={<VentasSunatPage />} />
            <Route path="/reportes/ventassunat" element={<VentasSunatPage />} />
            <Route path="/reportes/gerencial/ventasgastos" element={<VentasGastosPage />} />
            <Route path="/reportes/gerencial/ventasgastos_v2" element={<VentasGastosV2Page />} />
            <Route path="/reportes/ventasgastos" element={<VentasGastosPage />} />
            <Route path="/reportes/gerencial/responsable" element={<ReporteResponsablePage />} />
            <Route path="/reportes/gerencial/ingresosegresos" element={<IngresosEgresosPage />} />
            <Route path="/reportes/gerencial/analisis" element={<AnalisisPage />} />
            <Route path="/reportes/gerencial/analisisproyecto" element={<AnalisisProyectoPage />} />
            <Route path="/reportes/gerencial/mapasite" element={<MapaSitePage />} />
            <Route path="/sqlmonitor" element={<SqlMonitorPage />} />
            <Route path="/sqlmonitor/query/:id" element={<SqlMonitorPage />} />
            <Route path="/reportes/gerencial/dashboardcj" element={<DashboardCjPage />} />
            <Route path="/reportes/gerencial/dashboard1" element={<Dashboard1Page />} />
            <Route path="/reportes/rptasistencia" element={<RptAsistenciaPage />} />
            <Route path="/reportes/rptasistenciaempleado" element={<RptAsistenciaEmpleadoPage />} />

            <Route path="/logistica/gestionequipos/cruce" element={<CrucePage />} />
            <Route
              path="/logistica/gestionequipos/desmontado"
              element={<DesmontadoPage />}
            />
            <Route
              path="/logistica/gestionequipos/demo"
              element={<GestionEquiposDemoPage />}
            />
            <Route
              path="/logistica/gestionequipos/all"
              element={<GestionEquiposAllPage />}
            />
            <Route
              path="/logistica/gestionequipos/solicitudequipo"
              element={<SolicitudEquipoPage />}
            />
            <Route
              path="/logistica/gestionequipos/ingresoequipo"
              element={<IngresoEquipoPage />}
            />
            <Route
              path="/logistica/gestionequipos/campoequipo"
              element={<CampoEquipoPage />}
            />
            <Route
              path="/logistica/gestionequipos/aprobar"
              element={<AprobarEquipoPage />}
            />
            <Route
              path="/logistica/gestionequipos/cierre"
              element={<CierreEquipoPage />}
            />
            <Route
              path="/logistica/gestionequipos/despacho"
              element={<DespachoEquipoPage />}
            />
            <Route
              path="/logistica/gestionequipos/guiaremision"
              element={<GuiaRemisionPage />}
            />
            <Route
              path="/logistica/gestionequipos/recojo"
              element={<RecojoPage />}
            />

            <Route
              path="/logistica/almacen"
              element={<Navigate to="/logistica/almacen/almacen" replace />}
            />
            <Route path="/logistica/almacen/almacen" element={<AlmacenPage />} />
            <Route path="/logistica/almacen/inventario" element={<InventarioPage />} />

            <Route
              path="/finanzas/tesoreria"
              element={<Navigate to="/finanzas/tesoreria/deposito" replace />}
            />
            <Route
              path="/finanzas/tesoreria/deposito"
              element={<TesoreriaDepositoPage />}
            />
            <Route path="/finanzas/tesoreria/cheque" element={<TesoreriaChequesPage />} />
            <Route path="/finanzas/tesoreria/cheques" element={<TesoreriaChequesPage />} />
            <Route path="/finanzas/tesoreria/gastos" element={<TesoreriaGastosPage />} />
            <Route path="/finanzas/tesoreria/viaticos" element={<TesoreriaViaticosPage />} />
            <Route path="/finanzas/tesoreria/gastosaprobar" element={<TesoreriaGastosAprobarPage />} />
            <Route path="/finanzas/tesoreria/pagos_v1" element={<TesoreriaPagosV1Page />} />
            <Route path="/finanzas/tesoreria/pagos_v2" element={<TesoreriaPagosV2Page />} />
            <Route path="/finanzas/tesoreria/pagos_v3" element={<TesoreriaPagosV3Page />} />
            <Route path="/finanzas/tesoreria/pagosbanco" element={<TesoreriaPagosBancoPage />} />
            <Route path="/finanzas/tesoreria/pagartesoreria" element={<TesoreriaPagarPage />} />
            <Route path="/finanzas/tesoreria/pagartesoreria_v1" element={<TesoreriaPagarV1Page />} />
            <Route path="/finanzas/tesoreria/pagartesoreria_v2" element={<TesoreriaPagarV2Page />} />
            <Route path="/finanzas/tesoreria/pagos_dev" element={<TesoreriaPagosDevPage />} />
            <Route path="/finanzas/conciliacion" element={<ConciliacionBcpPage />} />
            <Route path="/finanzas/conciliacion_v1" element={<ConciliacionBcpV1Page />} />

            <Route
              path="/finanzas/facturacionfinanciera"
              element={<Navigate to="/finanzas/facturacionfinanciera/actfactura" replace />}
            />
            <Route
              path="/finanzas/facturacionfinanciera/actfactura"
              element={<ActFacturaPage />}
            />
            <Route path="/finanzas/facturacionfinanciera/oc" element={<OcPage />} />
            <Route path="/finanzas/facturacionfinanciera/oc_v1" element={<OcV1Page />} />
            <Route path="/finanzas/facturacionfinanciera/oc_v2" element={<OcV2Page />} />
            <Route path="/finanzas/facturacionfinanciera/oc_masivo_v1" element={<OcMasivoV1Page />} />

            <Route
              path="/finanzas/contabilidad"
              element={<Navigate to="/finanzas/contabilidad/asientos" replace />}
            />
            <Route path="/finanzas/contabilidad/asientos" element={<AsientosPage />} />
            <Route path="/finanzas/contabilidad/cierre" element={<CierreContablePage />} />
            <Route path="/finanzas/contabilidad/diario" element={<LibroDiarioPage />} />
            <Route path="/finanzas/contabilidad/mayor" element={<LibroMayorPage />} />

           
            <Route path="/seguridad/usuarios" element={<SeguridadUsuariosPage />} />
            <Route path="/seguridad/perfiles" element={<SeguridadPerfilesPage />} />
            <Route path="/seguridad/roles" element={<SeguridadRolesPage />} />
            <Route path="/seguridad/menu/permisos" element={<SeguridadPermisosPage />} />
            <Route path="/seguridad/permisos" element={<SeguridadPermisosPage />} />
            <Route path="/seguridad/menu" element={<SeguridadMenuPage />} />
            <Route path="/seguridad/perfil-rol-menu" element={<PerfilRolMenuPage />} />
            <Route path="/seguridad/usuario-perfil-rol-menu" element={<UsuarioPerfilRolMenu />} />
            <Route path="/seguridad/usuariorol" element={<UsuarioRolPage />} />

            <Route path="/seguridad/:autoPage" element={<AutoSecurityRoute />} />

            <Route path="*" element={<DynamicMenuRoutePage />} />
            </Route>
          </Route>
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}
