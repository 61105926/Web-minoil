import { Injectable, Logger } from '@nestjs/common';
import { KeycloakDirectorioService } from './keycloak-directorio.service';
import type { EventoNotificacion, TipoEvento } from './notificaciones.types';

/**
 * Deriva los hechos de vacaciones al proyecto `notifications`.
 *
 * Por qué vive en el backend y no en el navegador: hasta ahora los avisos salían del
 * componente Vue con `catch { console.warn }`. Si la jefatura cerraba la pestaña o el
 * bot estaba caído, el aviso se perdía y nadie se enteraba. Acá sale del mismo lugar
 * que cambia el estado, así que se dispara exactamente cuando el hecho ocurrió.
 *
 * Reglas de la casa:
 *   - Nunca lanza. Un aviso que no sale no puede tumbar una aprobación.
 *   - Tiene timeout. Un servicio de notificaciones colgado no deja esperando a la
 *     jefatura; se registra el fallo y se sigue.
 *   - Sin NOTIFICATIONS_URL no hace nada. Así el backend se puede desplegar antes de
 *     que el proyecto de notificaciones exista, sin romper ni llenar el log.
 */
@Injectable()
export class NotificacionesService {
  private readonly log = new Logger('Notificaciones');

  /** Para avisar una sola vez que no está configurado, en vez de en cada aprobación. */
  private yaAvisoSinConfigurar = false;

  constructor(private readonly directorio: KeycloakDirectorioService) {}

  private get url(): string {
    return (process.env.NOTIFICATIONS_URL ?? '').trim();
  }

  private get timeoutMs(): number {
    const v = Number(process.env.NOTIFICATIONS_TIMEOUT_MS);
    return Number.isFinite(v) && v > 0 ? v : 4000;
  }

  /**
   * Arma el evento y lo manda. Resuelve siempre, haya salido o no.
   *
   * `fechas` y las dos listas opcionales se esperan en ISO (AAAA-MM-DD): el formato
   * de presentación lo decide el servicio de notificaciones, no este backend.
   */
  async emitir(datos: {
    tipo: TipoEvento;
    emp_id: string | number;
    nombre: string;
    id_solicitud: number;
    tipo_solicitud?: string | null;
    fechas: string[];
    fechas_rechazadas?: string[];
    fechas_vigentes?: string[];
    comentario?: string | null;
  }): Promise<void> {
    if (!this.url) {
      if (!this.yaAvisoSinConfigurar) {
        this.log.log('NOTIFICATIONS_URL sin configurar: los eventos no se derivan a ningún lado.');
        this.yaAvisoSinConfigurar = true;
      }
      return;
    }

    try {
      const email = await this.directorio.emailDe(datos.emp_id);

      const evento: EventoNotificacion = {
        tipo: datos.tipo,
        ocurrido_en: new Date().toISOString(),
        // Mismo hecho, misma clave: si reintentamos, el consumidor puede descartarlo.
        idempotency_key: `${datos.tipo}:${datos.id_solicitud}:${datos.fechas.join(',')}`,
        destinatario: {
          emp_id: String(datos.emp_id),
          nombre: datos.nombre,
          email,
        },
        solicitud: {
          id_solicitud: datos.id_solicitud,
          tipo: datos.tipo_solicitud ?? null,
          fechas: datos.fechas,
          ...(datos.fechas_rechazadas ? { fechas_rechazadas: datos.fechas_rechazadas } : {}),
          ...(datos.fechas_vigentes ? { fechas_vigentes: datos.fechas_vigentes } : {}),
        },
        comentario: datos.comentario?.trim() ? datos.comentario.trim() : null,
      };

      const token = (process.env.NOTIFICATIONS_TOKEN ?? '').trim();
      const res = await fetch(this.url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(evento),
        signal: AbortSignal.timeout(this.timeoutMs),
      });

      if (!res.ok) {
        // El cuerpo del error sirve para depurar del otro lado; se recorta para no
        // volcar una página de HTML al log si contesta un proxy.
        const detalle = (await res.text().catch(() => '')).slice(0, 300);
        this.log.warn(`${evento.tipo} solicitud ${datos.id_solicitud}: respondió ${res.status} ${detalle}`);
        return;
      }

      this.log.log(`${evento.tipo} solicitud ${datos.id_solicitud} derivada (email: ${email ?? 'sin correo'})`);
    } catch (e) {
      const msg = (e as Error)?.name === 'TimeoutError'
        ? `no respondió en ${this.timeoutMs} ms`
        : (e as Error)?.message ?? String(e);
      this.log.warn(`${datos.tipo} solicitud ${datos.id_solicitud} no se pudo derivar: ${msg}`);
    }
  }
}
