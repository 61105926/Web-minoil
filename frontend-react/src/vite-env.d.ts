/// <reference types="vite/client" />

/** Commit (puede venir vacío) y fecha ISO de la compilación. Lo define vite.config.ts. */
declare const __APP_VERSION__: { commit: string; fecha: string };

interface ImportMetaEnv {
    readonly VITE_API_URL?: string;
    readonly VITE_MAPBOX_TOKEN?: string;
}
