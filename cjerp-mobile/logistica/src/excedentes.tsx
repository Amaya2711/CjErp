import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useSession } from "@cjerp/shared";
import type { ItemEnvio } from "./enviados";

/**
 * Líneas "preparadas" para registrar su EXCEDENTE: se eligen en la pestaña Excedente y se registran con la guía de retorno en la pestaña Resumen.
 * Viven en el celular (localStorage, por usuario): no se envía nada hasta registrar.
 */
export type ItemExcedente = ItemEnvio;

/** Foto de excedente de una línea (ya subida a SharePoint; se guarda la ruta). */
export type FotoExcedente = { ruta: string; nombre: string };

type Contexto = {
  items: ItemExcedente[];
  /** Fotos por clave de línea; se cargan en la pestaña Excedente y se ven en Resumen. */
  fotos: Record<string, FotoExcedente>;
  /** `vista` = URL local (blob) de la foto recién tomada, para mostrarla sin volver a descargarla; no se guarda en el celular. */
  guardarFoto: (clave: string, foto: FotoExcedente, vista?: string) => void;
  vistas: Record<string, string>;
  obtener: (clave: string) => ItemExcedente | undefined;
  agregar: (nuevos: ItemExcedente[]) => void;
  quitar: (clave: string) => void;
  limpiar: () => void;
};

const Ctx = createContext<Contexto | null>(null);
const PREFIJO = "cjerp.mobile.logistica.excedentes.";

function leer(llave: string): ItemExcedente[] {
  try {
    const texto = localStorage.getItem(llave);
    const v = texto ? (JSON.parse(texto) as unknown) : [];
    return Array.isArray(v) ? (v as ItemExcedente[]) : [];
  } catch {
    return [];
  }
}

function leerFotos(llave: string): Record<string, FotoExcedente> {
  try {
    const texto = localStorage.getItem(llave);
    const v = texto ? (JSON.parse(texto) as unknown) : {};
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, FotoExcedente>) : {};
  } catch {
    return {};
  }
}

function guardarFotos(llave: string, fotos: Record<string, FotoExcedente>) {
  try {
    localStorage.setItem(llave, JSON.stringify(fotos));
  } catch {
    /* sin almacenamiento */
  }
}

function guardar(llave: string, items: ItemExcedente[]) {
  try {
    localStorage.setItem(llave, JSON.stringify(items));
  } catch {
    /* sin almacenamiento: queda solo en memoria */
  }
}

export function ExcedentesProvider({ children }: { children: ReactNode }) {
  const { user } = useSession();
  const llave = user?.idUsuario ? PREFIJO + user.idUsuario.toUpperCase() : "";
  const [items, setItems] = useState<ItemExcedente[]>(() => (llave ? leer(llave) : []));
  const llaveFotos = llave ? `${llave}.fotos` : "";
  const [fotos, setFotos] = useState<Record<string, FotoExcedente>>(() => (llaveFotos ? leerFotos(llaveFotos) : {}));
  const refFotos = useRef(fotos);
  const [vistas, setVistas] = useState<Record<string, string>>({});
  const ref = useRef(items);

  // Al cambiar de usuario se carga lo suyo (no se mezcla con lo de otro).
  useEffect(() => {
    const cargados = llave ? leer(llave) : [];
    ref.current = cargados;
    setItems(cargados);
    const f = llaveFotos ? leerFotos(llaveFotos) : {};
    refFotos.current = f;
    setFotos(f);
  }, [llave, llaveFotos]);

  const aplicar = useCallback(
    (siguientes: ItemExcedente[]) => {
      ref.current = siguientes;
      setItems(siguientes);
      if (llave) guardar(llave, siguientes);
    },
    [llave],
  );

  const valor = useMemo<Contexto>(
    () => ({
      items,
      fotos,
      vistas,
      guardarFoto: (clave, foto, vista) => {
        if (vista) setVistas((v) => {
          if (v[clave]) URL.revokeObjectURL(v[clave]);
          return { ...v, [clave]: vista };
        });
        const sig = { ...refFotos.current, [clave]: foto };
        refFotos.current = sig;
        setFotos(sig);
        if (llaveFotos) guardarFotos(llaveFotos, sig);
      },
      obtener: (clave) => items.find((i) => i.clave === clave),
      agregar: (nuevos) => {
        const claves = new Set(nuevos.map((n) => n.clave));
        aplicar([...ref.current.filter((i) => !claves.has(i.clave)), ...nuevos]);
      },
      quitar: (clave) => aplicar(ref.current.filter((i) => i.clave !== clave)),
      limpiar: () => {
        aplicar([]);
        refFotos.current = {};
        setFotos({});
        setVistas((v) => {
          Object.values(v).forEach((u) => URL.revokeObjectURL(u));
          return {};
        });
        if (llaveFotos) guardarFotos(llaveFotos, {});
      },
    }),
    [items, fotos, vistas, aplicar, llaveFotos],
  );

  return <Ctx.Provider value={valor}>{children}</Ctx.Provider>;
}

export function useExcedentes(): Contexto {
  const c = useContext(Ctx);
  if (!c) throw new Error("useExcedentes debe usarse dentro de ExcedentesProvider.");
  return c;
}
