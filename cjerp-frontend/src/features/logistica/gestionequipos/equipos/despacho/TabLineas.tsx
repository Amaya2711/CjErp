import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import DataGridPro from "../../../../../components/datagrid/DataGridPro";
import type { GridColumn } from "../../../../../components/datagrid/types";
import { FiltroOperativoLookup } from "../../../../../components/lookups/FiltroOperativoLookup";
import { subirImagenDespacho } from "../../../../../api/logisticaDespachoService";
import type { FiltroOperativoValue } from "../../../../../models/filtroOperativo";
import type { DespachoConsulta, DespachoEnvioLinea, TipoImagenDespacho } from "../../../../../models/logisticaDespacho";
import { abrirAdjunto } from "../../../../../utils/adjuntos";
import { getHttpErrorMessage } from "../../../../../utils/httpError";
import { ingresoStyles as styles } from "../ingreso/ingresoComun";
import { claveFila, reducirImagen, estilosPanel } from "./despachoUtil";

/** Fila de la grilla: la línea del servidor más lo que el usuario edita o sube en esta pestaña. */
export type FilaDespacho = DespachoEnvioLinea & {
  clave: string;
  /** Cantidad a despachar (x Despachar; en equipos es siempre la cantidad completa). */
  cantDesp: number;
  /** Serie elegida (x Despachar, equipos). */
  serieEd: string;
  /** Observación (x Despachar). */
  obsEd: string;
  /** Foto subida desde esta pestaña (ruta de SharePoint y nombre para mostrar). */
  fotoRuta: string;
  fotoNombre: string;
};

type Edicion = { cantDesp?: number; serieEd?: string; obsEd?: string; fotoRuta?: string; fotoNombre?: string };

export type ContextoTab = {
  /** Líneas marcadas, con sus ediciones y fotos. */
  marcadas: FilaDespacho[];
  /** Vuelve a consultar y limpia la selección. */
  recargar: () => Promise<void>;
  setError: (mensaje: string) => void;
  setMensaje: (mensaje: string) => void;
  /** Quita la selección y los datos capturados (tras registrar). */
  limpiarSeleccion: () => void;
};

type Props = {
  /** Texto de la etapa para los mensajes (p. ej. "x Despachar"). */
  etapa: string;
  consultar: (c: DespachoConsulta) => Promise<DespachoEnvioLinea[]>;
  /** Clave del estado guardado de la grilla (orden, anchos). */
  stateKey: string;
  /** Si existe, la grilla tiene la columna de foto por línea y al hacer clic se sube con ese tipo. */
  fotoLinea?: { tipo: TipoImagenDespacho; titulo: string; obligatoria: boolean };
  /** Columnas propias de la etapa, antes de las de contexto (Cliente, Proyecto…). */
  columnasEtapa?: GridColumn<FilaDespacho>[];
  /** Campos editables en la grilla (dataField de las columnas de columnasEtapa). */
  editables?: string[];
  /** Mensaje de la barra sobre la grilla. */
  ayuda?: string;
  /** Panel de la etapa (formulario y botones de acción), entre los filtros y la grilla. */
  panel: (ctx: ContextoTab) => ReactNode;
  /** Columna con la foto del excedente / datos del retorno, etc., se arma en columnasEtapa. */
  mostrarImagenDespacho?: boolean;
};

const fechaCorta = (valor: unknown) => String(valor ?? "").slice(0, 10);

/**
 * Estructura común de las cuatro etapas: filtros (solicitud y cliente-proyecto-site), panel de la etapa, grilla con selección múltiple
 * y foto por línea. Cada etapa aporta su consulta, sus columnas y su panel de registro.
 */
