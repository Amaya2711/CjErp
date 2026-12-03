import { Navigate, Route, Routes } from "react-router-dom";
import { RequireAuth } from "@cjerp/shared";
import LoginPage from "./pages/LoginPage";
import DespachosPage from "./pages/DespachosPage";
import SolicitudPage from "./pages/SolicitudPage";
import ResumenPage from "./pages/ResumenPage";
import LayoutPestanas from "./pages/LayoutPestanas";

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route
        element={
          <RequireAuth>
            <LayoutPestanas />
          </RequireAuth>
        }
      >
        <Route path="/" element={<DespachosPage />} />
        <Route path="/solicitud/:nro" element={<SolicitudPage />} />
        <Route path="/resumen" element={<ResumenPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
