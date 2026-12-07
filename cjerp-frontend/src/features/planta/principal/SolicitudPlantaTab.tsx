import { useMemo, useState } from "react";
import ConfirmDialog from "../../../components/base/ConfirmDialog";
import DataGridPro from "../../../components/datagrid/DataGridPro";
import type { GridColumn } from "../../../components/datagrid/types";
import { FiltroOperativoLookup } from "../../../components/lookups/FiltroOperativoLookup";
import { guardarMaterialPlanta, registrarSolicitudPlanta, subirArchivoPlanta } from "../../../api/plantaService";
import type { FiltroOperativoValue } from "../../../models/filtroOperativo";
import { getHttpErrorMessage } from "../../../utils/httpError";
import CampoBuscable from "../../logistica/gestionequipos/equipos/solicitud/CampoBuscable";
import { elegirArchivo, plantaStyles as styles, useCatalogosPlanta } from "./plantaComun";

type LineaNueva = {
  id: string;
  codPap: string;
  nombre: string;
  unidad: string;
  cantidad: number;
  fechaEntrega: string;
  observacion: string;
  anexos: { ruta: string; nombre: string }[];
};

const hoyIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/**
 * Pestaña Solicitud (FrmPlanta > Solicitud): se elige el sitio, se agregan materiales con cantidad, fecha de entrega y observación,
 * se adjuntan anexos (al menos uno, como en el sistema antiguo) y se graba. Mejoras: un solo sitio por solicitud (el sitio se bloquea
 * al agregar materiales), validación de fecha y cantidad antes de grabar y todo en una transacción (sp_Planta_Solicitud_Registrar).
 */
