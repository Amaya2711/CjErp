import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import basicSsl from "@vitejs/plugin-basic-ssl";
import path from "path";

// Desarrollo por HTTPS (certificado autofirmado) igual que logística. Para volver a HTTP: VITE_DEV_HTTP=1 npm run dev:gerencia.
// Solo aplica al servidor de desarrollo (command === "serve"): el build de producción (Vercel) no lo usa.
const usarHttps = process.env.VITE_DEV_HTTP !== "1";

export default defineConfig(({ command }) => ({
  plugins: [react(), ...(command === "serve" && usarHttps ? [basicSsl()] : [])],
  server: {
    port: 5175,
    host: true,
    // Desarrollo: el celular solo necesita llegar a este servidor (5175); /api se reenvía al backend local de la PC.
    // Se puede cambiar con VITE_DEV_API_TARGET.
    proxy: { "/api": { target: process.env.VITE_DEV_API_TARGET || "http://localhost:5015", changeOrigin: true } },
  },
  resolve: {
    alias: {
      "@cjerp/shared": path.resolve(import.meta.dirname, "../shared/src/index.ts"),
    },
  },
}));
