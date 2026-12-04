import { useEffect, useMemo, useRef, useState } from "react";
import type { Agencia } from "../api/enviosApi";

const MAX_RESULTADOS = 30;

/** Minúsculas y sin tildes, para que «peru» encuentre «PERÚ». */
const normalizar = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

type Props = {
  agencias: Agencia[];
  /** Id de la agencia elegida ("" = ninguna). */
  value: string;
  onChange: (idAgencia: string) => void;
  disabled?: boolean;
};

/** Selector de agencia con búsqueda: se escribe parte del nombre (o del RUC) y la lista se va filtrando; cada palabra escrita debe estar en el nombre. */
export default function BuscadorAgencia({ agencias, value, onChange, disabled }: Props) {
  const [texto, setTexto] = useState("");
  const [abierto, setAbierto] = useState(false);
  const cajaRef = useRef<HTMLDivElement>(null);

  // Cerrar la lista al tocar fuera.
  useEffect(() => {
    const fuera = (e: Event) => {
      if (cajaRef.current && !cajaRef.current.contains(e.target as Node)) setAbierto(false);
    };
    document.addEventListener("pointerdown", fuera);
    return () => document.removeEventListener("pointerdown", fuera);
  }, []);

  const elegida = agencias.find((a) => String(a.idAgencia) === value) ?? null;

  const resultados = useMemo(() => {
    const palabras = normalizar(texto).split(/\s+/).filter(Boolean);
    const filtradas =
      palabras.length === 0
        ? agencias
        : agencias.filter((a) => {
            const base = normalizar(`${a.nombre} ${a.ruc ?? ""}`);
            return palabras.every((p) => base.includes(p));
          });
    return filtradas;
  }, [agencias, texto]);

  if (elegida) {
    return (
      <div className="validador-elegido">
        <span>
          <small>Agencia</small>
          <strong>{elegida.nombre}</strong>
          {elegida.ruc && elegida.ruc.length === 11 && <small>RUC {elegida.ruc}</small>}
        </span>
        <button type="button" className="sec" disabled={disabled} onClick={() => onChange("")}>
          Cambiar
        </button>
      </div>
    );
  }

  return (
    <div className="filtro-op" ref={cajaRef}>
      <input
        value={texto}
        onChange={(e) => {
          setTexto(e.target.value);
          setAbierto(true);
        }}
        onFocus={() => setAbierto(true)}
        placeholder="Escriba el nombre de la agencia"
        autoComplete="off"
        disabled={disabled}
      />
      {abierto && (
        <ul className="opciones filtro-op-lista" role="listbox">
          {resultados.slice(0, MAX_RESULTADOS).map((a) => (
            <li key={a.idAgencia}>
              <button
                type="button"
                className="sec"
                role="option"
                onClick={() => {
                  onChange(String(a.idAgencia));
                  setTexto("");
                  setAbierto(false);
                }}
              >
                {a.nombre}
                {a.ruc && a.ruc.length === 11 ? ` · ${a.ruc}` : ""}
              </button>
            </li>
          ))}
          {resultados.length === 0 && <li><small>Sin resultados. Si no está, créela con «Nueva agencia».</small></li>}
          {resultados.length > MAX_RESULTADOS && <li><small>Hay {resultados.length} coincidencias; escriba más para acotar.</small></li>}
        </ul>
      )}
    </div>
  );
}
