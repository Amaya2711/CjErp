import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import AppStatusMessage from "../../../components/base/AppStatusMessage";
import SidePanelForm from "../../../components/base/SidePanelForm";
import DniImagenesField from "../../../components/empleado/DniImagenesField";
import { DNI_VACIO, subirDniPendientes, type DniPendientes } from "../../../api/empleadoDniService";
import DataGridPro from "../../../components/datagrid/DataGridPro";
import type { GridColumn } from "../../../components/datagrid/types";
import { sctrPolizaService, type SctrAsegurable } from "../../../api/sctrPolizaService";
import { getHttpErrorMessage } from "../../../utils/httpError";
import { estilosSctr } from "./sctrComun";

type Props = {
  /** Si se indica, excluye a quienes ya están cubiertos por esa póliza. */
  idPoliza?: number;
  /** Se invoca con TODAS las personas marcadas (también las que un filtro posterior oculte). */
  onChange: (elegidos: SctrAsegurable[]) => void;
  disabled?: boolean;
  /** Cambiar este valor limpia la selección (p. ej. al abrir el panel). */
  reinicio?: number;
  height?: string;
};

const COBERTURA: Record<SctrAsegurable["cobertura"], { texto: string; fondo: string; color: string }> = {
  MES_ACTUAL: { texto: "Póliza vigente (mes en curso)", fondo: "#dcfce7", color: "#166534" },
  MES_ANTERIOR: { texto: "Póliza del mes anterior", fondo: "#fef3c7", color: "#92400e" },
  SIN_POLIZA: { texto: "Sin póliza", fondo: "transparent", color: "#64748b" },
};
const fondoFila = (r: SctrAsegurable): React.CSSProperties | undefined =>
  r.cobertura === "SIN_POLIZA" ? undefined : { background: COBERTURA[r.cobertura].fondo };

const etiqueta: React.CSSProperties = { fontSize: 13, fontWeight: 600 };
const entrada: React.CSSProperties = { padding: "8px 10px", border: "1px solid #cbd5e1", borderRadius: 8, fontSize: 14 };

/**
 * Lista general de personas ACTIVAS (empleados, externos y contratas) con selección múltiple.
 * Solo se pueden marcar las que tienen el DNI (frente y reverso) cargado; las demás se muestran deshabilitadas con el motivo.
 */
