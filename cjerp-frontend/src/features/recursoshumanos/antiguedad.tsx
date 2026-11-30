import { useCallback, useEffect, useMemo, useState } from "react";
import AppPage from "../../components/base/AppPage";
import DataGridPro from "../../components/datagrid/DataGridPro";
import type { GridColumn } from "../../components/datagrid/types";
import {
  listarAntiguedad,
  obtenerHistorialAntiguedad,
  type AntiguedadHistorial,
  type AntiguedadRow,
} from "../../api/antiguedadService";
import { getHttpErrorMessage } from "../../utils/httpError";
import AntiguedadDashboard from "./antiguedadDashboard";

const HITOS_POR_DEFECTO = "1,3,5";

function formatFecha(valor?: string | null): string {
  const iso = String(valor ?? "").slice(0, 10);
  const [anio, mes, dia] = iso.split("-");
  return anio && mes && dia ? `${dia}/${mes}/${anio}` : "";
}

/** VENCIDO si hoy es posterior a la fecha fin del último contrato; SIN FECHA si no hay fecha válida. */
function estadoContrato(fin?: string | null): "VENCIDO" | "VIGENTE" | "SIN FECHA" {
  const iso = String(fin ?? "").slice(0, 10);
  if (!iso || iso <= "1900-01-01") return "SIN FECHA";
  const hoy = new Date();
  const hoyIso = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, "0")}-${String(hoy.getDate()).padStart(2, "0")}`;
  return hoyIso > iso ? "VENCIDO" : "VIGENTE";
}

function colorEstado(estado: string): { background: string; color: string } {
  if (estado === "POR CUMPLIR") return { background: "#FEF3C7", color: "#92400E" };
  if (estado === "CUMPLIDO") return { background: "#ECFDF5", color: "#047857" };
  return { background: "#F1F5F9", color: "#475569" };
}

export default function AntiguedadPage() {
  const [hitosTexto, setHitosTexto] = useState(HITOS_POR_DEFECTO);
  const [dias, setDias] = useState(90);
  const [tab, setTab] = useState<"detalle" | "dashboard">("detalle");
  const [diasConsultados, setDiasConsultados] = useState(90);
  const [filas, setFilas] = useState<AntiguedadRow[]>([]);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState("");
  const [detalle, setDetalle] = useState<AntiguedadRow | null>(null);
  const [historial, setHistorial] = useState<AntiguedadHistorial | null>(null);
  const [historialLoading, setHistorialLoading] = useState(false);

  const consultar = useCallback(async () => {
    setCargando(true);
    setError("");
    try {
      setFilas(await listarAntiguedad({ hitos: hitosTexto, diasAnticipacion: dias }));
      setDiasConsultados(dias);
    } catch (e) {
      setFilas([]);
      setError(getHttpErrorMessage(e, "No se pudo consultar la antigüedad."));
    } finally {
      setCargando(false);
    }
  }, [hitosTexto, dias]);

  useEffect(() => {
    void consultar();
    // Carga inicial; luego se consulta con el botón.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const abrirDetalle = useCallback(async (row: AntiguedadRow) => {
    setDetalle(row);
    setHistorial(null);
    setHistorialLoading(true);
    try {
      setHistorial(await obtenerHistorialAntiguedad(row.idEmpleado));
    } catch {
      setHistorial({ contratos: [], registros: [] });
    } finally {
      setHistorialLoading(false);
    }
  }, []);

  const columnas = useMemo<GridColumn<AntiguedadRow>[]>(
    () => [
      { dataField: "nombreEmpleado", caption: "Empleado", minWidth: 220, fixed: true },
      { dataField: "nroDocumento", caption: "Documento", width: 110 },
      { dataField: "idEmpleadoCjCol", caption: "IdEmpleadoCj", dataType: "number", width: 100, visible: false, calculateCellValue: (row) => row.idEmpleado },
      { dataField: "empresa", caption: "Empresa", width: 150 },
      { dataField: "cliente", caption: "Cliente", width: 150 },
      { dataField: "area", caption: "Área", width: 140 },
      { dataField: "ubicacion", caption: "Ubicación", width: 150 },
      { dataField: "fechaIniLaboral", caption: "Inicio contrato vigente (misma empresa)", dataType: "date", width: 150 },
      { dataField: "fechaIniRegistro", caption: "Inicio original", dataType: "date", width: 120, visible: false },
      { dataField: "ultContratoFin", caption: "Fin último contrato", dataType: "date", width: 130 },
      {
        dataField: "estadoContrato",
        caption: "Contrato vencido",
        width: 130,
        alignment: "center",
        headerTooltip: "VENCIDO si la fecha actual es mayor a la fecha fin del último contrato",
        calculateCellValue: (row) => estadoContrato(row.ultContratoFin),
        cellRender: (v) => {
          const t = String(v);
          const estilo =
            t === "VENCIDO"
              ? { background: "#FEE2E2", color: "#991B1B" }
              : t === "VIGENTE"
                ? { background: "#ECFDF5", color: "#047857" }
                : { background: "#F1F5F9", color: "#475569" };
          return <span style={{ ...chipStyle, ...estilo }}>{t}</span>;
        },
      },
      { dataField: "nroContratos", caption: "N° contratos", dataType: "number", width: 90, alignment: "center" },
      {
        dataField: "antiguedadDias",
        caption: "Antigüedad",
        dataType: "number",
        width: 130,
        calculateCellValue: (row) => row.antiguedadDias,
        cellRender: (_v, row) => row.antiguedadTexto,
      },
      {
        dataField: "diasLaborados",
        caption: "Días laborados (en curso)",
        dataType: "number",
        width: 130,
        alignment: "right",
        headerTooltip: "Días transcurridos desde el inicio del contrato vigente (misma empresa) hasta hoy",
        calculateCellValue: (row) => row.antiguedadDias,
        format: { type: "fixedPoint", precision: 0 },
      },
      { dataField: "anios", caption: "Años", dataType: "number", width: 70, alignment: "center" },
      { dataField: "hitoCumplido", caption: "Último hito (años)", dataType: "number", width: 110, alignment: "center" },
      { dataField: "hitoProximo", caption: "Próximo hito (años)", dataType: "number", width: 120, alignment: "center" },
      {
        dataField: "fechaHitoProximo",
        caption: "Fecha próximo hito",
        dataType: "date",
        width: 130,
        cellRender: (v) => formatFecha(v as string),
      },
      { dataField: "diasParaHito", caption: "Días para hito", dataType: "number", width: 110, alignment: "right" },
      {
        dataField: "estadoHito",
        caption: "Estado",
        width: 120,
        cellRender: (v) => <span style={{ ...chipStyle, ...colorEstado(String(v)) }}>{String(v)}</span>,
      },
      {
        dataField: "saldoVacaciones",
        caption: "Saldo vacaciones (días)",
        dataType: "number",
        width: 130,
        alignment: "right",
        format: { type: "fixedPoint", precision: 2 },
      },
      {
        dataField: "idEmpleado",
        caption: "Historial",
        width: 90,
        allowFiltering: false,
        allowSorting: false,
        allowExport: false,
        cellRender: (_v, row) => (
          <button type="button" onClick={() => void abrirDetalle(row)} style={linkBtnStyle}>
            Ver
          </button>
        ),
      },
      {
        dataField: "avisoAntecedente",
        caption: "Antecedentes",
        minWidth: 260,
        cellRender: (valor, row) =>
          valor ? (
            <button
              type="button"
              onClick={() => void abrirDetalle(row)}
              title="Ver historial"
              style={{ ...chipStyle, background: "#FEE2E2", color: "#991B1B", cursor: "pointer", border: 0 }}
            >
              ⚠ {String(valor)}
            </button>
          ) : (
            ""
          ),
      },
    ],
    [abrirDetalle],
  );

  const colsContratos: GridColumn<AntiguedadHistorial["contratos"][number]>[] = [
    { dataField: "fechaIniLaboral", caption: "Inicio", dataType: "date", width: 110 },
    { dataField: "fechaFinLaboral", caption: "Fin", dataType: "date", width: 110 },
    { dataField: "tipoMovimiento", caption: "Movimiento", width: 130 },
    { dataField: "motivoMovimiento", caption: "Motivo", width: 140 },
    { dataField: "observacion", caption: "Observación", minWidth: 200 },
    { dataField: "usuarioCre", caption: "Usuario", width: 110 },
  ];

  const colsRegistros: GridColumn<AntiguedadHistorial["registros"][number]>[] = [
    { dataField: "empresa", caption: "Empresa", width: 160 },
    { dataField: "fechaIniLaboral", caption: "Ingreso", dataType: "date", width: 110 },
    { dataField: "fechaFinLaboral", caption: "Fin contrato", dataType: "date", width: 110 },
    { dataField: "fechaBaja", caption: "Baja", dataType: "date", width: 110 },
    { dataField: "idActivo", caption: "Activo", dataType: "boolean", width: 80 },
    {
      dataField: "esRegistroActual",
      caption: "Registro",
      width: 110,
      cellRender: (v) => (v ? "Vigente" : "Previo"),
    },
  ];

  return (
    <AppPage title="Antigüedad y vacaciones" fillHeight>
      <div style={{ display: "flex", flexDirection: "column", height: "100%", gap: 12, overflow: "auto" }}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 14, alignItems: "flex-end" }}>
          <label style={fieldStyle}>
            <span style={labelStyle}>Hitos (años, separados por coma)</span>
            <input
              value={hitosTexto}
              onChange={(e) => setHitosTexto(e.target.value)}
              placeholder="1,3,5,10"
              style={inputStyle}
            />
          </label>
          <label style={fieldStyle}>
            <span style={labelStyle}>Avisar con (días)</span>
            <input
              type="number"
              min={0}
              max={3650}
              value={dias}
              onChange={(e) => setDias(Math.max(0, Number(e.target.value) || 0))}
              style={{ ...inputStyle, width: 110 }}
            />
          </label>
          <button type="button" onClick={() => void consultar()} disabled={cargando} style={botonStyle}>
            {cargando ? "Consultando..." : "Consultar"}
          </button>
        </div>

        <div style={{ fontSize: 12, color: "#64748B" }}>
          La antigüedad se cuenta desde el inicio del contrato vigente (último contrato firmado). Si la persona ya tenía un registro
          previo, se avisa en "Antecedentes" y se puede ver el historial.
        </div>
        {error ? <div style={{ color: "#B91C1C", fontSize: 13 }}>{error}</div> : null}

        <div style={{ display: "flex", gap: 6, borderBottom: "1px solid #E2E8F0" }}>
          {(["detalle", "dashboard"] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              style={{
                padding: "8px 18px",
                border: 0,
                borderBottom: tab === t ? "3px solid #1D4ED8" : "3px solid transparent",
                background: "none",
                color: tab === t ? "#1D4ED8" : "#475569",
                fontWeight: 700,
                fontSize: 13.5,
                cursor: "pointer",
              }}
            >
              {t === "detalle" ? "Detalle" : "Dashboard"}
            </button>
          ))}
        </div>

        {tab === "dashboard" ? (
          <AntiguedadDashboard filas={filas} diasAnticipacion={diasConsultados} />
        ) : (
        <div style={{ flex: "1 1 auto", display: "flex", flexDirection: "column", height: "calc(100vh - 330px)", minHeight: 420 }}>
          <DataGridPro<AntiguedadRow>
            dataSource={filas}
            columns={columnas}
            keyExpr={(row) => String(row.idEmpleado)}
            height="fill"
            loading={cargando}
            noDataText="No se encontraron empleados."
            showFilterRow
            showSearchPanel
            showGroupPanel
            allowColumnResizing
            allowExport
            exportFileName="Antiguedad_vacaciones"
            paging={{ pageSize: 50 }}
            stateStoringKey="rrhh_antiguedad_v8"
            summary={{ totalItems: [{ column: "idEmpleado", type: "count", label: "Cant." }] }}
          />
        </div>
        )}
      </div>

      {detalle ? (
        <div style={overlayStyle} onClick={() => setDetalle(null)}>
          <div style={modalStyle} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <strong>Historial — {detalle.nombreEmpleado}</strong>
              <button type="button" onClick={() => setDetalle(null)} style={linkBtnStyle}>
                Cerrar
              </button>
            </div>
            {detalle.avisoAntecedente ? <div style={avisoStyle}>⚠ {detalle.avisoAntecedente}</div> : null}
            <div style={{ fontSize: 13 }}>
              Antigüedad vigente: <b>{detalle.antiguedadTexto}</b> (desde {formatFecha(detalle.fechaIniLaboral)})
              {detalle.primerIngresoHistorico ? (
                <> · Primer ingreso histórico: <b>{formatFecha(detalle.primerIngresoHistorico)}</b></>
              ) : null}
            </div>
            <div style={{ fontWeight: 600, fontSize: 13 }}>Registros por documento (empresas / ingresos)</div>
            <DataGridPro
              dataSource={historial?.registros ?? []}
              columns={colsRegistros}
              keyExpr={(row) => String(row.idEmpleado)}
              height={170}
              loading={historialLoading}
              noDataText="Sin registros."
            />
            <div style={{ fontWeight: 600, fontSize: 13 }}>Contratos y renovaciones</div>
            <DataGridPro
              dataSource={historial?.contratos ?? []}
              columns={colsContratos}
              keyExpr={(row) => `${row.idHistorialLaboral ?? ""}|${row.fechaIniLaboral}`}
              height={220}
              loading={historialLoading}
              noDataText="Sin renovaciones registradas."
            />
          </div>
        </div>
      ) : null}
    </AppPage>
  );
}

const fieldStyle: React.CSSProperties = { display: "flex", flexDirection: "column", gap: 4 };
const labelStyle: React.CSSProperties = { fontSize: 12, color: "#475569", fontWeight: 600 };
const inputStyle: React.CSSProperties = {
  height: 34,
  padding: "0 10px",
  border: "1px solid #CBD5E1",
  borderRadius: 8,
  fontSize: 13,
  minWidth: 200,
};
const botonStyle: React.CSSProperties = {
  height: 34,
  padding: "0 18px",
  background: "#1D4ED8",
  color: "#fff",
  border: 0,
  borderRadius: 8,
  fontWeight: 600,
  cursor: "pointer",
};
const chipStyle: React.CSSProperties = {
  display: "inline-block",
  padding: "2px 8px",
  borderRadius: 999,
  fontSize: 12,
  fontWeight: 600,
};
const linkBtnStyle: React.CSSProperties = {
  background: "none",
  border: 0,
  color: "#1D4ED8",
  cursor: "pointer",
  fontWeight: 600,
};
const overlayStyle: React.CSSProperties = {
  position: "fixed",
  inset: 0,
  background: "rgba(15,23,42,.45)",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  zIndex: 1000,
};
const modalStyle: React.CSSProperties = {
  background: "#fff",
  borderRadius: 12,
  padding: 18,
  width: "min(900px, 94vw)",
  maxHeight: "90vh",
  overflow: "auto",
  display: "flex",
  flexDirection: "column",
  gap: 10,
};
const avisoStyle: React.CSSProperties = {
  background: "#FEF2F2",
  color: "#991B1B",
  padding: "8px 12px",
  borderRadius: 8,
  fontSize: 13,
  fontWeight: 600,
};
