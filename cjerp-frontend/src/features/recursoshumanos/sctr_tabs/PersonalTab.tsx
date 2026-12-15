import React, { useCallback, useEffect, useState } from "react";
import DataGridPro from "../../../components/datagrid/DataGridPro";
import type { GridColumn } from "../../../components/datagrid/types";
import InputBase from "../../../components/base/InputBase";
import { listarPersonalSctr, type SctrPersonal, type SctrTipoPersonal } from "../../../api/sctrService";
import { getHttpErrorMessage } from "../../../utils/httpError";
import FichaPersonalPanel from "./FichaPersonalPanel";
import RegistrarContrataPanel from "./RegistrarContrataPanel";
import { estilosSctr, textoEstadoPersonal } from "./sctrComun";

const FILTROS: Array<{ key: SctrTipoPersonal | null; label: string }> = [
  { key: null, label: "Todos" },
  { key: "PROPIO", label: "Propio" },
  { key: "EXTERNO", label: "Externo" },
  { key: "CONTRATA", label: "Contrata" },
];

const COLUMNAS: GridColumn<SctrPersonal>[] = [
  { dataField: "idEmpleado", caption: "Id", width: 80 },
  { dataField: "nombreEmpleado", caption: "Nombre", minWidth: 240 },
  { dataField: "tipoDocumento", caption: "Tipo doc.", width: 100 },
  { dataField: "nroDocumento", caption: "Nro. documento", width: 130 },
  { dataField: "tipoPersonal", caption: "Clasificación", width: 120 },
  { dataField: "empresa", caption: "Empresa", width: 150 },
  { dataField: "contratista", caption: "Contratista", width: 200 },
  { dataField: "cliente", caption: "Cliente", width: 150 },
  {
    dataField: "esVigente",
    caption: "Estado",
    width: 190,
    calculateCellValue: (row) => textoEstadoPersonal(row),
  },
];

export default function PersonalTab() {
  const [tipo, setTipo] = useState<SctrTipoPersonal | null>(null);
  const [soloVigentes, setSoloVigentes] = useState(true);
  const [busqueda, setBusqueda] = useState("");
  const [filas, setFilas] = useState<SctrPersonal[]>([]);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fichaId, setFichaId] = useState<number | null>(null);
  const [registrarAbierto, setRegistrarAbierto] = useState(false);

  const cargar = useCallback(async () => {
    setCargando(true);
    setError(null);
    try {
      setFilas(await listarPersonalSctr({ tipoPersonal: tipo, soloVigentes, busqueda }));
    } catch (err) {
      setError(getHttpErrorMessage(err, "No se pudo listar el personal."));
    } finally {
      setCargando(false);
    }
  }, [tipo, soloVigentes, busqueda]);

  useEffect(() => {
    void cargar();
    // Se recarga al cambiar clasificación o vigencia; la búsqueda por texto se aplica con Buscar/Enter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tipo, soloVigentes]);

  return (
    <div style={estilosSctr.page}>
      <div style={{ ...estilosSctr.card, ...estilosSctr.toolbar }}>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {FILTROS.map((f) => (
            <button
              key={f.label}
              type="button"
              style={{ ...estilosSctr.chip, ...(tipo === f.key ? estilosSctr.chipActive : null) }}
              onClick={() => setTipo(f.key)}
            >
              {f.label}
            </button>
          ))}
        </div>
        <InputBase
          label="Buscar (nombre o documento)"
          value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void cargar();
          }}
          style={{ minWidth: 260 }}
        />
        <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 14, minHeight: 42 }}>
          <input type="checkbox" checked={soloVigentes} onChange={(e) => setSoloVigentes(e.target.checked)} />
          Solo vigentes
        </label>
        <button type="button" style={estilosSctr.button} onClick={() => void cargar()} disabled={cargando}>
          {cargando ? "Cargando..." : "Buscar"}
        </button>
        <button type="button" style={estilosSctr.buttonGhost} onClick={() => setRegistrarAbierto(true)}>
          Registrar personal de contrata
        </button>
      </div>

      {error ? <div style={estilosSctr.error}>{error}</div> : null}

      <DataGridPro<SctrPersonal>
        dataSource={filas}
        columns={COLUMNAS}
        keyExpr="idEmpleado"
        height={560}
        loading={cargando}
        noDataText="Sin personal para los filtros indicados."
        stateStoringKey="sctr-personal"
        showSearchPanel
        allowExport
        paging={{ pageSize: 50, pageSizes: [25, 50, 100] }}
        onRowDoubleClick={(row) => setFichaId(row.idEmpleado)}
      />

      <FichaPersonalPanel idEmpleado={fichaId} onClose={() => setFichaId(null)} onChanged={() => void cargar()} />

      <RegistrarContrataPanel
        open={registrarAbierto}
        onClose={() => setRegistrarAbierto(false)}
        onRegistered={(id) => {
          setRegistrarAbierto(false);
          setTipo("CONTRATA");
          void cargar();
          setFichaId(id);
        }}
        onOpenFicha={(id) => {
          setRegistrarAbierto(false);
          setFichaId(id);
        }}
      />
    </div>
  );
}
