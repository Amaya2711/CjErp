import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { getErrorMessage, useSession } from "@cjerp/shared";
import { consultarRecojer, descargarImagenRecojer, reducirImagen, registrarRecojer, subirImagenRecojerGeneral } from "../api/recojerApi";
import { useRecojer } from "../recojer";
import { claveLinea } from "../preparados";
import VisorFoto from "./VisorFoto";

/** RECOJER · pestaña Resumen: lo preparado y la conformidad del recojo. Al registrar, las líneas pasan a 19 y el excedente vuelve al stock disponible. */
export default function RecojerResumenPage() {
  const { user } = useSession();
  const navigate = useNavigate();
  const { items, quitar, limpiar, fotos, vistas } = useRecojer();

  const [obsoletos, setObsoletos] = useState<Set<string>>(new Set());
  const [revisando, setRevisando] = useState(false);
  const [fotoVista, setFotoVista] = useState<{ ref: string; titulo: string; local?: string } | null>(null);
  const [fotoGeneral, setFotoGeneral] = useState<{ ruta: string; nombre: string } | null>(null);
  const [vistaGeneral, setVistaGeneral] = useState<string | null>(null);
  const inputFoto = useRef<HTMLInputElement>(null);
  const [observacion, setObservacion] = useState("");

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [exito, setExito] = useState("");

  useEffect(() => () => { if (vistaGeneral) URL.revokeObjectURL(vistaGeneral); }, [vistaGeneral]);

  // Revisa contra el servidor que cada línea preparada siga en recojo (otra persona pudo registrarla).
  const revisar = useCallback(async () => {
    const solicitudes = [...new Set(items.map((i) => i.nroSolicitud))];
    if (solicitudes.length === 0) {
      setObsoletos(new Set());
      return;
    }
    setRevisando(true);
    try {
      const pendientes = await consultarRecojer(solicitudes.join(","), null);
      const vigentes = new Set(pendientes.map((p) => claveLinea(p.nroSolicitud, p.posicion)));
      setObsoletos(new Set(items.filter((i) => !vigentes.has(i.clave)).map((i) => i.clave)));
    } catch (e) {
      setError(getErrorMessage(e));
    } finally {
      setRevisando(false);
    }
  }, [items]);

  useEffect(() => {
    void revisar();
    // Solo al entrar: el botón «Actualizar» vuelve a revisar.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const grupos = useMemo(() => {
    const mapa = new Map<string, typeof items>();
    for (const i of items) mapa.set(i.nroSolicitud, [...(mapa.get(i.nroSolicitud) ?? []), i]);
    return [...mapa.entries()];
  }, [items]);

  const faltan: string[] = [];
  if (items.length === 0) faltan.push("agregar líneas desde la pestaña Recojer");
  if (obsoletos.size > 0) faltan.push(`quitar ${obsoletos.size} línea(s) que ya no están pendientes de recojo`);
  const sinFotoPropia = items.filter((i) => !fotos[i.clave]).length;
  if (items.length > 0 && !fotoGeneral && sinFotoPropia > 0) faltan.push(`la foto del recojo de ${sinFotoPropia} línea(s) (en la pestaña Recojer) o una foto general`);
  const puedeRegistrar = faltan.length === 0 && !busy;

  async function onFotoGeneral(archivo: File | undefined) {
    if (!archivo) return;
    setError("");
    setBusy(true);
    try {
      const reducida = await reducirImagen(archivo);
      const r = await subirImagenRecojerGeneral(reducida);
      setFotoGeneral({ ruta: r.storagePath, nombre: r.fileName });
      setVistaGeneral(URL.createObjectURL(reducida));
    } catch (e) {
      setError(getErrorMessage(e, "No se pudo subir la foto del recojo."));
    } finally {
      setBusy(false);
    }
  }

  function quitarTodas() {
    if (!window.confirm(`¿Quitar las ${items.length} línea(s) del resumen?`)) return;
    limpiar();
    setObsoletos(new Set());
    setError("");
    setExito("");
  }

  async function onRegistrar() {
    if (!puedeRegistrar) return;
    if (!window.confirm(`¿Dar la conformidad del recojo de ${items.length} línea(s)? El excedente volverá al stock disponible.`)) return;
    setError("");
    setExito("");
    setBusy(true);
    try {
      const r = await registrarRecojer({
        items: items.map((i) => ({ nroSolicitud: i.nroSolicitud, posicion: i.posicion, imagen: fotos[i.clave]?.ruta })),
        observacion: observacion.trim() || undefined,
        imagenRecojo: fotoGeneral?.ruta,
      });
      limpiar();
      setObservacion("");
      setFotoGeneral(null);
      setVistaGeneral(null);
      setExito(`Recojo registrado: ${r.procesadas} línea(s) pasaron a «recojido» y volvieron al stock disponible.`);
    } catch (e) {
      setError(getErrorMessage(e, "No se pudo registrar el recojo."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="lista">
      <header className="barra">
        <div>
          <h1>Resumen de recojo</h1>
          <small>{user?.nombreEmpleado || user?.idUsuario}</small>
        </div>
        <button type="button" className="sec" disabled={revisando} onClick={() => void revisar()}>
          {revisando ? "Revisando…" : "Actualizar"}
        </button>
      </header>

      {exito && <p className="ok" role="status">{exito}</p>}
      {items.length === 0 && !exito && (
        <section className="card-grupo resumen">
          <p>No hay líneas preparadas. En la pestaña Recojer, abra una solicitud y pulse «Agregar al resumen».</p>
          <button type="button" onClick={() => navigate("/recojer")}>Ir a Recojer</button>
        </section>
      )}

      {items.length > 1 && (
        <button type="button" className="peligro" disabled={busy} onClick={quitarTodas}>
          Quitar todas ({items.length})
        </button>
      )}

      {grupos.map(([nro, lineas]) => (
        <section key={nro} className="card-grupo">
          <div className="grupo-cab sin-boton">
            <span>
              <strong>Solicitud {nro}</strong>
              <small>{lineas[0].site}</small>
            </span>
          </div>
          {lineas.map((i) => {
            const obsoleto = obsoletos.has(i.clave);
            return (
              <div key={i.clave} className={`linea${obsoleto ? " incompleta" : ""}`}>
                <div className="linea-cab">
                  <strong>{i.nombreMaterial}</strong>
                </div>
                <small>Cód. {i.codPap} · pos. {i.posicion}</small>
                {i.esEquipo ? <small>Serie: {i.serie || "—"}</small> : <small>Cantidad: {i.cantidad}</small>}
                {fotos[i.clave] ? <small>✔ Foto del recojo cargada</small> : <small>{fotoGeneral ? "Usará la foto general." : "Sin foto del recojo."}</small>}
                {obsoleto && <p className="error">Esta línea ya no está pendiente de recojo. Quítela del resumen.</p>}
                <div className="acciones">
                  {i.rutaImagen ? (
                    <button type="button" className="sec" onClick={() => setFotoVista({ ref: i.rutaImagen!, titulo: `${i.nombreMaterial || i.codPap} · pos. ${i.posicion}` })}>
                      Ver foto de despacho
                    </button>
                  ) : (
                    <small>Sin foto del despacho</small>
                  )}
                  {fotos[i.clave] && (
                    <button type="button" className="sec" onClick={() => setFotoVista({ ref: fotos[i.clave].ruta, local: vistas[i.clave], titulo: `Foto del recojo · ${i.nombreMaterial || i.codPap} · pos. ${i.posicion}` })}>
                      Ver foto del recojo
                    </button>
                  )}
                  <button type="button" className="peligro" onClick={() => quitar(i.clave)}>
                    Quitar
                  </button>
                </div>
              </div>
            );
          })}
        </section>
      ))}

      {items.length > 0 && (
        <section className="card-grupo validacion">
          <h2>Conformidad del recojo</h2>

          <label>
            Observación (opcional)
            <input value={observacion} onChange={(e) => setObservacion(e.target.value)} maxLength={500} autoComplete="off" disabled={busy} />
          </label>

          <small>La foto de cada línea se carga en la pestaña Recojer. La foto general solo la usan las líneas que no tienen la suya.</small>
          <div className="foto">
            <input ref={inputFoto} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { void onFotoGeneral(e.target.files?.[0]); e.target.value = ""; }} />
            <button type="button" className="sec" disabled={busy} onClick={() => inputFoto.current?.click()}>
              {fotoGeneral ? "Cambiar foto general" : "Foto general (opcional)"}
            </button>
            {fotoGeneral && <small>✔ {fotoGeneral.nombre}</small>}
            {vistaGeneral && (
              <img className="miniatura" src={vistaGeneral} alt="Recojo" onClick={() => setFotoVista({ ref: fotoGeneral!.ruta, local: vistaGeneral, titulo: "Foto del recojo" })} />
            )}
          </div>

          <small>Quien registra: {user?.nombreEmpleado || user?.idUsuario}. No requiere validador.</small>

          {error && <p className="error" role="alert">{error}</p>}
          {faltan.length > 0 && <p className="aviso">Para registrar falta: {faltan.join("; ")}.</p>}

          <button type="button" disabled={!puedeRegistrar} onClick={() => void onRegistrar()}>
            {busy ? "Procesando…" : `Registrar recojo (${items.length})`}
          </button>
        </section>
      )}
      {fotoVista && <VisorFoto referencia={fotoVista.ref} titulo={fotoVista.titulo} urlLocal={fotoVista.local} descargar={descargarImagenRecojer} onCerrar={() => setFotoVista(null)} />}
    </main>
  );
}
