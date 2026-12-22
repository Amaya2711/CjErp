import { useCallback, useEffect, useMemo, useState } from "react";
import ConfirmDialog from "../../../components/base/ConfirmDialog";
import DataGridPro from "../../../components/datagrid/DataGridPro";
import type { GridColumn } from "../../../components/datagrid/types";
import { FiltroOperativoLookup } from "../../../components/lookups/FiltroOperativoLookup";
import {
  actualizarLineasPlanta,
  consultarLineasPlanta,
  grabarEtapaPlanta,
  listarOrdenesCompraPlanta,
  subirArchivoPlanta,
} from "../../../api/plantaService";
import type { FiltroOperativoValue } from "../../../models/filtroOperativo";
import type { PlantaCampo, PlantaEtapa, PlantaLinea, PlantaOrdenCompra, TipoArchivoPlanta } from "../../../models/planta";
import { abrirAdjunto } from "../../../utils/adjuntos";
import { getHttpErrorMessage } from "../../../utils/httpError";
import {
  aClave,
  aLookup,
  claveLinea,
  elegirArchivo,
  fechaCorta,
  nombreDe,
  plantaStyles as styles,
  useCatalogosPlanta,
  type CatalogosPlanta,
} from "./plantaComun";
import AnexosDialog from "./AnexosDialog";

export type EtapaTrabajo = Exclude<PlantaEtapa, "REPORTE">;

type CampoEdit = {
  campo: PlantaCampo;
  field: keyof PlantaLinea;
  caption: string;
  tipo: "date" | "number" | "select" | "archivo";
  cat?: keyof CatalogosPlanta;
  width: number;
  archivo?: TipoArchivoPlanta;
};

type CampoMasivo = { campo: PlantaCampo; field: keyof PlantaLinea; caption: string; tipo: "select" | "date" | "archivo"; cat?: keyof CatalogosPlanta; archivo?: TipoArchivoPlanta };

type Config = {
  boton: string;
  /** Estados del flujo (informativo): de dónde a dónde pasa la línea al grabar. */
  pasa: string;
  conOc: boolean;
  campos: CampoEdit[];
  masivo: CampoMasivo[];
  validador?: boolean;
  panelOc?: boolean;
};

