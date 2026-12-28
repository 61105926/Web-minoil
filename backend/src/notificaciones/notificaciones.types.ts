/**
 * Lo que este backend le publica al Notification Hub (proyecto `notifications`).
 *
 * El contrato no es nuestro: lo define `@gabnetic/notify-contracts` y el Hub valida
 * cada `data` contra el JSON Schema del catálogo, con `strictObject`. Un campo de más
 * o un `null` donde el esquema espera ausencia se rechazan con 422, así que acá se
 * omiten los opcionales en vez de mandarlos vacíos.
 *
 * Los tipos están declarados en packages/contracts/src/events/minoil.ts.
 */

export type TipoEvento =
  | 'rrhh.vacaciones.aprobada'
  | 'rrhh.vacaciones.rechazada'
  | 'rrhh.vacaciones.dias_rechazados'
  | 'rrhh.vacaciones.recordatorio'
  | 'rrhh.vacaciones.sin_aprobar'
  | 'rrhh.vacaciones.reemplazo';

/**
 * A quién se refiere el evento.
 *
 * Se manda el alias de RRHH y además la CI: con los dos, el Hub reconoce a la persona
 * aunque todavía no conozca su emp_id, y aprende el alias para la próxima. Es el mismo
 * criterio que usa Asistencia.
 */
export interface Subject {
  source: 'rrhh';
  /** emp_id de MINOILDES / SAP. */
  id: string;
  ci?: string;
}

/** Datos de rrhh.vacaciones.aprobada y rrhh.vacaciones.rechazada. */
export interface DatosSolicitud {
  solicitudId: number;
  /** ISO AAAA-MM-DD, ordenadas. */
  fechas: string[];
  /** Admite medios días (0,5). */
  dias: number;
  tipo?: 'PROGRAMADA' | 'SOLICITADA' | 'SUGERIDA';
  comentario?: string;
}

/** Datos de rrhh.vacaciones.dias_rechazados. */
export interface DatosDiasRechazados {
  solicitudId: number;
  rechazadas: string[];
  vigentes: string[];
  comentario?: string;
}

/**
 * Datos de rrhh.vacaciones.sin_aprobar (mañana empieza una vacación y todavía no la
 * aprobaron) y de rrhh.vacaciones.recordatorio (mañana empieza, aprobada). Desde el
 * 28/12/2026 solo se publica el primero: la aprobada recibe la boleta al aprobarse.
 */
export interface DatosRecordatorio {
  solicitudId: number;
  /** ISO AAAA-MM-DD, ordenadas; la primera es mañana. */
  fechas: string[];
  /** Admite medios días (0,5). */
  dias: number;
}

/**
 * Datos de rrhh.vacaciones.reemplazo: a quien queda como reemplazo, de quién y cuándo. Lo
 * recibe el reemplazante, no el titular.
 */
export interface DatosReemplazo {
  solicitudId: number;
  /** Nombre del titular de la vacación, como está en SAP. */
  titular: string;
  /** ISO AAAA-MM-DD, ordenadas. */
  fechas: string[];
  /** Admite medios días (0,5). */
  dias: number;
}

/**
 * Un archivo que viaja con el evento. El Hub acepta uno, solo PDF y hasta 5 MB, y solo en
 * los eventos que lo declaran (rrhh.vacaciones.aprobada, la boleta).
 */
export interface Adjunto {
  fileName: string;
  contentType: 'application/pdf';
  /** El archivo en base64, sin el prefijo data:. */
  content: string;
}

/** Una persona para POST /v1/directory/sync. Un contacto vacío se omite: el Hub conserva el que tenía. */
export interface PersonaDirectorio {
  ci: string;
  name: string;
  /** emp_id: el Hub lo guarda como alias de RRHH. */
  id: string;
  whatsapp?: string;
  email?: string;
  /**
   * Ciudad donde trabaja (workCity de SAP). Decide en el Hub quién recibe copia de sus
   * avisos. Exige un Hub con la migración 0007 (copias): uno anterior rechaza a la persona.
   */
  regional?: string;
}

/** Lo que responde el Hub a cada envío de la carga del directorio. */
export interface ResumenDirectorio {
  received: number;
  created: number;
  updated: number;
  unchanged: number;
  /** No se cargaron: cédula o nombre inválidos. */
  failed: number;
  /** Celulares o correos inválidos que el Hub dejó de lado; la persona sí se cargó. */
  ignored: number;
  /** Los primeros 50, sin teléfonos ni correos. */
  problems: { ci: string; code: string; message: string }[];
}

export type DatosEvento = DatosSolicitud | DatosDiasRechazados | DatosRecordatorio | DatosReemplazo;

export interface SobreEvento {
  type: TipoEvento;
  version: number;
  subject: Subject;
  data: DatosEvento;
  /** Se omite si no hay archivo: el Hub rechaza una lista vacía. */
  attachments?: Adjunto[];
}
