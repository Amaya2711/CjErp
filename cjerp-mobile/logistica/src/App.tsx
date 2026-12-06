import { Navigate, Route, Routes } from "react-router-dom";
import { RequireAuth } from "@cjerp/shared";
import LoginPage from "./pages/LoginPage";
import MenuPrincipal from "./pages/MenuPrincipal";
import DespachosPage from "./pages/DespachosPage";
import SolicitudPage from "./pages/SolicitudPage";
import ResumenPage from "./pages/ResumenPage";
import EnviosPage from "./pages/EnviosPage";
import EnvioSolicitudPage from "./pages/EnvioSolicitudPage";
import EnvioResumenPage from "./pages/EnvioResumenPage";
import LayoutEnvio from "./pages/LayoutEnvio";
import LayoutExcedente from "./pages/LayoutExcedente";
import ExcedentesPage from "./pages/ExcedentesPage";
import ExcedenteSolicitudPage from "./pages/ExcedenteSolicitudPage";
import ExcedenteResumenPage from "./pages/ExcedenteResumenPage";
import LayoutRecojer from "./pages/LayoutRecojer";
import RecojerPage from "./pages/RecojerPage";
import RecojerSolicitudPage from "./pages/RecojerSolicitudPage";
import RecojerResumenPage from "./pages/RecojerResumenPage";
import LayoutPestanas from "./pages/LayoutPestanas";
import GuardaMenu from "./pages/GuardaMenu";

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />

      {/* Menú principal de Logística */}
      <Route path="/" element={<RequireAuth><MenuPrincipal /></RequireAuth>} />

      {/* X DESPACHAR: pestañas Despacho / Resumen */}
      <Route
        path="/despachar"
        element={
          <RequireAuth>
            <GuardaMenu menu="despachos">
              <LayoutPestanas />
            </GuardaMenu>
          </RequireAuth>
        }
      >
        <Route index element={<DespachosPage />} />
        <Route path="solicitud/:nro" element={<SolicitudPage />} />
        <Route path="resumen" element={<ResumenPage />} />
      </Route>

      {/* X ENVIAR: pestañas Envío / Resumen */}
      <Route
        path="/enviar"
        element={
          <RequireAuth>
            <GuardaMenu menu="envios">
              <LayoutEnvio />
            </GuardaMenu>
          </RequireAuth>
        }
      >
        <Route index element={<EnviosPage />} />
        <Route path="solicitud/:nro" element={<EnvioSolicitudPage />} />
        <Route path="resumen" element={<EnvioResumenPage />} />
      </Route>

      {/* EXCEDENTE: pestañas Excedente / Resumen */}
      <Route
        path="/excedente"
        element={
          <RequireAuth>
            <GuardaMenu menu="excedentes">
              <LayoutExcedente />
            </GuardaMenu>
          </RequireAuth>
        }
      >
        <Route index element={<ExcedentesPage />} />
        <Route path="solicitud/:nro" element={<ExcedenteSolicitudPage />} />
        <Route path="resumen" element={<ExcedenteResumenPage />} />
      </Route>

      {/* X RECOJER: pestañas Recojer / Resumen */}
      <Route
        path="/recojer"
        element={
          <RequireAuth>
            <GuardaMenu menu="recojer">
              <LayoutRecojer />
            </GuardaMenu>
          </RequireAuth>
        }
      >
        <Route index element={<RecojerPage />} />
        <Route path="solicitud/:nro" element={<RecojerSolicitudPage />} />
        <Route path="resumen" element={<RecojerResumenPage />} />
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