export default function TabLineas({ etapa, consultar, stateKey, fotoLinea, columnasEtapa = [], editables = [], ayuda, panel, mostrarImagenDespacho = true }: Props) {
  const [usaSolicitudes, setUsaSolicitudes] = useState(false);
  const [solicitudes, setSolicitudes] = useState("");
  const [usaRelacion, setUsaRelacion] = useState(false);
  const [relacion, setRelacion] = useState<FiltroOperativoValue>({});
  const [lineas, setLineas] = useState<DespachoEnvioLinea[]>([]);
  const [ediciones, setEdiciones] = useState<Record<string, Edicion>>({});
  const [seleccion, setSeleccion] = useState<string[]>([]);
  const [cargando, setCargando] = useState(false);
  const [subiendo, setSubiendo] = useState(false);
  const [error, setError] = useState("");
  const [mensaje, setMensaje] = useState("");
  const inputFoto = useRef<HTMLInputElement>(null);
  const destinoFoto = useRef<FilaDespacho | null>(null);

  const buscar = useCallback(async () => {
    setCargando(true);
    setError("");
    try {
      const f = usaRelacion ? relacion.filtro : undefined;
      const data = await consultar({
        solicitudes: usaSolicitudes ? solicitudes : undefined,
        idCliente: f?.idCliente,
        idProyecto: f?.idProyecto,
        idSite: f?.idSite,
        correSite: f?.correlativo,
      });
      setLineas(data);
      const vigentes = new Set(data.map(claveFila));
      // Lo que ya no está pendiente (otra persona lo procesó) se descarta de la selección y de lo capturado.
      setSeleccion((s) => s.filter((k) => vigentes.has(k)));
      setEdiciones((e) => Object.fromEntries(Object.entries(e).filter(([k]) => vigentes.has(k))));
    } catch (err) {
      setError(getHttpErrorMessage(err, `No se pudieron consultar las líneas de ${etapa}.`));
      setLineas([]);
    } finally {
      setCargando(false);
    }
  }, [consultar, etapa, relacion, solicitudes, usaRelacion, usaSolicitudes]);

  // Carga inicial: todo lo pendiente de la etapa (como la app móvil).
  useEffect(() => {
    void Promise.resolve().then(buscar);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filas = useMemo<FilaDespacho[]>(
    () =>
      lineas.map((l) => {
        const clave = claveFila(l);
        const e = ediciones[clave] ?? {};
        return {
          ...l,
          clave,
          cantDesp: l.esEquipo ? l.cantSap : (e.cantDesp ?? l.cantSap),
          serieEd: e.serieEd ?? l.serie ?? "",
          obsEd: e.obsEd ?? l.observacion ?? "",
          fotoRuta: e.fotoRuta ?? "",
          fotoNombre: e.fotoNombre ?? "",
        };
      }),
    [lineas, ediciones],
  );

  const marcadas = useMemo(() => {
    const set = new Set(seleccion);
    return filas.filter((f) => set.has(f.clave));
  }, [filas, seleccion]);

  const editar = (clave: string, cambio: Edicion) => setEdiciones((e) => ({ ...e, [clave]: { ...e[clave], ...cambio } }));

  async function onFoto(archivo: File | undefined) {
    const fila = destinoFoto.current;
    if (!archivo || !fila || !fotoLinea) return;
    setError("");
    setSubiendo(true);
    try {
      const reducida = await reducirImagen(archivo);
      const r = await subirImagenDespacho(reducida, fotoLinea.tipo, { nroSolicitud: fila.nroSolicitud, codPap: fila.codPap ?? "", posicion: fila.posicion });
      editar(fila.clave, { fotoRuta: r.storagePath, fotoNombre: r.fileName });
    } catch (err) {
      setError(getHttpErrorMessage(err, "No se pudo subir la imagen."));
    } finally {
      setSubiendo(false);
      if (inputFoto.current) inputFoto.current.value = "";
    }
  }

  const botonVer = (titulo: string) => (valor: unknown) => {
    const ruta = String(valor ?? "").trim();
    if (!ruta) return <span style={{ color: "#94A3B8" }}>—</span>;
    return (
      <button
        type="button"
        title={titulo}
        onClick={(e) => {
          e.stopPropagation();
          setError("");
          void abrirAdjunto(ruta).catch((err) => setError(getHttpErrorMessage(err, `No se pudo abrir: ${titulo.toLowerCase()}.`)));
        }}
        style={estilosPanel.botonMini}
      >
        Ver
      </button>
    );
  };

  const columnas = useMemo<GridColumn<FilaDespacho>[]>(() => {
    const cols: GridColumn<FilaDespacho>[] = [
      { dataField: "nroSolicitud", caption: "Nro. solicitud", width: 110, fixed: true, allowEditing: false, groupIndex: 0 },
      { dataField: "posicion", caption: "Pos.", width: 60, fixed: true, placeAfter: "nroSolicitud", allowEditing: false },
      { dataField: "codPap", caption: "Código", width: 110, allowEditing: false },
      { dataField: "nombreMaterial", caption: "Material", width: 280, allowEditing: false },
      { dataField: "unidadMedida", caption: "UM", width: 60, allowEditing: false },
      ...columnasEtapa,
    ];
    if (fotoLinea) {
      cols.push({
        dataField: "fotoNombre",
        caption: fotoLinea.titulo,
        width: 150,
        alignment: "center",
        allowEditing: false,
        allowFiltering: false,
        allowSorting: false,
        cellRender: (_v, fila) => (
          <button
            type="button"
            disabled={subiendo}
            title={fila.fotoNombre || (fotoLinea.obligatoria ? "Foto obligatoria" : "Foto opcional")}
            onClick={(e) => {
              e.stopPropagation();
              destinoFoto.current = fila;
              inputFoto.current?.click();
            }}
            style={{ ...estilosPanel.botonMini, ...(fila.fotoRuta ? { background: "#ECFDF5", borderColor: "#047857", color: "#047857" } : null) }}
          >
            {fila.fotoRuta ? "✔ Cambiar" : fotoLinea.obligatoria ? "Subir (obligatoria)" : "Subir"}
          </button>
        ),
      });
    }
    if (mostrarImagenDespacho) {
      cols.push({ dataField: "rutaImagen", caption: "Foto despacho", width: 100, alignment: "center", allowEditing: false, allowFiltering: false, allowSorting: false, cellRender: botonVer("Foto del despacho") });
    }
    cols.push(
      { dataField: "pedidoSap", caption: "Pedido SAP", width: 120, allowEditing: false },
      { dataField: "nombreCliente", caption: "Cliente", width: 160, allowEditing: false },
      { dataField: "nombreProyecto", caption: "Proyecto", width: 180, allowEditing: false },
      { dataField: "idSite", caption: "Site", width: 90, allowEditing: false },
      { dataField: "nombreSite", caption: "Desc. site", width: 200, allowEditing: false },
      { dataField: "tipoTrabajo", caption: "Trabajo", width: 140, allowEditing: false },
      { dataField: "solicitante", caption: "Solicitante", width: 160, allowEditing: false },
      { dataField: "nomEstado", caption: "Est. actual", width: 120, allowEditing: false },
      { dataField: "origen", caption: "Sistema", width: 80, allowEditing: false, calculateCellValue: (r) => (r.esSistemaNuevo ? "Nuevo" : "Antiguo") },
      { dataField: "fechaCreacion", caption: "Fecha", width: 100, allowEditing: false, calculateCellValue: (r) => fechaCorta(r.fechaCreacion) },
      { dataField: "fechaAprobar", caption: "F. aprobación", width: 110, allowEditing: false, calculateCellValue: (r) => fechaCorta(r.fechaAprobar) },
    );
    // DataGridPro deja editable toda columna sin allowEditing:false: solo se editan las que la etapa declara.
    return cols.map((c) => ({ ...c, allowEditing: editables.includes(c.dataField) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [columnasEtapa, fotoLinea, subiendo, editables]);

  const ctx: ContextoTab = {
    marcadas,
    recargar: buscar,
    setError,
    setMensaje,
    limpiarSeleccion: () => setSeleccion([]),
  };

  return (
    <div style={styles.root}>
      <div style={styles.panel}>
        <label style={styles.check}>
          <input type="checkbox" checked={usaSolicitudes} onChange={(e) => setUsaSolicitudes(e.target.checked)} />
          Solicitud(es)
        </label>
        <input
          value={solicitudes}
          disabled={!usaSolicitudes}
          onChange={(e) => setSolicitudes(e.target.value)}
          placeholder="Ej.: 1001, 1002"
          style={{ ...styles.input, width: 160 }}
        />
        <label style={styles.check}>
          <input type="checkbox" checked={usaRelacion} onChange={(e) => setUsaRelacion(e.target.checked)} />
          Cliente-proyecto-site
        </label>
        <div style={{ flex: 1, minWidth: 320, opacity: usaRelacion ? 1 : 0.5, pointerEvents: usaRelacion ? "auto" : "none" }}>
          <FiltroOperativoLookup value={relacion} onChange={setRelacion} showTrabajo={false} showOt={false} showTarea={false} />
        </div>
        <button type="button" onClick={() => void buscar()} disabled={cargando} style={styles.secondary}>
          {cargando ? "Buscando…" : "Buscar"}
        </button>
      </div>

      {panel(ctx)}

      <div style={styles.toolbar}>
        <span style={styles.resumen}>
          {`Son: ${filas.length} línea(s) en ${etapa}. Marcadas: ${seleccion.length}.`}
          {ayuda ? ` ${ayuda}` : ""}
        </span>
      </div>

      {error ? <div role="alert" style={styles.error}>{error}</div> : null}
      {mensaje ? <div role="status" style={styles.ok}>{mensaje}</div> : null}

      <input ref={inputFoto} type="file" accept="image/*" hidden onChange={(e) => void onFoto(e.target.files?.[0])} />

      <div style={styles.gridHost}>
        <DataGridPro<FilaDespacho>
          dataSource={filas}
          columns={columnas}
          keyExpr="clave"
          height="fill"
          loading={cargando}
          noDataText={`No hay líneas pendientes en ${etapa}.`}
          stateStoringKey={stateKey}
          selection="multiple"
          selectedKeys={seleccion}
          selectionDisabled={cargando}
          onSelectionChanged={(keys) => setSeleccion(keys.map(String))}
          editing={{
            allowUpdating: editables.length > 0,
            editOnClick: true,
            // La cantidad solo se edita en materiales: un equipo (con serie) se despacha completo.
            canEditCell: (row, field) => !(field === "cantDesp" && row.esEquipo) && !(field === "serieEd" && !row.esEquipo),
            onCellChanged: ({ key, field, value }) => {
              const clave = String(key);
              if (field === "cantDesp") editar(clave, { cantDesp: Number(value) });
              else if (field === "serieEd") editar(clave, { serieEd: String(value ?? "").trim().toUpperCase() });
              else if (field === "obsEd") editar(clave, { obsEd: String(value ?? "") });
            },
          }}
          autoExpandAll={false}
          showSearchPanel={false}
          allowExport
          exportFileName={`logistica_${etapa.replace(/\s+/g, "_").toLowerCase()}`}
          rowAlternation={false}
          rowPadding="3px 8px"
          paging={{ pageSize: 100, pageSizes: [50, 100, 250, 500] }}
        />
      </div>
    </div>
  );
}

