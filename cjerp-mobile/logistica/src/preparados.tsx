import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useSession } from "@cjerp/shared";

/**
 * Líneas "preparadas" para despachar: se llenan en la pestaña Despacho y se autorizan en la pestaña Resumen.
 * Viven en el celular (localStorage, por usuario): no se despacha nada hasta autorizar con el validador.
 */
export type ItemPreparado = {
  clave: string; // "nroSolicitud|posicion"
  nroSolicitud: string;
  posicion: string;
  codPap: string;
  nombreMaterial: string;
  esEquipo: boolean;
  cantSap: number;
  cantidad: number;
  serie?: string;
  rutaImagen: string;
  nombreFoto: string;
  observacion?: string;
  site: string;
  esSistemaNuevo: boolean;
  preparadoEn: string;
};

export const claveLinea = (nroSolicitud: string, posicion: string) => `${nroSolicitud}|${posicion}`;

/** Una línea está completa si tiene todo lo obligatorio: foto, cantidad válida y, en equipos, la serie. */
export function faltantes(i: ItemPreparado): string[] {
  const f: string[] = [];
  if (!i.rutaImagen) f.push("foto");
  if (i.esEquipo && !(i.serie ?? "").trim()) f.push("serie");
  if (!(i.cantidad > 0) || i.cantidad > i.cantSap) f.push("cantidad");
  return f;
}

type Contexto = {
  items: ItemPreparado[];
  obtener: (clave: string) => ItemPreparado | undefined;
  agregar: (item: ItemPreparado) => void;
  quitar: (clave: string) => void;
  limpiar: () => void;
};

const Ctx = createContext<Contexto | null>(null);
const PREFIJO = "cjerp.mobile.logistica.preparados.";

function leer(llave: string): ItemPreparado[] {
  try {
    const texto = localStorage.getItem(llave);
    const v = texto ? (JSON.parse(texto) as unknown) : [];
    return Array.isArray(v) ? (v as ItemPreparado[]) : [];
  } catch {
    return [];
  }
}

function guardar(llave: string, items: ItemPreparado[]) {
  try {
    localStorage.setItem(llave, JSON.stringify(items));
  } catch {
    /* sin almacenamiento: queda solo en memoria */
  }
}

export function PreparadosProvider({ children }: { children: ReactNode }) {
  const { user } = useSession();
  const llave = user?.idUsuario ? PREFIJO + user.idUsuario.toUpperCase() : "";
  const [items, setItems] = useState<ItemPreparado[]>(() => (llave ? leer(llave) : []));
  const ref = useRef(items);

  // Al cambiar de usuario se carga lo suyo (no se mezcla con lo de otro).
  useEffect(() => {
    const cargados = llave ? leer(llave) : [];
    ref.current = cargados;
    setItems(cargados);
  }, [llave]);

  const aplicar = useCallback(
    (siguientes: ItemPreparado[]) => {
      ref.current = siguientes;
      setItems(siguientes);
      if (llave) guardar(llave, siguientes);
    },
    [llave],
  );

  const valor = useMemo<Contexto>(
    () => ({
      items,
      obtener: (clave) => items.find((i) => i.clave === clave),
      agregar: (item) => aplicar([...ref.current.filter((i) => i.clave !== item.clave), item]),
      quitar: (clave) => aplicar(ref.current.filter((i) => i.clave !== clave)),
      limpiar: () => aplicar([]),
    }),
    [items, aplicar],
  );

  return <Ctx.Provider value={valor}>{children}</Ctx.Provider>;
}

export function usePreparados(): Contexto {
  const c = useContext(Ctx);
  if (!c) throw new Error("usePreparados debe usarse dentro de PreparadosProvider.");
  return c;
}
