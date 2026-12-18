import { useCallback, useEffect, useMemo, useState, type CSSProperties } from "react";
import AppPage from "../../../components/base/AppPage";
import AppStatusMessage from "../../../components/base/AppStatusMessage";
import InputBase from "../../../components/base/InputBase";
import SelectBase from "../../../components/base/SelectBase";
import SidePanelForm from "../../../components/base/SidePanelForm";
import DataGridPro from "../../../components/datagrid/DataGridPro";
import type { GridColumn } from "../../../components/datagrid/types";
import {
  consultarTicketGuia,
  descargarArchivoGuia,
  eliminarBorradorGuia,
  emitirGuia,
  guardarGuia,
  listarGuias,
  obtenerConfigGre,
  obtenerGuia,
  type GreConfig,
  type GreDetalle,
  type GreGuia,
  type GreGuardar,
} from "../../../api/guiaRemisionService";
import { listarUbigeos } from "../../../api/ubigeoService";
import type { UbigeoOption } from "../../../models/ubigeo";
import { getHttpErrorMessage } from "../../../utils/httpError";
import CampoBuscable, { type OpcionBuscable } from "./equipos/solicitud/CampoBuscable";

/**
 * Guía de Remisión Electrónica (GRE remitente, tipo 09) emitida por la API de SUNAT.
 * API: /api/logistica/guias-remision (GuiaRemisionController → GuiaRemisionService). SQL: Database/Logistica/44 y menú 45 (PV: no ejecutados).
 * Con SunatGre:EnvioHabilitado = false solo se genera y firma el XML (modo prueba); no se llama a SUNAT.
 */

const MOTIVOS = [
  { value: "01", label: "01 - Venta" },
  { value: "02", label: "02 - Compra" },
  { value: "04", label: "04 - Traslado entre establecimientos de la misma empresa" },
  { value: "08", label: "08 - Importación" },
  { value: "09", label: "09 - Exportación" },
  { value: "13", label: "13 - Otros" },
];
const TIPOS_DOC = [
  { value: "1", label: "DNI" },
  { value: "6", label: "RUC" },
  { value: "4", label: "Carnet de extranjería" },
  { value: "7", label: "Pasaporte" },
];
const UNIDADES = [
  { value: "NIU", label: "Unidad (NIU)" },
  { value: "KGM", label: "Kilogramo (KGM)" },
  { value: "ZZ", label: "Servicio (ZZ)" },
];
const ESTADOS = ["BORRADOR", "FIRMADA", "ENVIADA", "ACEPTADA", "RECHAZADA", "ERROR"];

const hoy = () => new Date().toISOString().slice(0, 10);

const detalleVacio = (item: number): GreDetalle => ({ item, cantidad: 1, unidadCodigo: "NIU", descripcion: "", codigoBien: "" });

const nuevoForm = (ruc: string, serie: string): GreGuardar => ({
  idGuia: null,
  rucEmisor: ruc,
  serie,
  fechaTraslado: hoy(),
  motivoCodigo: "13",
  motivoDescripcion: "TRASLADO DE EQUIPOS",
  modalidadCodigo: "01",
  pesoBrutoTotal: 0,
  unidadPeso: "KGM",
  destinatarioTipoDoc: "1",
  destinatarioNroDoc: "",
  destinatarioNombre: "",
  partidaUbigeo: "150114",
  partidaDireccion: "AV. JAVIER PRADO ESTE NRO. 5790 - LA MOLINA - LIMA - LIMA",
  llegadaUbigeo: "",
  llegadaDireccion: "",
  transportistaRuc: "",
  transportistaNombre: "",
  transportistaMtc: "",
  observaciones: "",
  nroSolicitud: null,
  detalle: [detalleVacio(1)],
});

