import { useCallback, useEffect, useMemo, useState } from "react";
import DataGridPro from "../../components/datagrid/DataGridPro";
import type { GridColumn } from "../../components/datagrid/types";
import {
  descargarPdfBoletaPersonal,
  descargarZipBoletasPeriodo,
  listarPeriodosBoletas,
  listarPersonalBoletas,
  type PlanillaBoletaPersonalDto,
} from "../../api/planillaBoletaApi";
import { getHttpErrorMessage } from "../../utils/httpError";

function descargarBlob(blob: Blob, nombre: string) {
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = nombre;
  document.body.appendChild(link);
  link.click();
  setTimeout(() => {
    document.body.removeChild(link);
    window.URL.revokeObjectURL(url);
  }, 0);
}

export default function BoletasPagoTab() {
  const [periodos, setPeriodos] = useState<string[]>([]);
  const [periodo, setPeriodo] = useState("");
  const [rows, setRows] = useState<PlanillaBoletaPersonalDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [descargando, setDescargando] = useState<number | "zip" | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    listarPeriodosBoletas()
      .then((lista) => {
        setPeriodos(lista);
        if (lista.length > 0) setPeriodo(lista[0]);
      })
      .catch((e) => setError(getHttpErrorMessage(e, "No se pudo cargar los periodos.")));
  }, []);

  const cargar = useCallback(async (p: string) => {
    if (!p) return;
    setLoading(true);
    setError("");
    try {
      setRows(await listarPersonalBoletas(p));
    } catch (e) {
      setRows([]);
      setError(getHttpErrorMessage(e, "No se pudo cargar el personal."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void cargar(periodo);
  }, [periodo, cargar]);

  const conBoleta = useMemo(() => rows.filter((r) => r.idBoleta).length, [rows]);

  const descargarUna = useCallback(
    async (row: PlanillaBoletaPersonalDto) => {
      if (!row.idBoleta) return;
      setDescargando(row.idBoleta);
      setError("");
      try {
        const blob = await descargarPdfBoletaPersonal(row.idBoleta);
        descargarBlob(blob, `Boleta_${periodo}_${row.nroDocumento || row.idBoleta}.pdf`);
      } catch (e) {
        setError(getHttpErrorMessage(e, "No se pudo descargar la boleta."));
      } finally {
        setDescargando(null);
      }
    },
    [periodo]
  );

  const descargarTodas = async () => {
    setDescargando("zip");
    setError("");
    try {
      descargarBlob(await descargarZipBoletasPeriodo(periodo), `Boletas_${periodo}.zip`);
    } catch (e) {
      setError(getHttpErrorMessage(e, "No se pudo generar el ZIP."));
    } finally {
      setDescargando(null);
    }
  };

  const columns: GridColumn<PlanillaBoletaPersonalDto>[] = useMemo(
    () => [
      { dataField: "nombreEmpleado", caption: "Empleado", minWidth: 260 },
      { dataField: "nroDocumento", caption: "Documento", width: 130 },
      { dataField: "empresa", caption: "Empresa", width: 180 },
      {
        dataField: "netoPagar",
        caption: "Neto a pagar",
        dataType: "number",
        width: 130,
        format: { type: "fixedPoint", precision: 2 },
      },
      {
        dataField: "idBoleta",
        caption: "Boleta PDF",
        width: 140,
        alignment: "center",
        allowFiltering: false,
        allowExport: false,
        cellRender: (_value, row) =>
          row.idBoleta ? (
            <button
              type="button"
              disabled={descargando !== null}
              onClick={() => void descargarUna(row)}
              style={{ cursor: "pointer", padding: "2px 10px" }}
            >
              {descargando === row.idBoleta ? "Descargando..." : "Descargar PDF"}
            </button>
          ) : (
            <span style={{ color: "#9ca3af" }}>Sin boleta</span>
          ),
      },
    ],
    [descargando, descargarUna]
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
        <label style={{ display: "flex", gap: 6, alignItems: "center", fontWeight: 600 }}>
          Periodo
          <select value={periodo} onChange={(e) => setPeriodo(e.target.value)} style={{ padding: "4px 8px" }}>
            {periodos.length === 0 ? <option value="">Sin periodos</option> : null}
            {periodos.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          onClick={() => void descargarTodas()}
          disabled={!periodo || conBoleta === 0 || descargando !== null}
          style={{ padding: "4px 12px", cursor: "pointer" }}
        >
          {descargando === "zip" ? "Generando ZIP..." : `Descargar todas (${conBoleta}) en ZIP`}
        </button>
        <span style={{ color: "#6b7280", fontSize: 13 }}>
          {rows.length} activos · {conBoleta} con boleta en el periodo
        </span>
      </div>
      {error ? <div style={{ color: "#b91c1c" }}>{error}</div> : null}
      <DataGridPro<PlanillaBoletaPersonalDto>
        dataSource={rows}
        columns={columns}
        keyExpr="idEmpleado"
        height="65vh"
        loading={loading}
        noDataText="No hay personal activo para mostrar."
        stateStoringKey="planillas_boletas"
        allowExport
        rowAlternation={false}
        rowPadding="4px 8px"
        paging={{ pageSize: 50, pageSizes: [20, 50, 100, 250] }}
      />
    </div>
  );
}