export default function SelectorAsegurables({ idPoliza, onChange, disabled, reinicio = 0, height = "45vh" }: Props) {
  const [rows, setRows] = useState<SctrAsegurable[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [tipo, setTipo] = useState("");
  const [busqueda, setBusqueda] = useState("");
  const [cobertura, setCobertura] = useState("");
  const [claves, setClaves] = useState<string[]>([]);
  const [dniPersona, setDniPersona] = useState<SctrAsegurable | null>(null);
  const [dniPend, setDniPend] = useState<DniPendientes>(DNI_VACIO);
  const [dniGuardando, setDniGuardando] = useState(false);
  const [dniError, setDniError] = useState("");
  const [aviso, setAviso] = useState("");
  const elegidosRef = useRef<Map<string, SctrAsegurable>>(new Map());

  useEffect(() => {
    elegidosRef.current = new Map();
    setClaves([]);
    onChange([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reinicio]);

  const cargar = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setRows(await sctrPolizaService.listarAsegurables({ tipoPersonal: tipo, busqueda: busqueda.trim(), idPoliza }));
    } catch (err) {
      setError(getHttpErrorMessage(err, "No se pudo cargar la lista de personas."));
    } finally {
      setLoading(false);
    }
  }, [tipo, busqueda, idPoliza]);

  useEffect(() => {
    const t = window.setTimeout(() => void cargar(), 250);
    return () => window.clearTimeout(t);
  }, [cargar]);

  const abrirDni = (r: SctrAsegurable) => {
    setDniPersona(r);
    setDniPend(DNI_VACIO);
    setDniError("");
  };

  const guardarDni = async () => {
    if (!dniPersona) return;
    if (!dniPend.frente && !dniPend.reverso) return setDniError("Elija al menos una imagen.");
    const esContrata = dniPersona.idContrata != null;
    const id = esContrata ? dniPersona.idContrata : dniPersona.idEmpleado;
    if (id == null) return;
    setDniGuardando(true);
    setDniError("");
    const err = await subirDniPendientes(id, dniPend, esContrata);
    setDniGuardando(false);
    if (err) return setDniError(err);
    setDniPersona(null);
    setAviso(`DNI cargado para ${dniPersona.nombre}.`);
    await cargar();
  };

  const alCambiarSeleccion = (keys: string[], visibles: SctrAsegurable[]) => {
    const visiblesClaves = new Set(visibles.map((r) => r.clave));
    const siguiente = new Map<string, SctrAsegurable>();
    // Se conservan las marcadas que el filtro actual no muestra.
    elegidosRef.current.forEach((v, k) => {
      if (!visiblesClaves.has(k)) siguiente.set(k, v);
    });
    visibles.forEach((v) => {
      if (keys.includes(v.clave)) siguiente.set(v.clave, v);
    });
    elegidosRef.current = siguiente;
    setClaves(keys.length >= 0 ? Array.from(siguiente.keys()) : []);
    onChange(Array.from(siguiente.values()));
  };

  const columnas = useMemo<GridColumn<SctrAsegurable>[]>(
    () => [
      {
        dataField: "cobertura",
        caption: "Póliza",
        width: 210,
        calculateCellValue: (r) => COBERTURA[r.cobertura].texto + (r.cobertura !== "SIN_POLIZA" && r.nroPolizaVigente ? ` · ${r.nroPolizaVigente}` : ""),
        cellRender: (_v, r) => (
          <span style={{ fontWeight: 600, color: COBERTURA[r.cobertura].color }}>
            {COBERTURA[r.cobertura].texto}
            {r.cobertura !== "SIN_POLIZA" && r.nroPolizaVigente ? ` · ${r.nroPolizaVigente}` : ""}
          </span>
        ),
        cellStyle: (_v, r) => fondoFila(r),
      },
      { dataField: "tipoPersonal", caption: "Tipo", width: 100, cellStyle: (_v, r) => fondoFila(r) },
      { dataField: "nombre", caption: "Nombre", minWidth: 220, cellStyle: (_v, r) => fondoFila(r) },
      { dataField: "tipoDocumento", caption: "Tipo doc.", width: 90 },
      { dataField: "nroDocumento", caption: "Documento", width: 120 },
      { dataField: "tieneDniFrente", caption: "DNI frente", width: 95, calculateCellValue: (r) => (r.tieneDniFrente ? "Sí" : "No") },
      { dataField: "tieneDniReverso", caption: "DNI reverso", width: 100, calculateCellValue: (r) => (r.tieneDniReverso ? "Sí" : "No") },
      { dataField: "motivo", caption: "Observación", minWidth: 200, calculateCellValue: (r) => (r.puedeAsegurarse ? "" : `No se puede asegurar: ${r.motivo}`) },
      {
        dataField: "acciones",
        caption: "DNI",
        width: 110,
        allowSorting: false,
        allowFiltering: false,
        allowGrouping: false,
        allowExport: false,
        calculateCellValue: () => "",
        cellRender: (_v, r) => (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              abrirDni(r);
            }}
            style={{ padding: "2px 8px", border: "1px solid #cbd5e1", borderRadius: 6, background: "#fff", cursor: "pointer", fontSize: 12 }}
          >
            {r.puedeAsegurarse ? "Ver / cambiar" : "Cargar DNI"}
          </button>
        ),
      },
    ],
    []
  );

  const visibles = useMemo(() => (cobertura ? rows.filter((r) => r.cobertura === cobertura) : rows), [rows, cobertura]);
  const elegibles = visibles.filter((r) => r.puedeAsegurarse).length;
  const conPoliza = rows.filter((r) => r.cobertura !== "SIN_POLIZA").length;

  return (
    <div>
      <div style={{ ...estilosSctr.toolbar, marginBottom: 12 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <label style={etiqueta}>Tipo</label>
          <select style={entrada} value={tipo} onChange={(e) => setTipo(e.target.value)}>
            <option value="">Todos</option>
            <option value="PROPIO">Empleados</option>
            <option value="EXTERNO">Externos</option>
            <option value="CONTRATA">Contratas</option>
          </select>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <label style={etiqueta}>Buscar nombre o documento</label>
          <input style={entrada} value={busqueda} onChange={(e) => setBusqueda(e.target.value)} />
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <label style={etiqueta}>Póliza</label>
          <select style={entrada} value={cobertura} onChange={(e) => setCobertura(e.target.value)}>
            <option value="">Todos</option>
            <option value="MES_ACTUAL">Vigente mes en curso</option>
            <option value="MES_ANTERIOR">Mes anterior</option>
            <option value="SIN_POLIZA">Sin póliza</option>
          </select>
        </div>
        <span style={{ fontSize: 13, color: "#475569" }}>
          {visibles.length} activos ({conPoliza} con póliza en el mes en curso o anterior) · {elegibles} con DNI completo · {claves.length} marcados
        </span>
      </div>
      {error ? <AppStatusMessage tone="error">{error}</AppStatusMessage> : null}
      {aviso ? <AppStatusMessage tone="success">{aviso}</AppStatusMessage> : null}
      <DataGridPro<SctrAsegurable>
        dataSource={visibles}
        columns={columnas}
        keyExpr="clave"
        height={height}
        loading={loading}
        noDataText="No hay personas activas que coincidan."
        stateStoringKey="sctr-polizas-asegurables"
        selection="multiple"
        selectedKeys={claves}
        onSelectionChanged={alCambiarSeleccion}
        isRowSelectable={(r) => r.puedeAsegurarse}
        selectionDisabled={disabled}
        showSearchPanel={false}
        autoExpandAll={false}
        paging={{ pageSize: 100, pageSizes: [50, 100, 250, 500] }}
      />
      <SidePanelForm
        open={dniPersona !== null}
        title="DNI de la persona"
        subtitle={dniPersona ? `${dniPersona.nombre} · ${dniPersona.tipoPersonal} · ${dniPersona.nroDocumento}` : undefined}
        maxWidth={520}
        onClose={() => setDniPersona(null)}
        footer={
          <>
            <button type="button" onClick={() => setDniPersona(null)} disabled={dniGuardando} style={estilosSctr.buttonGhost}>
              Cancelar
            </button>
            <button type="button" onClick={() => void guardarDni()} disabled={dniGuardando} style={estilosSctr.button}>
              {dniGuardando ? "Cargando..." : "Cargar DNI"}
            </button>
          </>
        }
      >
        {dniError ? <AppStatusMessage tone="error">{dniError}</AppStatusMessage> : null}
        {dniPersona ? (
          <DniImagenesField
            idEmpleado={dniPersona.idContrata != null ? dniPersona.idContrata : dniPersona.idEmpleado}
            esContrata={dniPersona.idContrata != null}
            value={dniPend}
            onChange={setDniPend}
            disabled={dniGuardando}
          />
        ) : null}
      </SidePanelForm>
    </div>
  );
}
