import { consultarOrdenesPorResponsable } from "../../../../api/reporteResponsableService";
import { excluirOcRechazadas, FILTROS_VACIOS, limitarPagosPorSite, prepararFilas } from "./responsableLogic";
import { generarInformePdf } from "./responsableIaPdf";

export type SitioInforme = { idCliente: number; idProyecto?: number; idSite: string; correSite: number; etiqueta?: string; idResponsable?: number; responsable?: string };

/**
 * Informe ligero del reporte por responsable a nivel de UN site (cliente + proyecto + site + CorreSite).
 * - Consulta solo ese site (`planilla-por-ot`, criterio operativo): una sola llamada, sin recorrer responsables.
 * - No descarga ni anexa los PDF de las OC (es lo que más pesa), y reutiliza el PDF por site de las últimas
 *   consultas durante 5 min para que repetir el clic no vuelva a cargar el servidor.
 */
const CACHE_MS = 5 * 60 * 1000;
const cache = new Map<string, { hasta: number; blob: Blob; nombre: string }>();
const enCurso = new Map<string, Promise<{ blob: Blob; nombre: string }>>();

export function generarInformeSitio(sitio: SitioInforme): Promise<{ blob: Blob; nombre: string }> {
  const clave = `${sitio.idCliente}|${sitio.idProyecto ?? 0}|${sitio.idSite.trim().toUpperCase()}|${sitio.correSite}|${sitio.idResponsable ?? 0}`;
  const guardado = cache.get(clave);
  if (guardado && guardado.hasta > Date.now()) return Promise.resolve({ blob: guardado.blob, nombre: guardado.nombre });
  const pendiente = enCurso.get(clave);
  if (pendiente) return pendiente;

  const tarea = (async () => {
    const rows = await consultarOrdenesPorResponsable({
      modo: "operativo",
      idCliente: sitio.idCliente,
      idProyecto: sitio.idProyecto,
      idSite: sitio.idSite.trim(),
      correSite: sitio.correSite,
    });
    const claveSite = `${sitio.idSite.trim()}|${sitio.correSite}`;
    const { filas: delSite } = excluirOcRechazadas(prepararFilas(limitarPagosPorSite(rows, [claveSite])));
    // Con responsable: sus líneas (responsable de la OC, o del pago cuando no hay OC) MÁS todo lo del site que no está
    // asociado a ninguna OC (pagos sin OC, de cualquier responsable), para no ocultar gasto del site sin vincular.
    const idResp = sitio.idResponsable && sitio.idResponsable > 0 ? String(sitio.idResponsable) : "";
    const filas = idResp ? delSite.filter((f) => f.responsableId === idResp || !f.tieneOc) : delSite;
    if (filas.length === 0) throw new Error(idResp ? "No hay órdenes ni pagos del responsable (ni pagos sin OC) en este site." : "El site no tiene órdenes ni pagos para el informe.");
    const informe = await generarInformePdf({
      filas,
      filtros: { ...FILTROS_VACIOS, site: [claveSite] },
      criterio: `${sitio.etiqueta ? `Site ${sitio.etiqueta}` : `Site ${sitio.idSite}-${sitio.correSite}`}${sitio.responsable ? ` · ${sitio.responsable}` : ""}`,
    });
    const blob = new Blob([informe.buffer], { type: "application/pdf" });
    cache.set(clave, { hasta: Date.now() + CACHE_MS, blob, nombre: informe.nombre });
    return { blob, nombre: informe.nombre };
  })().finally(() => enCurso.delete(clave));

  enCurso.set(clave, tarea);
  return tarea;
}
