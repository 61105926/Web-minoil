import { useEffect } from "react";
import { Outlet } from "react-router";
import { AppShell } from "@/components/app/app-shell";
import { LoadingIndicator } from "@/components/application/loading-indicator/loading-indicator";
import { PermisosProvider } from "@/providers/permisos-provider";
import authService from "@/services/auth.service";

/** Pantallas que requieren sesión: sin token redirige directo a Keycloak (no hay pantalla de login propia). */
export const RequireAuth = () => {
    const autenticado = authService.isAuthenticated();

    useEffect(() => {
        if (!autenticado) authService.startLogin();
    }, [autenticado]);

    if (!autenticado) {
        return (
            <div className="flex min-h-dvh items-center justify-center">
                <LoadingIndicator type="line-simple" size="md" label="Redirigiendo al inicio de sesión..." />
            </div>
        );
    }

    return (
        <PermisosProvider>
            <AppShell>
                <Outlet />
            </AppShell>
        </PermisosProvider>
    );
};
