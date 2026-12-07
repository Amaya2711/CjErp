import { useCallback, useEffect, useState } from "react";
import { listarCatalogosPlanta } from "../../../api/plantaService";
import type { GridLookupItem } from "../../../components/datagrid/types";
import type { PlantaCatalogo, PlantaLinea, PlantaLineaClave } from "../../../models/planta";
import { getHttpErrorMessage } from "../../../utils/httpError";
import { ingresoStyles } from "../../logistica/gestionequipos/equipos/ingreso/ingresoComun";

export const plantaStyles = {
  ...ingresoStyles,
  chico: { border: "1px solid #1F6F8B", background: "#FFFFFF", color: "#1F6F8B", borderRadius: 6, padding: "1px 10px", fontSize: 11, fontWeight: 600, cursor: "pointer" },
  etiqueta: { fontSize: 12, color: "#475569", fontWeight: 600 },
  overlay: { position: "fixed" as const, inset: 0, background: "rgba(15,23,42,0.45)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1000 },
  dialogo: { background: "#fff", borderRadius: 12, padding: 18, width: "min(560px, 94vw)", maxHeight: "86vh", overflow: "auto", display: "flex", flexDirection: "column" as const, gap: 12 },
};

export type CatalogosPlanta = {
  materiales: PlantaCatalogo[];
  responsables: PlantaCatalogo[];
  validadores: PlantaCatalogo[];
  proveedores: PlantaCatalogo[];
  estadoFab: PlantaCatalogo[];
  provGalvanizado: PlantaCatalogo[];
  stockDespacho: PlantaCatalogo[];
  recepcion: PlantaCatalogo[];
  unidades: PlantaCatalogo[];
};

const VACIO: CatalogosPlanta = {
  materiales: [], responsables: [], validadores: [], proveedores: [], estadoFab: [], provGalvanizado: [], stockDespacho: [], recepcion: [], unidades: [],
};

const TIPOS: Record<keyof CatalogosPlanta, string> = {
  materiales: "MATERIAL",
  responsables: "RESPONSABLE",
  validadores: "VALIDADOR",
  proveedores: "PROVEEDOR",
  estadoFab: "ESTADO_FAB",
  provGalvanizado: "PROVEEDOR_GALVANIZADO",
  stockDespacho: "STOCK_DESPACHO",
  recepcion: "RECEPCION_PLANTA",
  unidades: "UNIDAD",
};

function agrupar(filas: PlantaCatalogo[]): CatalogosPlanta {
  const resultado: CatalogosPlanta = { ...VACIO };
  (Object.keys(TIPOS) as (keyof CatalogosPlanta)[]).forEach((k) => {
    resultado[k] = filas.filter((f) => f.tipo === TIPOS[k]);
  });
  return resultado;
}

/** Catálogos de planta (materiales, responsables, constantes). Se piden una vez por sesión de la página; `recargar` los vuelve a pedir. */
let cache: Promise<PlantaCatalogo[]> | null = null;
export function useCatalogosPlanta() {
  const [catalogos, setCatalogos] = useState<CatalogosPlanta>(VACIO);
  const [error, setError] = useState("");

  const cargar = useCallback((forzar: boolean) => {
    if (forzar || !cache) cache = listarCatalogosPlanta();
    cache
      .then((filas) => setCatalogos(agrupar(filas)))
      .catch((err) => {
        cache = null;
        setError(getHttpErrorMessage(err, "No se pudieron cargar los catálogos de planta."));
      });
  }, []);

  useEffect(() => cargar(false), [cargar]);
  return { catalogos, error, recargar: () => cargar(true) };
}

export const aLookup = (filas: PlantaCatalogo[]): GridLookupItem[] =>
  filas.map((f) => ({ value: Number(f.codigo), label: f.nombre?.trim() || f.codigo }));

export const nombreDe = (filas: PlantaCatalogo[], codigo?: number | string | null) =>
  codigo === null || codigo === undefined ? "" : (filas.find((f) => f.codigo === String(codigo))?.nombre ?? String(codigo));

export const fechaCorta = (valor: unknown) => String(valor ?? "").slice(0, 10);

export const claveLinea = (l: Pick<PlantaLinea, "nroSolicitud" | "posicion" | "idOcRel">) => `${l.nroSolicitud}|${l.posicion}|${l.idOcRel ?? ""}`;

export const aClave = (l: PlantaLinea): PlantaLineaClave => ({ nroSolicitud: l.nroSolicitud, posicion: l.posicion, idOcRel: l.idOcRel ?? null });

/** Abre el selector de archivos del navegador; null si se cancela. */
export const elegirArchivo = (): Promise<File | null> =>
  new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*,.pdf,.xls,.xlsx,.doc,.docx,.dwg";
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.oncancel = () => resolve(null);
    input.click();
  });
