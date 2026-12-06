import { useEffect, useState, type ReactNode } from "react";
import { Navigate, useNavigate, useParams } from "react-router-dom";
import { getErrorMessage } from "@cjerp/shared";
import {
  claveDetalle,
  consultarHistorialOc,
  consultarHistorialSitio,
  consultarResumen,
  consultarSumaResponsable,
  type Bandeja,
  type ListaRecibos,
  type Pago,
  type ResumenDetalle,
} from "../api/gerenciaApi";
import { useBandeja } from "../bandeja";
import BarraAcciones from "./BarraAcciones";
import { fmtConSimbolo, fmtFecha, fmtMonto, fmtPct, nivelFicticio } from "./formatos";

const ETIQUETA: Record<Bandeja, string> = {
  aprobar: "Por aprobar",
  reaprobar: "Por re-aprobar",
  ficticio: "% Ficticio > 70",
  hormiga: "Hormiga",
};

type Pestana = "detalle" | "resumen" | "suma" | "sitio" | "oc";

const PESTANAS: { clave: Pestana; texto: string }[] = [
  { clave: "detalle", texto: "Detalle" },
  { clave: "resumen", texto: "Resumen" },
  { clave: "suma", texto: "Suma resp." },
  { clave: "sitio", texto: "Hist. Sitio" },
  { clave: "oc", texto: "Hist. OC" },
];

