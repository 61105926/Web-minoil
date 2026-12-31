/**
 * Módulos de la web. El id es también la ruta de la pantalla (/materiales) y el valor de la columna MODULO.
 * `niveles` va de menor a mayor: si un usuario tiene dos niveles del mismo módulo (cargo y excepción), gana el mayor.
 */
export const MODULOS = [
  { id: 'relevamiento-impostor', nombre: 'Relevamiento de impostor', niveles: ['ver'] },
  { id: 'reemplazo-cerveza', nombre: 'Reemplazo de cerveza', niveles: ['ver'] },
  { id: 'programacion-relevamiento', nombre: 'Programación de relevamiento', niveles: ['ver'] },
  { id: 'r-15', nombre: 'R-15', niveles: ['ver'] },
  { id: 'materiales', nombre: 'Materiales POP', niveles: ['ver'] },
  { id: 'distribuidores', nombre: 'Distribuidores', niveles: ['ver'] },
  { id: 'control-vehiculo', nombre: 'Control de vehículo', niveles: ['registrar', 'todos'] },
  { id: 'permisos', nombre: 'Permisos', niveles: ['ver'] },
] as const;

export type ModuloId = (typeof MODULOS)[number]['id'];

/** Módulo → nivel. Un módulo que no aparece no se ve. */
export type Permisos = Partial<Record<ModuloId, string>>;

export const esModulo = (id: unknown): id is ModuloId => MODULOS.some((m) => m.id === id);

export const nombreModulo = (id: ModuloId) => MODULOS.find((m) => m.id === id)?.nombre ?? id;

/** Todos los módulos, cada uno con su nivel más alto: lo que ve un admin del servidor (PERMISOS_ADMINS). */
export const todosLosModulos = (): Permisos => Object.fromEntries(MODULOS.map((m) => [m.id, m.niveles[m.niveles.length - 1]])) as Permisos;

export function nivelValido(modulo: ModuloId, nivel: unknown): nivel is string {
  return (MODULOS.find((m) => m.id === modulo)?.niveles as readonly string[] | undefined)?.includes(nivel as string) ?? false;
}

/** El mayor de dos niveles del mismo módulo. */
export function nivelMayor(modulo: ModuloId, a: string | undefined, b: string | undefined): string | undefined {
  const niveles = (MODULOS.find((m) => m.id === modulo)?.niveles ?? []) as readonly string[];
  if (!a) return b;
  if (!b) return a;
  return niveles.indexOf(b) > niveles.indexOf(a) ? b : a;
}

/**
 * El cargo como se compara y se guarda: minúsculas, sin tildes y sin espacios de más.
 * Así "Ejecutivo De Ventas" y "Ejecutivo de ventas" (los dos existen en SAP) son el mismo cargo.
 */
export function normalizarCargo(cargo: unknown): string {
  return String(cargo ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}
