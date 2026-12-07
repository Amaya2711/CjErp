import { useCallback, useEffect, useMemo, useState } from "react";
import DataGridPro from "../../../components/datagrid/DataGridPro";
import type { GridColumn } from "../../../components/datagrid/types";
import { FiltroOperativoLookup } from "../../../components/lookups/FiltroOperativoLookup";
import { consultarLineasPlanta, rechazarSolicitudesPlanta } from "../../../api/plantaService";
import type { FiltroOperativoValue } from "../../../models/filtroOperativo";
import type { PlantaLinea } from "../../../models/planta";
import { abrirAdjunto } from "../../../utils/adjuntos";
import { getHttpErrorMessage } from "../../../utils/httpError";
import AnexosDialog from "./AnexosDialog";
import { claveLinea, fechaCorta, plantaStyles as styles } from "./plantaComun";

const archivo = (titulo: string, onError: (m: string) => void) => (valor: unknown) => {
  const ruta = String(valor ?? "").trim();
  if (!ruta) return <span style={{ color: "#CBD5E1" }}>—</span>;
  return (
    <button type="button" style={styles.chico} title={titulo} onClick={(e) => { e.stopPropagation(); void abrirAdjunto(ruta).catch((err) => onError(getHttpErrorMessage(err, `No se pudo abrir: ${titulo.toLowerCase()}.`))); }}>
      Ver
    </button>
  );
};

