import { useCallback, useEffect, useMemo, useState } from "react";
import AppStatusMessage from "../../../components/base/AppStatusMessage";
import ConfirmDialog from "../../../components/base/ConfirmDialog";
import SidePanelForm from "../../../components/base/SidePanelForm";
import DataGridPro from "../../../components/datagrid/DataGridPro";
import type { GridColumn } from "../../../components/datagrid/types";
import { contrataService, periodoDesdeMes, type ContrataPersona } from "../../../api/contrataService";
import DniImagenesField from "../../../components/empleado/DniImagenesField";
import { DNI_VACIO, subirDniPendientes, type DniPendientes } from "../../../api/empleadoDniService";
import { useConstantesPorCampo } from "../../../hooks/useConstantesPorCampo";
import { getHttpErrorMessage } from "../../../utils/httpError";
import { contrataStyles as styles } from "./contrataEstilos";

type FormState = {
  id: number | null;
  nombre: string;
  idDocumento: string;
  nroDocumento: string;
  telefono: string;
  correo: string;
  direccion: string;
  estado: boolean;
};

const FORM_VACIO: FormState = { id: null, nombre: "", idDocumento: "", nroDocumento: "", telefono: "", correo: "", direccion: "", estado: true };
const CAMPOS = ["TIPO_DOC"];

/** Documento sin espacios ni ceros a la izquierda, para detectar duplicados (09936006 = 9936006). */
const normalizarDoc = (d: string) => d.replace(/\s+/g, "").replace(/^0+/, "").toUpperCase();

