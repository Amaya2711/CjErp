import { useCallback, useEffect, useMemo, useState } from "react";
import AppStatusMessage from "../../../components/base/AppStatusMessage";
import ConfirmDialog from "../../../components/base/ConfirmDialog";
import SidePanelForm from "../../../components/base/SidePanelForm";
import DataGridPro from "../../../components/datagrid/DataGridPro";
import type { GridColumn } from "../../../components/datagrid/types";
import {
  contrataService,
  periodoDesdeMes,
  type ContrataContratista,
  type ContrataPeriodo,
  type ContrataPersona,
} from "../../../api/contrataService";
import { useConstantesPorCampo } from "../../../hooks/useConstantesPorCampo";
import { getHttpErrorMessage } from "../../../utils/httpError";
import { contrataStyles as styles } from "./contrataEstilos";

type FormState = { idContrata: string; idContratista: string; idClienteCj: string; proyecto: string; site: string; observacion: string };

const FORM_VACIO: FormState = { idContrata: "", idContratista: "", idClienteCj: "", proyecto: "", site: "", observacion: "" };
const CAMPOS = ["CLIENTE_CJ"];

const mesActual = () => {
  const hoy = new Date();
  return `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, "0")}`;
};

const mesAnterior = (mes: string) => {
  const [anio, m] = mes.split("-").map(Number);
  const d = new Date(anio, m - 2, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};

/** Registro mensual: una fila por contrata y periodo (dbo.ContrataPeriodo). */
export default function RegistroMensualTab() {
  const { constantesPorCampo } = useConstantesPorCampo(CAMPOS);
  const clientes = constantesPorCampo["CLIENTE_CJ"] ?? [];
  const [mes, setMes] = useState(mesActual);
  const [rows, setRows] = useState<ContrataPeriodo[]>([]);
  const [personas, setPersonas] = useState<ContrataPersona[]>([]);
  const [contratistas, setContratistas] = useState<ContrataContratista[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [panelOpen, setPanelOpen] = useState(false);
  const [panelError, setPanelError] = useState("");
  const [form, setForm] = useState<FormState>(FORM_VACIO);
  const [editando, setEditando] = useState(false);
  const [quitar, setQuitar] = useState<ContrataPeriodo | null>(null);
  const [confirmCopiar, setConfirmCopiar] = useState(false);

  const periodo = periodoDesdeMes(mes);

  const cargar = useCallback(async () => {
    if (!mes) return;
    setLoading(true);
    setError("");
    try {
      setRows(await contrataService.listarPeriodo(periodoDesdeMes(mes)));
    } catch (err) {
      setError(getHttpErrorMessage(err, "No se pudo cargar el registro mensual."));
    } finally {
      setLoading(false);
    }
  }, [mes]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  useEffect(() => {
    let activo = true;
    (async () => {
      try {
        const [p, c] = await Promise.all([contrataService.listarPersonas(true), contrataService.listarContratistas(true)]);
        if (!activo) return;
        setPersonas(p);
        setContratistas(c);
      } catch (err) {
        if (activo) setError(getHttpErrorMessage(err, "No se pudieron cargar las contratas y contratistas."));
      }
    })();
    return () => {
      activo = false;
    };
  }, []);

  const disponibles = useMemo(() => {
    if (editando) return personas;
    const usados = new Set(rows.map((r) => r.idContrata));
    return personas.filter((p) => !usados.has(p.idContrata));
  }, [personas, rows, editando]);

  const abrirNuevo = () => {
    setForm(FORM_VACIO);
    setEditando(false);
    setPanelError("");
    setPanelOpen(true);
  };

  const abrirEditar = (item: ContrataPeriodo) => {
    setForm({
      idContrata: String(item.idContrata),
      idContratista: item.idContratista != null ? String(item.idContratista) : "",
      idClienteCj: item.idClienteCj != null ? String(item.idClienteCj) : "",
      proyecto: item.proyecto,
      site: item.site,
      observacion: item.observacion,
    });
    setEditando(true);
    setPanelError("");
    setPanelOpen(true);
  };

  const guardar = async () => {
    if (!form.idContrata) return setPanelError("Seleccione la contrata.");
    if (!form.idContratista) return setPanelError("Seleccione la contratista.");
    setSaving(true);
    setPanelError("");
    try {
      await contrataService.guardarPeriodo({
        idContrata: Number(form.idContrata),
        periodo,
        idContratista: Number(form.idContratista),
        idClienteCj: form.idClienteCj ? Number(form.idClienteCj) : null,
        proyecto: form.proyecto.trim() || null,
        site: form.site.trim() || null,
        observacion: form.observacion.trim() || null,
      });
      setPanelOpen(false);
      setSuccess("Registro mensual guardado.");
      await cargar();
    } catch (err) {
      setPanelError(getHttpErrorMessage(err, "No se pudo guardar el registro mensual."));
    } finally {
      setSaving(false);
    }
  };

  const confirmarQuitar = async () => {
    if (!quitar) return;
    try {
      await contrataService.quitarDelPeriodo(quitar.periodo, quitar.idContrata);
      setSuccess("Contrata quitada del periodo.");
      await cargar();
    } catch (err) {
      setError(getHttpErrorMessage(err, "No se pudo quitar la contrata del periodo."));
    } finally {
      setQuitar(null);
    }
  };

  const copiar = async () => {
    setConfirmCopiar(false);
    try {
      const n = await contrataService.copiarPeriodo(periodo, periodoDesdeMes(mesAnterior(mes)));
      setSuccess(n > 0 ? `Se copiaron ${n} contrata(s) del mes anterior.` : "No había contratas nuevas que copiar del mes anterior.");
      await cargar();
    } catch (err) {
      setError(getHttpErrorMessage(err, "No se pudo copiar el mes anterior."));
    }
  };

  const columns = useMemo<GridColumn<ContrataPeriodo>[]>(
    () => [
      { dataField: "nombreContrata", caption: "Contrata", minWidth: 220 },
      { dataField: "nroDocumento", caption: "Documento", width: 120 },
      { dataField: "contratista", caption: "Contratista", minWidth: 180 },
      { dataField: "cliente", caption: "Cliente", minWidth: 160 },
      { dataField: "proyecto", caption: "Proyecto", minWidth: 160 },
      { dataField: "site", caption: "Site", minWidth: 160 },
      { dataField: "observacion", caption: "Observación", minWidth: 180 },
      {
        dataField: "acciones",
        caption: "Acciones",
        width: 150,
        allowSorting: false,
        allowFiltering: false,
        allowGrouping: false,
        allowExport: false,
        calculateCellValue: () => "",
        cellRender: (_v, row) => (
          <span>
            <button type="button" style={styles.rowBtn} onClick={() => abrirEditar(row)}>
              Editar
            </button>
            <button type="button" style={styles.rowBtn} onClick={() => setQuitar(row)}>
              Quitar
            </button>
          </span>
        ),
      },
    ],
    []
  );

  return (
    <div>
      <div style={styles.bar}>
        <label style={styles.label} htmlFor="contrata-mes">
          Periodo
        </label>
        <input id="contrata-mes" type="month" style={styles.input} value={mes} onChange={(e) => e.target.value && setMes(e.target.value)} />
        <button type="button" style={styles.btnPrimary} onClick={abrirNuevo}>
          Agregar contrata
        </button>
        <button type="button" style={styles.btn} onClick={() => setConfirmCopiar(true)}>
          Copiar del mes anterior
        </button>
        <button type="button" style={styles.btn} onClick={() => void cargar()}>
          Actualizar
        </button>
      </div>

      {error ? <AppStatusMessage tone="error">{error}</AppStatusMessage> : null}
      {success ? <AppStatusMessage tone="success">{success}</AppStatusMessage> : null}

      <DataGridPro<ContrataPeriodo>
        dataSource={rows}
        columns={columns}
        keyExpr="idContrata"
        height="65vh"
        loading={loading}
        noDataText="No hay contratas registradas en este periodo."
        stateStoringKey="contrata-periodo"
        showSearchPanel
        autoExpandAll={false}
        paging={{ pageSize: 50, pageSizes: [20, 50, 100, 250] }}
      />

      <SidePanelForm
        open={panelOpen}
        title={editando ? "Editar registro mensual" : "Agregar contrata al periodo"}
        subtitle={`Periodo ${mes}`}
        maxWidth={560}
        onClose={() => setPanelOpen(false)}
        footer={
          <>
            <button type="button" style={styles.btn} onClick={() => setPanelOpen(false)} disabled={saving}>
              Cancelar
            </button>
            <button type="button" style={styles.btnPrimary} onClick={() => void guardar()} disabled={saving}>
              {saving ? "Guardando..." : "Guardar"}
            </button>
          </>
        }
      >
        {panelError ? <AppStatusMessage tone="error">{panelError}</AppStatusMessage> : null}
        <div style={styles.field}>
          <label style={styles.label}>Contrata</label>
          <select style={styles.input} value={form.idContrata} disabled={editando} onChange={(e) => setForm({ ...form, idContrata: e.target.value })}>
            <option value="">Seleccione...</option>
            {disponibles.map((p) => (
              <option key={p.idContrata} value={p.idContrata}>
                {p.nombreContrata} ({p.nroDocumento})
              </option>
            ))}
          </select>
        </div>
        <div style={styles.field}>
          <label style={styles.label}>Contratista</label>
          <select style={styles.input} value={form.idContratista} onChange={(e) => setForm({ ...form, idContratista: e.target.value })}>
            <option value="">Seleccione...</option>
            {contratistas.map((c) => (
              <option key={c.idContratista} value={c.idContratista}>
                {c.nombre}
              </option>
            ))}
          </select>
        </div>
        <div style={styles.field}>
          <label style={styles.label}>Cliente</label>
          <select style={styles.input} value={form.idClienteCj} onChange={(e) => setForm({ ...form, idClienteCj: e.target.value })}>
            <option value="">Sin cliente</option>
            {clientes.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        </div>
        <div style={styles.field}>
          <label style={styles.label}>Proyecto</label>
          <input style={styles.input} value={form.proyecto} onChange={(e) => setForm({ ...form, proyecto: e.target.value })} />
        </div>
        <div style={styles.field}>
          <label style={styles.label}>Site</label>
          <input style={styles.input} value={form.site} onChange={(e) => setForm({ ...form, site: e.target.value })} />
        </div>
        <div style={styles.field}>
          <label style={styles.label}>Observación</label>
          <input style={styles.input} value={form.observacion} onChange={(e) => setForm({ ...form, observacion: e.target.value })} />
        </div>
      </SidePanelForm>

      <ConfirmDialog
        open={quitar !== null}
        title="Quitar del periodo"
        message={
          <>
            ¿Quitar a <strong>{quitar?.nombreContrata ?? ""}</strong> del periodo {mes}? La contrata sigue registrada.
          </>
        }
        confirmLabel="Quitar"
        destructive
        onConfirm={() => void confirmarQuitar()}
        onCancel={() => setQuitar(null)}
      />

      <ConfirmDialog
        open={confirmCopiar}
        title="Copiar del mes anterior"
        message={`Se copiarán al periodo ${mes} las contratas de ${mesAnterior(mes)} que aún no estén registradas.`}
        confirmLabel="Copiar"
        onConfirm={() => void copiar()}
        onCancel={() => setConfirmCopiar(false)}
      />
    </div>
  );
}
