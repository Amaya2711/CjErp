import { useEffect, useRef, useState } from "react";
import { crearAgenciaDespacho, listarAgenciasDespacho, subirImagenDespacho } from "../../../../../api/logisticaDespachoService";
import type { DespachoAgencia, TipoImagenDespacho } from "../../../../../models/logisticaDespacho";
import { getHttpErrorMessage } from "../../../../../utils/httpError";
import { ingresoStyles as styles } from "../ingreso/ingresoComun";
import { estilosPanel, reducirImagen } from "./despachoUtil";

export type FotoSubida = { ruta: string; nombre: string };

/** Foto general de un registro (guía del envío, guía de retorno, foto del recojo): se sube a SharePoint y el padre guarda su ruta. */
export function FotoGeneral({
  tipo,
  valor,
  onChange,
  etiqueta,
  nroGuia,
  requiereGuia,
  disabled,
}: {
  tipo: TipoImagenDespacho;
  valor: FotoSubida | null;
  onChange: (foto: FotoSubida | null) => void;
  etiqueta: string;
  /** Número de guía que nombra el archivo (guía y excedente). */
  nroGuia?: string;
  /** Si es true, no se puede subir hasta tener el número de guía. */
  requiereGuia?: boolean;
  disabled?: boolean;
}) {
  const [subiendo, setSubiendo] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const sinGuia = Boolean(requiereGuia) && !(nroGuia ?? "").trim();

  async function subir(archivo: File | undefined) {
    if (!archivo) return;
    setError("");
    setSubiendo(true);
    try {
      const r = await subirImagenDespacho(await reducirImagen(archivo), tipo, { nroGuia: nroGuia?.trim() });
      onChange({ ruta: r.storagePath, nombre: r.fileName });
    } catch (err) {
      setError(getHttpErrorMessage(err, "No se pudo subir la imagen."));
    } finally {
      setSubiendo(false);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <>
      <input ref={input} type="file" accept="image/*" hidden onChange={(e) => void subir(e.target.files?.[0])} />
      <button
        type="button"
        disabled={disabled || subiendo || sinGuia}
        title={sinGuia ? "Ingrese primero el número de guía" : undefined}
        onClick={() => input.current?.click()}
        style={styles.secondary}
      >
        {subiendo ? "Subiendo…" : valor ? `Cambiar ${etiqueta}` : etiqueta}
      </button>
      {valor && <span style={{ fontSize: 12, color: "#047857" }}>✔ {valor.nombre}</span>}
      {error && <span role="alert" style={{ color: "#991B1B", fontSize: 12 }}>{error}</span>}
    </>
  );
}

/** Selector de agencia con alta de una agencia nueva (nombre y RUC de 11 dígitos; el servidor rechaza repetidos). */
export function SelectorAgencia({
  idAgencia,
  onChange,
  disabled,
  rucObligatorio,
}: {
  idAgencia: number | null;
  onChange: (id: number | null) => void;
  disabled?: boolean;
  rucObligatorio?: boolean;
}) {
  const [agencias, setAgencias] = useState<DespachoAgencia[]>([]);
  const [error, setError] = useState("");
  const [nueva, setNueva] = useState(false);
  const [nombre, setNombre] = useState("");
  const [ruc, setRuc] = useState("");
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    let cancelado = false;
    listarAgenciasDespacho()
      .then((a) => !cancelado && setAgencias(a))
      .catch((err) => !cancelado && setError(getHttpErrorMessage(err, "No se pudieron cargar las agencias.")));
    return () => {
      cancelado = true;
    };
  }, []);

  const [texto, setTexto] = useState("");
  const [abierto, setAbierto] = useState(false);
  const etiqueta = (a: DespachoAgencia) => `${a.nombre}${a.ruc ? ` (${a.ruc})` : ""}`;
  const elegir = (a: DespachoAgencia) => {
    setTexto(etiqueta(a));
    setAbierto(false);
    onChange(a.idAgencia);
  };
  const buscado = texto.trim().toLowerCase();
  const coincidencias = agencias.filter((a) => etiqueta(a).toLowerCase().includes(buscado)).slice(0, 50);

  const nombreValido = nombre.trim().length > 0;
  const rucValido = rucObligatorio ? /^\d{11}$/.test(ruc) : ruc === "" || /^\d{11}$/.test(ruc);

  async function crear() {
    setGuardando(true);
    setError("");
    try {
      const a = await crearAgenciaDespacho(nombre.trim(), ruc);
      setAgencias((lista) => [...lista.filter((x) => x.idAgencia !== a.idAgencia), a].sort((x, y) => x.nombre.localeCompare(y.nombre)));
      elegir(a);
      setNueva(false);
      setNombre("");
      setRuc("");
    } catch (err) {
      setError(getHttpErrorMessage(err, "No se pudo crear la agencia."));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <div style={estilosPanel.fila}>
      <label style={{ ...estilosPanel.campo, position: "relative" }}>
        Agencia (escriba para buscar)
        <input
          value={texto}
          disabled={disabled}
          placeholder="Nombre o RUC de la agencia…"
          autoComplete="off"
          onFocus={() => setAbierto(true)}
          onBlur={() => window.setTimeout(() => setAbierto(false), 150)}
          onChange={(e) => {
            setTexto(e.target.value);
            setAbierto(true);
            // Al escribir se descarta la agencia elegida hasta que se elija otra de la lista.
            if (idAgencia !== null) onChange(null);
          }}
          style={{ ...styles.input, minWidth: 260 }}
        />
        {abierto && !disabled && (
          <ul style={{ position: "absolute", top: "100%", left: 0, right: 0, zIndex: 50, margin: 0, padding: 0, listStyle: "none", background: "#fff", border: "1px solid #CBD5E1", borderRadius: 8, maxHeight: 220, overflowY: "auto", boxShadow: "0 6px 16px rgba(0,0,0,0.12)" }}>
            {coincidencias.length === 0 && <li style={{ padding: "6px 10px", color: "#94A3B8" }}>Sin coincidencias</li>}
            {coincidencias.map((a) => (
              <li
                key={a.idAgencia}
                onMouseDown={(e) => {
                  e.preventDefault();
                  elegir(a);
                }}
                style={{ padding: "6px 10px", cursor: "pointer", color: "#0F172A", background: a.idAgencia === idAgencia ? "#E0F2FE" : undefined }}
              >
                {etiqueta(a)}
              </li>
            ))}
          </ul>
        )}
      </label>
      <button type="button" disabled={disabled} onClick={() => setNueva((v) => !v)} style={styles.secondary}>
        {nueva ? "Cancelar agencia nueva" : "Agencia nueva"}
      </button>
      {nueva && (
        <>
          <label style={estilosPanel.campo}>
            Nombre
            <input value={nombre} maxLength={100} onChange={(e) => setNombre(e.target.value)} style={{ ...styles.input, width: 200 }} />
          </label>
          <label style={estilosPanel.campo}>
            RUC {rucObligatorio ? "" : "(opcional)"}
            <input value={ruc} maxLength={11} inputMode="numeric" onChange={(e) => setRuc(e.target.value.replace(/\D/g, "").slice(0, 11))} style={{ ...styles.input, width: 120 }} />
          </label>
          <button type="button" disabled={guardando || !nombreValido || !rucValido} onClick={() => void crear()} style={styles.primary}>
            {guardando ? "Creando…" : "Crear"}
          </button>
        </>
      )}
      {error && <span role="alert" style={{ color: "#991B1B", fontSize: 12 }}>{error}</span>}
    </div>
  );
}
