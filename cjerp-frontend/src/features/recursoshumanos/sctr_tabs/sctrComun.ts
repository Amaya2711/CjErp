import type React from "react";
import type { SctrFila, SctrPersonal } from "../../../api/sctrService";

/** Texto de estado del personal. Vigente = IdActivo = 1; IdEstado se muestra solo como alerta (9 pendiente, 0 baja RRHH). */
export function textoEstadoPersonal(row: Pick<SctrPersonal, "esVigente" | "idEstado">): string {
  if (!row.esVigente) return "Inactivo";
  if (row.idEstado === 9) return "Pendiente de aprobación";
  if (row.idEstado === 0) return "Vigente (revisar: estado 0)";
  return "Vigente";
}

/** Agrega una clave única a filas genéricas para usarlas en DataGridPro. */
export function conClave(rows: SctrFila[]): Array<SctrFila & { __k: string }> {
  return rows.map((row, index) => ({ ...row, __k: String(index) }));
}

export function hoyISO(): string {
  const d = new Date();
  const mes = String(d.getMonth() + 1).padStart(2, "0");
  const dia = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${mes}-${dia}`;
}

export const estilosSctr: Record<string, React.CSSProperties> = {
  page: { display: "flex", flexDirection: "column", gap: 14, padding: 4 },
  card: { background: "#FFFFFF", border: "1px solid #E2E8F0", borderRadius: 12, padding: 12 },
  toolbar: { display: "flex", flexWrap: "wrap", gap: 12, alignItems: "flex-end" },
  chip: {
    padding: "8px 14px",
    borderRadius: 999,
    border: "1px solid #CBD5E1",
    background: "#FFFFFF",
    cursor: "pointer",
    fontSize: 13,
    fontWeight: 600,
    color: "#334155",
  },
  chipActive: { background: "#1D4ED8", color: "#FFFFFF", borderColor: "#1D4ED8" },
  button: {
    minHeight: 42,
    padding: "0 16px",
    borderRadius: 10,
    border: "1px solid #1D4ED8",
    background: "#1D4ED8",
    color: "#FFFFFF",
    fontWeight: 700,
    cursor: "pointer",
  },
  buttonGhost: {
    minHeight: 42,
    padding: "0 16px",
    borderRadius: 10,
    border: "1px solid #CBD5E1",
    background: "#FFFFFF",
    color: "#334155",
    fontWeight: 700,
    cursor: "pointer",
  },
  error: { background: "#FEF2F2", color: "#B91C1C", border: "1px solid #FECACA", borderRadius: 10, padding: "10px 14px", fontSize: 14 },
  ok: { background: "#F0FDF4", color: "#166534", border: "1px solid #BBF7D0", borderRadius: 10, padding: "10px 14px", fontSize: 14 },
  aviso: { background: "#FFFBEB", color: "#92400E", border: "1px solid #FDE68A", borderRadius: 10, padding: "10px 14px", fontSize: 14 },
  grid2: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 14 },
  dato: { display: "flex", flexDirection: "column", gap: 2, fontSize: 14, color: "#0F172A" },
  datoLabel: { fontSize: 12, fontWeight: 700, color: "#64748B", textTransform: "uppercase" },
};
