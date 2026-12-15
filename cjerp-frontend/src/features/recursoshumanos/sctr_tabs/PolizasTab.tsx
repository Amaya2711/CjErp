import { useCallback, useEffect, useMemo, useState } from "react";
import AppStatusMessage from "../../../components/base/AppStatusMessage";
import ConfirmDialog from "../../../components/base/ConfirmDialog";
import SidePanelForm from "../../../components/base/SidePanelForm";
import DataGridPro from "../../../components/datagrid/DataGridPro";
import type { GridColumn } from "../../../components/datagrid/types";
import {
  sctrPolizaService,
  type SctrAsegurable,
  type SctrAsegurado,
  type SctrCobertura,
  type SctrPoliza,
} from "../../../api/sctrPolizaService";
import { useConstantesPorCampo } from "../../../hooks/useConstantesPorCampo";
import { getHttpErrorMessage } from "../../../utils/httpError";
import SelectorAsegurables from "./SelectorAsegurables";
import { estilosSctr, hoyISO } from "./sctrComun";

type FormState = {
  id: number | null;
  tipoCobertura: SctrCobertura;
  aseguradora: string;
  nroPoliza: string;
  idEmpresaCj: string;
  vigenciaDesde: string;
  vigenciaHasta: string;
};

const FORM_VACIO = (): FormState => ({
  id: null,
  tipoCobertura: "SALUD",
  aseguradora: "",
  nroPoliza: "",
  idEmpresaCj: "",
  vigenciaDesde: hoyISO(),
  vigenciaHasta: "",
});

const CAMPOS = ["EMPRESA_CJ"];
const campo: React.CSSProperties = { display: "flex", flexDirection: "column", gap: 4, marginBottom: 12 };
const etiqueta: React.CSSProperties = { fontSize: 13, fontWeight: 600 };
const entrada: React.CSSProperties = { padding: "8px 10px", border: "1px solid #cbd5e1", borderRadius: 8, fontSize: 14 };
const botonFila: React.CSSProperties = { padding: "2px 8px", border: "1px solid #cbd5e1", borderRadius: 6, background: "#fff", cursor: "pointer", fontSize: 12, marginRight: 6 };

/**
 * Pólizas SCTR. Se asegura a empleados, externos y contratas (lista general) siempre que estén ACTIVOS
 * y tengan el DNI (frente y reverso) cargado.
 */
