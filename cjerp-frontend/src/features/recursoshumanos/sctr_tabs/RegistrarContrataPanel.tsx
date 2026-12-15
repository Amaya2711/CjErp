import React, { useEffect, useState } from "react";
import SidePanelForm from "../../../components/base/SidePanelForm";
import InputBase from "../../../components/base/InputBase";
import SelectBase from "../../../components/base/SelectBase";
import DniImagenesField from "../../../components/empleado/DniImagenesField";
import { DNI_VACIO, subirDniPendientes, type DniPendientes } from "../../../api/empleadoDniService";
import DataGridPro from "../../../components/datagrid/DataGridPro";
import type { GridColumn } from "../../../components/datagrid/types";
import {
  buscarDocumentoSctr,
  listarCatalogoSctr,
  registrarContrataSctr,
  type SctrBuscarDocumentoResultado,
  type SctrCatalogoOpcion,
  type SctrDocumentoEncontrado,
} from "../../../api/sctrService";
import { getHttpErrorMessage } from "../../../utils/httpError";
import { estilosSctr, hoyISO } from "./sctrComun";

type Props = {
  open: boolean;
  onClose: () => void;
  /** Se invoca al registrar la contrata (idEmpleado nuevo) o al elegir "Abrir ficha" de un documento existente. */
  onRegistered: (idEmpleado: number) => void;
  onOpenFicha: (idEmpleado: number) => void;
};

type FormState = {
  nombreEmpleado: string;
  idDocumento: string;
  fechaNacimiento: string;
  idContratista: string;
  idEmpresaCj: string;
  telefono: string;
  correo: string;
  direccion: string;
  fechaInicio: string;
};

const FORM_VACIO: FormState = {
  nombreEmpleado: "",
  idDocumento: "",
  fechaNacimiento: "",
  idContratista: "",
  idEmpresaCj: "",
  telefono: "",
  correo: "",
  direccion: "",
  fechaInicio: "",
};

const COLUMNAS_COINCIDENCIAS: GridColumn<SctrDocumentoEncontrado>[] = [
  { dataField: "idEmpleado", caption: "Id", width: 80 },
  { dataField: "nombreEmpleado", caption: "Nombre", minWidth: 220 },
  { dataField: "tipoPersonal", caption: "Clasificación", width: 120 },
  { dataField: "cargoDescripcion", caption: "Cargo", width: 160 },
  { dataField: "empresa", caption: "Empresa", width: 140 },
  {
    dataField: "activo",
    caption: "Vigente",
    width: 90,
    calculateCellValue: (row) => (row.idActivo ? "Sí" : "No"),
  },
];

