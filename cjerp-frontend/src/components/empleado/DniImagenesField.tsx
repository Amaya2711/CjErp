import React, { useEffect, useState } from "react";
import {
  abrirDni,
  obtenerEstadoDni,
  type DniEstado,
  type DniLado,
  type DniPendientes,
} from "../../api/empleadoDniService";
import { getHttpErrorMessage } from "../../utils/httpError";

type Props = {
  /** Empleado ya existente (edición); null/undefined = alta (las imágenes se suben al guardar). */
  idEmpleado?: number | null;
  value: DniPendientes;
  onChange: (value: DniPendientes) => void;
  disabled?: boolean;
  /** true = la persona es una contrata (ContrataPersona) y no un EmpleadoCj. */
  esContrata?: boolean;
};

const ACEPTA = "image/jpeg,image/png,image/webp,application/pdf";
const MAX_BYTES = 8 * 1024 * 1024;

/**
 * Carga de la imagen del DNI (frente y reverso) para cualquier EmpleadoCj (propio, externo o contrata).
 * No sube nada por sí sola: deja los archivos en `value` y el formulario los envía con subirDniPendientes
 * después de guardar al empleado. El archivo queda en SharePoint (APLICATIVOS EXTERNOS/DNI).
 */
export default function DniImagenesField({ idEmpleado, value, onChange, disabled, esContrata = false }: Props) {
  const [estado, setEstado] = useState<DniEstado | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setEstado(null);
    if (!idEmpleado) return;
    let cancelado = false;
    obtenerEstadoDni(idEmpleado, esContrata)
      .then((e) => !cancelado && setEstado(e))
      .catch(() => !cancelado && setEstado(null));
    return () => {
      cancelado = true;
    };
  }, [idEmpleado, esContrata]);

  const elegir = (lado: DniLado, archivo: File | null) => {
    setError(null);
    if (archivo && archivo.size > MAX_BYTES) {
      setError("La imagen no debe superar 8 MB.");
      return;
    }
    onChange({ ...value, [lado === "FRENTE" ? "frente" : "reverso"]: archivo });
  };

  const ver = async (lado: DniLado) => {
    if (!idEmpleado) return;
    try {
      await abrirDni(idEmpleado, lado, esContrata);
    } catch (err) {
      setError(getHttpErrorMessage(err, "No se pudo abrir la imagen."));
    }
  };

  const bloque = (lado: DniLado, titulo: string, pendiente: File | null, existe: boolean | undefined) => (
    <div style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0 }}>
      <label style={{ fontSize: 14, fontWeight: 700, color: "#334155" }}>{titulo}</label>
      <label
        style={{
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          gap: 6,
          alignSelf: "flex-start",
          padding: "8px 14px",
          borderRadius: 8,
          border: "1px solid #1D4ED8",
          background: pendiente ? "#DBEAFE" : "#1D4ED8",
          color: pendiente ? "#1D4ED8" : "#fff",
          fontSize: 13,
          fontWeight: 700,
          cursor: disabled ? "not-allowed" : "pointer",
          opacity: disabled ? 0.6 : 1,
        }}
      >
        {pendiente ? "Cambiar archivo" : existe ? "Reemplazar imagen" : "Cargar imagen"}
        <input
          type="file"
          accept={ACEPTA}
          disabled={disabled}
          onChange={(e) => {
            elegir(lado, e.target.files?.[0] ?? null);
            e.target.value = "";
          }}
          style={{ display: "none" }}
        />
      </label>
      <span style={{ fontSize: 12, color: pendiente ? "#1D4ED8" : existe ? "#166534" : "#64748B" }}>
        {pendiente
          ? `Se cargará al guardar: ${pendiente.name}`
          : existe
            ? "Ya tiene imagen cargada (una nueva la reemplaza)."
            : "Sin imagen."}
        {existe && idEmpleado ? (
          <>
            {" "}
            <button
              type="button"
              onClick={() => void ver(lado)}
              style={{ border: "none", background: "none", color: "#1D4ED8", cursor: "pointer", padding: 0, fontSize: 12, textDecoration: "underline" }}
            >
              Ver
            </button>
          </>
        ) : null}
      </span>
    </div>
  );

  return (
    <div style={{ gridColumn: "1 / -1", border: "1px solid #E2E8F0", borderRadius: 10, padding: 12, display: "flex", flexDirection: "column", gap: 10 }}>
      <strong style={{ fontSize: 14, color: "#0F172A" }}>Imagen del DNI</strong>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 14 }}>
        {bloque("FRENTE", "DNI - frente", value.frente, estado?.tieneFrente)}
        {bloque("REVERSO", "DNI - reverso", value.reverso, estado?.tieneReverso)}
      </div>
      {error ? <span style={{ fontSize: 12, color: "#B91C1C" }}>{error}</span> : null}
    </div>
  );
}