export default function PolizasTab() {
  const { constantesPorCampo } = useConstantesPorCampo(CAMPOS);
  const empresas = constantesPorCampo["EMPRESA_CJ"] ?? [];

  const [polizas, setPolizas] = useState<SctrPoliza[]>([]);
  const [estado, setEstado] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const [panelOpen, setPanelOpen] = useState(false);
  const [panelError, setPanelError] = useState("");
  const [form, setForm] = useState<FormState>(FORM_VACIO);
  const [anular, setAnular] = useState<SctrPoliza | null>(null);

  const [detalle, setDetalle] = useState<SctrPoliza | null>(null);
  const [asegurados, setAsegurados] = useState<SctrAsegurado[]>([]);
  const [cargandoAseg, setCargandoAseg] = useState(false);
  const [detalleError, setDetalleError] = useState("");
  const [quitar, setQuitar] = useState<SctrAsegurado | null>(null);

  const [agregarOpen, setAgregarOpen] = useState(false);
  const [elegidos, setElegidos] = useState<SctrAsegurable[]>([]);
  const [reinicioAgregar, setReinicioAgregar] = useState(0);
  const [agregarError, setAgregarError] = useState("");
  // Selección de la lista general que se muestra siempre arriba (se remonta con la clave para recargar y limpiar).
  const [elegidosNueva, setElegidosNueva] = useState<SctrAsegurable[]>([]);
  const [clavePrincipal, setClavePrincipal] = useState(0);
  const [idPolizaDestino, setIdPolizaDestino] = useState("");

  const cargar = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setPolizas(await sctrPolizaService.listar(estado));
    } catch (err) {
      setError(getHttpErrorMessage(err, "No se pudieron cargar las pólizas."));
    } finally {
      setLoading(false);
    }
  }, [estado]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const abrirNueva = () => {
    setForm(FORM_VACIO());
    setPanelError("");
    setPanelOpen(true);
  };

  const refrescarLista = () => {
    setElegidosNueva([]);
    setClavePrincipal((n) => n + 1);
  };

  const agregarAPolizaExistente = async () => {
    const id = Number(idPolizaDestino);
    if (!id || elegidosNueva.length === 0) return;
    setSaving(true);
    setError("");
    setSuccess("");
    try {
      const r = await sctrPolizaService.agregarAsegurados(
        id,
        elegidosNueva.map((a) => ({ idEmpleado: a.idContrata != null ? null : a.idEmpleado, idContrata: a.idContrata }))
      );
      if (r.omitidos.length > 0) setError(`Se agregaron ${r.agregados}. Omitidos: ${r.omitidos.join(" ")}`);
      else setSuccess(`Se agregaron ${r.agregados} asegurado(s) a la póliza.`);
      refrescarLista();
      await cargar();
    } catch (err) {
      setError(getHttpErrorMessage(err, "No se pudieron agregar los asegurados."));
    } finally {
      setSaving(false);
    }
  };

  const abrirEditar = (p: SctrPoliza) => {
    setForm({
      id: p.idSctrPoliza,
      tipoCobertura: p.tipoCobertura,
      aseguradora: p.aseguradora,
      nroPoliza: p.nroPoliza,
      idEmpresaCj: p.idEmpresaCj != null ? String(p.idEmpresaCj) : "",
      vigenciaDesde: p.vigenciaDesde,
      vigenciaHasta: p.vigenciaHasta,
    });
    setPanelError("");
    setPanelOpen(true);
  };

  const guardar = async () => {
    if (!form.aseguradora.trim()) return setPanelError("Ingrese la aseguradora.");
    if (!form.nroPoliza.trim()) return setPanelError("Ingrese el número de póliza.");
    if (!form.vigenciaDesde || !form.vigenciaHasta) return setPanelError("Ingrese la vigencia de la póliza.");
    if (form.vigenciaHasta < form.vigenciaDesde) return setPanelError("La vigencia final no puede ser menor que la inicial.");
    setSaving(true);
    setPanelError("");
    const payload = {
      tipoCobertura: form.tipoCobertura,
      aseguradora: form.aseguradora.trim(),
      nroPoliza: form.nroPoliza.trim(),
      idEmpresaCj: form.idEmpresaCj ? Number(form.idEmpresaCj) : null,
      vigenciaDesde: form.vigenciaDesde,
      vigenciaHasta: form.vigenciaHasta,
    };
    try {
      if (form.id != null) {
        await sctrPolizaService.actualizar(form.id, payload);
        setPanelOpen(false);
        setSuccess("Póliza guardada.");
        await cargar();
        return;
      }

      // Alta masiva: se crea la póliza y se asocian de una vez todas las personas marcadas.
      const creada = await sctrPolizaService.crear(payload);
      setPanelOpen(false);
      await cargar();
      const marcados = elegidosNueva;
      refrescarLista();
      if (marcados.length === 0) {
        setSuccess("Póliza creada sin asegurados: agréguelos desde \"Asegurados\".");
        return;
      }
      try {
        const r = await sctrPolizaService.agregarAsegurados(
          creada.idSctrPoliza,
          marcados.map((a) => ({ idEmpleado: a.idContrata != null ? null : a.idEmpleado, idContrata: a.idContrata }))
        );
        if (r.omitidos.length > 0) {
          setError(`Póliza creada con ${r.agregados} asegurado(s). Omitidos: ${r.omitidos.join(" ")}`);
        } else {
          setSuccess(`Póliza creada con ${r.agregados} asegurado(s).`);
        }
      } catch (errAseg) {
        setError(`La póliza se creó, pero no se pudieron agregar los asegurados: ${getHttpErrorMessage(errAseg, "intente desde \"Asegurados\".")}`);
      }
      await cargar();
    } catch (err) {
      setPanelError(getHttpErrorMessage(err, "No se pudo guardar la póliza."));
    } finally {
      setSaving(false);
    }
  };

  const confirmarAnular = async () => {
    if (!anular) return;
    try {
      await sctrPolizaService.anular(anular.idSctrPoliza);
      setSuccess("Póliza anulada.");
      await cargar();
    } catch (err) {
      setError(getHttpErrorMessage(err, "No se pudo anular la póliza."));
    } finally {
      setAnular(null);
    }
  };

  // ---- asegurados de una póliza ----

  const cargarAsegurados = useCallback(async (idPoliza: number) => {
    setCargandoAseg(true);
    setDetalleError("");
    try {
      setAsegurados(await sctrPolizaService.listarAsegurados(idPoliza));
    } catch (err) {
      setDetalleError(getHttpErrorMessage(err, "No se pudieron cargar los asegurados."));
    } finally {
      setCargandoAseg(false);
    }
  }, []);

  const abrirDetalle = (p: SctrPoliza) => {
    setDetalle(p);
    setAsegurados([]);
    void cargarAsegurados(p.idSctrPoliza);
  };

  const confirmarQuitar = async () => {
    if (!detalle || !quitar) return;
    try {
      await sctrPolizaService.quitarAsegurado(detalle.idSctrPoliza, quitar.idSctrPolizaEmpleado);
      setSuccess("Asegurado quitado de la póliza.");
      await cargarAsegurados(detalle.idSctrPoliza);
      await cargar();
    } catch (err) {
      setDetalleError(getHttpErrorMessage(err, "No se pudo quitar al asegurado."));
    } finally {
      setQuitar(null);
    }
  };

  // ---- agregar asegurados a una póliza existente ----

  const abrirAgregar = () => {
    setElegidos([]);
    setReinicioAgregar((n) => n + 1);
    setAgregarError("");
    setAgregarOpen(true);
  };

  const agregarSeleccionados = async () => {
    if (!detalle || elegidos.length === 0) return;
    setSaving(true);
    setAgregarError("");
    try {
      const r = await sctrPolizaService.agregarAsegurados(
        detalle.idSctrPoliza,
        elegidos.map((a) => ({ idEmpleado: a.idContrata != null ? null : a.idEmpleado, idContrata: a.idContrata }))
      );
      if (r.omitidos.length > 0) {
        setAgregarError(`Se agregaron ${r.agregados}. Omitidos: ${r.omitidos.join(" ")}`);
        setReinicioAgregar((n) => n + 1);
      } else {
        setAgregarOpen(false);
        setSuccess(`Se agregaron ${r.agregados} asegurado(s).`);
      }
      await cargarAsegurados(detalle.idSctrPoliza);
      await cargar();
    } catch (err) {
      setAgregarError(getHttpErrorMessage(err, "No se pudieron agregar los asegurados."));
    } finally {
      setSaving(false);
    }
  };

  const puedeEditar = (p: SctrPoliza) => p.estado === "VIGENTE";

  const columnasPolizas = useMemo<GridColumn<SctrPoliza>[]>(
    () => [
      { dataField: "tipoCobertura", caption: "Cobertura", width: 100 },
      { dataField: "aseguradora", caption: "Aseguradora", minWidth: 180 },
      { dataField: "nroPoliza", caption: "N° póliza", width: 140 },
      { dataField: "empresa", caption: "Empresa", minWidth: 160 },
      { dataField: "vigenciaDesde", caption: "Desde", dataType: "date", width: 110 },
      { dataField: "vigenciaHasta", caption: "Hasta", dataType: "date", width: 110 },
      { dataField: "estado", caption: "Estado", width: 100 },
      { dataField: "totalAsegurados", caption: "Asegurados", dataType: "number", width: 110, alignment: "right" },
      {
        dataField: "acciones",
        caption: "Acciones",
        width: 250,
        allowSorting: false,
        allowFiltering: false,
        allowGrouping: false,
        allowExport: false,
        calculateCellValue: () => "",
        cellRender: (_v, row) => (
          <span>
            <button type="button" style={botonFila} onClick={() => abrirDetalle(row)}>
              Asegurados
            </button>
            {puedeEditar(row) ? (
              <>
                <button type="button" style={botonFila} onClick={() => abrirEditar(row)}>
                  Editar
                </button>
                <button type="button" style={botonFila} onClick={() => setAnular(row)}>
                  Anular
                </button>
              </>
            ) : null}
          </span>
        ),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const columnasAsegurados = useMemo<GridColumn<SctrAsegurado>[]>(
    () => [
      { dataField: "tipoPersonal", caption: "Tipo", width: 100 },
      { dataField: "nombre", caption: "Nombre", minWidth: 220 },
      { dataField: "tipoDocumento", caption: "Tipo doc.", width: 90 },
      { dataField: "nroDocumento", caption: "Documento", width: 120 },
      { dataField: "vigenciaDesde", caption: "Desde", dataType: "date", width: 105 },
      { dataField: "vigenciaHasta", caption: "Hasta", dataType: "date", width: 105 },
      { dataField: "estado", caption: "Estado", width: 95 },
      {
        dataField: "acciones",
        caption: "",
        width: 90,
        allowSorting: false,
        allowFiltering: false,
        allowGrouping: false,
        allowExport: false,
        calculateCellValue: () => "",
        cellRender: (_v, row) =>
          row.estado === "VIGENTE" && detalle?.estado === "VIGENTE" ? (
            <button type="button" style={botonFila} onClick={() => setQuitar(row)}>
              Quitar
            </button>
          ) : null,
      },
    ],
    [detalle]
  );

  return (
    <div style={estilosSctr.page}>
      <div style={{ ...estilosSctr.card, ...estilosSctr.toolbar }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <label style={etiqueta}>Estado</label>
          <select style={entrada} value={estado} onChange={(e) => setEstado(e.target.value)}>
            <option value="">Todas</option>
            <option value="VIGENTE">Vigentes</option>
            <option value="VENCIDA">Vencidas</option>
            <option value="ANULADA">Anuladas</option>
          </select>
        </div>
        <button type="button" style={estilosSctr.button} onClick={abrirNueva}>
          {elegidosNueva.length > 0 ? `Nueva póliza con los ${elegidosNueva.length} marcados` : "Nueva póliza"}
        </button>
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <label style={etiqueta}>Agregar marcados a una póliza vigente</label>
          <div style={{ display: "flex", gap: 8 }}>
            <select style={entrada} value={idPolizaDestino} onChange={(e) => setIdPolizaDestino(e.target.value)}>
              <option value="">Seleccione póliza...</option>
              {polizas
                .filter((p) => p.estado === "VIGENTE")
                .map((p) => (
                  <option key={p.idSctrPoliza} value={p.idSctrPoliza}>
                    {p.tipoCobertura} · {p.nroPoliza} · {p.aseguradora}
                  </option>
                ))}
            </select>
            <button
              type="button"
              style={estilosSctr.buttonGhost}
              disabled={saving || !idPolizaDestino || elegidosNueva.length === 0}
              onClick={() => void agregarAPolizaExistente()}
            >
              Agregar ({elegidosNueva.length})
            </button>
          </div>
        </div>
        <button type="button" style={estilosSctr.buttonGhost} onClick={() => { void cargar(); refrescarLista(); }}>
          Actualizar
        </button>
      </div>

      {error ? <AppStatusMessage tone="error">{error}</AppStatusMessage> : null}
      {success ? <AppStatusMessage tone="success">{success}</AppStatusMessage> : null}

      <div style={estilosSctr.card}>
        <strong style={{ fontSize: 14 }}>Personal (empleados, externos y contratas) · marque a quién asegurar</strong>
        <SelectorAsegurables key={clavePrincipal} onChange={setElegidosNueva} disabled={saving} height="45vh" />
      </div>

      <div style={estilosSctr.card}>
        <strong style={{ fontSize: 14 }}>Pólizas registradas</strong>
        <DataGridPro<SctrPoliza>
          dataSource={polizas}
          columns={columnasPolizas}
          keyExpr="idSctrPoliza"
          height="35vh"
          loading={loading}
          noDataText="No hay pólizas registradas."
          stateStoringKey="sctr-polizas"
          showSearchPanel
          autoExpandAll={false}
          paging={{ pageSize: 50, pageSizes: [20, 50, 100] }}
        />
      </div>

      {/* Crear / editar póliza */}
      <SidePanelForm
        open={panelOpen}
        title={form.id == null ? "Nueva póliza" : "Editar póliza"}
        subtitle={form.id == null ? (elegidosNueva.length > 0 ? `Se asociarán las ${elegidosNueva.length} personas marcadas en la lista.` : "No hay personas marcadas: la póliza se creará sin asegurados.") : undefined}
        maxWidth={520}
        onClose={() => setPanelOpen(false)}
        footer={
          <>
            <button type="button" style={estilosSctr.buttonGhost} onClick={() => setPanelOpen(false)} disabled={saving}>
              Cancelar
            </button>
            <button type="button" style={estilosSctr.button} onClick={() => void guardar()} disabled={saving}>
              {saving ? "Guardando..." : form.id == null && elegidosNueva.length > 0 ? `Crear póliza y asociar (${elegidosNueva.length})` : "Guardar"}
            </button>
          </>
        }
      >
        {panelError ? <AppStatusMessage tone="error">{panelError}</AppStatusMessage> : null}
        <div style={campo}>
          <label style={etiqueta}>Cobertura</label>
          <select style={entrada} value={form.tipoCobertura} onChange={(e) => setForm({ ...form, tipoCobertura: e.target.value as SctrCobertura })}>
            <option value="SALUD">Salud</option>
            <option value="PENSION">Pensión</option>
          </select>
        </div>
        <div style={campo}>
          <label style={etiqueta}>Aseguradora</label>
          <input style={entrada} value={form.aseguradora} onChange={(e) => setForm({ ...form, aseguradora: e.target.value })} />
        </div>
        <div style={campo}>
          <label style={etiqueta}>N° de póliza</label>
          <input style={entrada} value={form.nroPoliza} onChange={(e) => setForm({ ...form, nroPoliza: e.target.value })} />
        </div>
        <div style={campo}>
          <label style={etiqueta}>Empresa tomadora</label>
          <select style={entrada} value={form.idEmpresaCj} onChange={(e) => setForm({ ...form, idEmpresaCj: e.target.value })}>
            <option value="">Sin especificar</option>
            {empresas.map((e) => (
              <option key={e.value} value={e.value}>
                {e.label}
              </option>
            ))}
          </select>
        </div>
        <div style={campo}>
          <label style={etiqueta}>Vigencia desde</label>
          <input type="date" style={entrada} value={form.vigenciaDesde} onChange={(e) => setForm({ ...form, vigenciaDesde: e.target.value })} />
        </div>
        <div style={campo}>
          <label style={etiqueta}>Vigencia hasta</label>
          <input type="date" style={entrada} value={form.vigenciaHasta} onChange={(e) => setForm({ ...form, vigenciaHasta: e.target.value })} />
        </div>
      </SidePanelForm>

      {/* Asegurados de la póliza */}
      <SidePanelForm
        open={detalle !== null}
        title={detalle ? `Asegurados · ${detalle.tipoCobertura} ${detalle.nroPoliza}` : "Asegurados"}
        subtitle={detalle ? `${detalle.aseguradora} · ${detalle.vigenciaDesde} al ${detalle.vigenciaHasta} · ${detalle.estado}` : undefined}
        maxWidth={980}
        onClose={() => {
          setDetalle(null);
          setAgregarOpen(false);
        }}
        footer={
          detalle?.estado === "VIGENTE" ? (
            <button type="button" style={estilosSctr.button} onClick={abrirAgregar}>
              Agregar asegurados
            </button>
          ) : undefined
        }
      >
        {detalleError ? <AppStatusMessage tone="error">{detalleError}</AppStatusMessage> : null}
        <DataGridPro<SctrAsegurado>
          dataSource={asegurados}
          columns={columnasAsegurados}
          keyExpr="idSctrPolizaEmpleado"
          height="60vh"
          loading={cargandoAseg}
          noDataText="Esta póliza aún no tiene asegurados."
          stateStoringKey="sctr-polizas-asegurados"
          showSearchPanel
          autoExpandAll={false}
          paging={{ pageSize: 50, pageSizes: [20, 50, 100] }}
        />
      </SidePanelForm>

      {/* Lista general: empleados, externos y contratas activos */}
      <SidePanelForm
        open={agregarOpen}
        title="Agregar asegurados"
        subtitle="Empleados, externos y contratas activos. Solo se puede asegurar a quien tenga el DNI (frente y reverso) cargado."
        maxWidth={1040}
        onClose={() => setAgregarOpen(false)}
        footer={
          <>
            <button type="button" style={estilosSctr.buttonGhost} onClick={() => setAgregarOpen(false)} disabled={saving}>
              Cerrar
            </button>
            <button type="button" style={estilosSctr.button} onClick={() => void agregarSeleccionados()} disabled={saving || elegidos.length === 0}>
              {saving ? "Agregando..." : `Agregar (${elegidos.length})`}
            </button>
          </>
        }
      >
        {agregarError ? <AppStatusMessage tone="error">{agregarError}</AppStatusMessage> : null}
        <SelectorAsegurables
          idPoliza={detalle?.idSctrPoliza}
          onChange={setElegidos}
          disabled={saving}
          reinicio={reinicioAgregar}
          height="55vh"
        />
      </SidePanelForm>

      <ConfirmDialog
        open={anular !== null}
        title="Anular póliza"
        message={
          <>
            ¿Anular la póliza <strong>{anular?.nroPoliza ?? ""}</strong>? Dejará de aceptar asegurados.
          </>
        }
        confirmLabel="Anular"
        destructive
        onConfirm={() => void confirmarAnular()}
        onCancel={() => setAnular(null)}
      />

      <ConfirmDialog
        open={quitar !== null}
        title="Quitar asegurado"
        message={
          <>
            ¿Quitar a <strong>{quitar?.nombre ?? ""}</strong> de esta póliza?
          </>
        }
        confirmLabel="Quitar"
        destructive
        onConfirm={() => void confirmarQuitar()}
        onCancel={() => setQuitar(null)}
      />
    </div>
  );
}