/** Qué se edita, qué se aplica en masa y a qué estado pasa cada etapa (equivale a cada pestaña "X ..." de FrmPlanta). */
const CONFIG: Record<EtapaTrabajo, Config> = {
  ASIGNAR: {
    boton: "Asignar",
    pasa: "Asignación → Requerir",
    conOc: false,
    campos: [],
    masivo: [{ campo: "IdRespReq", field: "idRespReq", caption: "Responsable", tipo: "select", cat: "responsables" }],
    validador: true,
  },
  REQUERIR: {
    boton: "Requerir",
    pasa: "Requerimiento → Comprar",
    conOc: false,
    campos: [{ campo: "RutaPre", field: "rutaPre", caption: "Presupuesto", tipo: "archivo", width: 150, archivo: "presupuesto" }],
    masivo: [
      { campo: "IdRespReq", field: "idRespReq", caption: "Responsable", tipo: "select", cat: "responsables" },
      { campo: "RutaPre", field: "rutaPre", caption: "Presupuesto masivo", tipo: "archivo", archivo: "presupuesto" },
    ],
  },
  COMPRAR: {
    boton: "Comprar",
    pasa: "Compra → Recepcionar (una fila por OC)",
    conOc: false,
    campos: [],
    masivo: [{ campo: "IdRespReq", field: "idRespReq", caption: "Responsable", tipo: "select", cat: "proveedores" }],
    panelOc: true,
  },
  RECEPCIONAR: {
    boton: "Recepcionar",
    pasa: "Recepción → Fabricar",
    conOc: true,
    campos: [
      { campo: "FechaRecojo", field: "fechaRecojo", caption: "Fec. recepción", tipo: "date", width: 120 },
      { campo: "IdEstAdicional", field: "idEstAdicional", caption: "Observación recepción", tipo: "select", cat: "recepcion", width: 170 },
    ],
    masivo: [{ campo: "FechaRecojo", field: "fechaRecojo", caption: "Fec. recepción", tipo: "date" }],
  },
  FABRICAR: {
    boton: "Cerrar fabricación",
    pasa: "Fabricación → Galvanizar",
    conOc: true,
    campos: [
      { campo: "FechaFab", field: "fechaFab", caption: "Ini. fabricación", tipo: "date", width: 125 },
      { campo: "FechaFinFab", field: "fechaFinFab", caption: "Fin fabricación", tipo: "date", width: 125 },
      { campo: "IdEstadoFab", field: "idEstadoFab", caption: "Estado fab.", tipo: "select", cat: "estadoFab", width: 140 },
      { campo: "PesoDet", field: "pesoDet", caption: "Peso", tipo: "number", width: 90 },
    ],
    masivo: [{ campo: "FechaFab", field: "fechaFab", caption: "Ini. fabricación", tipo: "date" }],
  },
  GALVANIZAR: {
    boton: "Cerrar galvanizado",
    pasa: "Galvanizado → Despachar",
    conOc: true,
    campos: [
      { campo: "IdProveedorGal", field: "idProveedorGal", caption: "Proveedor", tipo: "select", cat: "provGalvanizado", width: 170 },
      { campo: "FechaGal", field: "fechaGal", caption: "Ini. galvanizado", tipo: "date", width: 125 },
      { campo: "FechaFinGal", field: "fechaFinGal", caption: "Fin galvanizado", tipo: "date", width: 125 },
      { campo: "ImgGuiaGal", field: "imgGuiaGal", caption: "Guía", tipo: "archivo", width: 130, archivo: "guia" },
      { campo: "ImgPckGal", field: "imgPckGal", caption: "Packing", tipo: "archivo", width: 130, archivo: "packing" },
    ],
    masivo: [{ campo: "FechaGal", field: "fechaGal", caption: "Ini. galvanizado", tipo: "date" }],
  },
  DESPACHAR: {
    boton: "Despachar",
    pasa: "Despacho → Cerrado",
    conOc: true,
    campos: [
      { campo: "FechaDespacho", field: "fechaDespacho", caption: "Fec. despacho", tipo: "date", width: 120 },
      { campo: "ImgDespacho", field: "imgDespacho", caption: "Imagen despacho", tipo: "archivo", width: 140, archivo: "despacho" },
      { campo: "IdEstadoDespacho", field: "idEstadoDespacho", caption: "Estado despacho", tipo: "select", cat: "stockDespacho", width: 150 },
    ],
    masivo: [{ campo: "FechaDespacho", field: "fechaDespacho", caption: "Fec. despacho", tipo: "date" }],
  },
};

const claveOc = (o: PlantaOrdenCompra) => `${o.idOc}|${o.correlativo ?? ""}`;

const COLUMNAS_OC: GridColumn<PlantaOrdenCompra>[] = [
  { dataField: "idOc", caption: "OC", width: 90 },
  { dataField: "nombreCliente", caption: "Cliente", width: 130 },
  { dataField: "nombreProyecto", caption: "Proyecto", width: 150 },
  { dataField: "idSite", caption: "Site", width: 80 },
  { dataField: "nombreSite", caption: "Desc. site", width: 170 },
  { dataField: "tipoTrabajo", caption: "Trabajo", width: 110 },
  { dataField: "moneda", caption: "Moneda", width: 80 },
  { dataField: "total", caption: "Total", dataType: "number", width: 100, format: { type: "fixedPoint", precision: 2 } },
  { dataField: "formaPago", caption: "Forma pago", width: 110 },
  { dataField: "responsable", caption: "Responsable", width: 150 },
  { dataField: "fechaCreacion", caption: "Fecha", width: 95, calculateCellValue: (r) => fechaCorta(r.fechaCreacion) },
  { dataField: "idEstado", caption: "Estado", width: 70 },
];

/**
 * Pestañas de seguimiento de planta (Asignar, Requerir, Comprar, Recepcionar, Fabricar, Galvanizar, Despachar).
 * Cada celda editable se guarda al editarla (sp_Planta_Linea_Actualizar, con auditoría) y el botón de la etapa mueve las líneas
 * marcadas a la siguiente (sp_Planta_Etapa_Grabar, una transacción que valida lo guardado). Equivale a CargarReponsable + Grabar* del VB.
 */
