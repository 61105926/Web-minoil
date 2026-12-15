import axios from "axios";

const API_URL = import.meta.env.VITE_API_URL || (import.meta.env.PROD ? "" : "http://localhost:8005");

const KEYCLOAK_BASE = "https://auth.minoil.com.bo/realms/Minoil/protocol/openid-connect";
const KEYCLOAK_CLIENT = "minoil-client";

// ---------- PKCE helpers ----------

const webCrypto: Crypto = (globalThis.crypto ?? (window as any).crypto) as Crypto;

function generateCodeVerifier(): string {
    const array = new Uint8Array(32);
    webCrypto.getRandomValues(array);
    return btoa(String.fromCharCode(...array))
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=/g, "");
}

async function generateCodeChallenge(verifier: string): Promise<{ challenge: string; method: string }> {
    // crypto.subtle solo está disponible en contextos seguros (HTTPS / localhost)
    if (!webCrypto.subtle) {
        return { challenge: verifier, method: "plain" };
    }
    const data = new TextEncoder().encode(verifier);
    const digest = await webCrypto.subtle.digest("SHA-256", data);
    return {
        challenge: btoa(String.fromCharCode(...new Uint8Array(digest)))
            .replace(/\+/g, "-")
            .replace(/\//g, "_")
            .replace(/=/g, ""),
        method: "S256",
    };
}

function getRedirectUri(): string {
    return `${window.location.origin}/callback`;
}

// ---------- Auth service ----------

/** Solo las claves de sesión: no borrar borradores de conteo ni preferencias (tema) del usuario. */
const AUTH_KEYS = ["token", "refresh_token", "user"];
const clearSession = () => AUTH_KEYS.forEach((k) => localStorage.removeItem(k));

/** Contenido (payload) de un JWT. Decodifica base64url como UTF-8: con atob() solo, "Distribución" llega roto. */
function leerPayload(token: string): Record<string, any> | null {
    try {
        const b64 = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
        const bytes = Uint8Array.from(atob(b64.padEnd(Math.ceil(b64.length / 4) * 4, "=")), (c) => c.charCodeAt(0));
        return JSON.parse(new TextDecoder().decode(bytes));
    } catch {
        return null;
    }
}

class AuthService {
    /** Redirige a Keycloak (login + password reset nativo) */
    async startLogin(): Promise<void> {
        const verifier = generateCodeVerifier();
        const { challenge, method } = await generateCodeChallenge(verifier);
        const state = webCrypto.randomUUID();

        sessionStorage.setItem("pkce_verifier", verifier);
        sessionStorage.setItem("pkce_state", state);

        const params = new URLSearchParams({
            client_id: KEYCLOAK_CLIENT,
            redirect_uri: getRedirectUri(),
            response_type: "code",
            scope: "openid profile email",
            code_challenge: challenge,
            code_challenge_method: method,
            state,
        });

        window.location.href = `${KEYCLOAK_BASE}/auth?${params}`;
    }

    /** Intercambia el code por token — llamado desde /callback */
    async handleCallback(code: string, state: string): Promise<void> {
        const savedState = sessionStorage.getItem("pkce_state");
        const verifier = sessionStorage.getItem("pkce_verifier");

        if (state !== savedState) throw new Error("State mismatch");
        if (!verifier) throw new Error("Missing PKCE verifier");

        const params = new URLSearchParams({
            grant_type: "authorization_code",
            client_id: KEYCLOAK_CLIENT,
            redirect_uri: getRedirectUri(),
            code,
            code_verifier: verifier,
        });

        const res = await axios.post(`${KEYCLOAK_BASE}/token`, params, {
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
        });

        const { access_token, refresh_token } = res.data;
        const payload = leerPayload(access_token) ?? {};

        localStorage.setItem("token", access_token);
        if (refresh_token) localStorage.setItem("refresh_token", refresh_token);
        localStorage.setItem(
            "user",
            JSON.stringify({
                id: payload.sub,
                username: payload.preferred_username,
                email: payload.email,
                roles: payload.realm_access?.roles ?? [],
            }),
        );

        sessionStorage.removeItem("pkce_verifier");
        sessionStorage.removeItem("pkce_state");
    }

    /** Cierra sesión en Keycloak y limpia localStorage */
    logout(): void {
        const params = new URLSearchParams({
            client_id: KEYCLOAK_CLIENT,
            post_logout_redirect_uri: `${window.location.origin}`,
        });
        clearSession();
        window.location.href = `${KEYCLOAK_BASE}/logout?${params}`;
    }

    getToken(): string | null {
        return localStorage.getItem("token");
    }
    getUser() {
        const u = localStorage.getItem("user");
        return u ? JSON.parse(u) : null;
    }
    /** Cargo del usuario (atributo de Keycloak que llega en el token gracias al mapper "cargo" del cliente). */
    getCargo(): string | null {
        const token = this.getToken();
        const cargo = token ? leerPayload(token)?.cargo : null;
        return typeof cargo === "string" ? cargo : null;
    }
    isAuthenticated(): boolean {
        return !!this.getToken();
    }

    async refreshToken(): Promise<boolean> {
        const refreshTk = localStorage.getItem("refresh_token");
        if (!refreshTk) return false;
        try {
            const params = new URLSearchParams({
                grant_type: "refresh_token",
                client_id: KEYCLOAK_CLIENT,
                refresh_token: refreshTk,
            });
            const res = await axios.post(`${KEYCLOAK_BASE}/token`, params, {
                headers: { "Content-Type": "application/x-www-form-urlencoded" },
            });
            const { access_token, refresh_token } = res.data;
            localStorage.setItem("token", access_token);
            if (refresh_token) localStorage.setItem("refresh_token", refresh_token);
            return true;
        } catch {
            clearSession();
            window.location.href = "/";
            return false;
        }
    }

    /** Axios instance con Bearer automático y refresh en 401 */
    get http() {
        const instance = axios.create({ baseURL: API_URL });

        instance.interceptors.request.use((config) => {
            const token = this.getToken();
            if (token) config.headers.Authorization = `Bearer ${token}`;
            return config;
        });

        instance.interceptors.response.use(
            (res) => res,
            async (error) => {
                const original = error.config;
                if (error.response?.status === 401 && !original._retry) {
                    original._retry = true;
                    const ok = await this.refreshToken();
                    if (ok) {
                        original.headers.Authorization = `Bearer ${this.getToken()}`;
                        return instance(original);
                    }
                }
                return Promise.reject(error);
            },
        );

        return instance;
    }
}

export default new AuthService();
