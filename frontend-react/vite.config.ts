import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import path from "path";
import { defineConfig } from "vite";

export default defineConfig({
    plugins: [react(), tailwindcss()],
    resolve: {
        alias: {
            "@": path.resolve(__dirname, "./src"),
        },
    },
    server: {
        port: 5174,
    },
    build: {
        // El backend NestJS sirve el frontend desde backend/public (ver Dockerfile y SpaController).
        outDir: "../backend/public",
        emptyOutDir: true,
        // Mapbox (≈1,9 MB) va en su propio chunk y solo se descarga al abrir Distribuidores.
        chunkSizeWarningLimit: 2000,
    },
});
