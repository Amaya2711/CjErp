import { httpClient } from "@cjerp/shared";

export type AccesoTi = { idUsuario: string; nombreEmpleado: string };
export type MenusTi = { estados: boolean; tareas: boolean; montos: boolean };

export type PlanillaTi = {
  correlativo: number;
  idSite: string;
  estado: number;
  estadoNombre: string;
  tipoMoneda: number | null;
  idComprobante: number | null;
  subtotal: number | null;
  igv: number | null;
  total: number | null;
  montoRetencion: number | null;
  totalPagar: number | null;
  idTarea: number | null;
  tarea: string | null;
};

export type EstadoCatalogo = { codigo: number; nombre: string };
export type ResultadoEstado = { correlativo: number; idSite: string; ok: boolean; estadoAnterior: number | null; mensaje: string | null };
export type TareaTi = { codigo: number; nombre: string };

export type MontosRequest = {
  correlativo: number;
  idSite: string;
  subtotal?: number | null;
  igv?: number | null;
  total?: number | null;
  montoRetencion?: number | null;
  totalPagar?: number | null;
  motivo: string;
  confirmarAdvertencias: boolean;
};
export type ResultadoMontos = { aplicado: boolean; advertencias: string[]; antes: PlanillaTi | null; despues: PlanillaTi | null };

const BASE = "/mobile/ti";

/** Confirma en el servidor que el usuario pertenece a la app MOB_TI y tiene el menú MOB_TI_INICIO (403 con el motivo si no). */
export const consultarAcceso = () => httpClient.get<AccesoTi>(`${BASE}/acceso`);
export const consultarMenus = () => httpClient.get<MenusTi>(`${BASE}/menus`);

export const buscarPlanilla = (correlativo: number) => httpClient.get<PlanillaTi[]>(`${BASE}/scripts/planilla/${correlativo}`);

export const listarEstados = () => httpClient.get<EstadoCatalogo[]>(`${BASE}/scripts/estados/catalogo`);
export const cambiarEstado = (items: { correlativo: number; idSite: string }[], nuevoEstado: number, motivo: string) =>
  httpClient.post<ResultadoEstado[]>(`${BASE}/scripts/estados/cambiar`, { items, nuevoEstado, motivo });

export const listarTareas = () => httpClient.get<TareaTi[]>(`${BASE}/scripts/tareas`);
export const crearTarea = (nombre: string) => httpClient.post<TareaTi>(`${BASE}/scripts/tareas`, { nombre });

export const modificarMontos = (r: MontosRequest) => httpClient.post<ResultadoMontos>(`${BASE}/scripts/montos`, r);