/** Estado de carga de una pestaña (cada una consulta al servidor solo cuando se abre). */
function useCarga<T>(activa: boolean, cargar: () => Promise<T>, clave: string) {
  const [datos, setDatos] = useState<T | null>(null);
  const [error, setError] = useState("");
  const [cargando, setCargando] = useState(false);

  useEffect(() => {
    if (!activa || datos || cargando) return;
    let cancelado = false;
    setCargando(true);
    setError("");
    cargar()
      .then((d) => !cancelado && setDatos(d))
      .catch((e) => !cancelado && setError(getErrorMessage(e, "No se pudo consultar.")))
      .finally(() => !cancelado && setCargando(false));
    return () => {
      cancelado = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activa, clave]);

  return { datos, error, cargando };
}

function Campo({ etiqueta, children, ancho }: { etiqueta: string; children: ReactNode; ancho?: boolean }) {
  return (
    <div className={`campo${ancho ? " campo-ancho" : ""}`}>
      <dt>{etiqueta}</dt>
      <dd>{children || "—"}</dd>
    </div>
  );
}

/** Detalle de un pago: estadísticas para decidir arriba, pestañas (Detalle · Resumen · Suma resp. · Hist. Sitio · Hist. OC) y acciones abajo. */
export default function DetallePage({ bandeja }: { bandeja: Bandeja }) {
  const { correlativo } = useParams();
  const navigate = useNavigate();
  const { buscar } = useBandeja();
  const pago = buscar(bandeja, Number(correlativo));
  const [pestana, setPestana] = useState<Pestana>("detalle");

  // Sin el pago en memoria (p. ej. recarga de la página) se vuelve a la lista, que lo vuelve a consultar.
  if (!pago) return <Navigate to={`/${bandeja}`} replace />;

  return (
    <main className="lista con-barra-acciones">
      <header className="barra">
        <div>
          <h1>Pago #{pago.correlativo}</h1>
          <small>{ETIQUETA[bandeja]}</small>
        </div>
        <button type="button" className="sec" onClick={() => navigate(`/${bandeja}`)}>
          ‹ Lista
        </button>
      </header>

      <Estadisticas pago={pago} />

      <nav className="pestanas-det" aria-label="Secciones del pago">
        {PESTANAS.map((t) => (
          <button key={t.clave} type="button" className={pestana === t.clave ? "activa" : ""} onClick={() => setPestana(t.clave)} aria-pressed={pestana === t.clave}>
            {t.texto}
          </button>
        ))}
      </nav>

      <section className="panel" aria-live="polite">
        {pestana === "detalle" && <TabDetalle p={pago} />}
        {pestana === "resumen" && <TabResumen p={pago} />}
        {pestana === "suma" && <TabRecibos p={pago} cargar={consultarSumaResponsable} titulo="Recibos del responsable en este sitio (estados 0, 4, 6 y 10)" />}
        {pestana === "sitio" && <TabRecibos p={pago} cargar={consultarHistorialSitio} titulo="Pagos anteriores del sitio (PAGADOS)" />}
        {pestana === "oc" && <TabRecibos p={pago} cargar={consultarHistorialOc} titulo="Pagos anteriores de la línea de la OC (PAGADOS)" />}
      </section>

      <BarraAcciones bandeja={bandeja} pagos={[pago]} onProcesados={(claves) => claves.length > 0 && navigate(`/${bandeja}`, { replace: true })} />
    </main>
  );
}

/** Franja de estadísticas: lo que hace falta para decidir (monto, % Ficticio con semáforo, consumo de la OC y totales del sitio). */
function Estadisticas({ pago: p }: { pago: Pago }) {
  const nivel = nivelFicticio(p.pctFicticio);
  return (
    <section className="stats" aria-label="Estadísticas del pago">
      <div className="stat stat-monto">
        <small>Total a pagar</small>
        <strong>{fmtMonto(p.total, p.moneda)}</strong>
        <small>
          Subtotal {fmtMonto(p.subtotal, p.moneda)} · IGV {fmtMonto(p.igv, p.moneda)}
        </small>
      </div>

      <div className="stat">
        <small>% Ficticio</small>
        <strong className={`pct-${nivel}-txt`}>{fmtPct(p.pctFicticio)}</strong>
        <span className="barra-pct" aria-hidden="true">
          <span className={`relleno pct-${nivel}`} style={{ width: `${Math.min(100, Math.max(0, p.pctFicticio))}%` }} />
        </span>
        <small>Sub ficticio ÷ Total visible</small>
      </div>

      <div className="stat">
        <small>Consumo de la OC</small>
        <strong>{fmtPct(p.consumoOcPercent)}</strong>
        <span className="barra-pct" aria-hidden="true">
          <span className="relleno pct-neutro" style={{ width: `${Math.min(100, Math.max(0, p.consumoOcPercent ?? 0))}%` }} />
        </span>
        <small>{p.idOc ? `OC ${p.idOc}` : "Sin OC"}</small>
      </div>

      <dl className="stat-lista">
        <Campo etiqueta="Total gastado (OT)">{fmtMonto(p.totalGastado, "SOLES")}</Campo>
        <Campo etiqueta="Total sitio">{fmtConSimbolo(p.totalSitio, p.monedaFicticio)}</Campo>
        <Campo etiqueta="Total visible">{fmtConSimbolo(p.totalVisible, p.monedaFicticio)}</Campo>
        <Campo etiqueta="Sub ficticio">{fmtConSimbolo(p.subFicticio, p.monedaFicticio)}</Campo>
      </dl>
    </section>
  );
}

function TabDetalle({ p }: { p: Pago }) {
  return (
    <>
      <dl className="campos">
        <Campo etiqueta="Responsable" ancho>{p.responsable}</Campo>
        <Campo etiqueta="Solicitante">{p.solicitante}</Campo>
        <Campo etiqueta="Validador">{p.validador}</Campo>
        <Campo etiqueta="Fecha">{fmtFecha(p.fecha)}</Campo>
        <Campo etiqueta="Días en estado">{p.diasEstado ? String(p.diasEstado) : ""}</Campo>
        <Campo etiqueta="Detalle" ancho>
          <span className="texto-largo">{p.detalle}</span>
        </Campo>
        {p.observacion && (
          <Campo etiqueta="Observación" ancho>
            <span className="texto-largo">{p.observacion}</span>
          </Campo>
        )}
        <Campo etiqueta="Comprobante">{p.comprobante}</Campo>
        <Campo etiqueta="Serie">{p.serie}</Campo>
        <Campo etiqueta="Documento">{p.documento}</Campo>
        <Campo etiqueta="Moneda">{p.moneda}</Campo>
        <Campo etiqueta="Subtotal">{fmtMonto(p.subtotal, p.moneda)}</Campo>
        <Campo etiqueta="IGV">{fmtMonto(p.igv, p.moneda)}</Campo>
        <Campo etiqueta="Total">{fmtMonto(p.total, p.moneda)}</Campo>
        <Campo etiqueta="Cliente">{p.cliente}</Campo>
        <Campo etiqueta="Proyecto">{p.proyecto}</Campo>
        <Campo etiqueta="Site" ancho>{p.site}</Campo>
        <Campo etiqueta="Tipo de trabajo">{p.tipoTrabajo}</Campo>
        <Campo etiqueta="Tarea">{p.tarea}</Campo>
        <Campo etiqueta="OT">{p.ot}</Campo>
        <Campo etiqueta="OC">{p.idOc}</Campo>
        <Campo etiqueta="ATP">{p.atp}</Campo>
        <Campo etiqueta="Status PAP">{p.statusPap}</Campo>
      </dl>
    </>
  );
}

function TabResumen({ p }: { p: Pago }) {
  const { datos, error, cargando } = useCarga<ResumenDetalle>(true, () => consultarResumen(claveDetalle(p)), `${p.correlativo}|${p.idSite}`);

  return (
    <>
      <dl className="campos">
        <Campo etiqueta="Cliente">{p.cliente}</Campo>
        <Campo etiqueta="Proyecto">{p.proyecto}</Campo>
        <Campo etiqueta="Site" ancho>{p.site}</Campo>
        <Campo etiqueta="Tipo de trabajo">{p.tipoTrabajo}</Campo>
      </dl>

      {cargando && <p className="aviso">Consultando consumo…</p>}
      {error && <p className="error" role="alert">{error}</p>}

      {datos && (
        <>
          <div className="consumo">
            <h3>Consumo de la OT{datos.ot?.ot ? ` N° ${datos.ot.ot}` : ""}</h3>
            {datos.ot ? (
              <>
                <p className="consumo-pct">{fmtPct(datos.ot.porcentaje)}</p>
                <span className="barra-pct" aria-hidden="true">
                  <span className="relleno pct-neutro" style={{ width: `${Math.min(100, datos.ot.porcentaje)}%` }} />
                </span>
                <dl className="campos">
                  <Campo etiqueta="Total OT">{fmtMonto(datos.ot.montoOt, datos.ot.moneda)}</Campo>
                  <Campo etiqueta="Acumulado">{fmtMonto(datos.ot.acumulado, datos.ot.moneda)}</Campo>
                  <Campo etiqueta="Disponible">{fmtMonto(datos.ot.disponible, datos.ot.moneda)}</Campo>
                  <Campo etiqueta="Solicitado (este pago)">{fmtMonto(p.subtotal, p.moneda)}</Campo>
                </dl>
              </>
            ) : (
              <p className="aviso">Sin OT válida para este pago.</p>
            )}
          </div>

          <div className="consumo">
            <h3>Consumo de la OC{p.idOc ? ` N° ${p.idOc}` : ""}</h3>
            <p className="consumo-pct">{fmtPct(p.consumoOcPercent)}</p>
            <span className="barra-pct" aria-hidden="true">
              <span className="relleno pct-neutro" style={{ width: `${Math.min(100, Math.max(0, p.consumoOcPercent ?? 0))}%` }} />
            </span>
            {datos.oc ? (
              <dl className="campos">
                <Campo etiqueta="Total OC">{datos.oc.total == null ? "" : fmtMonto(datos.oc.total, datos.oc.moneda)}</Campo>
                <Campo etiqueta="Solicitado">{datos.oc.solicitado == null ? "" : fmtMonto(datos.oc.solicitado, datos.oc.moneda)}</Campo>
                <Campo etiqueta="Pagado">{datos.oc.pagado == null ? "" : fmtMonto(datos.oc.pagado, datos.oc.moneda)}</Campo>
                <Campo etiqueta="Disponible OC">{datos.oc.disponible == null ? "" : fmtMonto(datos.oc.disponible, datos.oc.moneda)}</Campo>
              </dl>
            ) : (
              <p className="aviso">Sin orden de compra asociada.</p>
            )}
          </div>
        </>
      )}
    </>
  );
}

function TabRecibos({ p, cargar, titulo }: { p: Pago; cargar: (c: ReturnType<typeof claveDetalle>) => Promise<ListaRecibos>; titulo: string }) {
  const { datos, error, cargando } = useCarga<ListaRecibos>(true, () => cargar(claveDetalle(p)), `${p.correlativo}|${p.idSite}|${titulo}`);

  return (
    <>
      <p className="panel-titulo">{titulo}</p>
      {cargando && <p className="aviso">Consultando…</p>}
      {error && <p className="error" role="alert">{error}</p>}

      {datos && (
        <>
          {datos.totales.length > 0 && (
            <div className="totales">
              {datos.totales.map((t) => (
                <span key={t.moneda} className="total-moneda">
                  {t.moneda}: <strong>{fmtMonto(t.subtotal, t.moneda)}</strong> <small>({t.cantidad})</small>
                </span>
              ))}
            </div>
          )}
          {datos.items.length === 0 && <p className="aviso">Sin registros.</p>}
          <ul className="recibos">
            {datos.items.map((r) => (
              <li key={`${r.correlativo}-${r.estado}`} className="recibo">
                <span className="pago-fila">
                  <strong>#{r.correlativo}</strong>
                  <small>{fmtFecha(r.fecha)}</small>
                  {r.estadoNombre && <small className="chip">{r.estadoNombre}</small>}
                </span>
                <span className="pago-monto chico">{fmtMonto(r.subtotal, r.moneda)}</span>
                <small className="pago-meta">
                  {[r.responsable, r.tarea].filter(Boolean).join(" · ")}
                </small>
                {r.detalle && <span className="pago-detalle">{r.detalle}</span>}
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
