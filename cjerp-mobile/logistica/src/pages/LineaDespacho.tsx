import { useEffect, useRef, useState } from "react";
import { getErrorMessage } from "@cjerp/shared";
import {
  listarSeries,
  rechazar,
  reducirImagen,
  subirImagen,
  type DespachoLinea,
  type DespachoSerie,
} from "../api/despachosApi";
import { claveLinea, usePreparados } from "../preparados";
import EscanerSerie from "./EscanerSerie";

type Props = { linea: DespachoLinea; onListo: (mensaje: string) => void };

/**
 * Una línea por despachar. «Agregar al resumen» NO despacha: la deja preparada en la pestaña Resumen, donde se autoriza con el validador.
 * Las reglas las valida el backend; aquí solo se evita preparar lo que seguro será rechazado.
 */
export default function LineaDespacho({ linea, onListo }: Props) {
  const { obtener, agregar, quitar } = usePreparados();
  const preparado = obtener(claveLinea(linea.nroSolicitud, linea.posicion));
  const [serie, setSerie] = useState(linea.serie ?? "");
  const [series, setSeries] = useState<DespachoSerie[]>([]);
  const [cantidad, setCantidad] = useState(String(linea.cantSap));
  const [observacion, setObservacion] = useState(linea.observacion ?? "");
  const [foto, setFoto] = useState<{ ruta: string; nombre: string } | null>(
    linea.rutaImagen ? { ruta: linea.rutaImagen, nombre: "Imagen registrada" } : null,
  );
  const [motivo, setMotivo] = useState("");
  const [rechazando, setRechazando] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const inputFoto = useRef<HTMLInputElement>(null);
  const [escaneando, setEscaneando] = useState(false);
  const inputSerie = useRef<HTMLInputElement>(null);
  // Miniatura de la foto recién tomada (la imagen guardada en SharePoint no se descarga aquí).
  const [vistaPrevia, setVistaPrevia] = useState<string | null>(null);
  useEffect(() => () => { if (vistaPrevia) URL.revokeObjectURL(vistaPrevia); }, [vistaPrevia]);

  // Equipos: series libres del material (el backend vuelve a validarlas al despachar).
  useEffect(() => {
    if (!linea.esEquipo || !linea.codPap) return;
    const t = window.setTimeout(() => {
      listarSeries(linea.codPap!, serie)
        .then(setSeries)
        .catch(() => setSeries([]));
    }, 300);
    return () => window.clearTimeout(t);
  }, [linea.codPap, linea.esEquipo, serie]);

  const cantidadNum = Number(cantidad);
  const cantidadValida = linea.esEquipo || (cantidadNum > 0 && cantidadNum <= linea.cantSap);
  const puedePreparar = !busy && !!foto && cantidadValida && (!linea.esEquipo || serie.trim().length > 0);

  async function onFoto(archivo: File | undefined) {
    if (!archivo) return;
    setError("");
    setBusy(true);
    try {
      const reducida = await reducirImagen(archivo);
      const r = await subirImagen(reducida, linea.nroSolicitud, linea.codPap ?? "", linea.posicion);
      setFoto({ ruta: r.storagePath, nombre: r.fileName });
      setVistaPrevia(URL.createObjectURL(reducida));
    } catch (e) {
      setError(getErrorMessage(e, "No se pudo subir la imagen."));
    } finally {
      setBusy(false);
    }
  }

  function onPreparar() {
    if (!foto) return;
    setError("");
    agregar({
      clave: claveLinea(linea.nroSolicitud, linea.posicion),
      nroSolicitud: linea.nroSolicitud,
      posicion: linea.posicion,
      codPap: linea.codPap ?? "",
      nombreMaterial: linea.nombreMaterial || linea.codPap || "",
      esEquipo: linea.esEquipo,
      cantSap: linea.cantSap,
      cantidad: linea.esEquipo ? linea.cantSap : cantidadNum,
      serie: linea.esEquipo ? serie.trim() : undefined,
      rutaImagen: foto.ruta,
      nombreFoto: foto.nombre,
      observacion: observacion.trim() || undefined,
      site: `${linea.idSite ?? ""} ${linea.nombreSite ?? ""}`.trim(),
      esSistemaNuevo: linea.esSistemaNuevo,
      preparadoEn: new Date().toISOString(),
    });
    onListo("Línea agregada al resumen. Autorícela en la pestaña Resumen.");
  }

  async function onRechazar() {
    setError("");
    setBusy(true);
    try {
      await rechazar([{ nroSolicitud: linea.nroSolicitud, posicion: linea.posicion }], motivo.trim());
      onListo("Línea rechazada.");
    } catch (e) {
      setError(getErrorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  // Ya está en el resumen: se muestra lo preparado; para cambiarlo se quita del resumen y se vuelve a preparar.
  if (preparado) {
    return (
      <div className="linea preparada">
        <div className="linea-cab">
          <strong>{linea.nombreMaterial || linea.codPap}</strong>
          <span className="chip chip-ok">✔ En el resumen</span>
        </div>
        <small>Cód. {linea.codPap} · pos. {linea.posicion}</small>
        {preparado.serie && <small>Serie: {preparado.serie}</small>}
        {!linea.esEquipo && <small>Cantidad: {preparado.cantidad} de {preparado.cantSap}</small>}
        {preparado.observacion && <small>Observación: {preparado.observacion}</small>}
        <small>Foto: {preparado.nombreFoto}</small>
        <button type="button" className="sec" onClick={() => quitar(preparado.clave)}>
          Quitar del resumen para editar
        </button>
      </div>
    );
  }

  // Sistema nuevo o antiguo (esSistemaNuevo) es solo referencia: ambos se operan igual desde aquí.
  return (
    <div className="linea">
      <div className="linea-cab">
        <strong>{linea.nombreMaterial || linea.codPap}</strong>
        <span className="chip">{linea.esEquipo ? "Equipo" : "Material"} · pedido {linea.cantSap}</span>
      </div>
      <small>Cód. {linea.codPap} · pos. {linea.posicion}</small>
      {!linea.esEquipo && <small>Material sin serie: solo equipos (código 40) llevan serie.</small>}

      {linea.esEquipo ? (
        <label>
          Serie
          <span className="clave">
            <input
              ref={inputSerie}
              list={`series-${linea.nroSolicitud}-${linea.posicion}`}
              value={serie}
              onChange={(e) => setSerie(e.target.value)}
              placeholder="Digite, elija o escanee la serie"
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck={false}
            />
            <button type="button" className="sec ver" disabled={busy} onClick={() => setEscaneando(true)} aria-label="Escanear serie">
              Escanear
            </button>
          </span>
          <datalist id={`series-${linea.nroSolicitud}-${linea.posicion}`}>
            {series.map((s) => (
              <option key={s.serie} value={s.serie} />
            ))}
          </datalist>
          {serie.trim() && series.length > 0 && !series.some((s) => s.serie.toUpperCase() === serie.trim().toUpperCase()) && (
            <small>Esta serie no está entre las libres de este material; el servidor la validará al despachar.</small>
          )}
        </label>
      ) : (
        <label>
          Cantidad a despachar (máx. {linea.cantSap})
          <input type="number" inputMode="decimal" min={0} max={linea.cantSap} value={cantidad} onChange={(e) => setCantidad(e.target.value)} />
          {cantidadNum > 0 && cantidadNum < linea.cantSap && (
            <small>La diferencia ({linea.cantSap - cantidadNum}) volverá a Disponible.</small>
          )}
        </label>
      )}

      <div className="foto">
        <input
          ref={inputFoto}
          type="file"
          accept="image/*"
          capture="environment"
          hidden
          onChange={(e) => void onFoto(e.target.files?.[0])}
        />
        <button type="button" className="sec" disabled={busy} onClick={() => inputFoto.current?.click()}>
          {foto ? "Cambiar foto" : "Tomar foto (obligatoria)"}
        </button>
        {foto && <small>✔ {foto.nombre}</small>}
        {vistaPrevia && <img className="miniatura" src={vistaPrevia} alt="Foto del despacho" />}
      </div>

      <label>
        Observación
        <textarea value={observacion} onChange={(e) => setObservacion(e.target.value)} rows={2} maxLength={500} placeholder="Opcional" />
      </label>

      {escaneando && (
        <EscanerSerie
          onLeido={(valor) => {
            setSerie(valor.trim().toUpperCase());
            setEscaneando(false);
          }}
          onCerrar={() => setEscaneando(false)}
          onManual={() => {
            setEscaneando(false);
            window.setTimeout(() => inputSerie.current?.focus(), 50);
          }}
        />
      )}

      {error && <p className="error" role="alert">{error}</p>}

      {!rechazando ? (
        <div className="acciones">
          <button type="button" disabled={!puedePreparar} onClick={onPreparar}>
            {busy ? "Procesando…" : "Agregar al resumen"}
          </button>
          <button type="button" className="peligro" disabled={busy} onClick={() => setRechazando(true)}>
            Rechazar
          </button>
        </div>
      ) : (
        <div className="rechazo">
          <label>
            Motivo del rechazo (obligatorio)
            <input value={motivo} onChange={(e) => setMotivo(e.target.value)} autoFocus />
          </label>
          <div className="acciones">
            <button type="button" className="peligro" disabled={busy || motivo.trim().length === 0} onClick={() => void onRechazar()}>
              Confirmar rechazo
            </button>
            <button type="button" className="sec" disabled={busy} onClick={() => setRechazando(false)}>
              Cancelar
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
