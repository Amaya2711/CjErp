import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ConfirmDialog from "../../../../../components/base/ConfirmDialog";
import DataGridPro from "../../../../../components/datagrid/DataGridPro";
import type { GridColumn } from "../../../../../components/datagrid/types";
import {
  eliminarMaterialLogistica,
  guardarMaterialLogistica,
  listarMaterialesLogistica,
} from "../../../../../api/logisticaEquiposService";
import type { LogisticaMaterial } from "../../../../../models/logisticaEquipos";
import { getHttpErrorMessage } from "../../../../../utils/httpError";
import { ingresoStyles as styles } from "./ingresoComun";

const COLUMNAS: GridColumn<LogisticaMaterial>[] = [
  { dataField: "codPap", caption: "Código", width: 130, fixed: true },
  { dataField: "nombreMaterial", caption: "Material", width: 420 },
  { dataField: "unidadMedida", caption: "UM", width: 80 },
  { dataField: "codEstado", caption: "Estado", width: 100, calculateCellValue: (r) => (r.codEstado === 1 ? "Activo" : "Eliminado") },
];

/** Minúsculas, sin tildes y con espacios simples, para comparar nombres. */
const normalizar = (valor: string) =>
  valor
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

/**
 * Pestaña "Materiales": alta, edición y baja lógica de materiales de consumo (cód. 30…).
 * Equivale a «Agregar material» de FrmLogistic_v1. Endpoints: POST/DELETE /logistica/equipos/materiales.
 */
