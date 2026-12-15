import type { CSSProperties } from "react";

export const contrataStyles: Record<string, CSSProperties> = {
  bar: { display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", marginBottom: 12 },
  field: { display: "flex", flexDirection: "column", gap: 4, marginBottom: 12 },
  label: { fontSize: 13, fontWeight: 600 },
  input: { padding: "8px 10px", border: "1px solid #cbd5e1", borderRadius: 8, fontSize: 14 },
  btn: { padding: "8px 14px", border: "1px solid #cbd5e1", borderRadius: 8, background: "#fff", cursor: "pointer", fontSize: 14 },
  btnPrimary: { padding: "8px 14px", border: "1px solid #1d4ed8", borderRadius: 8, background: "#1d4ed8", color: "#fff", cursor: "pointer", fontSize: 14 },
  rowBtn: { padding: "2px 8px", border: "1px solid #cbd5e1", borderRadius: 6, background: "#fff", cursor: "pointer", fontSize: 12, marginRight: 6 },
};
