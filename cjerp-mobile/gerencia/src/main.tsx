import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { SessionProvider, aplicarEscalaUiGuardada, setAppCodigo } from "@cjerp/shared";
import App from "./App";
import { BandejaProvider } from "./bandeja";
import "./styles.css";

/** Código de esta app en SegApp: el backend elige el rol de ESTA app y valida usuario activo y cargo antes de crear la sesión. */
setAppCodigo("MOB_GERENCIA");
aplicarEscalaUiGuardada();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <SessionProvider>
        <BandejaProvider>
          <App />
        </BandejaProvider>
      </SessionProvider>
    </BrowserRouter>
  </StrictMode>,
);