export default function SolicitudPlantaTab() {
  const { catalogos, error: errorCatalogos, recargar } = useCatalogosPlanta();
  const [destino, setDestino] = useState<FiltroOperativoValue>({});
  const [comentario, setComentario] = useState("");
  const [lineas, setLineas] = useState<LineaNueva[]>([]);
  const [codPap, setCodPap] = useState<string | null>(null);
  const [cantidad, setCantidad] = useState("");
  const [fecha, setFecha] = useState(hoyIso());
  const [observacion, setObservacion] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [subiendo, setSubiendo] = useState(false);
  const [confirmar, setConfirmar] = useState(false);
  const [error, setError] = useState("");
  const [mensaje, setMensaje] = useState("");
  const [dialogoMaterial, setDialogoMaterial] = useState(false);

  const sitio = destino.filtro;
  const trabajo = destino.tipoTrabajo?.tipoTrabajo;
  const opcionesMaterial = useMemo(() => catalogos.materiales.map((m) => ({ id: m.codigo, etiqueta: m.nombre ?? m.codigo })), [catalogos.materiales]);

  const agregar = () => {
    setError("");
    setMensaje("");
    const material = catalogos.materiales.find((m) => m.codigo === codPap);
    const cant = Number(cantidad.replace(",", "."));
    if (!sitio || !trabajo) return setError("Seleccione cliente, proyecto, sitio y tipo de trabajo.");
    if (!material) return setError("Seleccione un material de la lista.");
    if (!Number.isFinite(cant) || cant <= 0) return setError("Ingrese una cantidad mayor a cero.");
    if (!fecha || fecha < hoyIso()) return setError("La fecha de entrega no puede ser anterior a hoy.");
    setLineas((prev) => [
      ...prev,
      { id: crypto.randomUUID(), codPap: material.codigo, nombre: material.nombre ?? material.codigo, unidad: material.extra ?? "", cantidad: cant, fechaEntrega: fecha, observacion: observacion.trim(), anexos: [] },
    ]);
    setCodPap(null);
    setCantidad("");
    setObservacion("");
  };

  const anexar = async (id: string) => {
    const archivo = await elegirArchivo();
    if (!archivo) return;
    setSubiendo(true);
    setError("");
    try {
      const r = await subirArchivoPlanta(archivo, "anexo");
      setLineas((prev) => prev.map((l) => (l.id === id ? { ...l, anexos: [...l.anexos, { ruta: r.storagePath || r.fileUrl, nombre: archivo.name }] } : l)));
    } catch (err) {
      setError(getHttpErrorMessage(err, "No se pudo subir el archivo."));
    } finally {
      setSubiendo(false);
    }
  };

  const columnas = useMemo<GridColumn<LineaNueva>[]>(
    () => [
      { dataField: "codPap", caption: "Código", width: 110, allowEditing: false },
      { dataField: "nombre", caption: "Material", width: 320, allowEditing: false },
      { dataField: "unidad", caption: "UM", width: 60, allowEditing: false },
      { dataField: "cantidad", caption: "Cantidad", dataType: "number", width: 90 },
      { dataField: "fechaEntrega", caption: "Fec. entrega", dataType: "date", width: 120, cellStyle: (v) => (String(v) < hoyIso() ? { color: "#B91C1C", fontWeight: 700 } : undefined) },
      { dataField: "observacion", caption: "Observación", width: 260 },
      {
        dataField: "anexos",
        caption: "Anexos",
        width: 170,
        allowEditing: false,
        allowFiltering: false,
        allowSorting: false,
        calculateCellValue: (r) => r.anexos.length,
        cellRender: (_v, r) => (
          <span style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
            <span title={r.anexos.map((a) => a.nombre).join("\n")} style={{ fontWeight: 700, color: r.anexos.length ? "#047857" : "#94A3B8" }}>
              {r.anexos.length}
            </span>
            <button type="button" style={styles.chico} disabled={subiendo} onClick={(e) => { e.stopPropagation(); void anexar(r.id); }}>
              Anexar
            </button>
          </span>
        ),
      },
      {
        dataField: "id",
        caption: "",
        width: 80,
        allowEditing: false,
        allowFiltering: false,
        allowSorting: false,
        cellRender: (_v, r) => (
          <button type="button" style={{ ...styles.chico, color: "#B91C1C", borderColor: "#B91C1C" }} onClick={(e) => { e.stopPropagation(); setLineas((p) => p.filter((l) => l.id !== r.id)); }}>
            Quitar
          </button>
        ),
      },
    ],
    [subiendo],
  );

  const validar = (): string => {
    if (!sitio || !trabajo) return "Seleccione cliente, proyecto, sitio y tipo de trabajo.";
    if (lineas.length === 0) return "Agregue al menos un material.";
    if (lineas.some((l) => !(l.cantidad > 0))) return "Todas las cantidades deben ser mayores a cero.";
    if (lineas.some((l) => !l.fechaEntrega || l.fechaEntrega < hoyIso())) return "Hay fechas de entrega anteriores a hoy.";
    if (!lineas.some((l) => l.anexos.length > 0)) return "Falta agregar al menos una imagen o documento anexo.";
    return "";
  };

  const grabar = async () => {
    setConfirmar(false);
    if (!sitio || !trabajo) return;
    setGuardando(true);
    setError("");
    try {
      const r = await registrarSolicitudPlanta({
        idCliente: sitio.idCliente,
        idProyecto: sitio.idProyecto,
        idSite: sitio.idSite,
        correSite: sitio.correlativo,
        tipoTrabajo: trabajo,
        comentario: comentario.trim() || undefined,
        items: lineas.map((l) => ({ codPap: l.codPap, cantidad: l.cantidad, fechaEntrega: l.fechaEntrega, observacion: l.observacion || undefined, anexos: l.anexos.map((a) => a.ruta) })),
      });
      setMensaje(`Solicitud ${r.nroSolicitud} registrada con ${r.lineas} material(es).`);
      setLineas([]);
      setComentario("");
    } catch (err) {
      setError(getHttpErrorMessage(err, "No se pudo registrar la solicitud."));
    } finally {
      setGuardando(false);
    }
  };

  const pedirConfirmacion = () => {
    const msg = validar();
    if (msg) return setError(msg);
    setError("");
    setConfirmar(true);
  };

  return (
    <div style={styles.root}>
      {errorCatalogos ? <div style={styles.error}>{errorCatalogos}</div> : null}
      {error ? <div style={styles.error}>{error}</div> : null}
      {mensaje ? <div style={styles.ok}>{mensaje}</div> : null}

      <div style={{ ...styles.panel, alignItems: "flex-start" }}>
        <strong style={{ fontSize: 13, paddingTop: 6 }}>Sitio</strong>
        <div style={{ flex: 1, minWidth: 320 }} title={lineas.length ? "Quite los materiales para cambiar de sitio" : undefined}>
          <FiltroOperativoLookup value={destino} onChange={setDestino} showOt={false} showTarea={false} disabled={lineas.length > 0} />
        </div>
        <textarea
          value={comentario}
          onChange={(e) => setComentario(e.target.value)}
          placeholder="Comentario de la solicitud"
          rows={2}
          style={{ ...styles.input, flex: "1 1 260px", resize: "vertical" }}
        />
      </div>

      <div inert={!sitio || !trabajo} style={{ ...styles.panel, opacity: sitio && trabajo ? 1 : 0.5 }}>
        <div style={{ flex: "1 1 320px", minWidth: 260 }}>
          <CampoBuscable opciones={opcionesMaterial} value={codPap} onChange={setCodPap} placeholder="Material (escriba parte del nombre)" style={{ ...styles.input, width: "100%" }} />
        </div>
        <input value={cantidad} onChange={(e) => setCantidad(e.target.value.replace(/[^0-9.,]/g, ""))} placeholder="Cantidad" inputMode="decimal" style={{ ...styles.input, width: 90 }} onKeyDown={(e) => e.key === "Enter" && agregar()} />
        <label style={styles.check}>
          Entrega
          <input type="date" value={fecha} min={hoyIso()} onChange={(e) => setFecha(e.target.value)} style={styles.input} />
        </label>
        <input value={observacion} onChange={(e) => setObservacion(e.target.value)} placeholder="Observación" style={{ ...styles.input, flex: "1 1 200px" }} onKeyDown={(e) => e.key === "Enter" && agregar()} />
        <button type="button" style={styles.primary} onClick={agregar}>
          Agregar
        </button>
        <button type="button" style={styles.secondary} onClick={() => setDialogoMaterial(true)} title="Crear o modificar un material de planta">
          Material…
        </button>
      </div>

      <div style={styles.gridHost}>
        <DataGridPro<LineaNueva>
          dataSource={lineas}
          columns={columnas}
          keyExpr="id"
          height="fill"
          paging={false}
          showSearchPanel={false}
          allowExport={false}
          noDataText="Aún no hay materiales. Elija el sitio y agregue materiales."
          editing={{
            allowUpdating: true,
            editOnClick: true,
            onCellChanged: ({ key, field, value }) => {
              if (field === "cantidad" && !(Number(value) > 0)) return setError("La cantidad debe ser mayor a cero.");
              setError("");
              setLineas((prev) => prev.map((l) => (l.id === key ? { ...l, [field]: field === "cantidad" ? Number(value) : String(value ?? "") } : l)));
            },
          }}
          summary={{ totalItems: [{ column: "cantidad", type: "sum" }] }}
        />
      </div>

      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
        <span style={styles.resumen}>{lineas.length} material(es) · {lineas.reduce((n, l) => n + l.anexos.length, 0)} anexo(s)</span>
        <button type="button" style={styles.secondary} disabled={guardando || lineas.length === 0} onClick={() => setLineas([])}>
          Limpiar
        </button>
        <button type="button" style={styles.primary} disabled={guardando || subiendo || lineas.length === 0} onClick={pedirConfirmacion}>
          {guardando ? "Grabando…" : "Grabar solicitud"}
        </button>
      </div>

      <ConfirmDialog
        open={confirmar}
        title="Grabar solicitud"
        message={`¿Desea realizar la solicitud de ${lineas.length} material(es) para ${sitio?.nombreSite ?? ""} (${trabajo ?? ""})?`}
        confirmLabel="Grabar"
        onConfirm={() => void grabar()}
        onCancel={() => setConfirmar(false)}
      />

      {dialogoMaterial ? (
        <MaterialDialog
          materiales={opcionesMaterial}
          unidades={catalogos.unidades.map((u) => u.nombre ?? u.codigo)}
          onClose={() => setDialogoMaterial(false)}
          onGuardado={(codigo) => {
            recargar();
            setCodPap(codigo);
            setDialogoMaterial(false);
            setMensaje("Material guardado.");
          }}
          nombreDe={(codigo) => catalogos.materiales.find((m) => m.codigo === codigo)}
        />
      ) : null}
    </div>
  );
}

