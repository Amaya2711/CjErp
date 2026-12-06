import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { getErrorMessage } from "@cjerp/shared";
import { consultarRecojer, descargarImagenRecojer, reducirImagen, subirImagenRecojerLinea, type RecojerLinea } from "../api/recojerApi";
import { useRecojer, type ItemRecojer } from "../recojer";
import { claveLinea } from "../preparados";
import VisorFoto from "./VisorFoto";
import { fmtFecha } from "./formatos";

function aItem(l: RecojerLinea): ItemRecojer {
  return {
    clave: claveLinea(l.nroSolicitud, l.posicion),
    nroSolicitud: l.nroSolicitud,
    posicion: l.posicion,
    codPap: l.codPap ?? "",
    nombreMaterial: l.nombreMaterial || l.codPap || "",
    esEquipo: l.esEquipo,
    cantidad: l.cantSap,
    serie: l.serie || undefined,
    rutaImagen: l.rutaImagen || undefined,
    site: `${l.idSite ?? ""} ${l.nombreSite ?? ""}`.trim(),
    preparadoEn: new Date().toISOString(),
  };
}

/** RECOJER · detalle de una solicitud: sus líneas en recojo de excedentes, con serie, cantidad, datos del retorno y fotos. «Agregar al resumen» NO registra. */
export default function RecojerSolicitudPage() {
  const { nro = "" } = useParams();
  const navigate = useNavigate();
  const { obtener, agregar, quitar, fotos, guardarFoto } = useRecojer();
  const inputFoto = useRef<HTMLInputElement>(null);
  const lineaFoto = useRef<RecojerLinea | null>(null);
  // Si es true, la próxima foto se asigna a todas las líneas de la solicitud que aún no tienen foto del excedente.
  const paraTodas = useRef(false);
  const [subiendo, setSubiendo] = useState(false);
  const [lineas, setLineas] = useState<RecojerLinea[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");
  const [aviso, setAviso] = useState("");
  const [foto, setFoto] = useState<{ ref: string; titulo: string } | null>(null);

  const cargar = useCallback(async () => {
    setCargando(true);
    setError("");
    try {
      const todas = await consultarRecojer(nro, null);
      setLineas(todas.filter((l) => l.nroSolicitud === nro));
    } catch (e) {
      setError(getErrorMessage(e));
      setLineas([]);
    } finally {
      setCargando(false);
    }
  }, [nro]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  async function onFotoRecojo(archivo: File | undefined) {
    const l = lineaFoto.current;
    const todas = paraTodas.current;
    if (!archivo || !l) return;
    setError("");
    setAviso("");
    setSubiendo(true);
    try {
      const reducida = await reducirImagen(archivo);
      const r = await subirImagenRecojerLinea(reducida, l.nroSolicitud, l.posicion);
      const destinos = todas ? lineas.filter((x) => !fotos[claveLinea(x.nroSolicitud, x.posicion)]) : [l];
      for (const x of destinos.length > 0 ? destinos : [l]) {
        guardarFoto(claveLinea(x.nroSolicitud, x.posicion), { ruta: r.storagePath, nombre: r.fileName }, URL.createObjectURL(reducida));
      }
      setAviso(
        todas
          ? `Foto asignada a ${destinos.length} línea(s) sin foto. Se guardará al registrar el recojo.`
          : "Foto del recojo cargada. Se guardará al registrar el recojo.",
      );
    } catch (e) {
      setError(getErrorMessage(e, "No se pudo subir la foto del recojo."));
    } finally {
      setSubiendo(false);
    }
  }

  const sinFoto = lineas.filter((l) => !fotos[claveLinea(l.nroSolicitud, l.posicion)]);
  const cab = lineas[0];
  const sinAgregar = lineas.filter((l) => !obtener(claveLinea(l.nroSolicitud, l.posicion)));

  return (
    <main className="lista">
      <header className="barra">
        <div>
          <h1>Solicitud {nro}</h1>
        </div>
        <button type="button" className="sec" onClick={() => navigate("/recojer")}>
          Volver
        </button>
      </header>

      {cab && (
        <section className="card-grupo resumen">
          <dl>
            <dt>Site</dt>
            <dd>{`${cab.idSite ?? ""} ${cab.nombreSite ?? ""}`.trim() || "—"}</dd>
            {cab.nombreProyecto && (<><dt>Proyecto</dt><dd>{cab.nombreProyecto}</dd></>)}
            {cab.nombreCliente && (<><dt>Cliente</dt><dd>{cab.nombreCliente}</dd></>)}
            {cab.tipoTrabajo && (<><dt>Trabajo</dt><dd>{cab.tipoTrabajo}</dd></>)}
            {cab.solicitante && (<><dt>Solicitante</dt><dd>{cab.solicitante}</dd></>)}
            {fmtFecha(cab.fechaSolicitud ?? cab.fechaCreacion) && (<><dt>Solicitada</dt><dd>{fmtFecha(cab.fechaSolicitud ?? cab.fechaCreacion)}</dd></>)}
            {fmtFecha(cab.fechaDespacho) && (<><dt>Despachada</dt><dd>{fmtFecha(cab.fechaDespacho)}</dd></>)}
          </dl>
        </section>
      )}

      {aviso && <p className="ok" role="status">{aviso}</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {cargando && <p>Cargando…</p>}

      {!cargando && !error && lineas.length === 0 && (
        <section className="card-grupo resumen">
          <p>Esta solicitud ya no tiene recojos pendientes.</p>
          <button type="button" onClick={() => navigate("/recojer", { replace: true })}>Volver a la lista</button>
        </section>
      )}

      {sinAgregar.length > 1 && (
        <button
          type="button"
          onClick={() => {
            agregar(sinAgregar.map(aItem));
            setAviso(`${sinAgregar.length} líneas agregadas al resumen. Dé la conformidad en la pestaña Resumen.`);
          }}
        >
          Agregar todas al resumen ({sinAgregar.length})
        </button>
      )}

      {sinFoto.length > 1 && (
        <button
          type="button"
          className="sec"
          disabled={subiendo}
          onClick={() => {
            lineaFoto.current = sinFoto[0];
            paraTodas.current = true;
            inputFoto.current?.click();
          }}
        >
          Una foto para todas las que no tienen ({sinFoto.length})
        </button>
      )}

      {lineas.length > 0 && (
        <section className="card-grupo">
          {lineas.map((l) => {
            const clave = claveLinea(l.nroSolicitud, l.posicion);
            const preparada = obtener(clave);
            return (
              <div key={clave} className={`linea${preparada ? " preparada" : ""}`}>
                <div className="linea-cab">
                  <strong>{l.nombreMaterial || l.codPap}</strong>
                  {preparada && <span className="chip chip-ok">✔ En el resumen</span>}
                </div>
                <small>Cód. {l.codPap} · pos. {l.posicion}{l.nomEstado ? ` · ${l.nomEstado}` : ""}</small>
                {l.esEquipo ? <small>Serie: {l.serie || "—"}</small> : <small>Cantidad: {l.cantSap}</small>}
                {l.agenciaRetorno && <small>Agencia de retorno: {l.agenciaRetorno}</small>}
                {l.nroGuiaExce && <small>Guía de retorno: {l.nroGuiaExce}{fmtFecha(l.fechaExce) ? ` · ${fmtFecha(l.fechaExce)}` : ""}</small>}
                {l.observacion && <small>Observación: {l.observacion}</small>}
                {fotos[clave] && <small>✔ Foto del recojo cargada</small>}

                <div className="acciones">
                  {l.rutaImagen ? (
                    <button
                      type="button"
                      className="sec"
                      onClick={() => setFoto({ ref: l.rutaImagen!, titulo: `${l.nombreMaterial || l.codPap} · pos. ${l.posicion}` })}
                    >
                      Ver foto
                    </button>
                  ) : (
                    <small>Sin foto del despacho</small>
                  )}
                  {l.imagenExcedente && (
                    <button
                      type="button"
                      className="sec"
                      onClick={() => setFoto({ ref: l.imagenExcedente!, titulo: `Foto del excedente · ${l.nombreMaterial || l.codPap} · pos. ${l.posicion}` })}
                    >
                      Ver foto del excedente
                    </button>
                  )}
                  <button
                    type="button"
                    className="sec"
                    disabled={subiendo}
                    onClick={() => {
                      lineaFoto.current = l;
                      paraTodas.current = false;
                      inputFoto.current?.click();
                    }}
                  >
                    {fotos[clave] ? "Cambiar foto del recojo" : "Foto del recojo"}
                  </button>
                  {preparada ? (
                    <button type="button" className="sec" onClick={() => quitar(clave)}>
                      Quitar
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        agregar([aItem(l)]);
                        setAviso("Línea agregada al resumen. Dé la conformidad en la pestaña Resumen.");
                      }}
                    >
                      Agregar al resumen
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </section>
      )}

      <input
        ref={inputFoto}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={(e) => {
          void onFotoRecojo(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      {foto && <VisorFoto referencia={foto.ref} titulo={foto.titulo} descargar={descargarImagenRecojer} onCerrar={() => setFoto(null)} />}
    </main>
  );
}
