import { Inject, Injectable, Logger } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';

/**
 * Traduce emp_id a cédula de identidad, para que el Hub reconozca a la persona.
 *
 * El Hub tiene su propio directorio: las personas se dan de alta por CI, con sus
 * contactos y preferencias. En los avisos no van correos ni teléfonos, solo a quién nos
 * referimos; los contactos los carga cada día SincronizarDirectorioService, con
 * `planilla`. Mandando alias + CI el Hub resuelve a la persona aunque todavía no tenga
 * registrado el emp_id, y se queda con el alias para la próxima.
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

  /**
   * La planilla entera, para el directorio del Hub. La cédula, el nombre, el celular y
   * la regional (workCity) salen de R030EncuestadetrabajoDev, la misma fuente de `ciDe`:
   * así la cédula que se carga es la que después llega en cada aviso. El correo sale de
   * OHEM, el maestro de empleados de SAP.
   *
   * Lanza si R030 falla. Si falla OHEM sigue sin correos, y lo dice en `conCorreo`.
   */
  async planilla(): Promise<{ personas: PersonaPlanilla[]; omitidas: number; conCorreo: boolean }> {
    const filas = (await this.db.query('CALL "MINOILDES"."R030EncuestadetrabajoDev"', [], true)) as any[];
    if (!Array.isArray(filas)) throw new Error('R030EncuestadetrabajoDev devolvió un formato inesperado');

    let correos: Map<string, string> | null = null;
    try {
      const filasCorreo = (await this.db.query(
        'SELECT "empID", "email" FROM "BD_MINOIL_PROD"."OHEM" WHERE "email" IS NOT NULL', [], true)) as any[];
      correos = new Map(filasCorreo.map((f) => [String(f?.empID ?? '').trim(), String(f?.email ?? '').trim()]));
    } catch (e) {
      this.log.warn(`No se pudieron leer los correos de OHEM (${(e as Error)?.message ?? e}): se carga sin correos.`);
    }

    const personas: PersonaPlanilla[] = [];
    let omitidas = 0;
    for (const f of filas) {
      const empId = String(f?.empID ?? '').trim();
      const ci = String(f?.ci ?? '').trim();
      const nombre = String(f?.fullName ?? '').replace(/\s+/g, ' ').trim();
      // Como en el mapa de `ciDe`: sin emp_id, cédula o nombre no hay a quién cargar.
      if (!empId || ci.length < 3 || !nombre) {
        omitidas++;
        continue;
      }
      const celular = String(f?.mobile ?? '').trim();
      const correo = correos?.get(empId) ?? '';
      // El Hub admite hasta 100 caracteres; una ciudad nunca llega, pero un dato raro no debe frenar a la persona.
      const regional = String(f?.workCity ?? '').replace(/\s+/g, ' ').trim().slice(0, 100);
      personas.push({
        empId, ci, nombre,
        ...(celular ? { celular } : {}),
        ...(correo ? { correo } : {}),
        ...(regional ? { regional } : {}),
      });
    }
    return { personas, omitidas, conCorreo: correos !== null };
  }
}

/** Una persona de la planilla de SAP. Los contactos vacíos no vienen. */
export interface PersonaPlanilla {
  empId: string;
  ci: string;
  nombre: string;
  celular?: string;
  correo?: string;
  /** Ciudad donde trabaja (workCity), por ejemplo LA PAZ. En el Hub decide quién recibe copia de sus avisos. */
  regional?: string;
}