const colorEstado = (e: string): CSSProperties => {
  const mapa: Record<string, [string, string]> = {
    BORRADOR: ["#F1F5F9", "#475569"],
    FIRMADA: ["#EFF6FF", "#1D4ED8"],
    ENVIADA: ["#FEF9C3", "#A16207"],
    ACEPTADA: ["#ECFDF5", "#047857"],
    RECHAZADA: ["#FEF2F2", "#B91C1C"],
    ERROR: ["#FEF2F2", "#B91C1C"],
  };
  const [bg, fg] = mapa[e] ?? ["#F1F5F9", "#475569"];
  return { background: bg, color: fg, borderRadius: 999, padding: "2px 10px", fontWeight: 800, fontSize: 12 };
};

export default function GuiaRemisionPage() {
  const [config, setConfig] = useState<GreConfig | null>(null);
  const [guias, setGuias] = useState<GreGuia[]>([]);
  const [ubigeos, setUbigeos] = useState<UbigeoOption[]>([]);
  const [cargando, setCargando] = useState(false);
  const [trabajando, setTrabajando] = useState(false);
  const [mensaje, setMensaje] = useState<{ tono: "info" | "success" | "error"; texto: string } | null>(null);
  const [filtroEstado, setFiltroEstado] = useState("");
  const [desde, setDesde] = useState("");
  const [hasta, setHasta] = useState("");
  const [seleccion, setSeleccion] = useState<GreGuia | null>(null);
  const [panel, setPanel] = useState(false);
  const [form, setForm] = useState<GreGuardar>(nuevoForm("", ""));
  const [errorForm, setErrorForm] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    setCargando(true);
    try {
      setGuias(await listarGuias({ estado: filtroEstado || undefined, desde: desde || undefined, hasta: hasta || undefined }));
    } catch (e) {
      setMensaje({ tono: "error", texto: getHttpErrorMessage(e, "No se pudo cargar las guías.") });
    } finally {
      setCargando(false);
    }
  }, [filtroEstado, desde, hasta]);

  useEffect(() => {
    void (async () => {
      try {
        setConfig(await obtenerConfigGre());
      } catch (e) {
        setMensaje({ tono: "error", texto: getHttpErrorMessage(e, "No se pudo cargar la configuración de guías.") });
      }
      try {
        setUbigeos(await listarUbigeos());
      } catch {
        /* el ubigeo se puede escribir a mano */
      }
    })();
  }, []);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  // Código del ubigeo = dbo.Ubigeo.CodUbigeo (6 dígitos); se busca por nombre (acepta espacios, tildes y palabras en cualquier orden).
  const opcionesUbigeo = useMemo<OpcionBuscable[]>(
    () => ubigeos.map((u) => ({ id: (u.codUbigeo?.trim() || String(u.idUbigeo)), etiqueta: u.nombreUbigeo })),
    [ubigeos],
  );
  const alPartida = useCallback((id: string | null) => setForm((f) => ({ ...f, partidaUbigeo: id ?? "" })), []);
  const alLlegada = useCallback((id: string | null) => setForm((f) => ({ ...f, llegadaUbigeo: id ?? "" })), []);

  const seriesDelEmisor = useMemo(() => (config?.series ?? []).filter((s) => s.ruc === form.rucEmisor), [config, form.rucEmisor]);

  const abrirNueva = () => {
    const ruc = config?.emisores[0]?.ruc ?? "";
    const serie = (config?.series ?? []).find((s) => s.ruc === ruc)?.serie ?? "";
    setForm(nuevoForm(ruc, serie));
    setErrorForm(null);
    setPanel(true);
  };

  const abrirEdicion = async (g: GreGuia) => {
    if (g.estado !== "BORRADOR") {
      setMensaje({ tono: "info", texto: "Solo se puede modificar una guía en BORRADOR. Una emitida no se edita." });
      return;
    }
    try {
      const c = await obtenerGuia(g.idGuia);
      setForm({ ...c, idGuia: c.idGuia, detalle: c.detalle.length ? c.detalle : [detalleVacio(1)] });
      setErrorForm(null);
      setPanel(true);
    } catch (e) {
      setMensaje({ tono: "error", texto: getHttpErrorMessage(e, "No se pudo abrir la guía.") });
    }
  };

  const guardar = async (): Promise<GreGuia | null> => {
    setTrabajando(true);
    setErrorForm(null);
    try {
      const guardada = await guardarGuia({
        ...form,
        detalle: form.detalle.map((d, i) => ({ ...d, item: i + 1 })),
      });
      setPanel(false);
      setMensaje({ tono: "success", texto: `Borrador guardado (${guardada.serie}, aún sin número: se asigna al emitir).` });
      await cargar();
      return guardada;
    } catch (e) {
      setErrorForm(getHttpErrorMessage(e, "No se pudo guardar la guía."));
      return null;
    } finally {
      setTrabajando(false);
    }
  };

  const ejecutar = async (accion: () => Promise<void>, fallo: string) => {
    setTrabajando(true);
    setMensaje(null);
    try {
      await accion();
    } catch (e) {
      setMensaje({ tono: "error", texto: getHttpErrorMessage(e, fallo) });
    } finally {
      setTrabajando(false);
    }
  };

  const emitir = (g: GreGuia) => {
    const aviso = config?.envioHabilitado
      ? "Se asignará el correlativo y se ENVIARÁ a SUNAT. ¿Continuar?"
      : "Se asignará el correlativo y se generará y firmará el XML (modo prueba: NO se envía a SUNAT). ¿Continuar?";
    if (!window.confirm(aviso)) return;
    void ejecutar(async () => {
      const r = await emitirGuia(g.idGuia);
      setMensaje({ tono: r.guia.estado === "RECHAZADA" || r.guia.estado === "ERROR" ? "error" : "success", texto: `${r.guia.numeroCompleto}: ${r.mensaje}` });
      setSeleccion(r.guia);
      await cargar();
    }, "No se pudo emitir la guía.");
  };

  const consultarTicket = (g: GreGuia) =>
    ejecutar(async () => {
      const r = await consultarTicketGuia(g.idGuia);
      setMensaje({ tono: r.guia.estado === "RECHAZADA" ? "error" : "info", texto: `${r.guia.numeroCompleto}: ${r.mensaje}` });
      setSeleccion(r.guia);
      await cargar();
    }, "No se pudo consultar el ticket.");

  const eliminar = (g: GreGuia) => {
    if (!window.confirm("¿Eliminar este borrador?")) return;
    void ejecutar(async () => {
      await eliminarBorradorGuia(g.idGuia);
      setSeleccion(null);
      setMensaje({ tono: "success", texto: "Borrador eliminado." });
      await cargar();
    }, "No se pudo eliminar el borrador.");
  };

  const descargar = (g: GreGuia, tipo: "xml" | "cdr" | "pdf") =>
    ejecutar(
      () => descargarArchivoGuia(g.idGuia, tipo, `${g.rucEmisor}-09-${g.serie}-${g.numero ?? "borrador"}.${tipo === "cdr" ? "zip" : tipo}`),
      "No se pudo descargar el archivo.",
    );

  const set = <K extends keyof GreGuardar>(k: K, v: GreGuardar[K]) => setForm((f) => ({ ...f, [k]: v }));
  const setDet = (i: number, p: Partial<GreDetalle>) => setForm((f) => ({ ...f, detalle: f.detalle.map((d, j) => (j === i ? { ...d, ...p } : d)) }));

  const columnas: GridColumn<GreGuia>[] = [
    { dataField: "numeroCompleto", caption: "Número", width: 140 },
    { dataField: "estado", caption: "Estado", width: 110, cellRender: (v) => <span style={colorEstado(String(v))}>{String(v)}</span> },
    { dataField: "fechaEmision", caption: "Emisión", dataType: "datetime", width: 150 },
    { dataField: "fechaTraslado", caption: "Traslado", dataType: "date", width: 100 },
    { dataField: "destinatarioNombre", caption: "Destinatario", minWidth: 200 },
    { dataField: "llegadaDireccion", caption: "Destino", minWidth: 220 },
    { dataField: "transportistaNombre", caption: "Transportista", minWidth: 160 },
    { dataField: "pesoBrutoTotal", caption: "Peso", dataType: "number", width: 80, alignment: "right" },
    { dataField: "ambiente", caption: "Ambiente", width: 100 },
    { dataField: "mensajeSunat", caption: "Mensaje SUNAT", minWidth: 200 },
    { dataField: "usuarioCreacion", caption: "Usuario", width: 100 },
  ];

  const g = seleccion;
  const modoPrueba = config && !config.envioHabilitado;

  return (
    <AppPage title="Guía de remisión electrónica">
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {modoPrueba ? (
          <AppStatusMessage tone="info">
            Modo prueba: al emitir se asigna el correlativo y se genera y firma el XML, pero <b>no se envía a SUNAT</b> (SunatGre:EnvioHabilitado = false).
            {!config?.certificadoConfigurado ? " No hay certificado configurado: se usa uno autofirmado solo para probar la firma." : ""}
          </AppStatusMessage>
        ) : null}
        {mensaje ? <AppStatusMessage tone={mensaje.tono}>{mensaje.texto}</AppStatusMessage> : null}

        <div style={estilos.barra}>
          <button type="button" style={estilos.primario} onClick={abrirNueva} disabled={!config || trabajando}>
            Nueva guía
          </button>
          <SelectBase
            label="Estado"
            value={filtroEstado}
            onChange={(e) => setFiltroEstado(e.target.value)}
            options={ESTADOS.map((e) => ({ value: e, label: e }))}
            placeholder="Todos"
            style={{ width: 150 }}
          />
          <InputBase label="Creada desde" type="date" value={desde} onChange={(e) => setDesde(e.target.value)} style={{ width: 160 }} />
          <InputBase label="hasta" type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} style={{ width: 160 }} />
          <div style={{ flex: 1 }} />
          {g ? (
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {g.estado === "BORRADOR" ? (
                <>
                  <button type="button" style={estilos.secundario} onClick={() => void abrirEdicion(g)} disabled={trabajando}>Editar</button>
                  <button type="button" style={estilos.primario} onClick={() => emitir(g)} disabled={trabajando}>Emitir</button>
                  <button type="button" style={estilos.peligro} onClick={() => eliminar(g)} disabled={trabajando}>Eliminar</button>
                </>
              ) : null}
              {g.estado === "ERROR" ? (
                <button type="button" style={estilos.primario} onClick={() => emitir(g)} disabled={trabajando}>Reintentar emisión</button>
              ) : null}
              {g.ticket && (g.estado === "ENVIADA" || g.estado === "ERROR") ? (
                <button type="button" style={estilos.secundario} onClick={() => void consultarTicket(g)} disabled={trabajando}>Consultar ticket</button>
              ) : null}
              <button type="button" style={estilos.secundario} onClick={() => void descargar(g, "pdf")} disabled={trabajando}>PDF</button>
              {g.tieneXml ? <button type="button" style={estilos.secundario} onClick={() => void descargar(g, "xml")} disabled={trabajando}>XML firmado</button> : null}
              {g.tieneCdr ? <button type="button" style={estilos.secundario} onClick={() => void descargar(g, "cdr")} disabled={trabajando}>CDR</button> : null}
            </div>
          ) : (
            <span style={{ color: "#64748B", fontSize: 13 }}>Seleccione una guía para ver sus acciones.</span>
          )}
        </div>

        <DataGridPro<GreGuia>
          dataSource={guias}
          columns={columnas}
          keyExpr="idGuia"
          height="62vh"
          loading={cargando}
          noDataText="No hay guías para los filtros seleccionados."
          stateStoringKey="gre-guias"
          selection="single"
          onSelectionChanged={(_keys, rows) => setSeleccion(rows[0] ?? null)}
          onRowDoubleClick={(row) => void abrirEdicion(row)}
          showSearchPanel={false}
          autoExpandAll={false}
          rowAlternation={false}
          rowPadding="4px 8px"
          paging={{ pageSize: 50, pageSizes: [20, 50, 100] }}
        />
      </div>

      <SidePanelForm
        open={panel}
        title={form.idGuia ? "Editar borrador de guía" : "Nueva guía de remisión"}
        subtitle="Remitente. Traslado en modalidad pública (transporte de terceros). El número se asigna al emitir."
        maxWidth={980}
        onClose={() => (trabajando ? undefined : setPanel(false))}
        footer={
          <>
            <button type="button" style={estilos.secundario} onClick={() => setPanel(false)} disabled={trabajando}>Cancelar</button>
            <button type="button" style={estilos.primario} onClick={() => void guardar()} disabled={trabajando}>
              {trabajando ? "Guardando..." : "Guardar borrador"}
            </button>
          </>
        }
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {errorForm ? <AppStatusMessage tone="error">{errorForm}</AppStatusMessage> : null}

          <Seccion titulo="Emisor y traslado">
            <SelectBase label="Empresa emisora" value={form.rucEmisor} onChange={(e) => {
              const ruc = e.target.value;
              setForm((f) => ({ ...f, rucEmisor: ruc, serie: (config?.series ?? []).find((s) => s.ruc === ruc)?.serie ?? "" }));
            }} options={(config?.emisores ?? []).map((x) => ({ value: x.ruc, label: `${x.razonSocial} (${x.ruc})` }))} />
            <SelectBase label="Serie" value={form.serie} onChange={(e) => set("serie", e.target.value)} options={seriesDelEmisor.map((s) => ({ value: s.serie, label: `${s.serie} (último: ${s.ultimo})` }))} />
            <InputBase label="Fecha de entrega al transportista" type="date" value={form.fechaTraslado} onChange={(e) => set("fechaTraslado", e.target.value)} />
            <SelectBase label="Motivo de traslado" value={form.motivoCodigo} onChange={(e) => set("motivoCodigo", e.target.value)} options={MOTIVOS} />
            <InputBase label="Descripción del motivo" value={form.motivoDescripcion ?? ""} onChange={(e) => set("motivoDescripcion", e.target.value)} />
            <InputBase label="Peso bruto total (KGM)" type="number" min={0} step="0.001" value={form.pesoBrutoTotal || ""} onChange={(e) => set("pesoBrutoTotal", Number(e.target.value))} />
          </Seccion>

          <Seccion titulo="Destinatario">
            <SelectBase label="Tipo de documento" value={form.destinatarioTipoDoc} onChange={(e) => set("destinatarioTipoDoc", e.target.value)} options={TIPOS_DOC} />
            <InputBase label="Nº de documento" value={form.destinatarioNroDoc} onChange={(e) => set("destinatarioNroDoc", e.target.value.trim())} />
            <InputBase label="Nombre / razón social" value={form.destinatarioNombre} onChange={(e) => set("destinatarioNombre", e.target.value.toUpperCase())} />
          </Seccion>

          <Seccion titulo="Punto de partida y de llegada">
            <CampoUbigeo etiqueta="Ubigeo de partida (distrito)" opciones={opcionesUbigeo} value={form.partidaUbigeo || null} onChange={alPartida} />
            <InputBase label="Dirección de partida" value={form.partidaDireccion} onChange={(e) => set("partidaDireccion", e.target.value.toUpperCase())} />
            <CampoUbigeo etiqueta="Ubigeo de llegada (distrito)" opciones={opcionesUbigeo} value={form.llegadaUbigeo || null} onChange={alLlegada} />
            <InputBase label="Dirección de llegada" value={form.llegadaDireccion} onChange={(e) => set("llegadaDireccion", e.target.value.toUpperCase())} />
          </Seccion>

          <Seccion titulo="Transportista (modalidad pública)">
            <InputBase label="RUC del transportista" maxLength={11} value={form.transportistaRuc ?? ""} onChange={(e) => set("transportistaRuc", e.target.value.trim())} />
            <InputBase label="Razón social" value={form.transportistaNombre ?? ""} onChange={(e) => set("transportistaNombre", e.target.value.toUpperCase())} />
            <InputBase label="Nº de registro MTC (opcional)" value={form.transportistaMtc ?? ""} onChange={(e) => set("transportistaMtc", e.target.value.trim())} />
          </Seccion>

          <Seccion titulo="Bienes por transportar" una>
            {form.detalle.map((d, i) => (
              <div key={i} style={estilos.lineaBien}>
                <InputBase label={i === 0 ? "Cant." : undefined} type="number" min={0} step="0.001" value={d.cantidad || ""} onChange={(e) => setDet(i, { cantidad: Number(e.target.value) })} style={{ width: 90 }} />
                <SelectBase label={i === 0 ? "Unidad" : undefined} value={d.unidadCodigo} onChange={(e) => setDet(i, { unidadCodigo: e.target.value })} options={UNIDADES} style={{ width: 150 }} />
                <InputBase label={i === 0 ? "Código (opc.)" : undefined} value={d.codigoBien ?? ""} onChange={(e) => setDet(i, { codigoBien: e.target.value })} style={{ width: 120 }} />
                <InputBase label={i === 0 ? "Descripción detallada" : undefined} value={d.descripcion} onChange={(e) => setDet(i, { descripcion: e.target.value.toUpperCase() })} style={{ flex: 1 }} />
                <button
                  type="button"
                  style={{ ...estilos.secundario, alignSelf: "flex-end" }}
                  disabled={form.detalle.length === 1}
                  onClick={() => setForm((f) => ({ ...f, detalle: f.detalle.filter((_, j) => j !== i) }))}
                >
                  Quitar
                </button>
              </div>
            ))}
            <div>
              <button type="button" style={estilos.secundario} onClick={() => setForm((f) => ({ ...f, detalle: [...f.detalle, detalleVacio(f.detalle.length + 1)] }))}>
                + Agregar bien
              </button>
            </div>
          </Seccion>

          <Seccion titulo="Observaciones" una>
            <InputBase value={form.observaciones ?? ""} maxLength={500} onChange={(e) => set("observaciones", e.target.value.toUpperCase())} />
          </Seccion>
        </div>
      </SidePanelForm>
    </AppPage>
  );
}

