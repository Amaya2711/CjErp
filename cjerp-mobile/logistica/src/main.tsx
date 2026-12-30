import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { SessionProvider, aplicarEscalaUiGuardada, setAppCodigo } from "@cjerp/shared";
import App from "./App";
import { PreparadosProvider } from "./preparados";
import { EnviadosProvider } from "./enviados";
import { ExcedentesProvider } from "./excedentes";
import { RecojerProvider } from "./recojer";
import "./styles.css";

/** Código de esta app en SegApp: el backend elige el rol de ESTA app y valida usuario activo y cargo antes de crear la sesión. */
setAppCodigo("MOB_LOGISTICA");
aplicarEscalaUiGuardada();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <SessionProvider>
        <PreparadosProvider>
          <EnviadosProvider>
            <ExcedentesProvider>
              <RecojerProvider>
                <App />
              </RecojerProvider>
            </ExcedentesProvider>
          </EnviadosProvider>
        </PreparadosProvider>
      </SessionProvider>
    </BrowserRouter>
  </StrictMode>,
);
