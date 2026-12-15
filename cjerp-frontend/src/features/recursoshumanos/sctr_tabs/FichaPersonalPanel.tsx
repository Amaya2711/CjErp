import React, { useCallback, useEffect, useState } from "react";
import SidePanelForm from "../../../components/base/SidePanelForm";
import SelectBase from "../../../components/base/SelectBase";
import InputBase from "../../../components/base/InputBase";
import DniImagenesField from "../../../components/empleado/DniImagenesField";
import { DNI_VACIO, subirDniPendientes, type DniPendientes } from "../../../api/empleadoDniService";
import DataGridPro from "../../../components/datagrid/DataGridPro";
import type { GridColumn } from "../../../components/datagrid/types";
import {
  finalizarAsignacionContrataSctr,
  listarCatalogoSctr,
  obtenerAsignacionesSctr,
  obtenerCoberturaSctr,
  obtenerDocumentosSctr,
  obtenerHistorialSctr,
  obtenerPersonalSctr,
  registrarAsignacionContrataSctr,
  type SctrAsignaciones,
  type SctrCatalogoOpcion,
  type SctrDocumentos,
  type SctrFila,
  type SctrHistorial,
  type SctrPersonal,
} from "../../../api/sctrService";
import { getHttpErrorMessage } from "../../../utils/httpError";
import { conClave, estilosSctr, hoyISO, textoEstadoPersonal } from "./sctrComun";

type Props = {
  idEmpleado: number | null;
  onClose: () => void;
  onChanged: () => void;
};

type FilaK = SctrFila & { __k: string };
type Seccion = "datos" | "asignaciones" | "documentos" | "historial" | "cobertura";

const SECCIONES: Array<{ key: Seccion; label: string }> = [
  { key: "datos", label: "Datos" },
  { key: "asignaciones", label: "Asignaciones" },
  { key: "documentos", label: "Documentos" },
  { key: "historial", label: "Historial" },
  { key: "cobertura", label: "Cobertura" },
];

/** Columnas automáticas a partir de las claves de la primera fila (los SP devuelven columnas variables). */
function columnasAuto(rows: FilaK[]): GridColumn<FilaK>[] {
  if (rows.length === 0) return [];
  return Object.keys(rows[0])
    .filter((k) => k !== "__k")
    .map((k) => ({ dataField: k, caption: k.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase()), minWidth: 110 }));
}

function TablaGenerica({ rows, titulo }: { rows: SctrFila[]; titulo: string }) {
  const data = conClave(rows);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <strong style={{ fontSize: 14, color: "#334155" }}>
        {titulo} ({rows.length})
      </strong>
      <DataGridPro<FilaK>
        dataSource={data}
        columns={columnasAuto(data)}
        keyExpr="__k"
        height={rows.length > 0 ? 220 : 90}
        noDataText="Sin registros."
        showSearchPanel={false}
        allowExport={false}
        autoExpandAll={false}
        rowAlternation={false}
        rowPadding="4px 8px"
      />
    </div>
  );
}

function Dato({ label, valor }: { label: string; valor?: string | number | null }) {
  return (
    <div style={estilosSctr.dato}>
      <span style={estilosSctr.datoLabel}>{label}</span>
      <span>{valor === null || valor === undefined || valor === "" ? "—" : valor}</span>
    </div>
  );
}