export default function RegistrarContrataPanel({ open, onClose, onRegistered, onOpenFicha }: Props) {
  const [documento, setDocumento] = useState("");
  const [busqueda, setBusqueda] = useState<SctrBuscarDocumentoResultado | null>(null);
  const [form, setForm] = useState<FormState>(FORM_VACIO);
  const [contratistas, setContratistas] = useState<SctrCatalogoOpcion[]>([]);
  const [tiposDocumento, setTiposDocumento] = useState<SctrCatalogoOpcion[]>([]);
  const [empresas, setEmpresas] = useState<SctrCatalogoOpcion[]>([]);
  const [buscando, setBuscando] = useState(false);
  const [dniPend, setDniPend] = useState<DniPendientes>(DNI_VACIO);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errores, setErrores] = useState<Partial<Record<keyof FormState, string>>>({});

  useEffect(() => {
    if (!open) return;
    setDocumento("");
    setBusqueda(null);
    setForm({ ...FORM_VACIO, fechaInicio: hoyISO() });
    setDniPend(DNI_VACIO);
    setError(null);
    setErrores({});

    let cancelado = false;
    (async () => {
      try {
        const [c, t, e] = await Promise.all([
          listarCatalogoSctr("CONTRATISTA_SCTR"),
          listarCatalogoSctr("TIPO_DOC"),
          listarCatalogoSctr("EMPRESA_CJ"),
        ]);
        if (cancelado) return;
        setContratistas(c);
        setTiposDocumento(t);
        setEmpresas(e);
      } catch (err) {
        if (!cancelado) setError(getHttpErrorMessage(err, "No se pudieron cargar los catálogos."));
      }
    })();
    return () => {
      cancelado = true;
    };
  }, [open]);

  const buscar = async () => {
    const valor = documento.trim();
    if (!valor) {
      setError("Ingrese el número de documento.");
      return;
    }
    setBuscando(true);
    setError(null);
    setBusqueda(null);
    try {
      setBusqueda(await buscarDocumentoSctr(valor));
    } catch (err) {
      setError(getHttpErrorMessage(err, "No se pudo buscar el documento."));
    } finally {
      setBuscando(false);
    }
  };

  const setCampo = (campo: keyof FormState, valor: string) => setForm((prev) => ({ ...prev, [campo]: valor }));

  const validar = (): boolean => {
    const nuevos: Partial<Record<keyof FormState, string>> = {};
    if (!form.nombreEmpleado.trim()) nuevos.nombreEmpleado = "Ingrese el nombre completo.";
    if (!form.idDocumento) nuevos.idDocumento = "Seleccione el tipo de documento.";
    if (!form.fechaNacimiento) nuevos.fechaNacimiento = "La fecha de nacimiento es obligatoria.";
    if (!form.idContratista) nuevos.idContratista = "Seleccione la contratista.";
    setErrores(nuevos);
    return Object.keys(nuevos).length === 0;
  };

  const guardar = async () => {
    if (!busqueda?.resolucion.puedeRegistrarContrata || !validar()) return;
    setGuardando(true);
    setError(null);
    try {
      const result = await registrarContrataSctr({
        nombreEmpleado: form.nombreEmpleado.trim(),
        idDocumento: Number(form.idDocumento),
        nroDocumento: documento.trim(),
        fechaNacimiento: form.fechaNacimiento,
        idContratista: Number(form.idContratista),
        idEmpresaCj: form.idEmpresaCj ? Number(form.idEmpresaCj) : null,
        telefono: form.telefono.trim() || null,
        correo: form.correo.trim() || null,
        direccion: form.direccion.trim() || null,
        fechaInicio: form.fechaInicio || null,
      });
      // La contrata ya quedó registrada: un fallo al cargar el DNI se informa sin deshacerla (se reintenta desde la ficha).
      if (dniPend.frente || dniPend.reverso) {
        const errorDni = await subirDniPendientes(result.idEmpleado, dniPend);
        if (errorDni) {
          window.alert(`La contrata se registró, pero no se pudo cargar el DNI: ${errorDni}\nPuede cargarlo desde su ficha.`);
        }
      }
      onRegistered(result.idEmpleado);
    } catch (err) {
      setError(getHttpErrorMessage(err, "No se pudo registrar al personal de contrata."));
    } finally {
      setGuardando(false);
    }
  };

  const resolucion = busqueda?.resolucion;
  const puedeRegistrar = resolucion?.puedeRegistrarContrata === true;

  return (
    <SidePanelForm
      open={open}
      title="Registrar personal de contrata"
      subtitle="Primero se busca el documento en todo el maestro de empleados (EmpleadoCj)."
      onClose={onClose}
      maxWidth={760}
      footer={
        <>
          <button type="button" style={estilosSctr.buttonGhost} onClick={onClose}>
            Cerrar
          </button>
          {puedeRegistrar ? (
            <button type="button" style={estilosSctr.button} onClick={guardar} disabled={guardando}>
              {guardando ? "Guardando..." : "Registrar contrata"}
            </button>
          ) : null}
        </>
      }
    >
      {error ? <div style={estilosSctr.error}>{error}</div> : null}

      <div style={{ ...estilosSctr.toolbar }}>
        <InputBase
          label="Número de documento"
          value={documento}
          onChange={(e) => {
            setDocumento(e.target.value);
            setBusqueda(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") void buscar();
          }}
          maxLength={22}
          style={{ flex: 1, minWidth: 220 }}
        />
        <button type="button" style={estilosSctr.button} onClick={() => void buscar()} disabled={buscando}>
          {buscando ? "Buscando..." : "Buscar documento"}
        </button>
      </div>

      {resolucion ? (
        <div style={puedeRegistrar ? estilosSctr.ok : estilosSctr.aviso}>
          {resolucion.mensaje}
          {resolucion.resultado === "ENCONTRADO" && resolucion.idEmpleadoResuelto ? (
            <div style={{ marginTop: 8 }}>
              <button type="button" style={estilosSctr.buttonGhost} onClick={() => onOpenFicha(resolucion.idEmpleadoResuelto!)}>
                Abrir ficha
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      {busqueda && busqueda.coincidencias.length > 0 ? (
        <DataGridPro<SctrDocumentoEncontrado>
          dataSource={busqueda.coincidencias}
          columns={COLUMNAS_COINCIDENCIAS}
          keyExpr="idEmpleado"
          height={220}
          noDataText="Sin coincidencias."
          showSearchPanel={false}
          allowExport={false}
          autoExpandAll={false}
          rowAlternation={false}
          rowPadding="4px 8px"
        />
      ) : null}

      {puedeRegistrar ? (
        <>
          {contratistas.length === 0 ? (
            <div style={estilosSctr.aviso}>
              El catálogo de contratistas está vacío. Registre las contratistas en Constante (Campo CONTRATISTA_SCTR: razón
              social en ValorIni y RUC en ValorFin) antes de continuar.
            </div>
          ) : null}
          <div style={estilosSctr.grid2}>
            <InputBase
              label="Nombre completo *"
              value={form.nombreEmpleado}
              error={errores.nombreEmpleado}
              onChange={(e) => setCampo("nombreEmpleado", e.target.value)}
              maxLength={500}
            />
            <SelectBase
              label="Tipo de documento *"
              value={form.idDocumento}
              error={errores.idDocumento}
              options={tiposDocumento.map((o) => ({ value: o.value, label: o.label }))}
              onChange={(e) => setCampo("idDocumento", e.target.value)}
            />
            <InputBase label="Número de documento" value={documento.trim().toUpperCase()} readOnly />
            <InputBase
              label="Fecha de nacimiento *"
              type="date"
              value={form.fechaNacimiento}
              error={errores.fechaNacimiento}
              max={hoyISO()}
              onChange={(e) => setCampo("fechaNacimiento", e.target.value)}
            />
            <SelectBase
              label="Contratista *"
              value={form.idContratista}
              error={errores.idContratista}
              options={contratistas.map((o) => ({ value: o.value, label: o.extra ? `${o.label} (${o.extra})` : o.label }))}
              onChange={(e) => setCampo("idContratista", e.target.value)}
            />
            <SelectBase
              label="Empresa del grupo (opcional)"
              value={form.idEmpresaCj}
              options={empresas.map((o) => ({ value: o.value, label: o.label }))}
              onChange={(e) => setCampo("idEmpresaCj", e.target.value)}
            />
            <InputBase label="Teléfono" value={form.telefono} onChange={(e) => setCampo("telefono", e.target.value)} maxLength={100} />
            <InputBase label="Correo" type="email" value={form.correo} onChange={(e) => setCampo("correo", e.target.value)} maxLength={400} />
            <InputBase label="Dirección" value={form.direccion} onChange={(e) => setCampo("direccion", e.target.value)} maxLength={1000} />
            <InputBase
              label="Inicio de la asignación"
              type="date"
              value={form.fechaInicio}
              onChange={(e) => setCampo("fechaInicio", e.target.value)}
            />
            <DniImagenesField value={dniPend} onChange={setDniPend} disabled={guardando} />
          </div>
        </>
      ) : null}
    </SidePanelForm>
  );
}
