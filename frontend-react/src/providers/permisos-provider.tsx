import { type ReactNode, createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { AlertCircle } from "@untitledui/icons";
import { EmptyState } from "@/components/application/empty-state/empty-state";
import { LoadingIndicator } from "@/components/application/loading-indicator/loading-indicator";
import { Button } from "@/components/base/buttons/button";
import { EVENTO_REVISAR_PERMISOS } from "@/services/auth.service";
import svc, { type MisPermisos, type ModuloId, type Permisos } from "@/services/permisos.service";

/** Cada cuánto se revisan los permisos mientras la pestaña está a la vista. */
const REVISAR_CADA_MS = 30_000;

interface ContextoPermisos {
    permisos: Permisos;
    inicio: string | null;
    /** Si puede ver la pantalla de una ruta, p. ej. "/materiales". */
    puedeVer: (ruta: string) => boolean;
    nivel: (modulo: ModuloId) => string | undefined;
    /** Vuelve a pedir los permisos (p. ej. después de cambiarlos en la pantalla de Permisos). Si falla, quedan los que había. */
    recargar: () => Promise<void>;
}

const Contexto = createContext<ContextoPermisos | null>(null);

/**
 * Pide los módulos del usuario al entrar; el menú y las rutas esperan a tenerlos. Después los vuelve a revisar
 * cada 30 s, al volver a la pestaña y cuando una API responde 403: si a alguien le quitan un módulo, lo pierde
 * sin recargar la página.
 */
export const PermisosProvider = ({ children }: { children: ReactNode }) => {
    const [datos, setDatos] = useState<MisPermisos | null>(null);
    const [error, setError] = useState(false);

    const cargar = useCallback(async () => {
        setError(false);
        try {
            setDatos(await svc.mios());
        } catch {
            setError(true);
        }
    }, []);

    // En segundo plano: si falla (p. ej. sin señal), se siguen usando los permisos que ya había.
    const revisar = useCallback(async () => {
        try {
            const nuevos = await svc.mios();
            setDatos((actual) => (actual && JSON.stringify(actual) === JSON.stringify(nuevos) ? actual : nuevos));
        } catch {
            // Se reintenta en la próxima revisión.
        }
    }, []);

    useEffect(() => {
        cargar();
    }, [cargar]);

    const listo = datos !== null;
    useEffect(() => {
        if (!listo) return;
        let ultima = Date.now();
        // focus y visibilitychange llegan juntos, y una pantalla puede recibir varios 403 seguidos: una sola revisión.
        const pedir = () => {
            if (Date.now() - ultima < 1_000) return;
            ultima = Date.now();
            revisar();
        };
        const siEstaVisible = () => {
            if (document.visibilityState === "visible") pedir();
        };
        const intervalo = window.setInterval(siEstaVisible, REVISAR_CADA_MS);
        document.addEventListener("visibilitychange", siEstaVisible);
        window.addEventListener("focus", siEstaVisible);
        window.addEventListener(EVENTO_REVISAR_PERMISOS, pedir);
        return () => {
            window.clearInterval(intervalo);
            document.removeEventListener("visibilitychange", siEstaVisible);
            window.removeEventListener("focus", siEstaVisible);
            window.removeEventListener(EVENTO_REVISAR_PERMISOS, pedir);
        };
    }, [listo, revisar]);

    const valor = useMemo<ContextoPermisos | null>(
        () =>
            datos && {
                permisos: datos.permisos,
                inicio: datos.inicio,
                puedeVer: (ruta) => Boolean(datos.permisos[ruta.split("/")[1] as ModuloId]),
                nivel: (modulo) => datos.permisos[modulo],
                recargar: revisar,
            },
        [datos, revisar],
    );

    if (error) {
        return (
            <div className="flex min-h-dvh items-center justify-center px-4">
                <EmptyState size="md">
                    <EmptyState.Header pattern="none">
                        <EmptyState.FeaturedIcon icon={AlertCircle} color="error" />
                    </EmptyState.Header>
                    <EmptyState.Content>
                        <EmptyState.Title>No pudimos cargar tus módulos</EmptyState.Title>
                        <EmptyState.Description>Revisa tu conexión e intenta de nuevo.</EmptyState.Description>
                    </EmptyState.Content>
                    <EmptyState.Footer>
                        <Button color="secondary" onPress={cargar}>
                            Reintentar
                        </Button>
                    </EmptyState.Footer>
                </EmptyState>
            </div>
        );
    }

    if (!valor) {
        return (
            <div className="flex min-h-dvh items-center justify-center">
                <LoadingIndicator type="line-simple" size="md" label="Cargando..." />
            </div>
        );
    }

    return <Contexto.Provider value={valor}>{children}</Contexto.Provider>;
};

export const usePermisos = () => {
    const contexto = useContext(Contexto);
    if (!contexto) throw new Error("usePermisos va dentro de PermisosProvider");
    return contexto;
};
