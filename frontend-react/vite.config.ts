import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { execSync } from "node:child_process";
import path from "path";
import { defineConfig } from "vite";

/**
 * Commit que se está compilando, para mostrarlo en el menú de cuenta. En Docker no hay .git
 * (.dockerignore), así que primero se mira SOURCE_COMMIT, que Coolify pasa como build arg si
 * está activado "Include Source Commit in Build". Sin ninguno de los dos queda solo la fecha.
 */
const commitActual = () => {
    const delEntorno = (process.env.SOURCE_COMMIT ?? "").trim();
    if (/^[0-9a-f]{7,40}$/i.test(delEntorno)) return delEntorno.slice(0, 7);
    try {
        return execSync("git rev-parse --short=7 HEAD", { stdio: ["ignore", "pipe", "ignore"] })
            .toString()
            .trim();
    } catch {
        return "";
    }
};

export default defineConfig({
    define: {
        __APP_VERSION__: JSON.stringify({ commit: commitActual(), fecha: new Date().toISOString() }),
    },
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
