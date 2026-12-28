/**
 * Fechas de vacaciones. Aparte de vacaciones.service para que el PDF de la boleta y el
 * servicio puedan usarlas sin importarse el uno al otro.
 */

/** Normaliza AAAA-MM-DD, DD-MM-AAAA o DD/MM/AAAA (con hora opcional) a AAAA-MM-DD; null si no es una fecha. */
export function toIsoDate(value: unknown): string | null {
  // El driver de HANA entrega las columnas DATE como texto, pero si alguna vez
  // devolviera Date, String() de un Date no cae en ninguno de los formatos de
  // abajo y esto retornaría null. Para una guarda de seguridad eso falla
  // abierto, así que se normaliza antes.
  if (value instanceof Date) {
    if (isNaN(value.getTime())) return null;
    return value.toLocaleDateString('en-CA');
  }
  const raw = String(value ?? '').trim();
  let match = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  let parts = match ? [match[1], match[2], match[3]] : null;
  if (!parts) {
    match = raw.match(/^(\d{2})[-/](\d{2})[-/](\d{4})(?:[ T].*)?$/); // admite hora: "DD-MM-AAAA 0:00:00.0"
    parts = match ? [match[3], match[2], match[1]] : null;
  }
  if (!parts) return null;
  const [y, m, d] = parts.map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return parts.join('-');
}

/** AAAA-MM-DD más `n` días; `n` puede ser negativo. */
export function sumarDias(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
