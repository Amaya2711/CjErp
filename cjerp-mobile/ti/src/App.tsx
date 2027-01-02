import { Navigate, Route, Routes } from "react-router-dom";
import { RequireAuth } from "@cjerp/shared";
import LoginPage from "./pages/LoginPage";
import MenuPrincipal from "./pages/MenuPrincipal";
import GuardaMenu from "./pages/GuardaMenu";
import EstadosPage from "./pages/EstadosPage";
import TareasPage from "./pages/TareasPage";
import MontosPage from "./pages/MontosPage";

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/" element={<RequireAuth><MenuPrincipal /></RequireAuth>} />
      <Route path="/estados" element={<RequireAuth><GuardaMenu menu="estados"><EstadosPage /></GuardaMenu></RequireAuth>} />
      <Route path="/tareas" element={<RequireAuth><GuardaMenu menu="tareas"><TareasPage /></GuardaMenu></RequireAuth>} />
      <Route path="/montos" element={<RequireAuth><GuardaMenu menu="montos"><MontosPage /></GuardaMenu></RequireAuth>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
