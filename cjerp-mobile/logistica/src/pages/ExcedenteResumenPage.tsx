import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { getErrorMessage, useSession } from "@cjerp/shared";
import {
  consultarExcedentes,
  crearAgenciaExcedente,
  descargarImagenExcedente,
  listarAgenciasExcedente,
  reducirImagen,
  registrarExcedente,
  subirImagenExcedente,
} from "../api/excedentesApi";
import type { Agencia } from "../api/enviosApi";
import { useExcedentes } from "../excedentes";
import { claveLinea } from "../preparados";
import BuscadorAgencia from "./BuscadorAgencia";
import VisorFoto from "./VisorFoto";

/** EXCEDENTE · pestaña Resumen: lo preparado y los datos del retorno (guía de retorno, agencia de retorno y foto). Al registrar, las líneas pasan a «recojo de excedentes». */
export default function ExcedenteResumenPage() {
  const { user } = useSession();
  const navigate = useNavigate();
  const { items, quitar, limpiar, fotos, vistas } = useExcedentes();

  const [obsoletos, setObsoletos] = useState<Set<string>>(new Set());
  const [revisando, setRevisando] = useState(false);
  const [fotoVista, setFotoVista] = useState<{ ref: string; titulo: string; local?: string } | null>(null);

  const [agencias, setAgencias] = useState<Agencia[]>([]);
  const [errorAgencias, setErrorAgencias] = useState("");
  const [nuevaAgencia, setNuevaAgencia] = useState(false);
  const [agNombre, setAgNombre] = useState("");
  const [agRuc, setAgRuc] = useState("");
  const [agError, setAgError] = useState("");
  const [agBusy, setAgBusy] = useState(false);

  const [nroGuia, setNroGuia] = useState("");
  const [idAgencia, setIdAgencia] = useState("");
  const [foto, setFoto] = useState<{ ruta: string; nombre: string } | null>(null);
  const [vistaPrevia, setVistaPrevia] = useState<string | null>(null);
  const inputFoto = useRef<HTMLInputElement>(null);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [exito, setExito] = useState("");

  useEffect(() => () => { if (vistaPrevia) URL.revokeObjectURL(vistaPrevia); }, [vistaPrevia]);

  // Revisa contra el servidor que cada línea preparada siga pendiente de excedente (otra persona pudo registrarla).
  const revisar = useCallback(async () => {
    const solicitudes = [...new Set(items.map((i) => i.nroSolicitud))];
    if (solicitudes.length === 0) {
      setObsoletos(new Set());
      return;
    }
    setRevisando(true);
    try {
      const pendientes = await consultarExcedentes(solicitudes.join(","), null);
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

  useEffect(() => {
    listarAgenciasExcedente()
      .then(setAgencias)
      .catch((e) => setErrorAgencias(getErrorMessage(e, "No se pudieron cargar las agencias.")));
  }, []);

  const grupos = useMemo(() => {
    const mapa = new Map<string, typeof items>();
    for (const i of items) mapa.set(i.nroSolicitud, [...(mapa.get(i.nroSolicitud) ?? []), i]);
    return [...mapa.entries()];
  }, [items]);

  const faltan: string[] = [];
  if (items.length === 0) faltan.push("agregar líneas desde la pestaña Excedente");
  if (obsoletos.size > 0) faltan.push(`quitar ${obsoletos.size} línea(s) que ya no están pendientes de excedente`);
  if (!nroGuia.trim()) faltan.push("el número de la guía de retorno");
  if (!idAgencia) faltan.push("la agencia de retorno");
  const sinFotoPropia = items.filter((i) => !fotos[i.clave]).length;
  if (items.length > 0 && !foto && sinFotoPropia > 0) faltan.push(`la foto del excedente de ${sinFotoPropia} línea(s) (en la pestaña Excedente) o una foto general`);
  const puedeRegistrar = faltan.length === 0 && !busy;

  const rucValido = /^\d{11}$/.test(agRuc.trim());
  const nombreValido = agNombre.trim().length >= 3;

  async function onCrearAgencia() {
    if (!nombreValido || !rucValido) return;
    setAgError("");
    setAgBusy(true);
    try {
      const nueva = await crearAgenciaExcedente(agNombre.trim(), agRuc.trim());
      setAgencias((lista) => [...lista, nueva].sort((a, b) => a.nombre.localeCompare(b.nombre, "es")));
      setIdAgencia(String(nueva.idAgencia));
      setNuevaAgencia(false);
      setAgNombre("");
      setAgRuc("");
    } catch (e) {
      setAgError(getErrorMessage(e, "No se pudo crear la agencia."));
    } finally {
      setAgBusy(false);
    }
  }

  async function onFoto(archivo: File | undefined) {
    if (!archivo) return;
    setError("");
    if (!nroGuia.trim()) {
      setError("Ingrese primero el número de la guía de retorno: el nombre de la foto lo lleva.");
      return;
    }
    setBusy(true);
    try {
      const reducida = await reducirImagen(archivo);
      const r = await subirImagenExcedente(reducida, nroGuia.trim());
      setFoto({ ruta: r.storagePath, nombre: r.fileName });
      setVistaPrevia(URL.createObjectURL(reducida));
    } catch (e) {
      setError(getErrorMessage(e, "No se pudo subir la imagen del excedente."));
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
    if (!window.confirm(`¿Registrar el retorno de ${items.length} línea(s) con la guía ${nroGuia.trim()}?`)) return;
    setError("");
    setExito("");
    setBusy(true);
    try {
      const r = await registrarExcedente({
        items: items.map((i) => ({ nroSolicitud: i.nroSolicitud, posicion: i.posicion, imagen: fotos[i.clave]?.ruta })),
        nroGuia: nroGuia.trim(),
        idAgencia: Number(idAgencia),
        imagenExcedente: foto?.ruta,
      });
      limpiar();
      setNroGuia("");
      setIdAgencia("");
      setFoto(null);
      setVistaPrevia(null);
      setExito(`Excedente registrado: ${r.procesadas} línea(s) pasaron a «recojo de excedentes».`);
    } catch (e) {
      setError(getErrorMessage(e, "No se pudo registrar el excedente."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="lista">
      <header className="barra">
        <div>
          <h1>Resumen de excedente</h1>
          <small>{user?.nombreEmpleado || user?.idUsuario}</small>
        </div>
        <button type="button" className="sec" disabled={revisando} onClick={() => void revisar()}>
          {revisando ? "Revisando…" : "Actualizar"}
        </button>
      </header>

      {exito && <p className="ok" role="status">{exito}</p>}
      {items.length === 0 && !exito && (
        <section className="card-grupo resumen">
          <p>No hay líneas preparadas. En la pestaña Excedente, abra una solicitud y pulse «Agregar al resumen».</p>
          <button type="button" onClick={() => navigate("/excedente")}>Ir a Excedente</button>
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
                {fotos[i.clave] ? <small>✔ Foto del excedente cargada</small> : <small>{foto ? "Usará la foto general." : "Sin foto del excedente."}</small>}
                {obsoleto && <p className="error">Esta línea ya no está pendiente de excedente. Quítela del resumen.</p>}
                <div className="acciones">
                  {i.rutaImagen ? (
                    <button type="button" className="sec" onClick={() => setFotoVista({ ref: i.rutaImagen!, titulo: `${i.nombreMaterial || i.codPap} · pos. ${i.posicion}` })}>
                      Ver foto de despacho
                    </button>
                  ) : (
                    <small>Sin foto del despacho</small>
                  )}
                  {fotos[i.clave] && (
                    <button type="button" className="sec" onClick={() => setFotoVista({ ref: fotos[i.clave].ruta, local: vistas[i.clave], titulo: `Foto del excedente · ${i.nombreMaterial || i.codPap} · pos. ${i.posicion}` })}>
                      Ver foto del excedente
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
          <h2>Retorno del excedente</h2>

          <div className="filtro-op">
            <span className="filtro-op-titulo">Agencia de retorno</span>
            <BuscadorAgencia agencias={agencias} value={idAgencia} onChange={setIdAgencia} disabled={busy} />
            {errorAgencias && <small className="campo-error">{errorAgencias}</small>}
            <button type="button" className="sec" disabled={busy} onClick={() => setNuevaAgencia((v) => !v)}>
              {nuevaAgencia ? "Cancelar nueva agencia" : "Nueva agencia"}
            </button>
          </div>

          {nuevaAgencia && (
            <div className="subform">
              <strong>Nueva agencia</strong>
              <label>
                Nombre
                <input value={agNombre} onChange={(e) => setAgNombre(e.target.value)} maxLength={100} autoComplete="off" disabled={agBusy} />
              </label>
              <label>
                RUC
                <input value={agRuc} onChange={(e) => setAgRuc(e.target.value.replace(/\D/g, "").slice(0, 11))} inputMode="numeric" maxLength={11} disabled={agBusy} />
                {agRuc.trim() !== "" && !rucValido && <small className="campo-error">El RUC debe tener 11 dígitos.</small>}
              </label>
              {agError && <p className="error" role="alert">{agError}</p>}
              <button type="button" disabled={agBusy || !nombreValido || !rucValido} onClick={() => void onCrearAgencia()}>
                {agBusy ? "Guardando…" : "Guardar agencia"}
              </button>
            </div>
          )}

          <label>
            N.º de guía de retorno
            <input value={nroGuia} onChange={(e) => setNroGuia(e.target.value)} maxLength={40} autoComplete="off" disabled={busy} />
          </label>

          <small>La foto de cada línea se carga en la pestaña Excedente. La foto general solo la usan las líneas que no tienen la suya.</small>

          <div className="foto">
            <input ref={inputFoto} type="file" accept="image/*" capture="environment" hidden onChange={(e) => void onFoto(e.target.files?.[0])} />
            <button type="button" className="sec" disabled={busy} onClick={() => inputFoto.current?.click()}>
              {foto ? "Cambiar foto general" : "Foto general (opcional)"}
            </button>
            {foto && <small>✔ {foto.nombre}</small>}
            {vistaPrevia && (
              <img
                className="miniatura"
                src={vistaPrevia}
                alt="Excedente"
                onClick={() => setFotoVista({ ref: foto!.ruta, local: vistaPrevia, titulo: "Foto del excedente" })}
              />
            )}
          </div>

          <small>Quien registra: {user?.nombreEmpleado || user?.idUsuario}. No requiere validador.</small>

          {error && <p className="error" role="alert">{error}</p>}
          {faltan.length > 0 && <p className="aviso">Para registrar falta: {faltan.join("; ")}.</p>}

          <button type="button" disabled={!puedeRegistrar} onClick={() => void onRegistrar()}>
            {busy ? "Procesando…" : `Registrar excedente (${items.length})`}
          </button>
        </section>
      )}
      {fotoVista && (
        <VisorFoto
          referencia={fotoVista.ref}
          titulo={fotoVista.titulo}
          urlLocal={fotoVista.local}
          descargar={descargarImagenExcedente}
          onCerrar={() => setFotoVista(null)}
        />
      )}
    </main>
  );
}
