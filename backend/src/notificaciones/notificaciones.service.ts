import { Injectable, Logger } from '@nestjs/common';
import { DirectorioSapService } from './directorio-sap.service';
import type { DatosDiasRechazados, DatosSolicitud, SobreEvento, TipoEvento } from './notificaciones.types';

/**
 * Publica los hechos de vacaciones en el Notification Hub (proyecto `notifications`).
 *
 * Por qué sale del backend y no del navegador: hasta ahora los avisos los mandaba el
 * componente Vue con `catch { console.warn }`. Si la jefatura cerraba la pestaña o el
 * bot estaba caído, el aviso se perdía y nadie se enteraba. Acá sale del mismo lugar
 * que cambia el estado, así que se dispara cuando el hecho ocurrió.
 *
 * Qué NO hace, a propósito: no resuelve correos, no elige canal y no redacta nada.
 * El Hub tiene el directorio de personas con sus contactos, las preferencias, las
 * horas de silencio y las plantillas. Acá solo se dice qué pasó y a quién.
 *
 * Reglas de la casa:
 *   - Nunca lanza. Un aviso que no sale no puede tumbar una aprobación.
 *   - Tiene timeout: un Hub colgado no deja esperando a la jefatura.
 *   - Sin NOTIFY_URL no hace nada. Así el backend se despliega antes que el Hub.
 */
@Injectable()
export class NotificacionesService {
  private readonly log = new Logger('Notificaciones');

  /** Para avisar una sola vez que no está configurado, y no en cada aprobación. */
  private yaAvisoSinConfigurar = false;

  constructor(private readonly directorio: DirectorioSapService) {}

  private get baseUrl(): string {
    return (process.env.NOTIFY_URL ?? '').trim().replace(/\/$/, '');
  }

  private get timeoutMs(): number {
    const v = Number(process.env.NOTIFY_TIMEOUT_MS);
    return Number.isFinite(v) && v > 0 ? v : 4000;
  }

  /** Aprobada o rechazada: la solicitud entera. */
  async solicitudResuelta(datos: {
    tipo: Extract<TipoEvento, 'rrhh.vacaciones.aprobada' | 'rrhh.vacaciones.rechazada'>;
    empId: string | number;
    solicitudId: number;
    fechas: string[];
    dias: number;
    tipoSolicitud?: string | null;
    comentario?: string | null;
  }): Promise<void> {
    const data: DatosSolicitud = {
      solicitudId: datos.solicitudId,
      fechas: datos.fechas,
      dias: datos.dias,
      ...this.tipoSolicitud(datos.tipoSolicitud),
      ...this.comentario(datos.comentario),
    };
    await this.publicar(datos.tipo, datos.empId, data, `${datos.solicitudId}`);
  }

  /** Rechazo parcial: le sacaron algunos días a una vacación ya aprobada. */
  async diasRechazados(datos: {
    empId: string | number;
    solicitudId: number;
    rechazadas: string[];
    vigentes: string[];
    comentario?: string | null;
  }): Promise<void> {
    const data: DatosDiasRechazados = {
      solicitudId: datos.solicitudId,
      rechazadas: datos.rechazadas,
      vigentes: datos.vigentes,
      ...this.comentario(datos.comentario),
    };
    // Las fechas entran en la clave: rechazar el 24 y después el 25 son dos hechos.
    await this.publicar('rrhh.vacaciones.dias_rechazados', datos.empId, data,
      `${datos.solicitudId}:${datos.rechazadas.join(',')}`);
  }

  /**
   * El esquema del Hub es estricto: `tipo` solo acepta esos tres valores. Cualquier
   * otra cosa que traiga SAP se omite, porque mandarla sería un 422 y perderíamos el
   * aviso entero por un campo decorativo.
   */
  private tipoSolicitud(valor?: string | null): { tipo?: DatosSolicitud['tipo'] } {
    const v = String(valor ?? '').trim().toUpperCase();
    return v === 'PROGRAMADA' || v === 'SOLICITADA' || v === 'SUGERIDA'
      ? { tipo: v as DatosSolicitud['tipo'] }
      : {};
  }

  /** Opcional en el esquema quiere decir ausente, no null ni cadena vacía. */
  private comentario(valor?: string | null): { comentario?: string } {
    const v = String(valor ?? '').trim();
    return v ? { comentario: v.slice(0, 300) } : {};
  }

  private async publicar(
    type: TipoEvento,
    empId: string | number,
    data: DatosSolicitud | DatosDiasRechazados,
    sufijoClave: string,
  ): Promise<void> {
    if (!this.baseUrl) {
      if (!this.yaAvisoSinConfigurar) {
        this.log.log('NOTIFY_URL sin configurar: los eventos de vacaciones no se publican.');
        this.yaAvisoSinConfigurar = true;
      }
      return;
    }

    try {
      const ci = await this.directorio.ciDe(empId);

      const sobre: SobreEvento = {
        type,
        version: 1,
        subject: { source: 'rrhh', id: String(empId), ...(ci ? { ci } : {}) },
        data,
      };

      const apiKey = (process.env.NOTIFY_API_KEY ?? '').trim();
      const res = await fetch(`${this.baseUrl}/v1/events`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}),
          // El Hub la exige. Mismo hecho, misma clave: si reintentamos, no duplica.
          'idempotency-key': `rrhh-vacaciones:${type}:${sufijoClave}`,
        },
        body: JSON.stringify(sobre),
        signal: AbortSignal.timeout(this.timeoutMs),
      });

      if (!res.ok) {
        // El Hub contesta { error: { code, message, details? } }; se recorta por si
        // responde un proxy con una página de HTML.
        const detalle = (await res.text().catch(() => '')).slice(0, 300);
        this.log.warn(`${type} solicitud ${data.solicitudId}: el Hub respondió ${res.status} ${detalle}`);
        return;
      }

      this.log.log(`${type} solicitud ${data.solicitudId} publicada (emp ${empId}${ci ? `, ci ${ci}` : ', sin ci'})`);
    } catch (e) {
      const msg = (e as Error)?.name === 'TimeoutError'
        ? `el Hub no respondió en ${this.timeoutMs} ms`
        : (e as Error)?.message ?? String(e);
      this.log.warn(`${type} solicitud ${data.solicitudId} no se pudo publicar: ${msg}`);
    }
  }
}
