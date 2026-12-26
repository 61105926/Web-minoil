import { Injectable, Logger } from '@nestjs/common';
import { mkdir, readFile, rename, writeFile } from 'fs/promises';
import { dirname, join } from 'path';

/** Los interruptores que el panel de administración puede prender y apagar. */
export const CAMPOS = ['programmedVacationsEnabled', 'aCuentaEnabled', 'solicitadasEnabled'] as const;
export type Campo = (typeof CAMPOS)[number];

export type ConfigVacaciones = {
  programmedVacationsEnabled: boolean;
  aCuentaEnabled: boolean;
  solicitadasEnabled: boolean;
  lastUpdated: string;
  updatedBy?: string;
};

/**
 * Los tres prendidos. Es el estado con el que venía el bot el 23/12/2026, y se conserva
 * para que mudar de servicio no le cambie el comportamiento a nadie.
 */
const POR_DEFECTO: Omit<ConfigVacaciones, 'lastUpdated'> = {
  programmedVacationsEnabled: true,
  aCuentaEnabled: true,
  solicitadasEnabled: true,
};

/**
 * Dónde se guarda. Por defecto, dentro de /app/logs, que es el único directorio del
 * contenedor montado como volumen: en cualquier otro lado el archivo se perdería en el
 * próximo despliegue y la configuración volvería sola a los valores por defecto, sin que
 * nadie se entere. El nombre de la carpeta queda feo, pero es el que persiste.
 */
const archivoPorDefecto = () => join(process.cwd(), 'logs', 'vacation-settings.json');

const esBooleano = (v: unknown): v is boolean => typeof v === 'boolean';

@Injectable()
export class VacationConfigService {
  private readonly log = new Logger('VacationConfig');

  private get archivo(): string {
    return (process.env.VACACIONES_CONFIG_FILE ?? '').trim() || archivoPorDefecto();
  }

  /**
   * Lee la configuración. Si el archivo no está o está ilegible devuelve los valores por
   * defecto en vez de fallar: que el panel no pueda dibujarse es peor que mostrar los
   * valores de fábrica, y la primera escritura lo deja creado.
   */
  async leer(): Promise<ConfigVacaciones> {
    try {
      const crudo = JSON.parse(await readFile(this.archivo, 'utf-8')) as Partial<ConfigVacaciones>;
      return {
        // Campo por campo, y no un spread: así un archivo viejo al que le falta una clave
        // (solicitadasEnabled se agregó después) no deja el campo en undefined, que en el
        // panel se vería como apagado sin estarlo.
        programmedVacationsEnabled: esBooleano(crudo.programmedVacationsEnabled)
          ? crudo.programmedVacationsEnabled
          : POR_DEFECTO.programmedVacationsEnabled,
        aCuentaEnabled: esBooleano(crudo.aCuentaEnabled) ? crudo.aCuentaEnabled : POR_DEFECTO.aCuentaEnabled,
        solicitadasEnabled: esBooleano(crudo.solicitadasEnabled)
          ? crudo.solicitadasEnabled
          : POR_DEFECTO.solicitadasEnabled,
        lastUpdated: typeof crudo.lastUpdated === 'string' ? crudo.lastUpdated : new Date().toISOString(),
        ...(typeof crudo.updatedBy === 'string' ? { updatedBy: crudo.updatedBy } : {}),
      };
    } catch (e) {
      const err = e as NodeJS.ErrnoException;
      if (err?.code !== 'ENOENT') {
        this.log.warn(`No se pudo leer ${this.archivo}: ${err?.message ?? e}. Se usan los valores por defecto.`);
      }
      return { ...POR_DEFECTO, lastUpdated: new Date().toISOString() };
    }
  }

  /** Guarda los campos que vengan, deja el resto como estaba y sella la fecha. */
  async guardar(parche: Partial<Omit<ConfigVacaciones, 'lastUpdated'>>): Promise<ConfigVacaciones> {
    const actual = await this.leer();
    const nueva: ConfigVacaciones = {
      ...actual,
      ...parche,
      lastUpdated: new Date().toISOString(),
    };

    await mkdir(dirname(this.archivo), { recursive: true });
    // Escritura a un temporal y rename: el rename es atómico, así que una caída a mitad
    // deja el archivo anterior entero en vez de uno truncado que no parsea.
    const temporal = `${this.archivo}.tmp`;
    await writeFile(temporal, JSON.stringify(nueva, null, 2), 'utf-8');
    await rename(temporal, this.archivo);

    this.log.log(
      `Configuración de vacaciones actualizada por ${nueva.updatedBy ?? 'desconocido'}: ` +
        `programadas=${nueva.programmedVacationsEnabled}, aCuenta=${nueva.aCuentaEnabled}, ` +
        `solicitadas=${nueva.solicitadasEnabled}.`,
    );
    return nueva;
  }

  /**
   * Da vuelta un interruptor.
   *
   * Prender "programadas" apaga "a cuenta" y al revés: son dos maneras incompatibles de
   * descontar el saldo y tener las dos a la vez deja a la gente pidiendo por un camino y
   * descontando por el otro. Apagar uno no prende el otro a propósito, porque dejar los
   * dos apagados es una situación válida (nadie pide vacaciones por el sistema).
   */
  async alternar(campo: Campo, actualizadoPor?: string): Promise<ConfigVacaciones> {
    const actual = await this.leer();
    const nuevoValor = !actual[campo];
    const parche: Partial<Omit<ConfigVacaciones, 'lastUpdated'>> = { [campo]: nuevoValor };
    if (actualizadoPor) parche.updatedBy = actualizadoPor;

    if (nuevoValor) {
      if (campo === 'aCuentaEnabled') parche.programmedVacationsEnabled = false;
      if (campo === 'programmedVacationsEnabled') parche.aCuentaEnabled = false;
    }

    return this.guardar(parche);
  }
}