function CampoUbigeo({ etiqueta, opciones, value, onChange }: { etiqueta: string; opciones: OpcionBuscable[]; value: string | null; onChange: (id: string | null) => void }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, minWidth: 0 }}>
      <label style={{ fontSize: 13, fontWeight: 700, color: "#334155" }}>{etiqueta}</label>
      <CampoBuscable opciones={opciones} value={value} onChange={onChange} placeholder="Escriba el distrito (ej. La Molina)…" style={estilos.campoUbigeo} />
      <span style={{ fontSize: 12, color: "#64748B" }}>{value ? `Código ubigeo: ${value}` : "Sin elegir"}</span>
    </div>
  );
}

function Seccion({ titulo, children, una }: { titulo: string; children: React.ReactNode; una?: boolean }) {
  return (
    <section style={{ border: "1px solid #E5E7EB", borderRadius: 12, padding: 14, background: "#FFFFFF" }}>
      <h3 style={{ margin: "0 0 10px", fontSize: 14, fontWeight: 800, color: "#0F172A" }}>{titulo}</h3>
      <div style={una ? { display: "flex", flexDirection: "column", gap: 10 } : { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 12 }}>
        {children}
      </div>
    </section>
  );
}

const estilos: Record<string, CSSProperties> = {
  barra: { display: "flex", alignItems: "flex-end", gap: 12, flexWrap: "wrap" },
  lineaBien: { display: "flex", gap: 8, alignItems: "flex-start" },
  primario: { borderRadius: 12, border: "none", background: "#3559E0", color: "#FFFFFF", padding: "10px 16px", fontWeight: 800, cursor: "pointer" },
  secundario: { borderRadius: 12, border: "1px solid #CBD5E1", background: "#FFFFFF", color: "#334155", padding: "10px 16px", fontWeight: 700, cursor: "pointer" },
  campoUbigeo: { width: "100%", boxSizing: "border-box", borderRadius: 12, border: "1px solid #CBD5E1", padding: "10px 12px", fontSize: 14, background: "#FFFFFF" },
  peligro: { borderRadius: 12, border: "none", background: "#DC2626", color: "#FFFFFF", padding: "10px 16px", fontWeight: 800, cursor: "pointer" },
};
