import { Navigate, Route, Routes } from "react-router-dom";
import { RequireAuth } from "@cjerp/shared";
import LoginPage from "./pages/LoginPage";
import MenuPrincipal from "./pages/MenuPrincipal";
import GuardaMenu from "./pages/GuardaMenu";
import BandejaPage from "./pages/BandejaPage";
import DetallePage from "./pages/DetallePage";
import type { Bandeja } from "./api/gerenciaApi";

const BANDEJAS: Bandeja[] = ["aprobar", "reaprobar", "ficticio", "hormiga"];

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />

      {/* Menú principal de Gerencia */}
      <Route path="/" element={<RequireAuth><MenuPrincipal /></RequireAuth>} />

      {/* Bandejas: APROBAR (estado 0), RE-APROBAR (6), % FICTICIO > 70 (6 y 10 con % alto) y HORMIGA (10); cada una con su detalle */}
      {BANDEJAS.map((b) => [
        <Route key={b} path={`/${b}`} element={<RequireAuth><GuardaMenu menu={b}><BandejaPage bandeja={b} /></GuardaMenu></RequireAuth>} />,
        <Route key={`${b}-pago`} path={`/${b}/pago/:correlativo`} element={<RequireAuth><GuardaMenu menu={b}><DetallePage bandeja={b} /></GuardaMenu></RequireAuth>} />,
      ])}

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