/** Personas contrata (dbo.ContrataPersona): se registran una sola vez. */
export default function PersonalTab() {
  const { constantesPorCampo } = useConstantesPorCampo(CAMPOS);
  const tiposDoc = constantesPorCampo["TIPO_DOC"] ?? [];
  const [rows, setRows] = useState<ContrataPersona[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [panelOpen, setPanelOpen] = useState(false);
  const [panelError, setPanelError] = useState("");
  const [form, setForm] = useState<FormState>(FORM_VACIO);
  const [baja, setBaja] = useState<ContrataPersona | null>(null);
  const [dniPend, setDniPend] = useState<DniPendientes>(DNI_VACIO);
  const [duplicada, setDuplicada] = useState<ContrataPersona | null>(null);
  const [ampliar, setAmpliar] = useState<ContrataPersona | null>(null);
  const [hastaMes, setHastaMes] = useState("");
  const [ampliarError, setAmpliarError] = useState("");

  const cargar = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setRows(await contrataService.listarPersonas(false));
    } catch (err) {
      setError(getHttpErrorMessage(err, "No se pudo cargar las contratas."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const abrirNuevo = () => {
    setForm(FORM_VACIO);
    setDniPend(DNI_VACIO);
    setPanelError("");
    setDuplicada(null);
    setPanelOpen(true);
  };

  const abrirEditar = (p: ContrataPersona) => {
    setForm({
      id: p.idContrata,
      nombre: p.nombreContrata,
      idDocumento: p.idDocumento != null ? String(p.idDocumento) : "",
      nroDocumento: p.nroDocumento,
      telefono: p.telefono,
      correo: p.correo,
      direccion: p.direccion,
      estado: p.estado,
    });
    setDniPend(DNI_VACIO);
    setPanelError("");
    setDuplicada(null);
    setPanelOpen(true);
  };

  const reactivar = async (p: ContrataPersona) => {
    setError("");
    setSuccess("");
    try {
      await contrataService.reactivarPersona(p.idContrata);
      setPanelOpen(false);
      setSuccess(`Contrata ${p.nombreContrata} reactivada.`);
      await cargar();
    } catch (err) {
      setPanelError(getHttpErrorMessage(err, "No se pudo reactivar la contrata."));
      setError(getHttpErrorMessage(err, "No se pudo reactivar la contrata."));
    }
  };

  const abrirAmpliar = (p: ContrataPersona) => {
    setPanelOpen(false);
    setAmpliar(p);
    setHastaMes("");
    setAmpliarError("");
  };

  const confirmarAmpliar = async () => {
    if (!ampliar) return;
    if (!hastaMes) return setAmpliarError("Elija el mes hasta el cual se amplía la vigencia.");
    setSaving(true);
    setAmpliarError("");
    try {
      const n = await contrataService.ampliarVigencia(ampliar.idContrata, periodoDesdeMes(hastaMes));
      setSuccess(`Vigencia de ${ampliar.nombreContrata} ampliada: ${n} mes(es) agregado(s).`);
      setAmpliar(null);
    } catch (err) {
      setAmpliarError(getHttpErrorMessage(err, "No se pudo ampliar la vigencia."));
    } finally {
      setSaving(false);
    }
  };

  const guardar = async () => {
    if (!form.nombre.trim()) return setPanelError("Ingrese el nombre de la contrata.");
    if (!form.nroDocumento.trim()) return setPanelError("Ingrese el número de documento.");
    if (form.id == null) {
      // Una sola contrata por documento: si ya existe se reactiva o se amplía su vigencia, no se crea otra.
      const existente = rows.find((r) => normalizarDoc(r.nroDocumento) === normalizarDoc(form.nroDocumento));
      if (existente) {
        setDuplicada(existente);
        return setPanelError(
          existente.estado
            ? `Ya existe la contrata ${existente.nombreContrata} con ese documento. No se crea otra: amplíe su vigencia.`
            : `Ya existe la contrata ${existente.nombreContrata} con ese documento, dada de baja. No se crea otra: reactívela.`
        );
      }
    }
    setSaving(true);
    setPanelError("");
    setDuplicada(null);
    const payload = {
      nombreContrata: form.nombre.trim(),
      idDocumento: form.idDocumento ? Number(form.idDocumento) : null,
      nroDocumento: form.nroDocumento.trim(),
      telefono: form.telefono.trim() || null,
      correo: form.correo.trim() || null,
      direccion: form.direccion.trim() || null,
      estado: form.estado,
    };
    try {
      const guardada = form.id == null ? await contrataService.crearPersona(payload) : await contrataService.actualizarPersona(form.id, payload);
      // La contrata ya está guardada: si la carga del DNI falla se informa, sin deshacer el guardado.
      const errorDni = dniPend.frente || dniPend.reverso ? await subirDniPendientes(guardada.idContrata, dniPend, true) : null;
      setPanelOpen(false);
      if (errorDni) setError(`La contrata se guardó, pero no se pudo cargar el DNI: ${errorDni}`);
      else setSuccess("Contrata guardada.");
      await cargar();
    } catch (err) {
      setPanelError(getHttpErrorMessage(err, "No se pudo guardar la contrata."));
    } finally {
      setSaving(false);
    }
  };

  const confirmarBaja = async () => {
    if (!baja) return;
    try {
      await contrataService.darBajaPersona(baja.idContrata);
      setSuccess("Contrata dada de baja.");
      await cargar();
    } catch (err) {
      setError(getHttpErrorMessage(err, "No se pudo dar de baja a la contrata."));
    } finally {
      setBaja(null);
    }
  };

  const columns = useMemo<GridColumn<ContrataPersona>[]>(
    () => [
      { dataField: "nombreContrata", caption: "Contrata", minWidth: 240 },
      { dataField: "tipoDoc", caption: "Tipo doc.", width: 110 },
      { dataField: "nroDocumento", caption: "Documento", width: 130 },
      { dataField: "telefono", caption: "Teléfono", width: 120 },
      { dataField: "correo", caption: "Correo", minWidth: 180 },
      { dataField: "estado", caption: "Estado", width: 100, calculateCellValue: (r) => (r.estado ? "Activo" : "Baja") },
      {
        dataField: "acciones",
        caption: "Acciones",
        width: 270,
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
              <>
                <button type="button" style={styles.rowBtn} onClick={() => abrirAmpliar(row)}>
                  Ampliar vigencia
                </button>
                <button type="button" style={styles.rowBtn} onClick={() => setBaja(row)}>
                  Dar baja
                </button>
              </>
            ) : (
              <button type="button" style={styles.rowBtn} onClick={() => void reactivar(row)}>
                Reactivar
              </button>
            )}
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
          Nueva contrata
        </button>
        <button type="button" style={styles.btn} onClick={() => void cargar()}>
          Actualizar
        </button>
      </div>
      {error ? <AppStatusMessage tone="error">{error}</AppStatusMessage> : null}
      {success ? <AppStatusMessage tone="success">{success}</AppStatusMessage> : null}

      <DataGridPro<ContrataPersona>
        dataSource={rows}
        columns={columns}
        keyExpr="idContrata"
        height="65vh"
        loading={loading}
        noDataText="No hay contratas registradas."
        stateStoringKey="contrata-personas"
        showSearchPanel
        autoExpandAll={false}
        paging={{ pageSize: 50, pageSizes: [20, 50, 100, 250] }}
      />

      <SidePanelForm
        open={panelOpen}
        title={form.id == null ? "Nueva contrata" : "Editar contrata"}
        subtitle="Se registra una sola vez; lo mensual va en Registro mensual."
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
        {duplicada ? (
          <div style={{ marginBottom: 12 }}>
            {duplicada.estado ? (
              <button type="button" style={styles.btnPrimary} onClick={() => abrirAmpliar(duplicada)}>
                Ampliar vigencia de {duplicada.nombreContrata}
              </button>
            ) : (
              <button type="button" style={styles.btnPrimary} onClick={() => void reactivar(duplicada)}>
                Reactivar a {duplicada.nombreContrata}
              </button>
            )}
          </div>
        ) : null}
        <div style={styles.field}>
          <label style={styles.label}>Apellidos y nombres</label>
          <input style={styles.input} value={form.nombre} onChange={(e) => setForm({ ...form, nombre: e.target.value })} />
        </div>
        <div style={styles.field}>
          <label style={styles.label}>Tipo de documento</label>
          <select style={styles.input} value={form.idDocumento} onChange={(e) => setForm({ ...form, idDocumento: e.target.value })}>
            <option value="">Seleccione...</option>
            {tiposDoc.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </div>
        <div style={styles.field}>
          <label style={styles.label}>Número de documento</label>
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
        <div style={styles.field}>
          <label style={styles.label}>Dirección</label>
          <input style={styles.input} value={form.direccion} onChange={(e) => setForm({ ...form, direccion: e.target.value })} />
        </div>
        <DniImagenesField idEmpleado={form.id} value={dniPend} onChange={setDniPend} disabled={saving} esContrata />
        {form.id != null ? (
          <label style={{ ...styles.label, display: "flex", gap: 8, alignItems: "center" }}>
            <input type="checkbox" checked={form.estado} onChange={(e) => setForm({ ...form, estado: e.target.checked })} />
            Activa
          </label>
        ) : null}
      </SidePanelForm>

      <SidePanelForm
        open={ampliar !== null}
        title="Ampliar vigencia"
        subtitle={ampliar ? `${ampliar.nombreContrata} · ${ampliar.nroDocumento}. Se agregan los meses faltantes con los datos de su último registro mensual.` : undefined}
        maxWidth={460}
        onClose={() => setAmpliar(null)}
        footer={
          <>
            <button type="button" style={styles.btn} onClick={() => setAmpliar(null)} disabled={saving}>
              Cancelar
            </button>
            <button type="button" style={styles.btnPrimary} onClick={() => void confirmarAmpliar()} disabled={saving}>
              {saving ? "Ampliando..." : "Ampliar"}
            </button>
          </>
        }
      >
        {ampliarError ? <AppStatusMessage tone="error">{ampliarError}</AppStatusMessage> : null}
        <div style={styles.field}>
          <label style={styles.label}>Vigente hasta (mes)</label>
          <input type="month" style={styles.input} value={hastaMes} onChange={(e) => setHastaMes(e.target.value)} />
        </div>
      </SidePanelForm>

      <ConfirmDialog
        open={baja !== null}
        title="Dar baja contrata"
        message={
          <>
            Se dará de baja a <strong>{baja?.nombreContrata ?? ""}</strong>. Sus registros mensuales anteriores se conservan.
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
