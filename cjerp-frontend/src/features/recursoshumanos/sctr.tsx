import React from "react";
import { NavLink, Navigate, Route, Routes } from "react-router-dom";
import PersonalTab from "./sctr_tabs/PersonalTab";
import PolizasTab from "./sctr_tabs/PolizasTab";

const BASE = "/recursoshumanos/sctr";

const TABS: Array<{ path: string; label: string; listo: boolean }> = [
  { path: "personal", label: "Personal", listo: true },
  { path: "polizas", label: "Pólizas", listo: true },
  { path: "renovaciones", label: "Renovaciones", listo: false },
  { path: "descuentos", label: "Descuentos", listo: false },
];

function Proximamente({ titulo }: { titulo: string }) {
  return (
    <div style={{ padding: 24, color: "#475569", fontSize: 15 }}>
      <strong>{titulo}</strong>: esta pestaña aún no está implementada (las tablas ya existen; falta backend y pantalla).
    </div>
  );
}

export default function SctrPage() {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12, padding: 16 }}>
      <h2 style={{ margin: 0, fontSize: 22, color: "#0F172A" }}>SCTR</h2>
      <nav style={{ display: "flex", gap: 8, flexWrap: "wrap", borderBottom: "1px solid #E2E8F0", paddingBottom: 8 }}>
        {TABS.map((t) => (
          <NavLink
            key={t.path}
            to={`${BASE}/${t.path}`}
            style={({ isActive }) => ({
              padding: "8px 16px",
              borderRadius: 999,
              textDecoration: "none",
              fontWeight: 700,
              fontSize: 14,
              background: isActive ? "#1D4ED8" : "#F1F5F9",
              color: isActive ? "#FFFFFF" : t.listo ? "#334155" : "#94A3B8",
            })}
          >
            {t.label}
          </NavLink>
        ))}
      </nav>
      <Routes>
        <Route index element={<Navigate to="personal" replace />} />
        <Route path="personal" element={<PersonalTab />} />
        <Route path="polizas" element={<PolizasTab />} />
        {TABS.filter((t) => !t.listo).map((t) => (
          <Route key={t.path} path={t.path} element={<Proximamente titulo={t.label} />} />
        ))}
        <Route path="*" element={<Navigate to="personal" replace />} />
      </Routes>
    </div>
  );
}
