import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { getErrorMessage, useSession } from "@cjerp/shared";
import {
  consultarEnvios,
  crearAgencia,
  listarAgencias,
  reducirImagen,
  registrarEnvio,
  subirImagenGuia,
  type Agencia,
} from "../api/enviosApi";
import { useEnviados } from "../enviados";
import { claveLinea } from "../preparados";
import BuscadorAgencia from "./BuscadorAgencia";
import VisorFoto from "./VisorFoto";
import { hoyIso, horaActual } from "./formatos";

/** Tolerancia con el reloj del servidor (el servidor admite hasta 5 minutos de diferencia). */
const TOLERANCIA_MS = 4 * 60 * 1000;

/** X ENVIAR · pestaña Resumen: lo preparado y los datos de la GUÍA DE REMISIÓN. Al registrar, las líneas pasan a «enviado a campo». Sin validador. */
export default function EnvioResumenPage() {
  const { user } = useSession();
  const navigate = useNavigate();
  const { items, quitar, limpiar, fotos, vistas } = useEnviados();

  const [obsoletos, setObsoletos] = useState<Set<string>>(new Set());
  const [revisando, setRevisando] = useState(false);
  const [fotoVista, setFotoVista] = useState<{ ref: string; titulo: string; local?: string } | null>(null);

  const [agencias, setAgencias] = useState<Agencia[]>([]);
  const [errorAgencias, setErrorAgencias] = useState("");
  // Alta de una agencia que no está en la lista.
  const [nuevaAgencia, setNuevaAgencia] = useState(false);
  const [agNombre, setAgNombre] = useState("");
  const [agRuc, setAgRuc] = useState("");
  const [agError, setAgError] = useState("");
  const [agBusy, setAgBusy] = useState(false);

  const [fecha, setFecha] = useState(hoyIso);
  const [hora, setHora] = useState(horaActual);
  const [nroGuia, setNroGuia] = useState("");
  const [idAgencia, setIdAgencia] = useState("");
  const [monto, setMonto] = useState("");
  const [descripcion, setDescripcion] = useState("");
  const [foto, setFoto] = useState<{ ruta: string; nombre: string } | null>(null);
  const [vistaPrevia, setVistaPrevia] = useState<string | null>(null);
  const inputFoto = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [exito, setExito] = useState("");

  useEffect(() => () => { if (vistaPrevia) URL.revokeObjectURL(vistaPrevia); }, [vistaPrevia]);

  // Revisa contra el servidor que cada línea preparada siga pendiente de envío (otra persona pudo enviarla).
  const revisar = useCallback(async () => {
    const solicitudes = [...new Set(items.map((i) => i.nroSolicitud))];
    if (solicitudes.length === 0) {
      setObsoletos(new Set());
      return;
    }
    setRevisando(true);
    try {
      const pendientes = await consultarEnvios(solicitudes.join(","), null);
      const vigentes = new Set(pendientes.map((p) => claveLinea(p.nroSolicitud, p.posicion)));
      setObsoletos(new Set(items.filter((i) => !vigentes.has(i.clave)).map((i) => i.clave)));
    } catch {
      // Sin conexión: no se marca nada; el servidor volverá a validar al registrar.
    } finally {
      setRevisando(false);
    }
  }, [items]);

  useEffect(() => {
    void revisar();
  }, [revisar]);

  useEffect(() => {
    let cancelado = false;
    listarAgencias()
      .then((a) => !cancelado && setAgencias(a))
      .catch((e) => !cancelado && setErrorAgencias(getErrorMessage(e, "No se pudo cargar la lista de agencias.")));
    return () => {
      cancelado = true;
    };
  }, []);

  const grupos = useMemo(() => {
    const mapa = new Map<string, typeof items>();
    for (const i of items) mapa.set(i.nroSolicitud, [...(mapa.get(i.nroSolicitud) ?? []), i]);
    return [...mapa.entries()];
  }, [items]);

  const montoNum = Number(monto.replace(",", "."));
  const montoValido = monto.trim() !== "" && Number.isFinite(montoNum) && montoNum >= 0;
  const momento = fecha && hora ? new Date(`${fecha}T${hora}`) : null;
  const futuro = momento !== null && momento.getTime() > Date.now() + TOLERANCIA_MS;

  const faltan: string[] = [];
  if (items.length === 0) faltan.push("agregar líneas desde la pestaña Envío");
  if (obsoletos.size > 0) faltan.push(`quitar ${obsoletos.size} línea(s) que ya no están pendientes de envío`);
  if (!nroGuia.trim()) faltan.push("el número de guía");
  if (!idAgencia) faltan.push("la agencia");
  if (!montoValido) faltan.push("el valor de la guía (cero o mayor)");
  if (!fecha || !hora) faltan.push("la fecha y la hora del envío");
  else if (futuro) faltan.push("una fecha y hora que no sean futuras");
  if (!foto) faltan.push("la foto de la guía");
  const puedeRegistrar = faltan.length === 0 && !busy;

  const rucValido = /^\d{11}$/.test(agRuc.trim());
  const nombreValido = agNombre.trim().length >= 3;

  async function onCrearAgencia() {
    if (!nombreValido || !rucValido) return;
    setAgError("");
    setAgBusy(true);
    try {
      const nueva = await crearAgencia(agNombre.trim(), agRuc.trim());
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
      setError("Ingrese primero el número de la guía: el nombre de la foto lo lleva.");
      return;
    }
    setBusy(true);
    try {
      const reducida = await reducirImagen(archivo);
      const r = await subirImagenGuia(reducida, nroGuia.trim());
      setFoto({ ruta: r.storagePath, nombre: r.fileName });
      setVistaPrevia(URL.createObjectURL(reducida));
    } catch (e) {
      setError(getErrorMessage(e, "No se pudo subir la imagen de la guía."));
    } finally {
      setBusy(false);
    }
  }

  function quitarTodas() {
    if (!window.confirm(`¿Quitar las ${items.length} línea(s) del resumen? Se perderán también las fotos de envío asignadas.`)) return;
    limpiar();
    setObsoletos(new Set());
    setError("");
    setExito("");
  }

  function quitarSolicitud(nro: string, lineas: { clave: string }[]) {
    if (!window.confirm(`¿Quitar las ${lineas.length} línea(s) de la solicitud ${nro} del resumen?`)) return;
    for (const l of lineas) quitar(l.clave);
  }

  async function onRegistrar() {
    if (!puedeRegistrar || !foto) return;
    if (!window.confirm(`¿Registrar el envío de ${items.length} línea(s) con la guía ${nroGuia.trim()}?`)) return;
    setError("");
    setExito("");
    setBusy(true);
    try {
      const r = await registrarEnvio({
        items: items.map((i) => ({ nroSolicitud: i.nroSolicitud, posicion: i.posicion, imagen: fotos[i.clave]?.ruta })),
        nroGuia: nroGuia.trim(),
        idAgencia: Number(idAgencia),
        monto: montoNum,
        fechaEnvio: fecha,
        horaEnvio: hora,
        descripcion: descripcion.trim() || undefined,
        imagenGuia: foto.ruta,
      });
      limpiar();
      setNroGuia("");
      setIdAgencia("");
      setMonto("");
      setDescripcion("");
      setFoto(null);
      setVistaPrevia(null);
      setFecha(hoyIso());
      setHora(horaActual());
      setExito(`Envío registrado: ${r.procesadas} línea(s) pasaron a «enviado a campo».`);
    } catch (e) {
      setError(getErrorMessage(e, "No se pudo registrar el envío."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="lista">
      <header className="barra">
        <div>
          <h1>Resumen de envío</h1>
          <small>{user?.nombreEmpleado || user?.idUsuario}</small>
        </div>
        <button type="button" className="sec" disabled={revisando} onClick={() => void revisar()}>
          {revisando ? "Revisando…" : "Actualizar"}
        </button>
      </header>

      {exito && <p className="ok" role="status">{exito}</p>}
      {items.length === 0 && !exito && (
        <section className="card-grupo resumen">
          <p>No hay líneas preparadas. En la pestaña Envío, abra una solicitud y pulse «Agregar al resumen».</p>
          <button type="button" onClick={() => navigate("/enviar")}>Ir a Envío</button>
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
            {lineas.length > 1 && (
              <button type="button" className="peligro" disabled={busy} onClick={() => quitarSolicitud(nro, lineas)}>
                Quitar solicitud
              </button>
            )}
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
                {fotos[i.clave] ? <small>✔ Foto de envío cargada</small> : <small>Sin foto de envío (ImagenEnvio quedará vacío).</small>}
                {obsoleto && <p className="error">Esta línea ya no está pendiente de envío. Quítela del resumen.</p>}
                <div className="acciones">
                  {i.rutaImagen ? (
                    <button type="button" className="sec" onClick={() => setFotoVista({ ref: i.rutaImagen!, titulo: `${i.nombreMaterial || i.codPap} · pos. ${i.posicion}` })}>
                      Ver foto de despacho
                    </button>
                  ) : (
                    <small>Sin foto del despacho</small>
                  )}
                  {fotos[i.clave] && (
                    <button type="button" className="sec" onClick={() => setFotoVista({ ref: fotos[i.clave].ruta, local: vistas[i.clave], titulo: `Foto de envío · ${i.nombreMaterial || i.codPap} · pos. ${i.posicion}` })}>
                      Ver foto de envío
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
          <h2>Guía de remisión</h2>

          <label>
            N.º de guía
            <input value={nroGuia} onChange={(e) => setNroGuia(e.target.value)} maxLength={40} autoComplete="off" disabled={busy} />
          </label>

          <div className="filtro-op">
            <span className="filtro-op-titulo">Agencia</span>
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
            Valor de la guía (S/)
            <input value={monto} onChange={(e) => setMonto(e.target.value)} inputMode="decimal" placeholder="0.00" disabled={busy} />
          </label>

          <div className="fila-doble">
            <label>
              Fecha de envío
              <input type="date" value={fecha} max={hoyIso()} onChange={(e) => setFecha(e.target.value)} disabled={busy} />
            </label>
            <label>
              Hora
              <input type="time" value={hora} onChange={(e) => setHora(e.target.value)} disabled={busy} />
            </label>
          </div>

          <label>
            Descripción
            <textarea value={descripcion} onChange={(e) => setDescripcion(e.target.value)} rows={2} maxLength={1000} placeholder="Opcional" disabled={busy} />
          </label>

          <div className="foto">
            <input ref={inputFoto} type="file" accept="image/*" capture="environment" hidden onChange={(e) => void onFoto(e.target.files?.[0])} />
            <button type="button" className="sec" disabled={busy} onClick={() => inputFoto.current?.click()}>
              {foto ? "Cambiar foto de la guía" : "Foto de la guía (obligatoria)"}
            </button>
            {foto && <small>✔ {foto.nombre}</small>}
            {vistaPrevia && <img className="miniatura" src={vistaPrevia} alt="Guía de remisión" />}
          </div>

          <small>Quien envía: {user?.nombreEmpleado || user?.idUsuario}. No requiere validador.</small>

          {error && <p className="error" role="alert">{error}</p>}
          {faltan.length > 0 && <p className="aviso">Para registrar falta: {faltan.join("; ")}.</p>}

          <button type="button" disabled={!puedeRegistrar} onClick={() => void onRegistrar()}>
            {busy ? "Procesando…" : `Registrar envío (${items.length})`}
          </button>
        </section>
      )}
      {fotoVista && <VisorFoto referencia={fotoVista.ref} titulo={fotoVista.titulo} urlLocal={fotoVista.local} onCerrar={() => setFotoVista(null)} />}
    </main>
  );
}
