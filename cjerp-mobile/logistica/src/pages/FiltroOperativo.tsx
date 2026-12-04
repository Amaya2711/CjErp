import { useEffect, useMemo, useRef, useState } from "react";
import { getErrorMessage } from "@cjerp/shared";
import { listarFiltros, type FiltroRelacion } from "../api/despachosApi";

/** Etiqueta igual a la del FiltroOperativoLookup del ERP web: Cliente - Proyecto - IdSite - Site - Nro. interno. */
export function etiquetaFiltro(f?: FiltroRelacion | null): string {
  if (!f) return "";
  return [f.nombreCliente, f.nombreProyecto, f.idSite, f.nombreSite, f.nroInterno ? String(f.nroInterno) : ""]
    .map((x) => (x ?? "").toString().trim())
    .filter(Boolean)
    .join(" - ");
}

// El catálogo (~4.000 relaciones) se baja una vez por sesión de la app, como el ERP web (que también lo guarda en memoria).
let catalogo: FiltroRelacion[] | null = null;
let pendiente: Promise<FiltroRelacion[]> | null = null;
function cargarCatalogo(cargador: () => Promise<FiltroRelacion[]>): Promise<FiltroRelacion[]> {
  if (catalogo) return Promise.resolve(catalogo);
  pendiente ??= cargador()
    .then((d) => (catalogo = Array.isArray(d) ? d : []))
    .finally(() => (pendiente = null));
  return pendiente;
}

const MAX_RESULTADOS = 30;

type Props = {
  value: FiltroRelacion | null;
  onChange: (valor: FiltroRelacion | null) => void;
  disabled?: boolean;
  /** De dónde bajar el catálogo (cada etapa lo pide con el permiso de su menú). Por defecto, el de despachos. */
  cargar?: () => Promise<FiltroRelacion[]>;
};

/**
 * Filtro Cliente-proyecto-site: mismo comportamiento que FiltroOperativoLookup del ERP web (caja de búsqueda; cada palabra escrita debe estar
 * en la etiqueta), sin Tipo de trabajo / OT / Tarea (como en x Campo). Elegir una relación filtra los despachos por cliente, proyecto y site.
 */
export default function FiltroOperativo({ value, onChange, disabled, cargar = listarFiltros }: Props) {
  const [lista, setLista] = useState<FiltroRelacion[]>(catalogo ?? []);
  const [cargando, setCargando] = useState(catalogo === null);
  const [error, setError] = useState("");
  const [texto, setTexto] = useState("");
  const [abierto, setAbierto] = useState(false);
  const cajaRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelado = false;
    cargarCatalogo(cargar)
      .then((d) => !cancelado && setLista(d))
      .catch((e) => !cancelado && setError(getErrorMessage(e, "No se pudo cargar el filtro.")))
      .finally(() => !cancelado && setCargando(false));
    return () => {
      cancelado = true;
    };
  }, [cargar]);

  // Cerrar la lista al tocar fuera.
  useEffect(() => {
    const fuera = (e: Event) => {
      if (cajaRef.current && !cajaRef.current.contains(e.target as Node)) setAbierto(false);
    };
    document.addEventListener("pointerdown", fuera);
    return () => document.removeEventListener("pointerdown", fuera);
  }, []);

  const resultados = useMemo(() => {
    const palabras = texto.toLowerCase().split(/\s+/).filter(Boolean);
    const filtradas = palabras.length === 0 ? lista : lista.filter((f) => {
      const et = etiquetaFiltro(f).toLowerCase();
      return palabras.every((p) => et.includes(p));
    });
    return filtradas.slice(0, MAX_RESULTADOS);
  }, [lista, texto]);

  function elegir(f: FiltroRelacion) {
    onChange(f);
    setTexto("");
    setAbierto(false);
  }

  return (
    <div className="filtro-op" ref={cajaRef}>
      <span className="filtro-op-titulo">Cliente - proyecto - site</span>
      {value ? (
        <div className="validador-elegido">
          <span>
            <small>Filtrando por</small>
            <strong>{etiquetaFiltro(value)}</strong>
          </span>
          <button type="button" className="sec" disabled={disabled} onClick={() => onChange(null)} aria-label="Quitar filtro">
            Quitar
          </button>
        </div>
      ) : (
        <>
          <input
            value={texto}
            onChange={(e) => {
              setTexto(e.target.value);
              setAbierto(true);
            }}
            onFocus={() => setAbierto(true)}
            placeholder={cargando ? "Cargando filtros…" : "Escriba cliente, proyecto o site"}
            autoComplete="off"
            disabled={disabled || cargando}
          />
          {abierto && !cargando && (
            <ul className="opciones filtro-op-lista" role="listbox">
              {resultados.map((f) => (
                <li key={f.filtroKey}>
                  <button type="button" className="sec" role="option" onClick={() => elegir(f)}>
                    {etiquetaFiltro(f)}
                  </button>
                </li>
              ))}
              {resultados.length === 0 && <li><small>Sin resultados.</small></li>}
              {resultados.length === MAX_RESULTADOS && <li><small>Escriba más para acotar la lista.</small></li>}
            </ul>
          )}
        </>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}
