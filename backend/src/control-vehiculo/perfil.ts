import { normalizarCargo } from '../permisos/modulos';

export type PerfilVehiculo = 'chofer' | 'jefe';

/**
 * Perfil según el atributo `cargo` de Keycloak. Solo se usa para los permisos por defecto
 * (permisos/permisos.service.ts), que rigen mientras la pantalla de Permisos no se haya guardado:
 * - "jefe": un cargo que empieza con "Jefe" y menciona "distrib" (p. ej. "Jefe De Distribución" o "Jefe reg. de distrib":
 *   en SAP el cargo se corta a 20 caracteres).
 * - "chofer": un cargo que empieza con "Chofer" (p. ej. "Chofer", "Chofer Repartidor").
 */
export function perfilVehiculo(cargo: unknown): PerfilVehiculo | null {
  if (typeof cargo !== 'string' || !cargo.trim()) return null;
  const c = normalizarCargo(cargo);
  if (c.startsWith('jefe') && c.includes('distrib')) return 'jefe';
  if (c.startsWith('chofer')) return 'chofer';
  return null;
}