export default function MaterialesTab() {
  const [filas, setFilas] = useState<LogisticaMaterial[]>([]);
  const [texto, setTexto] = useState("");
  const [cargando, setCargando] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const [mensaje, setMensaje] = useState("");
  const [seleccion, setSeleccion] = useState<LogisticaMaterial | null>(null);
  const [nombre, setNombre] = useState("");
  const [unidad, setUnidad] = useState("UND");
  const [confirmarBaja, setConfirmarBaja] = useState(false);

  const unidades = useMemo(() => {
    const set = new Set<string>(["UND"]);
    filas.forEach((f) => f.unidadMedida?.trim() && set.add(f.unidadMedida.trim()));
    return Array.from(set).sort();
  }, [filas]);

  const peticion = useRef(0);
  const textoRef = useRef(texto);
  useEffect(() => {
    textoRef.current = texto;
  }, [texto]);

  const buscar = useCallback(async (filtro: string) => {
    const id = ++peticion.current;
    setCargando(true);
    setError("");
    try {
      const datos = await listarMaterialesLogistica(filtro, true);
      if (id === peticion.current) setFilas(datos);
    } catch (err) {
      if (id === peticion.current) setError(getHttpErrorMessage(err, "No se pudieron consultar los materiales."));
    } finally {
      if (id === peticion.current) setCargando(false);
    }
  }, []);

  // Al crear (sin fila elegida) la grilla se filtra mientras se tipea el nombre, para detectar duplicados.
  // El servidor busca por la palabra más larga (texto contiguo); las demás palabras se exigen en pantalla, en cualquier orden.
  const palabras = useMemo(() => normalizar(nombre).split(" ").filter(Boolean), [nombre]);
  const creando = !seleccion;
  const filtrandoPorNombre = creando && normalizar(nombre).length >= 2;

  useEffect(() => {
    if (seleccion) return;
    if (!filtrandoPorNombre) {
      void buscar(textoRef.current);
      return;
    }
    const masLarga = [...palabras].sort((a, b) => b.length - a.length)[0] ?? "";
    const temporizador = window.setTimeout(() => void buscar(masLarga), 300);
    return () => window.clearTimeout(temporizador);
  }, [nombre, seleccion, filtrandoPorNombre, palabras, buscar]);

  const visibles = useMemo(() => {
    if (!filtrandoPorNombre) return filas;
    return filas.filter((f) => {
      const n = normalizar(f.nombreMaterial ?? "");
      return palabras.every((p) => n.includes(p));
    });
  }, [filas, filtrandoPorNombre, palabras]);

  const idéntico = useMemo(
    () => (filtrandoPorNombre ? visibles.find((f) => normalizar(f.nombreMaterial ?? "") === normalizar(nombre)) : undefined),
    [filtrandoPorNombre, visibles, nombre],
  );

  const limpiar = () => {
    setSeleccion(null);
    setNombre("");
    setUnidad("UND");
  };

  const elegir = (codPap: string | undefined) => {
    const fila = filas.find((f) => f.codPap === codPap) ?? null;
    setSeleccion(fila);
    setNombre(fila?.nombreMaterial?.trim() ?? "");
    setUnidad(fila?.unidadMedida?.trim() || "UND");
    setError("");
    setMensaje("");
  };

  const guardar = async () => {
    setError("");
    setMensaje("");
    if (nombre.trim().length < 3) {
      setError("Ingrese el nombre del material (mínimo 3 caracteres).");
      return;
    }
    setGuardando(true);
    try {
      const r = await guardarMaterialLogistica({ codPap: seleccion?.codPap, nombreMaterial: nombre.trim(), unidadMedida: unidad.trim() || "UND" });
      setMensaje(seleccion ? `Material actualizado: ${r.codPap}.` : `Material creado con código ${r.codPap}.`);
      limpiar();
      await buscar(texto);
    } catch (err) {
      setError(getHttpErrorMessage(err, "No se pudo guardar el material."));
    } finally {
      setGuardando(false);
    }
  };

  const eliminar = async () => {
    setConfirmarBaja(false);
    if (!seleccion) return;
    setGuardando(true);
    setError("");
    try {
      await eliminarMaterialLogistica(seleccion.codPap);
      setMensaje(`Material ${seleccion.codPap} eliminado.`);
      limpiar();
      await buscar(texto);
    } catch (err) {
      setError(getHttpErrorMessage(err, "No se pudo eliminar el material."));
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div style={styles.root}>
      <div style={styles.panel}>
        <strong style={{ fontSize: 13 }}>{seleccion ? `Editar material ${seleccion.codPap}` : "Nuevo material de consumo (código 30…)"}</strong>
        <input
          placeholder="Nombre del material"
          value={nombre}
          onChange={(e) => setNombre(e.target.value)}
          style={{ ...styles.input, width: 340 }}
          maxLength={200}
        />
        <label style={styles.check}>
          UM
          <input list="logistica-unidades" value={unidad} onChange={(e) => setUnidad(e.target.value)} style={{ ...styles.input, width: 90 }} maxLength={20} />
          <datalist id="logistica-unidades">
            {unidades.map((u) => (
              <option key={u} value={u} />
            ))}
          </datalist>
        </label>
        <button type="button" onClick={() => void guardar()} disabled={guardando || (creando && !!idéntico)} style={styles.primary}>
          {guardando ? "Guardando…" : seleccion ? "Actualizar" : "Crear material"}
        </button>
        {seleccion ? (
          <>
            <button type="button" onClick={() => setConfirmarBaja(true)} disabled={guardando} style={styles.secondary}>
              Eliminar
            </button>
            <button type="button" onClick={limpiar} disabled={guardando} style={styles.secondary}>
              Nuevo
            </button>
          </>
        ) : null}
      </div>

      <div style={styles.toolbar}>
        <input
          disabled={filtrandoPorNombre}
          title={filtrandoPorNombre ? "Mientras escribe el nombre del nuevo material, la grilla ya se filtra por él." : undefined}
          placeholder="Buscar por código o nombre"
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && void buscar(texto)}
          style={{ ...styles.input, width: 280 }}
        />
        <button type="button" onClick={() => void buscar(texto)} disabled={cargando} style={styles.secondary}>
          {cargando ? "Buscando…" : "Buscar"}
        </button>
        <span style={styles.resumen}>Son: {visibles.length} · Seleccione una fila para editarla o eliminarla.</span>
      </div>

      {creando && filtrandoPorNombre ? (
        idéntico ? (
          <div role="alert" style={styles.error}>
            Ya existe un material con ese nombre: {idéntico.codPap} · {idéntico.nombreMaterial}. No lo cree de nuevo.
          </div>
        ) : visibles.length > 0 ? (
          <div role="status" style={{ ...styles.panel, background: "#FFFBEB", borderColor: "#FDE68A", color: "#92400E", fontSize: 13 }}>
            Hay {visibles.length} material(es) con nombre parecido (abajo). Revíselos antes de crear uno nuevo.
          </div>
        ) : (
          <div role="status" style={styles.ok}>No hay materiales parecidos: puede crearlo.</div>
        )
      ) : null}
      {error ? <div role="alert" style={styles.error}>{error}</div> : null}
      {mensaje ? <div role="status" style={styles.ok}>{mensaje}</div> : null}

      <div style={styles.gridHost}>
        <DataGridPro<LogisticaMaterial>
          dataSource={visibles}
          columns={COLUMNAS}
          keyExpr="codPap"
          height="fill"
          loading={cargando}
          noDataText="Sin materiales."
          stateStoringKey="logistica-ingreso-materiales"
          selection="single"
          onSelectionChanged={(keys) => elegir(keys[0])}
          showSearchPanel={false}
          allowExport
          exportFileName="materiales"
          autoExpandAll={false}
          rowAlternation={false}
          rowPadding="3px 8px"
          paging={{ pageSize: 100, pageSizes: [50, 100, 250, 500] }}
        />
      </div>

      <ConfirmDialog
        open={confirmarBaja}
        title="Eliminar material"
        message={`¿Desea ELIMINAR el material ${seleccion?.codPap ?? ""}? Solo se da de baja; no se puede si tiene stock.`}
        confirmLabel="Eliminar"
        onConfirm={() => void eliminar()}
        onCancel={() => setConfirmarBaja(false)}
      />
    </div>
  );
}
