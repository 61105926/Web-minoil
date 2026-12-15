export type PerfilVehiculo = 'chofer' | 'jefe';

const normalizar = (texto: string) =>
  texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * Quién puede usar Control de vehículo según el atributo `cargo` de Keycloak:
 * - "jefe": un cargo que empieza con "Jefe" y menciona "distribución" (p. ej. "Jefe De Distribucion").
 * - "chofer": un cargo que empieza con "Chofer" (p. ej. "Chofer", "Chofer Repartidor").
 * Cualquier otro cargo, o un token sin `cargo`, no tiene acceso.
 *
 * La misma regla está en frontend-react/src/utils/perfil-vehiculo.ts: si cambia, cambiar las dos.
 */
export function perfilVehiculo(cargo: unknown): PerfilVehiculo | null {
  if (typeof cargo !== 'string' || !cargo.trim()) return null;
  const c = normalizar(cargo);
  if (c.startsWith('jefe') && c.includes('distribucion')) return 'jefe';
  if (c.startsWith('chofer')) return 'chofer';
  return null;
}
