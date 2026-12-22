/**
 * Contrato de los eventos que este backend le deriva al proyecto `notifications`.
 *
 * Son eventos, no mensajes: acá se dice QUÉ pasó, no qué texto mandar ni por qué
 * canal. El asunto, la plantilla y la elección entre correo y WhatsApp son decisión
 * del servicio de notificaciones, que para eso existe.
 *
 * Cambiar un `tipo` o sacar un campo rompe al consumidor, así que se agrega, no se
 * renombra.
 */

export type TipoEvento =
  /** La jefatura aprobó la solicitud entera. Ya hay boleta en SAP. */
  | 'vacacion.aprobada'
  /** La jefatura rechazó la solicitud entera. */
  | 'vacacion.rechazada'
  /** Se rechazaron algunos días de una solicitud aprobada; el resto sigue vigente. */
  | 'vacacion.dias_rechazados';

/** A quién va dirigido. El servicio de notificaciones elige el canal con esto. */
export interface Destinatario {
  emp_id: string;
  nombre: string;
  /** De Keycloak. null cuando el empleado no tiene usuario o no tiene correo cargado. */
  email: string | null;
}

export interface EventoNotificacion {
  tipo: TipoEvento;
  /** Momento del hecho, no del envío. ISO 8601 con zona. */
  ocurrido_en: string;
  /** Para que el consumidor descarte duplicados si reintentamos. */
  idempotency_key: string;
  destinatario: Destinatario;
  solicitud: {
    id_solicitud: number;
    /** PROGRAMADA | SOLICITADA | SUGERIDA */
    tipo: string | null;
    /** Todas las fechas de la solicitud, ISO, ordenadas. */
    fechas: string[];
    /** Solo en dias_rechazados: el subconjunto que se rechazó. */
    fechas_rechazadas?: string[];
    /** Solo en dias_rechazados: lo que le queda vigente. */
    fechas_vigentes?: string[];
  };
  /** Comentario que escribió la jefatura, si escribió alguno. */
  comentario: string | null;
}