const hace90 = () => {
  const d = new Date(Date.now() - 90 * 86400000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/**
 * Pestaña Reporte (FrmPlanta > Reporte): todas las solicitudes y su etapa actual, por Nro., usuario, sitio y fechas
 * (sin Nro. se usan los últimos 90 días). Permite rechazar solicitudes que aún no avanzaron (estado 1), con motivo obligatorio.
 */
export default function ReportePlantaTab() {
  const [filas, setFilas] = useState<PlantaLinea[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");
  const [mensaje, setMensaje] = useState("");
  const [nro, setNro] = useState("");
  const [usuario, setUsuario] = useState("");
  const [desde, setDesde] = useState(hace90());
  const [hasta, setHasta] = useState("");
  const [usaSitio, setUsaSitio] = useState(false);
  const [sitio, setSitio] = useState<FiltroOperativoValue>({});
  const [seleccion, setSeleccion] = useState<string[]>([]);
  const [anexosDe, setAnexosDe] = useState<PlantaLinea | null>(null);
  const [motivoAbierto, setMotivoAbierto] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [rechazando, setRechazando] = useState(false);

  const buscar = useCallback(async () => {
    const f = usaSitio ? sitio.filtro : undefined;
    if (usaSitio && !f) return setError("Seleccione cliente, proyecto y sitio, o desmarque el filtro por sitio.");
    setCargando(true);
    setError("");
    try {
      setFilas(
        await consultarLineasPlanta({
          etapa: "REPORTE",
          nroSolicitud: nro,
          usuario,
          desde: nro ? undefined : desde || undefined,
          hasta: hasta || undefined,
          idCliente: f?.idCliente,
          idProyecto: f?.idProyecto,
          idSite: f?.idSite,
          correSite: f?.correlativo,
        }),
      );
      setSeleccion([]);
    } catch (err) {
      setError(getHttpErrorMessage(err, "No se pudo consultar."));
    } finally {
      setCargando(false);
    }
  }, [nro, usuario, desde, hasta, usaSitio, sitio]);

  useEffect(() => {
    // Carga inicial de la pestaña (en microtarea para no actualizar estado de forma síncrona dentro del efecto).
    void Promise.resolve().then(buscar);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const columnas = useMemo<GridColumn<PlantaLinea>[]>(() => {
    const ro = (c: GridColumn<PlantaLinea>): GridColumn<PlantaLinea> => ({ ...c, allowEditing: false });
    return [
      ro({ dataField: "contexto", caption: "Solicitud", visible: false, groupIndex: 0, calculateCellValue: (r) => `Solicitud ${r.nroSolicitud} · ${r.nombreCliente ?? ""} · ${r.nombreProyecto ?? ""} · ${r.idSite ?? ""} - ${r.nombreSite ?? ""} · ${r.tipoTrabajo ?? ""}` }),
      ro({ dataField: "nroSolicitud", caption: "Solicitud", width: 105 }),
      ro({ dataField: "posicion", caption: "Pos.", width: 55 }),
      ro({ dataField: "nomEstado", caption: "Etapa", width: 150 }),
      ro({ dataField: "idOcRel", caption: "OC", width: 85 }),
      ro({ dataField: "codPap", caption: "Código", width: 105 }),
      ro({ dataField: "nombreMaterial", caption: "Material", width: 250 }),
      ro({ dataField: "cantSap", caption: "Cant.", dataType: "number", width: 75 }),
      ro({ dataField: "fechaSolicitud", caption: "Fec. solicitud", width: 100, calculateCellValue: (r) => fechaCorta(r.fechaSolicitud) }),
      ro({ dataField: "fechaEntrega", caption: "Fec. entrega", width: 100, calculateCellValue: (r) => fechaCorta(r.fechaEntrega) }),
      ro({ dataField: "usuarioSolicitud", caption: "Usuario", width: 90 }),
      ro({ dataField: "responsable", caption: "Responsable", width: 150 }),
      ro({ dataField: "comprador", caption: "Comprador", width: 150 }),
      ro({ dataField: "fechaRecojo", caption: "Recepción", width: 100, calculateCellValue: (r) => fechaCorta(r.fechaRecojo) }),
      ro({ dataField: "fechaFab", caption: "Ini. fab.", width: 100, calculateCellValue: (r) => fechaCorta(r.fechaFab) }),
      ro({ dataField: "fechaFinFab", caption: "Fin fab.", width: 100, calculateCellValue: (r) => fechaCorta(r.fechaFinFab) }),
      ro({ dataField: "pesoDet", caption: "Peso", dataType: "number", width: 80 }),
      ro({ dataField: "nroGalvanizado", caption: "Nro. galv.", width: 105 }),
      ro({ dataField: "fechaGal", caption: "Ini. galv.", width: 100, calculateCellValue: (r) => fechaCorta(r.fechaGal) }),
      ro({ dataField: "fechaFinGal", caption: "Fin galv.", width: 100, calculateCellValue: (r) => fechaCorta(r.fechaFinGal) }),
      ro({ dataField: "fechaDespacho", caption: "Despacho", width: 100, calculateCellValue: (r) => fechaCorta(r.fechaDespacho) }),
      ro({ dataField: "rutaPre", caption: "Presup.", width: 70, allowFiltering: false, cellRender: archivo("Presupuesto", setError) }),
      ro({ dataField: "imgGuiaGal", caption: "Guía", width: 60, allowFiltering: false, cellRender: archivo("Guía", setError) }),
      ro({ dataField: "imgPckGal", caption: "Packing", width: 70, allowFiltering: false, cellRender: archivo("Packing", setError) }),
      ro({ dataField: "imgDespacho", caption: "Img. desp.", width: 80, allowFiltering: false, cellRender: archivo("Imagen de despacho", setError) }),
      ro({
        dataField: "cantImg",
        caption: "Anx",
        width: 80,
        alignment: "center",
        allowFiltering: false,
        cellRender: (v, r) => (
          <button type="button" style={styles.chico} onClick={(e) => { e.stopPropagation(); setAnexosDe(r); }}>{String(v ?? 0)} ver</button>
        ),
      }),
    ];
  }, []);

  // Solo se pueden rechazar solicitudes sin flujo avanzado: todas sus líneas en estado 1.
  const rechazables = useMemo(() => {
    const avanzadas = new Set(filas.filter((f) => f.idEstado > 1 && f.idEstado !== 99).map((f) => f.nroSolicitud));
    return (fila: PlantaLinea) => fila.idEstado === 1 && !avanzadas.has(fila.nroSolicitud);
  }, [filas]);

  const solicitudesElegidas = useMemo(() => {
    const set = new Set(seleccion);
    return [...new Set(filas.filter((f) => set.has(claveLinea(f))).map((f) => f.nroSolicitud))];
  }, [filas, seleccion]);

  const rechazar = async () => {
    if (!motivo.trim()) return setError("Ingrese el motivo del rechazo.");
    setRechazando(true);
    setError("");
    try {
      const r = await rechazarSolicitudesPlanta(solicitudesElegidas, motivo.trim());
      setMensaje(`${r.procesadas} solicitud(es) rechazada(s).`);
      setMotivoAbierto(false);
      setMotivo("");
      await buscar();
    } catch (err) {
      setError(getHttpErrorMessage(err, "No se pudo rechazar."));
    } finally {
      setRechazando(false);
    }
  };

  return (
    <div style={styles.root}>
      {error ? <div style={styles.error}>{error}</div> : null}
      {mensaje ? <div style={styles.ok}>{mensaje}</div> : null}

      <div style={styles.toolbar}>
        <input value={nro} onChange={(e) => setNro(e.target.value.replace(/\D/g, ""))} placeholder="Nro. solicitud" style={{ ...styles.input, width: 130 }} onKeyDown={(e) => e.key === "Enter" && void buscar()} />
        <input value={usuario} onChange={(e) => setUsuario(e.target.value)} placeholder="Usuario" style={{ ...styles.input, width: 110 }} maxLength={10} onKeyDown={(e) => e.key === "Enter" && void buscar()} />
        <label style={styles.check}>Desde <input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} style={styles.input} disabled={Boolean(nro)} /></label>
        <label style={styles.check}>Hasta <input type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} style={styles.input} disabled={Boolean(nro)} /></label>
        <label style={styles.check}><input type="checkbox" checked={usaSitio} onChange={(e) => setUsaSitio(e.target.checked)} /> Por sitio</label>
        {usaSitio ? <div style={{ flex: 1, minWidth: 320 }}><FiltroOperativoLookup value={sitio} onChange={setSitio} showOt={false} showTarea={false} /></div> : null}
        <button type="button" style={styles.secondary} onClick={() => void buscar()} disabled={cargando}>{cargando ? "Buscando…" : "Buscar"}</button>
        <button
          type="button"
          style={{ ...styles.primary, background: "#B91C1C" }}
          disabled={solicitudesElegidas.length === 0}
          onClick={() => { setMensaje(""); setMotivoAbierto(true); }}
          title="Solo solicitudes cuyas líneas siguen en la primera etapa"
        >
          Rechazar solicitud
        </button>
      </div>

      <div style={styles.gridHost}>
        <DataGridPro<PlantaLinea>
          dataSource={filas}
          columns={columnas}
          keyExpr={claveLinea}
          height="fill"
          loading={cargando}
          paging={false}
          selection="multiple"
          selectedKeys={seleccion}
          isRowSelectable={rechazables}
          onSelectionChanged={(keys) => setSeleccion(keys)}
          exportFileName="planta_reporte"
          stateStoringKey="planta-reporte"
          rowStyle={(r) => (r.idEstado === 99 ? { color: "#B91C1C" } : undefined)}
          noDataText="Sin solicitudes para los filtros indicados."
        />
      </div>

      {motivoAbierto ? (
        <div style={styles.overlay}>
          <div style={styles.dialogo}>
            <strong>Rechazar {solicitudesElegidas.length} solicitud(es)</strong>
            <span style={{ fontSize: 13, color: "#475569" }}>{solicitudesElegidas.join(", ")}</span>
            <textarea value={motivo} onChange={(e) => setMotivo(e.target.value)} rows={3} placeholder="Motivo del rechazo (obligatorio)" style={{ ...styles.input, resize: "vertical" }} maxLength={500} />
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <button type="button" style={styles.secondary} onClick={() => setMotivoAbierto(false)} disabled={rechazando}>Cancelar</button>
              <button type="button" style={{ ...styles.primary, background: "#B91C1C" }} onClick={() => void rechazar()} disabled={rechazando}>{rechazando ? "Rechazando…" : "Rechazar"}</button>
            </div>
          </div>
        </div>
      ) : null}
      {anexosDe ? <AnexosDialog linea={anexosDe} onClose={() => setAnexosDe(null)} /> : null}
    </div>
  );
}
