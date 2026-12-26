import { Inject, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { diaSiguiente, enLaPaz, fechaLaPaz } from './recordatorio-vacaciones.service';
import { VacacionesService } from './vacaciones.service';

const HORA_POR_DEFECTO = '21:00';
/**
 * Cuántas se vencen por pasada. Hay un año de atraso acumulado (961 el 26/12/2026 en
 * trece jefaturas), y cada una es una llamada al procedimiento: soltarlas todas de
 * golpe sería un martillazo a HANA en plena jornada. Con el tope, el atraso se drena
 * en unos días y el régimen normal —las de ayer— cabe de sobra en una sola pasada.
 */
const TOPE_POR_DEFECTO = 200;
const REINTENTO_MS = 30 * 60_000;

/**
 * Vence las vacaciones programadas que nadie aprobó: todos los días, a la hora de
 * VACACIONES_VENCER_HORA, pasa a RECHAZADO las de tipo PROGRAMADA cuyos días ya
 * pasaron todos y que siguen sin aprobar.
 *
 * Por qué hace falta: una programada que venció no se puede aprobar (la boleta saldría
 * con fecha vieja) ni rechazar a mano en masa, así que se quedaba en la bandeja para
 * siempre. Eso infla los días programados de la persona, que es lo que le bloqueaba al
 * jefe sugerirle fechas nuevas, y deja la bandeja llena de cosas que ya no se pueden
 * decidir.
 *
 * No publica avisos. Es mantenimiento, no una decisión de la jefatura, y la persona ya
 * tuvo el aviso del día anterior (ver RecordatorioVacacionesService). Soltar el aviso
 * acá significaría, la primera vez, cientos de mensajes por vacaciones de enero.
 *
 * Arranca apagado: con VACACIONES_VENCER_HORA sin definir no corre. Es una escritura
 * masiva y difícil de deshacer, así que encenderla es una decisión explícita, no algo
 * que pase solo en el próximo despliegue. Con VACACIONES_VENCER_SIMULAR=true recorre y
 * registra lo que haría, sin tocar la base.
 */
/** El saldo de una pasada. `leida` en false es que ni se pudo consultar la lista. */
export type ResultadoPasada = {
  leida: boolean;
  revisadas: number;
  rechazadas: number;
  omitidas: number;
  fallidas: number;
  simulado: number;
};

@Injectable()
export class VencerProgramadasService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('VencerProgramadas');
  private hora: string | null = null;
  private diario: NodeJS.Timeout | null = null;
  private reintento: NodeJS.Timeout | null = null;
  private corriendo = false;
  private ultima: ResultadoPasada | null = null;

  /**
   * Cómo le fue a la última pasada. El job no lo mira: le alcanza con el booleano que
   * devuelve vencerLasPasadas(). Lo mira el comando de mano (vencer-ahora.ts), que tiene
   * que poder salir con código de error cuando no pudo ni leer, porque "no había nada
   * que vencer" y "no se pudo preguntar" se ven igual desde afuera y no son lo mismo.
   */
  get ultimaPasada(): ResultadoPasada | null {
    return this.ultima;
  }

  constructor(@Inject(VacacionesService) private readonly vacaciones: VacacionesService) {}

  private get simular(): boolean {
    return (process.env.VACACIONES_VENCER_SIMULAR ?? '').trim().toLowerCase() === 'true';
  }

  private get tope(): number {
    const v = Number(process.env.VACACIONES_VENCER_TOPE);
    return Number.isInteger(v) && v > 0 ? v : TOPE_POR_DEFECTO;
  }

  onModuleInit(): void {
    this.hora = this.leerHora();
    if (!this.hora) {
      this.log.log('Vencimiento de programadas apagado (sin VACACIONES_VENCER_HORA).');
      return;
    }
    this.programar();
    this.log.log(
      `Vencimiento de programadas: todos los días a las ${this.hora} (La Paz), hasta ${this.tope} por pasada` +
        `${this.simular ? ' — EN SIMULACRO, no escribe nada' : ''}.`,
    );
  }

  onModuleDestroy(): void {
    if (this.diario) clearTimeout(this.diario);
    if (this.reintento) clearTimeout(this.reintento);
  }

  /** HH:MM; vacío lo apaga y "on" usa las 21:00. */
  private leerHora(): string | null {
    const v = (process.env.VACACIONES_VENCER_HORA ?? '').trim();
    if (!v || v.toLowerCase() === 'off') return null;
    if (v.toLowerCase() === 'on') return HORA_POR_DEFECTO;
    if (/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) return v;
    this.log.warn(`VACACIONES_VENCER_HORA="${v}" no es una hora válida: se usa ${HORA_POR_DEFECTO}.`);
    return HORA_POR_DEFECTO;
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

  private async correr(): Promise<void> {
    if (this.corriendo) return;
    this.corriendo = true;
    if (this.reintento) clearTimeout(this.reintento);
    this.reintento = null;
    try {
      const quedan = await this.vencerLasPasadas();
      // Quedó atraso: se vuelve en media hora en vez de esperar a mañana, así el año
      // acumulado se drena en una noche o dos en lugar de una semana.
      if (quedan) {
        this.reintento = setTimeout(() => void this.correr(), REINTENTO_MS);
        this.reintento.unref();
      }
    } catch (e) {
      this.log.warn(`El vencimiento de programadas falló: ${(e as Error)?.message ?? e}`);
    } finally {
      this.corriendo = false;
    }
  }

  /**
   * Una pasada. Devuelve true si llenó el tope, que es cuando probablemente quede más.
   *
   * No lanza por una solicitud suelta: si una falla se registra y se sigue con las otras,
   * porque una fila trabada no puede frenar la barrida entera.
   */
  async vencerLasPasadas(): Promise<boolean> {
    const tope = this.tope;
    let candidatas: Awaited<ReturnType<VacacionesService['programadasVencidasSinAprobar']>>;
    try {
      candidatas = await this.vacaciones.programadasVencidasSinAprobar(tope);
    } catch (e) {
      this.log.warn(`No se pudieron leer las programadas vencidas: ${(e as Error)?.message ?? e}`);
      this.ultima = { leida: false, revisadas: 0, rechazadas: 0, omitidas: 0, fallidas: 0, simulado: 0 };
      return false;
    }

    if (!candidatas.length) {
      this.log.log('No hay programadas vencidas sin aprobar.');
      this.ultima = { leida: true, revisadas: 0, rechazadas: 0, omitidas: 0, fallidas: 0, simulado: 0 };
      return false;
    }

    if (this.simular) {
      const muestra = candidatas.slice(0, 10)
        .map((c) => `${c.solicitudId} (emp ${c.empId}, ${c.estado}, ${c.primera}${c.ultima !== c.primera ? ` a ${c.ultima}` : ''})`)
        .join('; ');
      this.log.log(
        `SIMULACRO: se rechazarían ${candidatas.length} programada(s) vencida(s), de ${candidatas[0].ultima} ` +
          `a ${candidatas[candidatas.length - 1].ultima}. Primeras: ${muestra}`,
      );
      this.ultima = { leida: true, revisadas: candidatas.length, rechazadas: 0, omitidas: 0, fallidas: 0, simulado: candidatas.length };
      return false;
    }

    let rechazadas = 0;
    let omitidas = 0;
    let fallidas = 0;
    for (const c of candidatas) {
      try {
        if ((await this.vacaciones.vencerProgramada(c.solicitudId)) === 'rechazada') rechazadas++;
        else omitidas++;
      } catch (e) {
        fallidas++;
        this.log.warn(`No se pudo vencer la solicitud ${c.solicitudId}: ${(e as Error)?.message ?? e}`);
      }
    }

    this.log.log(
      `Programadas vencidas: ${rechazadas} rechazada(s), ${omitidas} omitida(s) por haber cambiado, ` +
        `${fallidas} con error, sobre ${candidatas.length} revisada(s).`,
    );
    this.ultima = { leida: true, revisadas: candidatas.length, rechazadas, omitidas, fallidas, simulado: 0 };
    // Solo si de verdad avanzó: si todas fallaron, volver en media hora repite el error.
    return candidatas.length === tope && rechazadas > 0;
  }
}
