import { Inject, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { NotificacionesService } from '../notificaciones/notificaciones.service';
import { VacacionesService } from './vacaciones.service';

/** Bolivia no cambia la hora en el año: La Paz está siempre en UTC−4. */
const LA_PAZ_MS = -4 * 3_600_000;
/**
 * Pasada esta hora ya no se publica. El Hub retiene lo informativo de 21:00 a 07:00:
 * publicado más tarde, el aviso de "mañana empiezan" llegaría el mismo día de la vacación.
 */
const CORTE = '20:00';
const REINTENTO_MS = 15 * 60_000;
/** Al arrancar tarde se espera a que antes corra la carga del personal en el Hub (al minuto). */
const AL_ARRANCAR_MS = 3 * 60_000;

/** AAAA-MM-DD en La Paz en ese instante. */
export const fechaLaPaz = (ms: number) => new Date(ms + LA_PAZ_MS).toISOString().slice(0, 10);

/** El día siguiente a AAAA-MM-DD. */
export function diaSiguiente(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
}

/** El instante en que en La Paz son las `hhmm` del día `iso`. */
export function enLaPaz(iso: string, hhmm: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  const [h, min] = hhmm.split(':').map(Number);
  return Date.UTC(y, m - 1, d, h, min) - LA_PAZ_MS;
}

/**
 * Aviso del día anterior: todos los días, a la hora de VACACIONES_RECORDATORIO_HORA (de La
 * Paz), le avisa al Hub cada vacación que empieza mañana y sigue sin aprobar, para que la
 * persona coordine con su supervisor (la jefatura aún puede aprobarla el primer día,
 * después ya no). En un solo aviso van los días sin aprobar que siguen, mientras entre uno
 * y otro no pase más de una semana, aunque las programadas se guarden una por día
 * (VacacionesService.sinAprobarQueEmpiezan). Las aprobadas no tienen este aviso: reciben
 * la boleta al aprobarse (RRHH, 28/12/2026).
 *
 * Apagado si no se configura una hora: RRHH pidió que no salgan avisos día a día.
 *
 * Acá no se elige canal ni se redacta nada. El Hub lo manda por correo, y por WhatsApp
 * (al LID) solo a quien no tiene correo.
 *
 * Puede correr de más sin duplicar: la clave de idempotencia es la solicitud con su
 * primer día. Por eso, si el backend arranca después de la hora, corre a los 3 minutos
 * (después de la carga del personal en el Hub), y si el Hub o la base no responden,
 * reintenta cada 15 minutos hasta las 20:00.
 */
@Injectable()
export class RecordatorioVacacionesService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('RecordatorioVacaciones');
  private hora: string | null = null;
  private diario: NodeJS.Timeout | null = null;
  private reintento: NodeJS.Timeout | null = null;
  private corriendo = false;
  /**
   * Los avisos ya publicados para ese día, por la solicitud de su primer día, para no
   * repetirlos en los reintentos.
   */
  private publicadas = { dia: '', ids: new Set<number>() };

  constructor(
    @Inject(VacacionesService) private readonly vacaciones: VacacionesService,
    @Inject(NotificacionesService) private readonly notificaciones: NotificacionesService,
  ) {}

  onModuleInit(): void {
    this.hora = this.leerHora();
    if (!this.hora) {
      this.log.log('Recordatorio de vacaciones apagado (VACACIONES_RECORDATORIO_HORA sin una hora).');
      return;
    }
    if (!this.notificaciones.configurado) {
      this.log.log('Sin NOTIFY_URL: el recordatorio de vacaciones no corre.');
      return;
    }
    this.programar();
    this.log.log(`Recordatorio de vacaciones: todos los días a las ${this.hora} (La Paz), de las que empiezan al día siguiente sin aprobar.`);

    // Arrancó después de la hora de hoy (un despliegue, una caída): lo de hoy se corre igual,
    // pero a los 3 minutos. Antes corre la carga del personal (al minuto de arrancar): sin
    // ella, en un Hub recién estrenado nadie estaría en el directorio y los avisos de hoy
    // quedarían sin resolver. Si para entonces ya pasó el corte, queda para mañana.
    const ahora = Date.now();
    const hoy = fechaLaPaz(ahora);
    if (ahora >= enLaPaz(hoy, this.hora) && ahora < enLaPaz(hoy, CORTE)) {
      this.reintento = setTimeout(() => {
        if (Date.now() < enLaPaz(hoy, CORTE)) void this.correr();
      }, AL_ARRANCAR_MS);
      this.reintento.unref();
    }
  }

  onModuleDestroy(): void {
    if (this.diario) clearTimeout(this.diario);
    if (this.reintento) clearTimeout(this.reintento);
  }

  /** HH:MM entre 07:00 y 20:00 lo prende; vacío, "off" o cualquier otra cosa lo deja apagado. */
  private leerHora(): string | null {
    const v = (process.env.VACACIONES_RECORDATORIO_HORA ?? '').trim();
    if (!v || v.toLowerCase() === 'off') return null;
    if (/^([01]\d|2[0-3]):[0-5]\d$/.test(v) && v >= '07:00' && v < CORTE) return v;
    this.log.warn(`VACACIONES_RECORDATORIO_HORA="${v}" no es una hora entre 07:00 y ${CORTE}: el recordatorio queda apagado.`);
    return null;
  }

  private programar(): void {
    const ahora = Date.now();
    const hoy = fechaLaPaz(ahora);
    let proxima = enLaPaz(hoy, this.hora!);
    if (proxima <= ahora) proxima = enLaPaz(diaSiguiente(hoy), this.hora!);
    this.diario = setTimeout(() => {
      this.programar();
      void this.correr();
    }, proxima - ahora);
    this.diario.unref();
  }

  /** Una pasada. Si algo quedó sin salir, se reprograma. */
  private async correr(): Promise<void> {
    if (this.corriendo) return;
    this.corriendo = true;
    if (this.reintento) clearTimeout(this.reintento);
    this.reintento = null;
    try {
      const pendientes = await this.publicarLasDeManana(Date.now());
      if (pendientes > 0) this.reintentarLuego(pendientes);
    } catch (e) {
      // publicarLasDeManana no lanza; esto es por si algo inesperado se escapa.
      this.log.warn(`El recordatorio de vacaciones falló: ${(e as Error)?.message ?? e}`);
    } finally {
      this.corriendo = false;
    }
  }

  private reintentarLuego(pendientes: number): void {
    const ahora = Date.now();
    if (ahora + REINTENTO_MS >= enLaPaz(fechaLaPaz(ahora), CORTE)) {
      this.log.warn(`${pendientes} recordatorio(s) de vacaciones quedaron sin publicar: ya son casi las ${CORTE}.`);
      return;
    }
    this.reintento = setTimeout(() => void this.correr(), REINTENTO_MS);
    this.reintento.unref();
  }

  /**
   * Publica el aviso de cada vacación sin aprobar que empieza al día siguiente de `ahora`.
   * Devuelve cuántos hay que reintentar; si la base no respondió, al menos uno.
   */
  async publicarLasDeManana(ahora: number): Promise<number> {
    const manana = diaSiguiente(fechaLaPaz(ahora));
    if (this.publicadas.dia !== manana) this.publicadas = { dia: manana, ids: new Set() };

    let avisos: Awaited<ReturnType<VacacionesService['sinAprobarQueEmpiezan']>>;
    try {
      avisos = await this.vacaciones.sinAprobarQueEmpiezan(manana);
    } catch (e) {
      this.log.warn(`No se pudieron leer las vacaciones que empiezan el ${manana}: ${(e as Error)?.message ?? e}`);
      return 1;
    }

    let publicadas = 0;
    let pendientes = 0;
    let rechazadas = 0;
    for (const a of avisos) {
      if (this.publicadas.ids.has(a.solicitudId)) continue;
      const r = await this.notificaciones.sinAprobar(a);
      if (r === 'publicado') {
        this.publicadas.ids.add(a.solicitudId);
        publicadas++;
      } else if (r === 'reintentar') pendientes++;
      else rechazadas++;
    }
    this.log.log(
      `Vacaciones sin aprobar que empiezan el ${manana}: ${avisos.length}. ` +
        `Publicadas ahora ${publicadas}, por reintentar ${pendientes}, rechazadas por el Hub ${rechazadas}.`,
    );
    return pendientes;
  }
}
