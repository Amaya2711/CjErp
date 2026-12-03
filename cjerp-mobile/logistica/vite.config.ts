import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import basicSsl from "@vitejs/plugin-basic-ssl";
import path from "path";

// Desarrollo por HTTPS (certificado autofirmado): el navegador del celular solo permite la cámara en vivo en conexión segura.
// Para volver a HTTP: VITE_DEV_HTTP=1 npm run dev:logistica (la cámara en vivo no funcionará por la IP de la PC).
const usarHttps = process.env.VITE_DEV_HTTP !== "1";

export default defineConfig({
  plugins: [react(), ...(usarHttps ? [basicSsl()] : [])],
  server: {
    port: 5174,
    host: true,
    // Desarrollo: el celular solo necesita llegar a este servidor (5174); /api se reenvía al backend local de la PC.
    // Evita abrir el puerto 5015 en el firewall y los problemas de CORS. Se puede cambiar con VITE_DEV_API_TARGET.
    proxy: { "/api": { target: process.env.VITE_DEV_API_TARGET || "http://localhost:5015", changeOrigin: true } },
  },
  resolve: {
    alias: {
      "@cjerp/shared": path.resolve(import.meta.dirname,"../shared/src/index.ts"),
    },
  },
});