export default function EtapaPlantaTab({ etapa }: { etapa: EtapaTrabajo }) {
  const cfg = CONFIG[etapa];
  const { catalogos, error: errorCatalogos } = useCatalogosPlanta();

  const [filas, setFilas] = useState<PlantaLinea[]>([]);
  const [seleccion, setSeleccion] = useState<string[]>([]);
  const [cargando, setCargando] = useState(true);
  const [trabajando, setTrabajando] = useState(false);
  const [error, setError] = useState("");
  const [mensaje, setMensaje] = useState("");

  const [nroSolicitud, setNroSolicitud] = useState("");
  const [usaSitio, setUsaSitio] = useState(false);
  const [sitio, setSitio] = useState<FiltroOperativoValue>({});
  const [idResponsable, setIdResponsable] = useState("");

  const [masivoIdx, setMasivoIdx] = useState(0);
  const [masivoValor, setMasivoValor] = useState("");
  const [idValidador, setIdValidador] = useState("");
  const [confirmar, setConfirmar] = useState(false);
  const [anexosDe, setAnexosDe] = useState<PlantaLinea | null>(null);

  // Comprar: órdenes de compra del sitio de la fila activa ("Propias") o todas ("Totales"); se pueden marcar de ambas.
  const [verOc, setVerOc] = useState<"propias" | "totales">("propias");
  const [ocs, setOcs] = useState<PlantaOrdenCompra[]>([]);
  const [textoOc, setTextoOc] = useState("");
  const [cargandoOc, setCargandoOc] = useState(false);
  const [ocsSel, setOcsSel] = useState<Record<string, PlantaOrdenCompra>>({});
  const [filaActiva, setFilaActiva] = useState<PlantaLinea | null>(null);

  const todosEmpleados = useMemo(() => {
    const mapa = new Map<string, string>();
    [...catalogos.responsables, ...catalogos.proveedores, ...catalogos.validadores].forEach((c) => mapa.set(c.codigo, c.nombre ?? c.codigo));
    return [...mapa].map(([codigo, nombre]) => ({ codigo, nombre })).sort((a, b) => a.nombre.localeCompare(b.nombre));
  }, [catalogos]);

  const buscar = useCallback(async () => {
    const f = usaSitio ? sitio.filtro : undefined;
    if (usaSitio && !f) return setError("Seleccione cliente, proyecto y sitio, o desmarque el filtro por sitio.");
    setCargando(true);
    setError("");
    try {
      setFilas(
        await consultarLineasPlanta({
          etapa,
          nroSolicitud,
          idResponsable: idResponsable ? Number(idResponsable) : undefined,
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
  }, [etapa, nroSolicitud, idResponsable, usaSitio, sitio]);

  // Como en el formulario antiguo, al abrir la pestaña se cargan las líneas pendientes de la etapa.
  useEffect(() => {
    // Carga inicial de la pestaña (en microtarea para no actualizar estado de forma síncrona dentro del efecto).
    void Promise.resolve().then(buscar);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const cargarOcs = useCallback(
    async (modo: "propias" | "totales", fila: PlantaLinea | null, texto: string) => {
      if (modo === "propias" && !fila) return setOcs([]);
      setCargandoOc(true);
      try {
        setOcs(
          await listarOrdenesCompraPlanta(
            modo === "propias"
              ? { idSite: fila?.idSite ?? undefined, correSite: fila?.correSite ?? undefined, tipoTrabajo: fila?.tipoTrabajo ?? undefined }
              : { texto },
          ),
        );
      } catch (err) {
        setError(getHttpErrorMessage(err, "No se pudieron consultar las órdenes de compra."));
      } finally {
        setCargandoOc(false);
      }
    },
    [],
  );

  const aplicarLocal = (claves: Set<string>, parche: Partial<PlantaLinea>) =>
    setFilas((prev) => prev.map((f) => (claves.has(claveLinea(f)) ? { ...f, ...parche } : f)));

  /** Parche local tras guardar un campo; en responsables también se actualiza el nombre que muestra la grilla. */
  const parcheCampo = (field: keyof PlantaLinea, valor: unknown): Partial<PlantaLinea> => {
    const parche: Partial<PlantaLinea> = { [field]: valor } as Partial<PlantaLinea>;
    if (field === "idRespReq") parche.responsable = valor ? nombreDe(todosEmpleados.map((e) => ({ tipo: "", codigo: e.codigo, nombre: e.nombre })), valor as number) : null;
    return parche;
  };

  const guardarCampo = async (lineas: PlantaLinea[], c: { campo: PlantaCampo; field: keyof PlantaLinea }, valor: string | number | null) => {
    setTrabajando(true);
    setError("");
    setMensaje("");
    try {
      await actualizarLineasPlanta(lineas.map(aClave), c.campo, valor);
      aplicarLocal(new Set(lineas.map(claveLinea)), parcheCampo(c.field, valor === "" ? null : valor));
      return true;
    } catch (err) {
      setError(getHttpErrorMessage(err, "No se pudo guardar el cambio."));
      return false;
    } finally {
      setTrabajando(false);
    }
  };

  const subirYGuardar = async (fila: PlantaLinea, c: CampoEdit | CampoMasivo, lineas: PlantaLinea[]) => {
    const archivo = await elegirArchivo();
    if (!archivo || !c.archivo) return;
    setTrabajando(true);
    setError("");
    try {
      const r = await subirArchivoPlanta(archivo, c.archivo, { nroSolicitud: fila.nroSolicitud, posicion: fila.posicion });
      await guardarCampo(lineas, c, r.storagePath || r.fileUrl);
    } catch (err) {
      setError(getHttpErrorMessage(err, "No se pudo subir el archivo."));
      setTrabajando(false);
    }
  };

  const botonArchivo = (c: CampoEdit, editable: boolean) => (valor: unknown, fila: PlantaLinea) => {
    const ruta = String(valor ?? "").trim();
    return (
      <span style={{ display: "inline-flex", gap: 6 }}>
        {ruta ? (
          <button type="button" style={styles.chico} onClick={(e) => { e.stopPropagation(); void abrirAdjunto(ruta).catch((err) => setError(getHttpErrorMessage(err, "No se pudo abrir el archivo."))); }}>
            Ver
          </button>
        ) : (
          <span style={{ color: "#CBD5E1" }}>—</span>
        )}
        {editable ? (
          <button type="button" style={styles.chico} disabled={trabajando} onClick={(e) => { e.stopPropagation(); void subirYGuardar(fila, c, [fila]); }}>
            {ruta ? "Cambiar" : "Subir"}
          </button>
        ) : null}
      </span>
    );
  };

  const columnas = useMemo<GridColumn<PlantaLinea>[]>(() => {
    const sololectura = <T extends GridColumn<PlantaLinea>>(c: T): T => ({ ...c, allowEditing: false });
    const base: GridColumn<PlantaLinea>[] = [
      {
        dataField: "contexto",
        caption: "Solicitud",
        visible: false,
        groupIndex: 0,
        calculateCellValue: (r) => `Solicitud ${r.nroSolicitud} · ${r.nombreCliente ?? ""} · ${r.nombreProyecto ?? ""} · ${r.idSite ?? ""} - ${r.nombreSite ?? ""} · ${r.tipoTrabajo ?? ""}`,
      },
      sololectura({ dataField: "nroSolicitud", caption: "Solicitud", width: 105 }),
      sololectura({ dataField: "posicion", caption: "Pos.", width: 55 }),
      ...(cfg.conOc || etapa === "DESPACHAR" ? [sololectura({ dataField: "idOcRel", caption: "OC", width: 85 })] : []),
      sololectura({ dataField: "codPap", caption: "Código", width: 105 }),
      sololectura({ dataField: "nombreMaterial", caption: "Material", width: 250 }),
      ...(etapa === "RECEPCIONAR" ? [sololectura({ dataField: "detalleOc", caption: "Detalle OC", width: 220 })] : []),
      sololectura({ dataField: "cantSap", caption: "Cant.", dataType: "number", width: 75 }),
      sololectura({
        dataField: "fechaEntrega",
        caption: "Fec. entrega",
        width: 100,
        calculateCellValue: (r) => fechaCorta(r.fechaEntrega),
        cellStyle: (_v, r) =>
          (r.diasParaEntrega ?? 99) < 0 ? { color: "#B91C1C", fontWeight: 700 } : (r.diasParaEntrega ?? 99) < 5 ? { color: "#B45309", fontWeight: 700 } : undefined,
      }),
      sololectura({ dataField: "nombreCliente", caption: "Cliente", width: 130 }),
      sololectura({ dataField: "nombreProyecto", caption: "Proyecto", width: 150 }),
      sololectura({ dataField: "idSite", caption: "Site", width: 80 }),
      sololectura({ dataField: "nombreSite", caption: "Desc. site", width: 170 }),
      sololectura({ dataField: "tipoTrabajo", caption: "Trabajo", width: 100 }),
      sololectura({
        dataField: "cantImg",
        caption: "Anx",
        width: 80,
        alignment: "center",
        allowFiltering: false,
        cellRender: (v, r) => (
          <button type="button" style={styles.chico} onClick={(e) => { e.stopPropagation(); setAnexosDe(r); }}>
            {String(v ?? 0)} ver
          </button>
        ),
      }),
    ];

    const lectura: GridColumn<PlantaLinea>[] = [];
    if (etapa === "ASIGNAR") lectura.push(sololectura({ dataField: "usuarioSolicitud", caption: "Usuario", width: 110 }));
    if (etapa === "ASIGNAR" || etapa === "REQUERIR" || etapa === "COMPRAR") lectura.push(sololectura({ dataField: "responsable", caption: "Responsable", width: 160 }));
    if (etapa === "REQUERIR") lectura.unshift(sololectura({ dataField: "validador", caption: "Asignado por", width: 150 }));
    if (etapa === "RECEPCIONAR") lectura.push(sololectura({ dataField: "comprador", caption: "Comprador", width: 150 }));
    if (etapa === "GALVANIZAR" || etapa === "DESPACHAR") lectura.push(sololectura({ dataField: "nroGalvanizado", caption: "Nro. galvanizado", width: 120 }));
    if (etapa === "COMPRAR") lectura.push(sololectura({ dataField: "rutaPre", caption: "Presupuesto", width: 100, allowFiltering: false, cellRender: botonArchivo({ campo: "RutaPre", field: "rutaPre", caption: "", tipo: "archivo", width: 0 }, false) }));

    const editables: GridColumn<PlantaLinea>[] = cfg.campos.map((c) => {
      const col: GridColumn<PlantaLinea> = { dataField: String(c.field), caption: c.caption, width: c.width };
      if (c.tipo === "date") col.dataType = "date";
      if (c.tipo === "number") { col.dataType = "number"; col.format = { type: "fixedPoint", precision: 2 }; }
      if (c.tipo === "select" && c.cat) col.lookup = aLookup(catalogos[c.cat]);
      if (c.tipo === "archivo") { col.allowEditing = false; col.allowFiltering = false; col.cellRender = botonArchivo(c, true); }
      return col;
    });
    return [...base, ...lectura, ...editables];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cfg, etapa, catalogos, trabajando]);

  const seleccionadas = useMemo(() => {
    const set = new Set(seleccion);
    return filas.filter((f) => set.has(claveLinea(f)));
  }, [filas, seleccion]);

  const aplicarMasivo = async () => {
    const c = cfg.masivo[masivoIdx];
    if (!c) return;
    if (seleccionadas.length === 0) return setError("Marque las líneas a las que desea aplicar el cambio.");
    if (c.tipo === "archivo") return void subirYGuardar(seleccionadas[0], c, seleccionadas);
    if (!masivoValor) return setError(`Indique ${c.caption.toLowerCase()}.`);
    await guardarCampo(seleccionadas, c, c.tipo === "select" ? Number(masivoValor) : masivoValor);
  };

  const grabar = async () => {
    setConfirmar(false);
    setTrabajando(true);
    setError("");
    setMensaje("");
    try {
      const r = await grabarEtapaPlanta({
        etapa,
        items: seleccionadas.map(aClave),
        ocs: cfg.panelOc ? Object.values(ocsSel).map((o) => ({ idOc: o.idOc, correlativo: o.correlativo ?? null })) : undefined,
        idValidador: cfg.validador ? Number(idValidador) : undefined,
      });
      setMensaje(`${r.procesadas} línea(s) procesada(s): ${cfg.pasa}.`);
      setOcsSel({});
      await buscar();
    } catch (err) {
      setError(getHttpErrorMessage(err, "No se pudo grabar."));
    } finally {
      setTrabajando(false);
    }
  };

  const pedirGrabar = () => {
    setMensaje("");
    if (seleccionadas.length === 0) return setError("Marque al menos una línea.");
    if (cfg.validador && !idValidador) return setError("Seleccione quién asigna (validador).");
    if (cfg.panelOc && Object.keys(ocsSel).length === 0) return setError("Debe seleccionar al menos una OC.");
    setError("");
    setConfirmar(true);
  };

  const masivo = cfg.masivo[masivoIdx];

  return (
    <div style={styles.root}>
      {errorCatalogos ? <div style={styles.error}>{errorCatalogos}</div> : null}
      {error ? <div style={styles.error}>{error}</div> : null}
      {mensaje ? <div style={styles.ok}>{mensaje}</div> : null}

      <div style={styles.toolbar}>
        <label style={styles.check}>
          <input type="checkbox" checked={usaSitio} onChange={(e) => setUsaSitio(e.target.checked)} /> Por sitio
        </label>
        {usaSitio ? (
          <div style={{ flex: 1, minWidth: 320 }}>
            <FiltroOperativoLookup value={sitio} onChange={setSitio} showOt={false} showTarea={false} />
          </div>
        ) : null}
        <input value={nroSolicitud} onChange={(e) => setNroSolicitud(e.target.value.replace(/\D/g, ""))} placeholder="Nro. solicitud" style={{ ...styles.input, width: 130 }} onKeyDown={(e) => e.key === "Enter" && void buscar()} />
        <select value={idResponsable} onChange={(e) => setIdResponsable(e.target.value)} style={{ ...styles.input, maxWidth: 220 }} title="Responsable de la etapa">
          <option value="">Responsable: todos</option>
          {todosEmpleados.map((e) => (
            <option key={e.codigo} value={e.codigo}>{e.nombre}</option>
          ))}
        </select>
        <button type="button" style={styles.secondary} onClick={() => void buscar()} disabled={cargando}>
          {cargando ? "Buscando…" : "Buscar"}
        </button>
        <span style={styles.resumen}>{seleccionadas.length} de {filas.length} marcada(s)</span>
      </div>

      <div style={styles.panel}>
        {cfg.validador ? (
          <label style={styles.check}>
            Asignado por
            <select value={idValidador} onChange={(e) => setIdValidador(e.target.value)} style={styles.input}>
              <option value="">Seleccione…</option>
              {catalogos.validadores.map((v) => (
                <option key={v.codigo} value={v.codigo}>{v.nombre}</option>
              ))}
            </select>
          </label>
        ) : null}

        {masivo ? (
          <>
            {cfg.masivo.length > 1 ? (
              <select value={masivoIdx} onChange={(e) => { setMasivoIdx(Number(e.target.value)); setMasivoValor(""); }} style={styles.input}>
                {cfg.masivo.map((m, i) => (
                  <option key={m.campo} value={i}>{m.caption}</option>
                ))}
              </select>
            ) : (
              <strong style={{ fontSize: 13 }}>{masivo.caption}</strong>
            )}
            {masivo.tipo === "select" && masivo.cat ? (
              <select value={masivoValor} onChange={(e) => setMasivoValor(e.target.value)} style={styles.input}>
                <option value="">Seleccione…</option>
                {catalogos[masivo.cat].map((c) => (
                  <option key={c.codigo} value={c.codigo}>{c.nombre}</option>
                ))}
              </select>
            ) : null}
            {masivo.tipo === "date" ? <input type="date" value={masivoValor} onChange={(e) => setMasivoValor(e.target.value)} style={styles.input} /> : null}
            <button type="button" style={styles.secondary} disabled={trabajando} onClick={() => void aplicarMasivo()}>
              {masivo.tipo === "archivo" ? "Cargar archivo y aplicar a marcadas" : "Aplicar a marcadas"}
            </button>
          </>
        ) : null}

        <span style={{ marginLeft: "auto", display: "inline-flex", gap: 8, alignItems: "center" }}>
          <span style={styles.resumen}>{cfg.pasa}</span>
          <button type="button" style={styles.primary} disabled={trabajando || seleccionadas.length === 0} onClick={pedirGrabar}>
            {trabajando ? "Procesando…" : cfg.boton}
          </button>
        </span>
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
          onSelectionChanged={(keys) => setSeleccion(keys)}
          exportFileName={`planta_${etapa.toLowerCase()}`}
          stateStoringKey={`planta-${etapa.toLowerCase()}`}
          noDataText="Sin líneas pendientes en esta etapa."
          onRowClick={(fila) => {
            if (!cfg.panelOc) return;
            setFilaActiva(fila);
            if (verOc === "propias") void cargarOcs("propias", fila, "");
          }}
          editing={{
            allowUpdating: cfg.campos.length > 0,
            editOnClick: true,
            onCellChanged: ({ row, field, value, oldValue }) => {
              const c = cfg.campos.find((x) => String(x.field) === field);
              if (!c || c.tipo === "archivo") return;
              if (c.tipo === "date" && fechaCorta(oldValue) === String(value ?? "")) return;
              void guardarCampo([row], c, value === null || value === undefined ? null : (value as string | number));
            },
          }}
        />
      </div>

      {cfg.panelOc ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 6, height: 260, flexShrink: 0 }}>
          <div style={styles.toolbar}>
            <strong style={{ fontSize: 13 }}>Órdenes de compra</strong>
            {(["propias", "totales"] as const).map((m) => (
              <button
                key={m}
                type="button"
                style={m === verOc ? styles.primary : styles.secondary}
                onClick={() => {
                  setVerOc(m);
                  void cargarOcs(m, filaActiva, textoOc);
                }}
              >
                {m === "propias" ? "Propias (del sitio de la fila)" : "OC totales"}
              </button>
            ))}
            {verOc === "totales" ? (
              <>
                <input value={textoOc} onChange={(e) => setTextoOc(e.target.value)} placeholder="Nro. OC, cliente, proyecto o sitio" style={{ ...styles.input, width: 260 }} onKeyDown={(e) => e.key === "Enter" && void cargarOcs("totales", filaActiva, textoOc)} />
                <button type="button" style={styles.secondary} onClick={() => void cargarOcs("totales", filaActiva, textoOc)}>Buscar OC</button>
              </>
            ) : null}
            <span style={styles.resumen}>
              {Object.keys(ocsSel).length} OC marcada(s): {Object.values(ocsSel).map((o) => o.idOc).join(", ") || "ninguna"}
            </span>
          </div>
          <div style={styles.gridHost}>
            <DataGridPro<PlantaOrdenCompra>
              dataSource={ocs}
              columns={COLUMNAS_OC}
              keyExpr={claveOc}
              height="fill"
              loading={cargandoOc}
              paging={false}
              showSearchPanel={false}
              allowExport={false}
              selection="multiple"
              selectedKeys={ocs.map(claveOc).filter((k) => k in ocsSel)}
              isRowSelectable={(o) => o.idEstado !== 0}
              rowStyle={(o) => (o.idEstado === 0 ? { color: "#B91C1C" } : undefined)}
              onSelectionChanged={(_keys, rows) =>
                setOcsSel((prev) => {
                  const siguiente = { ...prev };
                  ocs.forEach((o) => delete siguiente[claveOc(o)]);
                  rows.forEach((o) => (siguiente[claveOc(o)] = o));
                  return siguiente;
                })
              }
              noDataText={verOc === "propias" ? "Haga clic en una línea para ver las OC de su sitio y trabajo." : "Sin órdenes de compra."}
            />
          </div>
        </div>
      ) : null}

      <ConfirmDialog
        open={confirmar}
        title={cfg.boton}
        message={`¿Desea procesar ${seleccionadas.length} línea(s)? (${cfg.pasa})`}
        confirmLabel="Procesar"
        onConfirm={() => void grabar()}
        onCancel={() => setConfirmar(false)}
      />
      {anexosDe ? <AnexosDialog linea={anexosDe} onClose={() => setAnexosDe(null)} /> : null}
    </div>
  );
}