export default function FichaPersonalPanel({ idEmpleado, onClose, onChanged }: Props) {
  const [seccion, setSeccion] = useState<Seccion>("datos");
  const [persona, setPersona] = useState<SctrPersonal | null>(null);
  const [asignaciones, setAsignaciones] = useState<SctrAsignaciones | null>(null);
  const [documentos, setDocumentos] = useState<SctrDocumentos | null>(null);
  const [historial, setHistorial] = useState<SctrHistorial | null>(null);
  const [cobertura, setCobertura] = useState<SctrFila[] | null>(null);
  const [contratistas, setContratistas] = useState<SctrCatalogoOpcion[]>([]);
  const [nuevoContratista, setNuevoContratista] = useState("");
  const [fechaAsignacion, setFechaAsignacion] = useState(hoyISO());
  const [desde, setDesde] = useState(`${new Date().getFullYear()}-01-01`);
  const [hasta, setHasta] = useState(hoyISO());
  const [dniPend, setDniPend] = useState<DniPendientes>(DNI_VACIO);
  const [dniVersion, setDniVersion] = useState(0);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mensaje, setMensaje] = useState<string | null>(null);

  const open = idEmpleado !== null;
  const esContrata = persona?.idCargo === 52;

  const cargarSeccion = useCallback(
    async (id: number, sec: Seccion) => {
      setCargando(true);
      setError(null);
      try {
        if (sec === "datos") setPersona(await obtenerPersonalSctr(id));
        if (sec === "asignaciones") setAsignaciones(await obtenerAsignacionesSctr(id));
        if (sec === "documentos") setDocumentos(await obtenerDocumentosSctr(id));
        if (sec === "historial") setHistorial(await obtenerHistorialSctr(id));
        if (sec === "cobertura") setCobertura(await obtenerCoberturaSctr(id, desde, hasta));
      } catch (err) {
        setError(getHttpErrorMessage(err, "No se pudo cargar la información."));
      } finally {
        setCargando(false);
      }
    },
    [desde, hasta]
  );

  useEffect(() => {
    if (idEmpleado === null) return;
    setSeccion("datos");
    setPersona(null);
    setAsignaciones(null);
    setDocumentos(null);
    setHistorial(null);
    setCobertura(null);
    setMensaje(null);
    setDniPend(DNI_VACIO);
    void cargarSeccion(idEmpleado, "datos");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idEmpleado]);

  useEffect(() => {
    if (!open) return;
    listarCatalogoSctr("CONTRATISTA_SCTR")
      .then(setContratistas)
      .catch(() => setContratistas([]));
  }, [open]);

  const cambiarSeccion = (sec: Seccion) => {
    setSeccion(sec);
    if (idEmpleado === null) return;
    const cargada =
      (sec === "datos" && persona) ||
      (sec === "asignaciones" && asignaciones) ||
      (sec === "documentos" && documentos) ||
      (sec === "historial" && historial) ||
      (sec === "cobertura" && cobertura);
    if (!cargada) void cargarSeccion(idEmpleado, sec);
  };

  const ejecutar = async (accion: () => Promise<void>, ok: string) => {
    if (idEmpleado === null) return;
    setCargando(true);
    setError(null);
    setMensaje(null);
    try {
      await accion();
      setMensaje(ok);
      setAsignaciones(await obtenerAsignacionesSctr(idEmpleado));
      setPersona(await obtenerPersonalSctr(idEmpleado));
      onChanged();
    } catch (err) {
      setError(getHttpErrorMessage(err, "No se pudo completar la operación."));
    } finally {
      setCargando(false);
    }
  };

  const guardarDni = async () => {
    if (idEmpleado === null || (!dniPend.frente && !dniPend.reverso)) return;
    setCargando(true);
    setError(null);
    setMensaje(null);
    const errorDni = await subirDniPendientes(idEmpleado, dniPend);
    setCargando(false);
    if (errorDni) {
      setError(errorDni);
      return;
    }
    setDniPend(DNI_VACIO);
    setDniVersion((v) => v + 1);
    setMensaje("DNI cargado correctamente.");
  };

  return (
    <SidePanelForm
      open={open}
      title={persona?.nombreEmpleado ? `Ficha SCTR · ${persona.nombreEmpleado}` : "Ficha SCTR"}
      subtitle={persona ? `${persona.tipoPersonal ?? ""} · ${textoEstadoPersonal(persona)}` : undefined}
      onClose={onClose}
      maxWidth={900}
    >
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {SECCIONES.map((s) => (
          <button
            key={s.key}
            type="button"
            style={{ ...estilosSctr.chip, ...(seccion === s.key ? estilosSctr.chipActive : null) }}
            onClick={() => cambiarSeccion(s.key)}
          >
            {s.label}
          </button>
        ))}
      </div>

      {error ? <div style={estilosSctr.error}>{error}</div> : null}
      {mensaje ? <div style={estilosSctr.ok}>{mensaje}</div> : null}
      {cargando ? <div style={estilosSctr.aviso}>Cargando...</div> : null}

      {seccion === "datos" && persona ? (
        <div style={estilosSctr.grid2}>
          <Dato label="Id empleado" valor={persona.idEmpleado} />
          <Dato label="Tipo de documento" valor={persona.tipoDocumento} />
          <Dato label="Nro. documento" valor={persona.nroDocumento} />
          <Dato label="Fecha de nacimiento" valor={persona.fechaNacimiento?.slice(0, 10)} />
          <Dato label="Clasificación" valor={persona.tipoPersonal} />
          <Dato label="Estado" valor={textoEstadoPersonal(persona)} />
          <Dato label="Empresa" valor={persona.empresa} />
          <Dato label="Contratista" valor={persona.contratista} />
          <Dato label="RUC contratista" valor={persona.rucContratista} />
          <Dato label="Cliente" valor={persona.cliente} />
          <Dato label="Área" valor={persona.area} />
          <Dato label="Ubicación" valor={persona.ubicacion} />
          <Dato label="Responsable" valor={persona.responsable} />
          <Dato label="Ingreso" valor={persona.fechaIniLaboral?.slice(0, 10)} />
          <Dato label="Cese" valor={persona.fechaFinLaboral?.slice(0, 10)} />
          <Dato label="Teléfono" valor={persona.telefono} />
          <Dato label="Correo" valor={persona.correo} />
          <Dato label="Dirección" valor={persona.direccion} />
          <DniImagenesField key={`${idEmpleado}-${dniVersion}`} idEmpleado={idEmpleado} value={dniPend} onChange={setDniPend} disabled={cargando} />
          <div>
            <button type="button" style={estilosSctr.button} disabled={cargando || (!dniPend.frente && !dniPend.reverso)} onClick={() => void guardarDni()}>
              Cargar DNI
            </button>
          </div>
        </div>
      ) : null}

      {seccion === "asignaciones" && asignaciones ? (
        <>
          {esContrata ? (
            <div style={{ ...estilosSctr.card, ...estilosSctr.toolbar }}>
              <SelectBase
                label="Contratista"
                value={nuevoContratista}
                options={contratistas.map((o) => ({ value: o.value, label: o.extra ? `${o.label} (${o.extra})` : o.label }))}
                onChange={(e) => setNuevoContratista(e.target.value)}
                style={{ minWidth: 260 }}
              />
              <InputBase label="Desde" type="date" value={fechaAsignacion} onChange={(e) => setFechaAsignacion(e.target.value)} />
              <button
                type="button"
                style={estilosSctr.button}
                disabled={!nuevoContratista || cargando}
                onClick={() =>
                  void ejecutar(
                    () =>
                      registrarAsignacionContrataSctr(idEmpleado!, {
                        idContratista: Number(nuevoContratista),
                        fechaInicio: fechaAsignacion || null,
                      }),
                    "Asignación registrada."
                  )
                }
              >
                Asignar / cambiar contratista
              </button>
              <button
                type="button"
                style={estilosSctr.buttonGhost}
                disabled={cargando}
                onClick={() => void ejecutar(() => finalizarAsignacionContrataSctr(idEmpleado!, hoyISO()), "Asignación finalizada.")}
              >
                Finalizar asignación vigente
              </button>
            </div>
          ) : null}
          <TablaGenerica rows={asignaciones.laborales} titulo="Asignaciones laborales" />
          <TablaGenerica rows={asignaciones.contratistas} titulo="Contratistas" />
          <TablaGenerica rows={asignaciones.solicitudes} titulo="Solicitudes" />
        </>
      ) : null}

      {seccion === "documentos" && documentos ? (
        <>
          <TablaGenerica rows={documentos.identidad} titulo="Documentos de identidad" />
          <TablaGenerica rows={documentos.poliza} titulo="Documentos de póliza" />
        </>
      ) : null}

      {seccion === "historial" && historial ? (
        <>
          <TablaGenerica rows={historial.solicitudes} titulo="Solicitudes" />
          <TablaGenerica rows={historial.polizas} titulo="Pólizas" />
          <TablaGenerica rows={historial.descuentos} titulo="Descuentos" />
          <TablaGenerica rows={historial.incidencias} titulo="Incidencias" />
        </>
      ) : null}

      {seccion === "cobertura" ? (
        <>
          <div style={{ ...estilosSctr.card, ...estilosSctr.toolbar }}>
            <InputBase label="Desde" type="date" value={desde} onChange={(e) => setDesde(e.target.value)} />
            <InputBase label="Hasta" type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} />
            <button
              type="button"
              style={estilosSctr.button}
              disabled={cargando}
              onClick={() => idEmpleado !== null && void cargarSeccion(idEmpleado, "cobertura")}
            >
              Consultar
            </button>
          </div>
          {cobertura ? <TablaGenerica rows={cobertura} titulo="Cobertura del periodo" /> : null}
        </>
      ) : null}
    </SidePanelForm>
  );
}
