import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { LoadingIndicator } from "@/components/application/loading-indicator/loading-indicator";
import authService from "@/services/auth.service";
import { rutaInicio } from "@/utils/perfil-vehiculo";

/** Retorno de Keycloak: intercambia el código por el token y entra a la app. */
export const Callback = () => {
    const navigate = useNavigate();
    const [mensaje, setMensaje] = useState("Iniciando sesión...");
    const procesado = useRef(false);

    useEffect(() => {
        // StrictMode monta dos veces en desarrollo; el código de Keycloak solo se puede canjear una vez.
        if (procesado.current) return;
        procesado.current = true;

        const params = new URLSearchParams(window.location.search);
        const code = params.get("code");
        const state = params.get("state");
        const volver = (texto: string) => {
            setMensaje(texto);
            setTimeout(() => navigate("/", { replace: true }), 2000);
        };

        if (params.get("error")) return volver("Error de autenticación. Redirigiendo...");
        if (!code || !state) return void navigate("/", { replace: true });

        authService
            .handleCallback(code, state)
            .then(() => navigate(rutaInicio(), { replace: true }))
            .catch(() => volver("No se pudo completar el inicio de sesión. Redirigiendo..."));
    }, [navigate]);

    return (
        <div className="flex min-h-dvh items-center justify-center bg-primary">
            <LoadingIndicator type="line-simple" size="md" label={mensaje} />
        </div>
    );
};
