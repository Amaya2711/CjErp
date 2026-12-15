import { useCallback, useEffect, useMemo, useState } from "react";
import AppStatusMessage from "../../../components/base/AppStatusMessage";
import ConfirmDialog from "../../../components/base/ConfirmDialog";
import SidePanelForm from "../../../components/base/SidePanelForm";
import DataGridPro from "../../../components/datagrid/DataGridPro";
import type { GridColumn } from "../../../components/datagrid/types";
import { contrataService, type ContrataContratista } from "../../../api/contrataService";
import { getHttpErrorMessage } from "../../../utils/httpError";
import { contrataStyles as styles } from "./contrataEstilos";

type FormState = { id: number | null; nombre: string; nroDocumento: string; telefono: string; correo: string; estado: boolean };

const FORM_VACIO: FormState = { id: null, nombre: "", nroDocumento: "", telefono: "", correo: "", estado: true };

/** Contratistas (dbo.ContrataContratista): quien provee a las contratas. */
export default function ContratistasTab() {
  const [rows, setRows] = useState<ContrataContratista[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [panelOpen, setPanelOpen] = useState(false);
  const [panelError, setPanelError] = useState("");
  const [form, setForm] = useState<FormState>(FORM_VACIO);
  const [baja, setBaja] = useState<ContrataContratista | null>(null);

  const cargar = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setRows(await contrataService.listarContratistas(false));
    } catch (err) {
      setError(getHttpErrorMessage(err, "No se pudo cargar las contratistas."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const abrirNuevo = () => {
    setForm(FORM_VACIO);
    setPanelError("");
    setPanelOpen(true);
  };

  const abrirEditar = (c: ContrataContratista) => {
    setForm({ id: c.idContratista, nombre: c.nombre, nroDocumento: c.nroDocumento, telefono: c.telefono, correo: c.correo, estado: c.estado });
    setPanelError("");
    setPanelOpen(true);
  };

  const guardar = async () => {
    if (!form.nombre.trim()) return setPanelError("Ingrese el nombre de la contratista.");
    setSaving(true);
    setPanelError("");
    const payload = {
      nombre: form.nombre.trim(),
      nroDocumento: form.nroDocumento.trim() || null,
      telefono: form.telefono.trim() || null,
      correo: form.correo.trim() || null,
      estado: form.estado,
    };
    try {
      if (form.id == null) await contrataService.crearContratista(payload);
      else await contrataService.actualizarContratista(form.id, payload);
      setPanelOpen(false);
      setSuccess("Contratista guardada.");
      await cargar();
    } catch (err) {
      setPanelError(getHttpErrorMessage(err, "No se pudo guardar la contratista."));
    } finally {
      setSaving(false);
    }
  };

  const confirmarBaja = async () => {
    if (!baja) return;
    try {
      await contrataService.darBajaContratista(baja.idContratista);
      setSuccess("Contratista dada de baja.");
      await cargar();
    } catch (err) {
      setError(getHttpErrorMessage(err, "No se pudo dar de baja a la contratista."));
    } finally {
      setBaja(null);
    }
  };

  const columns = useMemo<GridColumn<ContrataContratista>[]>(
    () => [
      { dataField: "nombre", caption: "Contratista", minWidth: 260 },
      { dataField: "nroDocumento", caption: "RUC / DNI", width: 130 },
      { dataField: "telefono", caption: "Teléfono", width: 120 },
      { dataField: "correo", caption: "Correo", minWidth: 180 },
      { dataField: "estado", caption: "Estado", width: 100, calculateCellValue: (r) => (r.estado ? "Activa" : "Baja") },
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
            {row.estado ? (
              <button type="button" style={styles.rowBtn} onClick={() => setBaja(row)}>
                Dar baja
              </button>
            ) : null}
          </span>
        ),
      },
    ],
    []
  );

  return (
    <div>
      <div style={styles.bar}>
        <button type="button" style={styles.btnPrimary} onClick={abrirNuevo}>
          Nueva contratista
        </button>
        <button type="button" style={styles.btn} onClick={() => void cargar()}>
          Actualizar
        </button>
      </div>
      {error ? <AppStatusMessage tone="error">{error}</AppStatusMessage> : null}
      {success ? <AppStatusMessage tone="success">{success}</AppStatusMessage> : null}

      <DataGridPro<ContrataContratista>
        dataSource={rows}
        columns={columns}
        keyExpr="idContratista"
        height="65vh"
        loading={loading}
        noDataText="No hay contratistas registradas."
        stateStoringKey="contrata-contratistas"
        showSearchPanel
        autoExpandAll={false}
        paging={{ pageSize: 50, pageSizes: [20, 50, 100, 250] }}
      />

      <SidePanelForm
        open={panelOpen}
        title={form.id == null ? "Nueva contratista" : "Editar contratista"}
        maxWidth={520}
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
          <label style={styles.label}>Nombre o razón social</label>
          <input style={styles.input} value={form.nombre} onChange={(e) => setForm({ ...form, nombre: e.target.value })} />
        </div>
        <div style={styles.field}>
          <label style={styles.label}>RUC / DNI</label>
          <input style={styles.input} value={form.nroDocumento} onChange={(e) => setForm({ ...form, nroDocumento: e.target.value })} />
        </div>
        <div style={styles.field}>
          <label style={styles.label}>Teléfono</label>
          <input style={styles.input} value={form.telefono} onChange={(e) => setForm({ ...form, telefono: e.target.value })} />
        </div>
        <div style={styles.field}>
          <label style={styles.label}>Correo</label>
          <input style={styles.input} value={form.correo} onChange={(e) => setForm({ ...form, correo: e.target.value })} />
        </div>
        {form.id != null ? (
          <label style={{ ...styles.label, display: "flex", gap: 8, alignItems: "center" }}>
            <input type="checkbox" checked={form.estado} onChange={(e) => setForm({ ...form, estado: e.target.checked })} />
            Activa
          </label>
        ) : null}
      </SidePanelForm>

      <ConfirmDialog
        open={baja !== null}
        title="Dar baja contratista"
        message={
          <>
            Se dará de baja a <strong>{baja?.nombre ?? ""}</strong>. Los registros mensuales anteriores se conservan.
          </>
        }
        confirmLabel="Dar baja"
        destructive
        onConfirm={() => void confirmarBaja()}
        onCancel={() => setBaja(null)}
      />
    </div>
  );
}
