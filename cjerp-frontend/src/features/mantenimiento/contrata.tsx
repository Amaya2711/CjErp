import { useState, type CSSProperties } from "react";
import ContratistasTab from "./contrata_tabs/ContratistasTab";
import PersonalTab from "./contrata_tabs/PersonalTab";
import RegistroMensualTab from "./contrata_tabs/RegistroMensualTab";

/**
 * Contratas. Tablas propias (Database/Mantenimiento/12): no usa Constante ni EmpleadoCj.
 * Personal = personas (una sola vez) · Contratistas = catálogo · Registro mensual = contratista/cliente/proyecto/site por mes.
 */
const TABS = [
  { key: "mensual", label: "Registro mensual" },
  { key: "personal", label: "Personal" },
  { key: "contratistas", label: "Contratistas" },
] as const;

type TabKey = (typeof TABS)[number]["key"];

const tabStyle = (activa: boolean): CSSProperties => ({
  padding: "8px 16px",
  border: "none",
  borderBottom: activa ? "3px solid #1d4ed8" : "3px solid transparent",
  background: "transparent",
  fontWeight: activa ? 700 : 500,
  cursor: "pointer",
  fontSize: 14,
});

export default function MantenimientoContrataPage() {
  const [tab, setTab] = useState<TabKey>("mensual");

  return (
    <div>
      <div style={{ display: "flex", gap: 4, padding: "0 16px", borderBottom: "1px solid #e2e8f0" }}>
        {TABS.map((t) => (
          <button key={t.key} type="button" style={tabStyle(tab === t.key)} onClick={() => setTab(t.key)}>
            {t.label}
          </button>
        ))}
      </div>
      <div style={{ padding: 16 }}>
        {tab === "mensual" ? <RegistroMensualTab /> : tab === "personal" ? <PersonalTab /> : <ContratistasTab />}
      </div>
    </div>
  );
}
