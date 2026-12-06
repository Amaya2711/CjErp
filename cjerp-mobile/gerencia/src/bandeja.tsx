import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import { getErrorMessage } from "@cjerp/shared";
import { listarAprobar, listarFicticio, listarHormiga, listarReaprobar, type Bandeja, type ListaPagos, type Pago } from "./api/gerenciaApi";
import { haceDiasIso, hoyIso } from "./pages/formatos";

export const clavePago = (p: Pick<Pago, "correlativo" | "idSite">) => `${p.correlativo}|${p.idSite}`;

type Estado = {
  lista: ListaPagos | null;
  cargando: boolean;
  error: string;
  /** Claves (correlativo|idSite) de los recibos marcados con el checkbox. */
  seleccion: Set<string>;
};

const vacio = (): Estado => ({ lista: null, cargando: false, error: "", seleccion: new Set() });

export type FiltroFechas = { desde: string; hasta: string };

type Ctx = {
  estado: (b: Bandeja) => Estado;
  /** Filtro de fechas de APROBAR (las demás bandejas no se acotan por fechas, igual que la web). */
  fechas: FiltroFechas;
  setFechas: (f: FiltroFechas) => void;
  cargar: (b: Bandeja) => Promise<void>;
  alternar: (b: Bandeja, p: Pago) => void;
  seleccionar: (b: Bandeja, pagos: Pago[]) => void;
  limpiarSeleccion: (b: Bandeja) => void;
  /** Quita de la lista local los recibos ya procesados (el servidor ya cambió su estado). */
  quitar: (b: Bandeja, claves: string[]) => void;
  buscar: (b: Bandeja, correlativo: number) => Pago | undefined;
};

const BandejaContext = createContext<Ctx | null>(null);

/**
 * Estado de las bandejas APROBAR y RE-APROBAR: la lista (se conserva al entrar al detalle y volver) y la selección.
 * Solo guarda lo que devuelve el servidor; no calcula nada de negocio.
 */
export function BandejaProvider({ children }: { children: ReactNode }) {
  const [estados, setEstados] = useState<Record<Bandeja, Estado>>({ aprobar: vacio(), reaprobar: vacio(), hormiga: vacio(), ficticio: vacio() });
  // Por defecto, el último mes (como la pantalla web): evita traer todo el histórico pendiente.
  const [fechas, setFechas] = useState<FiltroFechas>({ desde: haceDiasIso(30), hasta: hoyIso() });
  const fechasRef = useRef(fechas);
  fechasRef.current = fechas;
  // Evita que una respuesta lenta pise a una más nueva de la misma bandeja.
  const ticket = useRef<Record<Bandeja, number>>({ aprobar: 0, reaprobar: 0, hormiga: 0, ficticio: 0 });

  const parcial = useCallback((b: Bandeja, cambios: Partial<Estado> | ((e: Estado) => Partial<Estado>)) => {
    setEstados((prev) => ({ ...prev, [b]: { ...prev[b], ...(typeof cambios === "function" ? cambios(prev[b]) : cambios) } }));
  }, []);

  const cargar = useCallback(
    async (b: Bandeja) => {
      const mio = ++ticket.current[b];
      parcial(b, { cargando: true, error: "" });
      try {
        const lista =
          b === "aprobar"
            ? await listarAprobar(fechasRef.current.desde || undefined, fechasRef.current.hasta || undefined)
            : b === "reaprobar"
              ? await listarReaprobar()
              : b === "hormiga"
                ? await listarHormiga()
                : await listarFicticio();
        if (mio !== ticket.current[b]) return;
        // Solo se conservan marcados los que siguen en la lista.
        parcial(b, (e) => {
          const vigentes = new Set(lista.items.map(clavePago));
          return { lista, cargando: false, seleccion: new Set([...e.seleccion].filter((k) => vigentes.has(k))) };
        });
      } catch (err) {
        if (mio !== ticket.current[b]) return;
        parcial(b, { cargando: false, error: getErrorMessage(err, "No se pudo cargar la bandeja.") });
      }
    },
    [parcial],
  );

  const valor = useMemo<Ctx>(
    () => ({
      estado: (b) => estados[b],
      fechas,
      setFechas,
      cargar,
      alternar: (b, p) =>
        parcial(b, (e) => {
          const s = new Set(e.seleccion);
          const k = clavePago(p);
          if (s.has(k)) s.delete(k);
          else s.add(k);
          return { seleccion: s };
        }),
      seleccionar: (b, pagos) => parcial(b, { seleccion: new Set(pagos.map(clavePago)) }),
      limpiarSeleccion: (b) => parcial(b, { seleccion: new Set() }),
      quitar: (b, claves) =>
        parcial(b, (e) => {
          const fuera = new Set(claves);
          const items = (e.lista?.items ?? []).filter((p) => !fuera.has(clavePago(p)));
          const seleccion = new Set([...e.seleccion].filter((k) => !fuera.has(k)));
          return { seleccion, lista: e.lista ? { ...e.lista, items, total: items.length } : e.lista };
        }),
      buscar: (b, correlativo) => estados[b].lista?.items.find((p) => p.correlativo === correlativo),
    }),
    [estados, fechas, cargar, parcial],
  );

  return <BandejaContext.Provider value={valor}>{children}</BandejaContext.Provider>;
}

export function useBandeja() {
  const ctx = useContext(BandejaContext);
  if (!ctx) throw new Error("useBandeja debe usarse dentro de BandejaProvider.");
  return ctx;
}
