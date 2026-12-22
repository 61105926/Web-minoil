import { Inject, Injectable, Logger } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';

/**
 * Traduce emp_id a cédula de identidad, para que el Hub reconozca a la persona.
 *
 * El Hub tiene su propio directorio: las personas se dan de alta por CI, con sus
 * contactos y preferencias. Nosotros no mandamos correos ni teléfonos, solo decimos
 * a quién nos referimos. Mandando alias + CI el Hub resuelve a la persona aunque
 * todavía no tenga registrado el emp_id, y se queda con el alias para la próxima.
 *
 * La fuente es R030EncuestadetrabajoDev, el mismo procedimiento del que ya salen los
 * empleados para Permisos y para la encuesta de clima: devuelve empID y ci juntos.
 */
@Injectable()
export class DirectorioSapService {
  private readonly log = new Logger('DirectorioSap');

  /** Un procedimiento para toda la planilla: se cachea el mapa entero, no fila por fila. */
  private cache: { mapa: Map<string, string>; vence: number } | null = null;

  private static readonly CACHE_MS = 30 * 60 * 1000;

  constructor(@Inject(DatabaseService) private readonly db: DatabaseService) {}

  /**
   * CI del empleado, o undefined si no se pudo averiguar.
   *
   * Nunca lanza: sin CI el evento sale igual, solo con el alias. Si el Hub ya conoce
   * el emp_id lo resuelve igual, y si no, el aviso queda asentado como no entregable,
   * que es mejor que frenar una aprobación de vacaciones.
   */
  async ciDe(empId: string | number): Promise<string | undefined> {
    try {
      const mapa = await this.mapa();
      return mapa.get(String(empId));
    } catch (e) {
      this.log.warn(`No se pudo resolver la CI de ${empId}: ${(e as Error)?.message ?? e}`);
      return undefined;
    }
  }

  private async mapa(): Promise<Map<string, string>> {
    if (this.cache && this.cache.vence > Date.now()) return this.cache.mapa;

    const filas = (await this.db.query('CALL "MINOILDES"."R030EncuestadetrabajoDev"', [], true)) as any[];
    const mapa = new Map<string, string>();
    for (const f of Array.isArray(filas) ? filas : []) {
      const empId = String(f?.empID ?? '').trim();
      const ci = String(f?.ci ?? '').trim();
      // La CI del Hub exige 3 caracteres: una más corta es basura de carga, no una CI.
      if (empId && ci.length >= 3) mapa.set(empId, ci);
    }

    this.cache = { mapa, vence: Date.now() + DirectorioSapService.CACHE_MS };
    return mapa;
  }
}
