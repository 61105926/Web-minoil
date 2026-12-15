import authService from "@/services/auth.service";

export type PerfilVehiculo = "chofer" | "jefe";

const normalizar = (texto: string) => texto.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

/**
 * Quién puede usar Control de vehículo según el atributo `cargo` de Keycloak:
 * "jefe" si el cargo empieza con "Jefe" y menciona "distribución"; "chofer" si empieza con "Chofer".
 *
 * La misma regla está en backend/src/control-vehiculo/perfil.ts (que es la que realmente protege los datos):
 * si cambia, cambiar las dos.
 */
export function perfilVehiculo(cargo: string | null | undefined): PerfilVehiculo | null {
    if (!cargo?.trim()) return null;
    const c = normalizar(cargo);
    if (c.startsWith("jefe") && c.includes("distribucion")) return "jefe";
    if (c.startsWith("chofer")) return "chofer";
    return null;
}

/** Perfil del usuario con sesión iniciada (se lee del token en cada llamada, así sigue al token renovado). */
export const perfilVehiculoActual = () => perfilVehiculo(authService.getCargo());

/** Pantalla de inicio: los choferes entran directo a Control de vehículo. */
export const rutaInicio = () => (perfilVehiculoActual() === "chofer" ? "/control-vehiculo" : "/relevamiento-impostor");
