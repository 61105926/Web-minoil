import { Inject, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { diaSiguiente, enLaPaz, fechaLaPaz } from '../vacaciones/recordatorio-vacaciones.service';
import { DirectorioSapService } from './directorio-sap.service';
import { NotificacionesService } from './notificaciones.service';
import type { PersonaDirectorio } from './notificaciones.types';

/** Antes del recordatorio de las 09:00: quien entró ayer ya está cargado cuando salen los avisos. */
const HORA_POR_DEFECTO = '06:00';
/** Personas por envío; el Hub acepta hasta 200. */
const LOTE = 200;
const REINTENTO_MS = 15 * 60_000;
const REINTENTOS = 4;
/** Después de arrancar se espera un poco, a que la base y el Hub terminen de levantar. */
const AL_ARRANCAR_MS = 60_000;
/** Cuántos problemas se listan en el log; los demás solo se cuentan. */
const PROBLEMAS_EN_LOG = 20;

type Resultado = 'listo' | 'reintentar' | 'detenido';

/**
 * Carga el personal de SAP en el directorio del Hub: todos los días a la hora de
 * DIRECTORIO_HUB_HORA (06:00 de La Paz por defecto) y un minuto después de arrancar.
 *
 * SAP es la fuente oficial. El Hub toma de acá la cédula, el nombre, el celular, el
 * correo y la regional de cada persona, y reemplaza lo que se haya corregido en su
 * panel: los datos se corrigen en SAP. Solo escribe lo que cambió, así que correr de
 * más no daña, y un celular, correo o regional vacío en SAP no borra lo que el Hub tenía.
 *
 * La regional decide quién recibe copia de los avisos (por ejemplo RRHH de La Paz): los
 * correos de cada regional se configuran en el panel del Hub, en Copias.
 *
 * Con el celular basta para WhatsApp: el Hub averigua el LID la primera vez que envía.
 */
@Injectable()
export class SincronizarDirectorioService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('DirectorioHub');
  private hora: string | null = null;
  private diario: NodeJS.Timeout | null = null;
  private reintento: NodeJS.Timeout | null = null;
  private corriendo = false;
  private intentos = 0;

  constructor(
    @Inject(DirectorioSapService) private readonly sap: DirectorioSapService,
    @Inject(NotificacionesService) private readonly notificaciones: NotificacionesService,
  ) {}

  onModuleInit(): void {
    this.hora = this.leerHora();
    if (!this.hora) {
      this.log.log('Carga del personal en el Hub apagada (DIRECTORIO_HUB_HORA=off).');
      return;
    }
    if (!this.notificaciones.configurado) {
      this.log.log('Sin NOTIFY_URL: el personal de SAP no se carga en el Hub.');
      return;
    }
    this.programar();
    this.reintento = setTimeout(() => void this.correr(), AL_ARRANCAR_MS);
    this.reintento.unref();
    this.log.log(`Carga del personal en el Hub: todos los días a las ${this.hora} (La Paz), y en un minuto.`);
  }

  onModuleDestroy(): void {
    if (this.diario) clearTimeout(this.diario);
    if (this.reintento) clearTimeout(this.reintento);
  }

  private leerHora(): string | null {
    const v = (process.env.DIRECTORIO_HUB_HORA ?? '').trim();
    if (!v) return HORA_POR_DEFECTO;
    if (v.toLowerCase() === 'off') return null;
    if (/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) return v;
    this.log.warn(`DIRECTORIO_HUB_HORA="${v}" no es una hora HH:MM; se usa ${HORA_POR_DEFECTO}.`);
    return HORA_POR_DEFECTO;
  }

  private programar(): void {
    const ahora = Date.now();
    const hoy = fechaLaPaz(ahora);
    let proxima = enLaPaz(hoy, this.hora!);
    if (proxima <= ahora) proxima = enLaPaz(diaSiguiente(hoy), this.hora!);
    this.diario = setTimeout(() => {
      this.programar();
      this.intentos = 0;
      void this.correr();
    }, proxima - ahora);
    this.diario.unref();
  }

  /** Una pasada. Si SAP o el Hub no respondieron, se reintenta cada 15 minutos, hasta 4 veces. */
  private async correr(): Promise<void> {
    if (this.corriendo) return;
    this.corriendo = true;
    if (this.reintento) clearTimeout(this.reintento);
    this.reintento = null;
    try {
      const r = await this.cargar();
      if (r !== 'reintentar') {
        this.intentos = 0;
      } else if (this.intentos < REINTENTOS) {
        this.intentos++;
        this.reintento = setTimeout(() => void this.correr(), REINTENTO_MS);
        this.reintento.unref();
        this.log.warn(`Se reintenta en 15 minutos (${this.intentos} de ${REINTENTOS}).`);
      } else {
        this.intentos = 0;
        this.log.warn('La carga del personal no se pudo completar; se vuelve a intentar en la próxima pasada.');
      }
    } catch (e) {
      // cargar no lanza; esto es por si algo inesperado se escapa.
      this.log.warn(`La carga del personal en el Hub falló: ${(e as Error)?.message ?? e}`);
    } finally {
      this.corriendo = false;
    }
  }

  /** Una carga completa de la planilla. */
  async cargar(): Promise<Resultado> {
    let planilla: Awaited<ReturnType<DirectorioSapService['planilla']>>;
    try {
      planilla = await this.sap.planilla();
    } catch (e) {
      this.log.warn(`No se pudo leer la planilla de SAP: ${(e as Error)?.message ?? e}`);
      return 'reintentar';
    }
    if (!planilla.personas.length) {
      this.log.warn(`SAP no devolvió a nadie para cargar (${planilla.omitidas} filas sin cédula o nombre).`);
      return 'reintentar';
    }

    const personas: PersonaDirectorio[] = planilla.personas.map((p) => ({
      ci: p.ci,
      name: p.nombre,
      id: p.empId,
      ...(p.celular ? { whatsapp: p.celular } : {}),
      ...(p.correo ? { email: p.correo } : {}),
      ...(p.regional ? { regional: p.regional } : {}),
    }));
    const total = { nuevas: 0, actualizadas: 0, sinCambios: 0, sinCargar: 0, contactosInvalidos: 0 };
    const problemas: string[] = [];
    let resultado: Resultado = 'listo';
    let enviadas = 0;

    for (let i = 0; i < personas.length; i += LOTE) {
      const r = await this.notificaciones.cargarDirectorio(personas.slice(i, i + LOTE));
      if (r.estado !== 'cargado') {
        if (r.estado === 'sin_permiso') {
          this.log.warn('El Hub no le dio a esta aplicación permiso para cargar personas. En el Hub: node dist/main.js allow-directory rrhh');
        } else {
          this.log.warn(`Se cortó la carga del personal: ${r.detalle}`);
        }
        resultado = r.estado === 'reintentar' ? 'reintentar' : 'detenido';
        break;
      }
      enviadas += Math.min(LOTE, personas.length - i);
      total.nuevas += r.resumen.created;
      total.actualizadas += r.resumen.updated;
      total.sinCambios += r.resumen.unchanged;
      total.sinCargar += r.resumen.failed;
      total.contactosInvalidos += r.resumen.ignored;
      for (const p of r.resumen.problems ?? []) problemas.push(`${p.ci} (${p.code})`);
    }

    const sinContacto = personas.filter((p) => !p.whatsapp && !p.email).length;
    const sinRegional = personas.filter((p) => !p.regional).length;
    this.log.log(
      `Personal en el Hub: ${enviadas} de ${personas.length} personas de SAP enviadas` +
        (planilla.omitidas ? ` (${planilla.omitidas} filas sin cédula o nombre no se cargan)` : '') +
        `. Nuevas ${total.nuevas}, actualizadas ${total.actualizadas}, sin cambios ${total.sinCambios}, ` +
        `sin cargar ${total.sinCargar}, celulares o correos inválidos ${total.contactosInvalidos}, ` +
        `sin celular ni correo en SAP ${sinContacto}, sin regional en SAP ${sinRegional}.` +
        (planilla.conCorreo ? '' : ' Sin correos: no se pudo leer OHEM.'),
    );
    if (problemas.length) {
      const resto = problemas.length - PROBLEMAS_EN_LOG;
      this.log.warn(`Revisar en SAP (cédula y motivo): ${problemas.slice(0, PROBLEMAS_EN_LOG).join(', ')}${resto > 0 ? ` y ${resto} más` : ''}.`);
    }
    return resultado;
  }
}