/** Alta o modificación de un material de planta (código 50…). Panel "Grabar material" del sistema antiguo. */
function MaterialDialog({
  materiales,
  unidades,
  nombreDe,
  onClose,
  onGuardado,
}: {
  materiales: { id: string; etiqueta: string }[];
  unidades: string[];
  nombreDe: (codigo: string) => { nombre?: string | null; extra?: string | null } | undefined;
  onClose: () => void;
  onGuardado: (codPap: string) => void;
}) {
  const [existente, setExistente] = useState<string | null>(null);
  const [nombre, setNombre] = useState("");
  const [unidad, setUnidad] = useState("UND");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");

  const elegir = (codigo: string | null) => {
    setExistente(codigo);
    const m = codigo ? nombreDe(codigo) : undefined;
    if (m) {
      setNombre(m.nombre ?? "");
      setUnidad(m.extra || "UND");
    }
  };

  const guardar = async () => {
    if (!nombre.trim()) return setError("Ingrese el nombre del material.");
    setGuardando(true);
    setError("");
    try {
      const r = await guardarMaterialPlanta({ codPap: existente ?? undefined, nombreMaterial: nombre.trim(), unidadMedida: unidad });
      onGuardado(r.codPap);
    } catch (err) {
      setError(getHttpErrorMessage(err, "No se pudo guardar el material."));
      setGuardando(false);
    }
  };

  return (
    <div style={styles.overlay}>
      <div style={styles.dialogo}>
        <strong>{existente ? "Modificar material" : "Nuevo material"}</strong>
        {error ? <div style={styles.error}>{error}</div> : null}
        <span style={styles.etiqueta}>Modificar uno existente (opcional)</span>
        <CampoBuscable opciones={materiales} value={existente} onChange={elegir} placeholder="Buscar material existente" style={{ ...styles.input, width: "100%" }} />
        <span style={styles.etiqueta}>Nombre</span>
        <input value={nombre} onChange={(e) => setNombre(e.target.value)} style={styles.input} maxLength={300} />
        <span style={styles.etiqueta}>Unidad de medida</span>
        <select value={unidad} onChange={(e) => setUnidad(e.target.value)} style={styles.input}>
          {[...new Set(["UND", ...unidades])].map((u) => (
            <option key={u} value={u}>{u}</option>
          ))}
        </select>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <button type="button" style={styles.secondary} onClick={onClose} disabled={guardando}>Cancelar</button>
          <button type="button" style={styles.primary} onClick={() => void guardar()} disabled={guardando}>
            {guardando ? "Guardando…" : "Guardar"}
          </button>
        </div>
      </div>
    </div>
  );
}
