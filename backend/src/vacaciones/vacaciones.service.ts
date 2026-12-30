import {
  BadRequestException, ConflictException, HttpException, Inject, Injectable, Logger,
  NotFoundException, type OnModuleDestroy, ServiceUnavailableException, UnprocessableEntityException,
} from '@nestjs/common';
import { createHash } from 'crypto';
import { DatabaseService } from '../database/database.service';
import { NotificacionesService } from '../notificaciones/notificaciones.service';
import type { TipoEvento } from '../notificaciones/notificaciones.types';
import { sumarDias, toIsoDate } from './fechas';
import { detalleDesdeFechas, renderVacacionPdf, type SolicitudVacacion, vacacionLogo } from './vacacion-pdf';

/** Sigue saliendo de acá: lo importan otros módulos y las pruebas. */
export { toIsoDate };

type Row = Record<string, any>;
type Body = Record<string, any>;

/**
 * PRE-APROBADO se retiró del flujo: ya no se puede poner. Las solicitudes viejas que
 * quedaron en ese estado se siguen leyendo y se tratan como pendientes, así que no
 * desaparecen de la bandeja ni hay que migrarlas.
 */
/**
 * ELIMINADO es la cancelación del empleado: saca la solicitud de su lista sin borrar la
 * fila, así queda el rastro de que existió y se puede volver atrás.
 *
 * Nunca toca "@PLVCH". La boleta de SAP recién se crea al aprobar, y cancelar solo se
 * ofrece sobre solicitudes sin aprobar, así que no hay fila en SAP que borrar. Si alguna
 * vez se habilita cancelar una aprobada, hay que anular la boleta aparte: esto no lo hace.
 */
const ESTADOS = ['APROBADO', 'RECHAZADO', 'ELIMINADO'];
/** @PLVCH guarda el estado en una letra. */
const SAP_ESTADOS: Record<string, string> = { APROBADO: 'A', RECHAZADO: 'R' };
/** Columnas de texto: las únicas en las que HANA rechaza un valor largo con el código 274. */
const TIPOS_TEXTO = new Set(['NVARCHAR', 'VARCHAR', 'NCHAR', 'CHAR', 'ALPHANUM', 'SHORTTEXT']);
/**
 * Largo de U_COMMENT si no se puede leer de SYS.TABLE_COLUMNS: 254 es lo máximo que
 * admite un campo de texto de SAP Business One.
 */
const MAX_COMMENT_SAP = 254;
/** Tope del OR de fechas contra U_COMMENT: dos meses de vacación es más que de sobra. */
const MAX_FECHAS_SAP = 62;
/** HANA: clave única violada. Acá significa que otro insert se llevó el Code primero. */
const HANA_CLAVE_DUPLICADA = 301;
/** Intentos de conseguir un Code libre en @PLVCH antes de darse por vencido. */
const INTENTOS_CODE = 5;
/** Mover una solicitud a estos estados la encamina a emitir boleta en SAP. */
const ESTADOS_QUE_APRUEBAN = ['APROBADO'];
/**
 * Lo que la jefatura todavía tiene que aprobar, como lo muestra su panel. Las nuevas
 * entran en PROCESO; PRE-APROBADO y PREAPROBADO son de antes y siguen pendientes.
 */
const ESTADOS_SIN_APROBAR = ['PROCESO', 'PENDIENTE', 'PRE-APROBADO', 'PREAPROBADO'];
/**
 * Aviso del día anterior: dos días sin aprobar de la misma persona van en el mismo aviso
 * si entre uno y otro no pasan más de estos días.
 */
const SEPARACION_EN_UN_AVISO = 7;
/** Y hasta cuántos días después del primero se mira: dos meses es más que cualquier vacación. */
const VENTANA_VACACION = 62;

/** Un día de vacación de una persona, para el aviso del día anterior. */
type DiaDeVacacion = { aprobado: boolean; pendientes: number[]; turnos: Set<string> };

/** Hoy en La Paz, como AAAA-MM-DD. Un solo criterio para todas las guardas. */
const hoyLaPaz = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/La_Paz' });

const dmy = (iso: string) => iso.split('-').reverse().join('/');
const SAP_DATE_FIELDS = ['FECHA', 'FROMDATE', 'TODATE', 'FROMDATE1', 'TODATE1', 'FROMDATE2', 'TODATE2',
  'FROMDATE3', 'TODATE3', 'FROMDATE4', 'TODATE4'];

const isBlank = (value: unknown) => value === undefined || value === null || String(value).trim() === '';
const optional = (value: unknown) => (isBlank(value) ? null : value);

/** Exige un texto (o número) no vacío y de largo acotado. */
function text(value: unknown, field: string, max = 200): string {
  if (isBlank(value) || !['string', 'number'].includes(typeof value) || String(value).length > max) {
    throw new BadRequestException(`El campo ${field} es obligatorio (máximo ${max} caracteres).`);
  }
  return String(value).trim();
}

function integer(value: unknown, field: string): number {
  if (!/^\d{1,10}$/.test(String(value ?? '').trim())) {
    throw new BadRequestException(`El campo ${field} debe ser un número entero.`);
  }
  return Number(value);
}

/**
 * Agrupa fechas consecutivas en periodos, como espera @PLVCH / el reporte R-300.
 * Devuelve a lo sumo 4 periodos; si hubiera más, SAP no tiene dónde ponerlos y la
 * convención existente es registrar uno solo de la primera a la última fecha.
 *
 * `colapsado` avisa de ese caso: la boleta pasa a leerse como un tramo corrido que
 * no se corresponde con los días reales, así que quien llame debe decidir qué hacer.
 */
export function periodosSap(fechasIso: string[]): { periodos: { desde: string; hasta: string; dias: number }[]; colapsado: boolean } {
  const fechas = [...new Set(fechasIso)].sort();
  if (!fechas.length) return { periodos: [], colapsado: false };

  const DIA_MS = 86400000;
  const ultimo = <T>(arr: T[]): T | undefined => arr[arr.length - 1];
  const tramos: string[][] = [];
  for (const fecha of fechas) {
    const tramo = ultimo(tramos);
    const previa = tramo && ultimo(tramo);
    const consecutiva = previa
      && Date.parse(`${fecha}T12:00:00Z`) - Date.parse(`${previa}T12:00:00Z`) === DIA_MS;
    if (consecutiva && tramo) tramo.push(fecha);
    else tramos.push([fecha]);
  }

  const fin = ultimo(fechas) as string;
  if (tramos.length > 4) {
    return { periodos: [{ desde: fechas[0], hasta: fin, dias: fechas.length }], colapsado: true };
  }
  return {
    periodos: tramos.map((t) => ({ desde: t[0], hasta: ultimo(t) as string, dias: t.length })),
    colapsado: false,
  };
}

type Turno = 'COMPLETO' | 'MAÑANA' | 'TARDE';
/** Un día de vacación tal como lo guarda U_COMMENT: la fecha en DD-MM-AAAA y su turno. */
export type DiaComment = { ddmm: string; turno: Turno };

const FECHA_DDMM = /\d{2}-\d{2}-\d{4}/g;
const TURNO_CORTO: Record<Turno, string> = { COMPLETO: '', MAÑANA: ' (mañana)', TARDE: ' (tarde)' };
const ITEM_CORTO = String.raw`\d{2}(?: al \d{2})?(?: \((?:mañana|tarde)\))?`;
const GRUPO_CORTO = String.raw`${ITEM_CORTO}(?:, ${ITEM_CORTO})*\/\d{2}\/\d{4}`;
const COMMENT_CORTO = new RegExp(String.raw`^(${GRUPO_CORTO}(?:; ${GRUPO_CORTO})*)(?: \| ([\s\S]*))?$`);

/**
 * Lee U_COMMENT en cualquiera de sus dos formatos:
 *
 * - largo, el que arma la app al aprobar: `texto libre, 10-11-2026: COMPLETO, 11-11-2026: TARDE`.
 *   Son ~22 caracteres por día, y la columna se llena con unos 11 días.
 * - corto, el que se guarda solo cuando el largo no entra en la columna:
 *   `10 al 14, 17 (tarde)/11/2026; 01 al 03/12/2026 | texto libre`. Días del mismo mes
 *   juntos, los seguidos como rango y el turno solo si no es completo.
 *
 * null si trae fechas en una forma que no se reconoce: quien llame deja el texto como está.
 */
export function leerComment(comment: unknown): { dias: DiaComment[]; texto: string; corto: boolean } | null {
  const raw = String(comment ?? '').trim();
  const corto = raw.match(COMMENT_CORTO);
  if (corto) {
    const dias: DiaComment[] = [];
    for (const grupo of corto[1].split('; ')) {
      const [, items, mes, anio] = grupo.match(/^(.*)\/(\d{2})\/(\d{4})$/) as RegExpMatchArray;
      for (const item of items.split(', ')) {
        const [, desde, hasta, turno] = item.match(/^(\d{2})(?: al (\d{2}))?(?: \((mañana|tarde)\))?$/) as RegExpMatchArray;
        for (let d = Number(desde); d <= Number(hasta ?? desde); d++) {
          dias.push({ ddmm: `${String(d).padStart(2, '0')}-${mes}-${anio}`, turno: (turno?.toUpperCase() ?? 'COMPLETO') as Turno });
        }
      }
    }
    return { dias, texto: corto[2] ?? '', corto: true };
  }

  const dias: DiaComment[] = [];
  const texto: string[] = [];
  for (const parte of raw ? raw.split(', ') : []) {
    const dia = parte.match(/^(\d{2}-\d{2}-\d{4})(?::\s*(COMPLETO|MAÑANA|TARDE))?$/i);
    if (dia) dias.push({ ddmm: dia[1], turno: (dia[2]?.toUpperCase() ?? 'COMPLETO') as Turno });
    else if (parte.match(FECHA_DDMM)) return null;
    else texto.push(parte);
  }
  return { dias, texto: texto.join(', '), corto: false };
}

/** Arma U_COMMENT en el formato corto (ver leerComment). Sin días, devuelve el texto tal cual. */
export function escribirComment(dias: DiaComment[], texto: string): string {
  const iso = (ddmm: string) => ddmm.split('-').reverse().join('-');
  const unicos = [...new Map(dias.map((d) => [d.ddmm, d])).values()].sort((a, b) => iso(a.ddmm).localeCompare(iso(b.ddmm)));

  const grupos: { mes: string; items: string[] }[] = [];
  let tramo: { dia: number; hasta: number; turno: Turno } | null = null;
  const cerrar = () => {
    if (!tramo) return;
    const dd = (n: number) => String(n).padStart(2, '0');
    grupos[grupos.length - 1].items.push(
      `${dd(tramo.dia)}${tramo.hasta > tramo.dia ? ` al ${dd(tramo.hasta)}` : ''}${TURNO_CORTO[tramo.turno]}`);
    tramo = null;
  };
  for (const { ddmm, turno } of unicos) {
    const mes = ddmm.slice(3); // MM-AAAA
    const dia = Number(ddmm.slice(0, 2));
    if (grupos[grupos.length - 1]?.mes !== mes) {
      cerrar();
      grupos.push({ mes, items: [] });
    }
    if (tramo && tramo.turno === turno && tramo.hasta === dia - 1) tramo.hasta = dia;
    else {
      cerrar();
      tramo = { dia, hasta: dia, turno };
    }
  }
  cerrar();

  const fechas = grupos.map((g) => `${g.items.join(', ')}/${g.mes.replace('-', '/')}`).join('; ');
  if (!fechas) return texto;
  return texto ? `${fechas} | ${texto}` : fechas;
}

/** Separa listas que HANA devuelve concatenadas en una sola columna. */
const splitList = (value: unknown, separator: string) =>
  String(value ?? '').split(separator).map((item) => item.trim());

/** Tope de avisos a reemplazantes por solicitud. */
const MAX_REEMPLAZOS = 10;
/** El Hub admite hasta 62 fechas por aviso. */
const MAX_FECHAS_AVISO = 62;
/**
 * Cuánto se espera sin otra aprobación (o rechazo) de la misma persona para avisar todo
 * junto. Las programadas se guardan como una solicitud por día y la jefatura las aprueba
 * de a muchas: sin esto, aprobar 15 días le mandaría 15 avisos con 15 boletas.
 */
const AGRUPAR_MS = 10_000;
/** Y lo más que se espera desde la primera, aunque sigan llegando. */
const AGRUPAR_MAX_MS = 60_000;

type TipoResuelta = 'rrhh.vacaciones.aprobada' | 'rrhh.vacaciones.rechazada';

/** Lo que el aviso necesita de una solicitud, leído justo después de cambiarle el estado. */
type ContextoAviso = {
  empId: string;
  tipoSolicitud: string | null;
  fechas: string[];
  dias: number;
  fechaSolicitud: string | null;
  turnos: { fecha: unknown; turno: unknown }[];
};

/** Lo que eligió la jefatura en el panel al aprobar: nadie, o quiénes la reemplazan. */
type SeleccionReemplazo = { sinReemplazo: boolean; ids: string[] };
const SIN_SELECCION: SeleccionReemplazo = { sinReemplazo: false, ids: [] };

/**
 * Lee la elección de reemplazantes que manda el panel (REEMPLAZOS_EMPIDS y SIN_REEMPLAZO).
 * No rechaza nada: es un dato para el aviso, y un formato raro no puede frenar una
 * aprobación. Lo que no parece un código se descarta.
 */
function seleccionDeReemplazo(body: Body): SeleccionReemplazo {
  const sinReemplazo = body.SIN_REEMPLAZO === true || body.SIN_REEMPLAZO === 'true';
  const lista: unknown[] = Array.isArray(body.REEMPLAZOS_EMPIDS) ? body.REEMPLAZOS_EMPIDS : [];
  const ids = lista
    .filter((v) => typeof v === 'string' || typeof v === 'number')
    .map((v) => String(v).trim())
    .filter((v) => /^[\w-]{1,20}$/.test(v));
  return { sinReemplazo, ids: [...new Set(ids)].slice(0, MAX_REEMPLAZOS) };
}

/** La elección de un grupo: los elegidos en cualquiera, y "sin reemplazo" solo si nadie eligió. */
function unirSelecciones(lista: SeleccionReemplazo[]): SeleccionReemplazo {
  const ids = [...new Set(lista.flatMap((s) => s.ids))].slice(0, MAX_REEMPLAZOS);
  return { ids, sinReemplazo: !ids.length && lista.some((s) => s.sinReemplazo) };
}

/** Un nombre para comparar: sin tildes, sin espacios de más y en mayúsculas. */
const claveNombre = (v: unknown) =>
  String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toUpperCase();

/**
 * Pasa la elección del panel a códigos de empleado confirmados.
 *
 * El panel mezcla códigos reales con el número de orden de la lista de EMP_INFO_BASICO
 * (1, 2, ...), que no trae códigos: un "2" puede no ser nadie, o ser otra persona. Así que
 * solo vale un código que esté entre los reemplazantes conocidos del titular, y un número
 * de orden se traduce por el nombre, si coincide con uno solo de ellos.
 */
export function confirmarReemplazos(
  elegidos: string[],
  conocidos: { empId: string; nombre: string }[],
  porOrden: { id?: unknown; name?: unknown }[],
): string[] {
  const confirmados = new Set<string>();
  for (const id of elegidos) {
    if (conocidos.some((c) => c.empId === id)) {
      confirmados.add(id);
      continue;
    }
    const nombre = claveNombre(porOrden.find((r) => String(r.id) === id)?.name);
    if (!nombre) continue;
    const mismos = new Set(conocidos.filter((c) => claveNombre(c.nombre) === nombre).map((c) => c.empId));
    if (mismos.size === 1) confirmados.add([...mismos][0]);
  }
  return [...confirmados];
}

@Injectable()
export class VacacionesService implements OnModuleDestroy {
  private readonly log = new Logger('Vacaciones');

  /** Avisos de aprobada o rechazada que esperan a juntarse, por tipo y persona. */
  private readonly avisosEnEspera = new Map<string, {
    tipo: TipoResuelta;
    empId: string;
    solicitudes: { idSolicitud: number; ctx: ContextoAviso; comentario: string; seleccion: SeleccionReemplazo }[];
    desde: number;
    timer?: NodeJS.Timeout;
  }>();

  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    private readonly notificaciones: NotificacionesService,
  ) {}

  private async query(sql: string, params: unknown[], label: string): Promise<Row[]> {
    try {
      const rows: unknown = await this.db.query(sql, params, true);
      // Un CALL/UPDATE sin conjunto de resultados devuelve un número (filas afectadas), no un arreglo:
      // no es un error (p. ej. VAC_ACTUALIZAR_ESTADO).
      return Array.isArray(rows) ? rows : [];
    } catch (error: any) {
      // No registrar parámetros: contienen datos personales.
      console.error(`[VACACIONES] Falló ${label}; código HANA: ${error.code ?? 'no disponible'}`);
      throw new ServiceUnavailableException('No se pudo completar la operación de vacaciones. Contacta al administrador.');
    }
  }

  async recomendarReemplazante(empId: unknown) {
    const id = text(empId, 'empId', 20);
    const reemplazantes = await this.query('CALL "MINOILDES"."RH__API_RecomendarReemplazante"(?)', [id],
      'RH__API_RecomendarReemplazante');
    return { empId: id, reemplazantes };
  }

  async getEmpleadoData(empId: unknown) {
    const rows = await this.query('CALL "MINOILDES"."EMP_INFO_BASICO"(?)', [text(empId, 'emp_id', 20)],
      'EMP_INFO_BASICO');
    if (!rows.length) return [];
    const row = rows[0];

    const names = splitList(row.ReemplazosNombres, ', ');
    const cargos = splitList(row.ReemplazosCargos, ', ');
    const phones = splitList(row.ReemplazosPhones, ', ');
    const types = splitList(row.ReemplazosTipo, ', ');
    const replacements = names.flatMap((name, i) => (name
      ? [{ id: i + 1, name, cargo: cargos[i] ?? '', phone: phones[i] ?? '', type: types[i] ?? '' }]
      : []));

    return [{
      ...this.empleadoBase(row),
      departamento: row.Departamento,
      vacation: this.vacation(row),
      manager: this.manager(row),
      replacements,
    }];
  }

  async getEmpleadoVacationData(mobile: unknown) {
    const rows = await this.query('CALL "MINOILDES"."RRHH_Detail_Vacation"(?)', [text(mobile, 'mobile', 30)],
      'RRHH_Detail_Vacation');
    if (!rows.length) return [];
    const row = rows[0];
    return [{
      ...this.empleadoBase(row),
      vacation: this.vacation(row),
      manager: this.manager(row),
      replacements: rows.filter((r) => r.ReemplazoID).map((r) => ({
        id: r.ReemplazoID, name: r.ReemplazoNombre, cargo: r.ReemplazoCargo,
        phone: r.ReemplazoPhone, type: r.TipoReemplazo,
      })),
    }];
  }

  private empleadoBase(row: Row) {
    return {
      empID: row.EmpleadoID, fullName: row.EmpleadoNombre, phone: row.EmpleadoPhone,
      cargo: row.EmpleadoCargo, regional: row.EmpleadoRegional, fechaIngreso: row.FechaIngreso,
    };
  }

  private vacation(row: Row) {
    return { years: row.Anios, total: row.TotalVacacion, taken: row.Tomados, available: row.Disponible };
  }

  private manager(row: Row) {
    return { id_manager: row.ManagerID, name: row.ManagerNombre, phone: row.ManagerPhone };
  }

  async actualizarEstado(body: Body) {
    const idSolicitud = integer(body.id_solicitud, 'id_solicitud');
    const estado = String(body.estado ?? '');
    if (!ESTADOS.includes(estado)) {
      throw new BadRequestException(`El estado debe ser uno de: ${ESTADOS.join(', ')}.`);
    }
    const comentario = isBlank(body.comentario) ? '' : String(body.comentario);
    if (comentario.length > 200) throw new BadRequestException('El comentario admite máximo 200 caracteres.');

    // Solo al aprobar: a quién eligió la jefatura como reemplazo, para avisarle.
    const seleccion = estado === 'APROBADO' ? seleccionDeReemplazo(body) : SIN_SELECCION;

    if (ESTADOS_QUE_APRUEBAN.includes(estado)) await this.verificarNoVencida(idSolicitud);
    // ELIMINADO va con la misma guarda que RECHAZADO: la ruta es pública, y sacar de la
    // lista una aprobada cuyos días ya se gozaron dejaría el R-300 diciendo que nunca se
    // tomaron. Desde el botón no puede pasar (solo aparece sobre las no aprobadas).
    if (estado === 'RECHAZADO' || estado === 'ELIMINADO') await this.verificarRechazable(idSolicitud);

    // Rechazar algo aprobado no termina en MINOILDES: en @PLVCH quedó una boleta viva que
    // hay que anular. Se hace acá y SAP va primero, igual que en rechazoParcial, así un
    // fallo no guarda nada y el jefe ve el error en vez de un cambio a medias.
    const sap = estado === 'RECHAZADO' || estado === 'ELIMINADO'
      ? await this.anularBoletaDeSolicitud(idSolicitud)
      : null;

    await this.query('CALL "MINOILDES"."VAC_ACTUALIZAR_ESTADO"(?, ?, ?)', [idSolicitud, estado, comentario],
      'VAC_ACTUALIZAR_ESTADO');

    // Después del cambio, nunca antes: el aviso cuenta un hecho, no una intención.
    await this.derivarCambioDeEstado(idSolicitud, estado, comentario, seleccion);

    return {
      success: true,
      message: 'Solicitud actualizada correctamente',
      data: { id_solicitud: idSolicitud, estado },
      ...(sap ? { sap } : {}),
      ...(sap?.advertencia ? { advertencia: sap.advertencia } : {}),
    };
  }

  /**
   * Anula en SAP la boleta de una solicitud que se está rechazando, reemitiéndola con los
   * días que nadie rechazó. Devuelve null cuando no había nada que anular.
   *
   * Por qué lo decide el backend y no la pantalla. Hasta ahora cada vista miraba el estado
   * que tenía en memoria para saber si llamar a /vacaciones/sap/estado, y si la llamada
   * fallaba el aviso moría en un toast: cerrando la pestaña no quedaba rastro. Peor, tres
   * de las seis pantallas que rechazan ni siquiera lo intentaban. De ahí salieron las
   * boletas vivas en SAP sobre días que acá figuran rechazados (29/12/2026, empleados 127
   * y 90, y las dos de 182). Acá el estado se lee de la base y el fallo corta la operación.
   *
   * Se exige que la solicitud esté APROBADA, y no se busca la boleta por fecha a secas, a
   * propósito: @PLVCH no guarda ID_SOLICITUD, así que lo único que la liga a la solicitud
   * son las fechas de U_COMMENT. Si alguien cancela una solicitud pendiente cuyos días
   * coinciden con los de otra ya aprobada, la boleta que aparece es la de la aprobada, y
   * anularla sería sacarle al empleado días que sí tiene concedidos.
   */
  private async anularBoletaDeSolicitud(idSolicitud: number) {
    const [solicitud] = await this.query(
      'SELECT "EMP_ID", "ESTADO" FROM "MINOILDES"."VAC_SOLICITUD" WHERE "ID_SOLICITUD" = ?',
      [idSolicitud], 'VAC_SOLICITUD');
    // Que la inexistencia la resuelva el procedimiento, como viene haciendo.
    if (!solicitud) return null;
    // Sin aprobación no hay boleta: la fila de @PLVCH se escribe recién al aprobar.
    if (String(solicitud.ESTADO ?? '').toUpperCase() !== 'APROBADO') return null;

    const { fechas } = await this.fechasDeSolicitud(idSolicitud);
    if (!fechas.length) return null;

    // Sin empleado no hay forma de buscar la boleta, y seguir sería volver al problema de
    // antes: el rechazo guardado acá y la boleta viva allá. Mejor frenar y decirlo.
    const empId = Number(solicitud.EMP_ID);
    if (!Number.isInteger(empId)) {
      throw new HttpException({
        success: false,
        message: `La solicitud ${idSolicitud} está aprobada pero no tiene un EMP_ID legible ` +
          `("${solicitud.EMP_ID}"), así que no se puede ubicar su boleta en SAP. El rechazo no se ` +
          'guardó: si se guardara, la boleta quedaría viva sobre días que figuran rechazados.',
      }, 502);
    }
    const rechazadasDdmm = new Set(fechas.map((iso) => iso.split('-').reverse().join('-')));
    const filtro = this.filtroFechasComment([...rechazadasDdmm]);

    // Solo las vivas: una ya anulada no se anula dos veces, y reemitirla duplicaría días.
    const vivas = this.conFechas(await this.query(
      `SELECT * FROM "BD_MINOIL_PROD"."@PLVCH"
       WHERE "U_EMPID" = ? AND ("U_ESTADO" IS NULL OR "U_ESTADO" <> 'R')
       AND ${filtro.sql}
       ORDER BY "Code"`,
      [empId, ...filtro.params], 'localizar boletas @PLVCH'), [...rechazadasDdmm]);

    // No encontrar ninguna es una respuesta, no un silencio: si la consulta hubiera
    // fallado, this.query levanta y el rechazo no se guarda.
    if (!vivas.length) {
      this.log.warn(
        `La solicitud ${idSolicitud} figura aprobada pero no tiene boleta viva en @PLVCH ` +
        `(empleado ${empId}, ${fechas.join(', ')}). Se rechaza igual: no hay nada que anular.`);
      return null;
    }

    this.verificarBoletaRechazable(vivas);

    const anuladas: string[] = [];
    const nuevas: string[] = [];
    let colapsado = false;
    // De a una: reemitir es anular y volver a insertar, así que cada boleta parte del
    // resultado de la anterior. En paralelo se pisaban por el Code.
    for (const boleta of vivas) {
      const r = await this.reemitirBoleta(boleta, rechazadasDdmm);
      anuladas.push(r.anulada);
      if (r.nueva) nuevas.push(r.nueva);
      if (r.colapsado) colapsado = true;
    }

    const advertencia = colapsado
      ? 'Los días que quedan vigentes forman más de 4 tramos y SAP solo admite 4: la boleta nueva ' +
        'se emitió como un rango corrido de la primera a la última fecha. El total de días es ' +
        'correcto, pero el detalle del R-300 no lo refleja. Conviene revisarla.'
      : nuevas.length
        ? `La boleta cubría días que siguen vigentes, así que se reemitió. Nuevo N°: ${nuevas.join(', ')}.`
        : null;

    this.log.log(`Solicitud ${idSolicitud}: anuladas en SAP ${anuladas.join(', ')}` +
      (nuevas.length ? `; reemitidas como ${nuevas.join(', ')}` : ''));

    return { anuladas, nuevas, colapsado, advertencia };
  }

  /**
   * Impide aprobar o preaprobar una solicitud cuyos días ya pasaron.
   *
   * La boleta de @PLVCH alimenta el R-300, así que aprobar tarde la dejaría
   * con fecha vieja. Rechazar sí se permite: es la única forma que tiene la
   * jefatura de limpiar las pendientes que quedaron de campañas anteriores.
   *
   * Basta un día vencido para frenar toda la solicitud, porque la boleta se
   * emite entera y no hay manera de aprobar solo los días que siguen vigentes.
   */
  private async verificarNoVencida(idSolicitud: number) {
    const { fechas, vencidas } = await this.fechasDeSolicitud(idSolicitud);
    // Sin fechas reconocibles no se bloquea: antes dejar pasar que trabar a la jefatura.
    if (!fechas.length) return;
    if (!vencidas.length) return;

    const rango = fechas.length > 1 ? `${dmy(fechas[0])} a ${dmy(fechas[fechas.length - 1])}` : dmy(fechas[0]);
    const porque = vencidas.length === fechas.length
      ? `${fechas.length === 1 ? 'Su fecha ya pasó' : 'Todas sus fechas ya pasaron'} (${rango}).`
      : `${vencidas.length} de sus ${fechas.length} días ya pasaron (desde ${dmy(vencidas[0])}), ` +
        'y la boleta de SAP se emite entera.';

    throw new BadRequestException(
      `No se puede aprobar la solicitud ${idSolicitud}: está vencida. ` +
      `${porque} Si todavía quedan días por venir, rechazala para que el empleado los vuelva a solicitar.`,
    );
  }

  /**
   * Datos que el evento necesita de la solicitud. null cuando no existe.
   *
   * No se busca el nombre ni el contacto: el Hub tiene su propio directorio de
   * personas y nosotros solo decimos a quién nos referimos. TOTAL_DIAS sale de la
   * base y no de contar fechas, porque hay medios días.
   */
  private async contextoDeNotificacion(idSolicitud: number): Promise<ContextoAviso | null> {
    const [fila] = await this.query(
      `SELECT "EMP_ID", "TIPO", "TOTAL_DIAS", "FECHA_SOLICITUD" FROM "MINOILDES"."VAC_SOLICITUD"
       WHERE "ID_SOLICITUD" = ?`,
      [idSolicitud], 'contexto de notificación');
    if (!fila) return null;

    const { fechas, filas } = await this.fechasDeSolicitud(idSolicitud);
    if (!fechas.length) return null;

    const dias = Number(fila.TOTAL_DIAS);
    return {
      empId: String(fila.EMP_ID ?? ''),
      tipoSolicitud: fila.TIPO ?? null,
      fechas,
      // Si TOTAL_DIAS viniera vacío, contar fechas es la mejor aproximación: el
      // esquema del Hub exige un número positivo y un 0 haría fallar el evento.
      dias: Number.isFinite(dias) && dias > 0 ? dias : fechas.length,
      // Para la boleta: el día en que se pidió y el turno de cada fecha.
      fechaSolicitud: toIsoDate(fila.FECHA_SOLICITUD),
      turnos: filas.map((f) => ({ fecha: f.FECHA, turno: f.TURNO })),
    };
  }

  /**
   * Deriva el cambio de estado al proyecto de notificaciones.
   *
   * No publica en el momento: junta lo que se aprueba (o rechaza) de una misma persona en
   * unos segundos y lo avisa una sola vez (ver AGRUPAR_MS). La aprobada va con la boleta en
   * PDF, el mismo R-300 de /api/vacacion armado con los datos de la base, y después se les
   * avisa a los reemplazantes. Antes lo hacía el bot, llamado desde el navegador.
   *
   * No se deriva desde actualizarEstadoSap: ese endpoint es el espejo en SAP de un
   * rechazo que este camino ya avisó, y emitir en los dos mandaría el aviso duplicado.
   *
   * Si falla, se registra y se sigue. El estado ya cambió en la base: devolverle un
   * error al llamador le haría creer que la aprobación no salió, que es peor que un
   * aviso perdido.
   */
  private async derivarCambioDeEstado(
    idSolicitud: number, estado: string, comentario: string, seleccion: SeleccionReemplazo = SIN_SELECCION,
  ) {
    const tipo: TipoResuelta | null =
      estado === 'APROBADO' ? 'rrhh.vacaciones.aprobada'
      : estado === 'RECHAZADO' ? 'rrhh.vacaciones.rechazada'
      : null;
    if (!tipo) return;

    try {
      // El contexto se lee ya, justo después del cambio; lo que se demora es el aviso.
      const ctx = await this.contextoDeNotificacion(idSolicitud);
      if (!ctx) return;
      this.encolarAviso(tipo, idSolicitud, ctx, comentario, seleccion);
    } catch (e) {
      this.log.warn(`No se pudo derivar ${tipo} de la solicitud ${idSolicitud}: ${(e as Error)?.message ?? e}`);
    }
  }

  private encolarAviso(
    tipo: TipoResuelta, idSolicitud: number, ctx: ContextoAviso, comentario: string, seleccion: SeleccionReemplazo,
  ) {
    const clave = `${tipo}:${ctx.empId}`;
    const ahora = Date.now();
    let grupo = this.avisosEnEspera.get(clave);
    if (!grupo) {
      grupo = { tipo, empId: ctx.empId, solicitudes: [], desde: ahora };
      this.avisosEnEspera.set(clave, grupo);
    }
    // La misma solicitud dos veces (un doble clic) cuenta una sola.
    if (!grupo.solicitudes.some((s) => s.idSolicitud === idSolicitud)) {
      grupo.solicitudes.push({ idSolicitud, ctx, comentario, seleccion });
    }
    if (grupo.timer) clearTimeout(grupo.timer);
    const espera = Math.max(0, Math.min(AGRUPAR_MS, grupo.desde + AGRUPAR_MAX_MS - ahora));
    grupo.timer = setTimeout(() => { void this.soltarAviso(clave); }, espera);
    grupo.timer.unref();
  }

  /** Publica ya lo que esté esperando a juntarse. Lo usan las pruebas y el apagado. */
  async avisarPendientes(): Promise<void> {
    await Promise.all([...this.avisosEnEspera.keys()].map((clave) => this.soltarAviso(clave)));
  }

  async onModuleDestroy(): Promise<void> {
    await this.avisarPendientes();
  }

  /** Publica un grupo que estaba esperando. Nunca lanza. */
  private async soltarAviso(clave: string) {
    const grupo = this.avisosEnEspera.get(clave);
    if (!grupo) return;
    this.avisosEnEspera.delete(clave);
    if (grupo.timer) clearTimeout(grupo.timer);

    const solicitudes = [...grupo.solicitudes].sort((a, b) => a.idSolicitud - b.idSolicitud);
    const ids = solicitudes.map((s) => s.idSolicitud);
    try {
      const tipos = new Set(solicitudes.map((s) => String(s.ctx.tipoSolicitud ?? '').trim().toUpperCase()));
      const ctx: ContextoAviso = {
        empId: grupo.empId,
        tipoSolicitud: tipos.size === 1 ? solicitudes[0].ctx.tipoSolicitud : null,
        fechas: [...new Set(solicitudes.flatMap((s) => s.ctx.fechas))].sort(),
        dias: solicitudes.reduce((total, s) => total + s.ctx.dias, 0),
        fechaSolicitud: solicitudes.map((s) => s.ctx.fechaSolicitud).filter((f): f is string => !!f).sort()[0] ?? null,
        turnos: solicitudes.flatMap((s) => s.ctx.turnos),
      };
      const comentario = solicitudes.map((s) => s.comentario.trim()).find(Boolean) ?? '';
      if (ctx.fechas.length > MAX_FECHAS_AVISO) {
        this.log.warn(`Solicitudes ${ids.join(', ')}: ${ctx.fechas.length} fechas; al Hub van las primeras ${MAX_FECHAS_AVISO}.`);
      }
      const aviso = {
        empId: ctx.empId, tipoSolicitud: ctx.tipoSolicitud, fechas: ctx.fechas.slice(0, MAX_FECHAS_AVISO), dias: ctx.dias,
      };
      // Una sola solicitud conserva la clave de siempre; un grupo lleva una propia de ese conjunto.
      const claveHub = ids.length === 1
        ? `${ids[0]}`
        : `${ids[0]}+${ids.length - 1}:${createHash('sha256').update(ids.join(',')).digest('hex').slice(0, 16)}`;

      if (grupo.tipo === 'rrhh.vacaciones.rechazada') {
        await this.notificaciones.solicitudResuelta({
          tipo: grupo.tipo, solicitudId: ids[0], clave: claveHub, comentario, ...aviso,
        });
        return;
      }

      // La boleta y el aviso a los reemplazantes necesitan el nombre, el cargo y el ingreso.
      const empleado = await this.empleadoParaAviso(ctx.empId);
      const boleta = this.boletaAprobada(ids[0], ctx, empleado, comentario);
      await this.notificaciones.solicitudResuelta({
        tipo: grupo.tipo, solicitudId: ids[0], clave: claveHub, comentario, ...aviso, boleta,
      });
      await this.avisarReemplazos(ids, claveHub, aviso, empleado, unirSelecciones(solicitudes.map((s) => s.seleccion)));
    } catch (e) {
      this.log.warn(`No se pudo avisar ${grupo.tipo} de ${ids.join(', ')}: ${(e as Error)?.message ?? e}`);
    }
  }

  /** El empleado de EMP_INFO_BASICO, o null si no se pudo leer: el aviso sale igual. */
  private async empleadoParaAviso(empId: string): Promise<Row | null> {
    try {
      const [empleado] = await this.getEmpleadoData(empId);
      return empleado ?? null;
    } catch {
      return null;
    }
  }

  /**
   * La boleta (formulario R-300) de lo recién aprobado, con todos sus días. Sale de la base,
   * no de lo que mande el navegador. null si falta el empleado o las fechas: el aviso sale
   * sin PDF.
   */
  private boletaAprobada(
    idSolicitud: number, ctx: ContextoAviso, empleado: Row | null, comentario: string,
  ): { nombre: string; pdf: Buffer } | null {
    const valor = (v: unknown) => String(v ?? '').trim();
    const nombre = valor(empleado?.fullName);
    const detalle = detalleDesdeFechas(ctx.turnos, ctx.tipoSolicitud);
    if (!nombre || !detalle.length) {
      this.log.warn(`Solicitud ${idSolicitud}: sin ${nombre ? 'fechas' : 'los datos del empleado'}, ` +
        'el aviso de aprobada sale sin la boleta.');
      return null;
    }
    const solicitud: SolicitudVacacion = {
      Codigo: valor(empleado?.empID) || ctx.empId,
      Empleado: nombre,
      Cargo: valor(empleado?.cargo) || '-',
      Departamento: valor(empleado?.departamento) || valor(empleado?.regional) || '-',
      FechaIngreso: toIsoDate(empleado?.fechaIngreso) ?? '-',
      FechaSolicitud: ctx.fechaSolicitud ?? hoyLaPaz(),
      detalle,
      Estado: 'APROBADO',
      Observaciones: comentario.trim() || 'Vacación aprobada',
    };
    try {
      return { nombre: `Boleta_Vacacion_${idSolicitud}.pdf`, pdf: renderVacacionPdf(solicitud, vacacionLogo()) };
    } catch (e) {
      this.log.warn(`Solicitud ${idSolicitud}: no se pudo armar la boleta (${(e as Error)?.message ?? e}); ` +
        'el aviso de aprobada sale sin ella.');
      return null;
    }
  }

  /**
   * Avisa a cada reemplazante que quedó cubriendo la vacación aprobada.
   *
   * Si la jefatura marcó "No tiene reemplazo", a nadie. Si eligió reemplazantes, a esos,
   * pero solo a los que se pueden confirmar (ver confirmarReemplazos): mejor un aviso que
   * no sale que uno a la persona equivocada. Si no eligió (las que no son PROGRAMADA no
   * abren esa ventana), a los que la persona cargó en sus solicitudes.
   */
  private async avisarReemplazos(
    ids: number[],
    clave: string,
    aviso: { empId: string; fechas: string[]; dias: number },
    empleado: Row | null,
    seleccion: SeleccionReemplazo,
  ) {
    if (seleccion.sinReemplazo) return;
    const titular = String(empleado?.fullName ?? '').trim();
    if (!titular) {
      this.log.warn(`Solicitud ${ids[0]}: sin el nombre del titular no se avisa a los reemplazantes.`);
      return;
    }

    const conocidos = await this.reemplazantesConCodigo(ids, aviso.empId);
    let elegidos: string[];
    if (seleccion.ids.length) {
      elegidos = confirmarReemplazos(seleccion.ids, conocidos.todos, empleado?.replacements ?? []);
      const sinConfirmar = seleccion.ids.length - elegidos.length;
      if (sinConfirmar > 0) {
        this.log.warn(`Solicitud ${ids[0]}: ${sinConfirmar} reemplazante(s) elegido(s) en el panel no se ` +
          'pudieron confirmar y no se les avisa.');
      }
    } else {
      elegidos = conocidos.deLasSolicitudes.map((c) => c.empId);
    }

    const destino = [...new Set(elegidos)].filter((id) => id !== aviso.empId).slice(0, MAX_REEMPLAZOS);
    await Promise.all(destino.map((empId) => this.notificaciones.reemplazo({
      empId, solicitudId: ids[0], clave, titular, fechas: aviso.fechas, dias: aviso.dias,
    })));
  }

  /**
   * Reemplazantes del titular que traen código de empleado: los que cargó en sus solicitudes
   * (VAC_REEMPLAZANTES), los asignados (EMP_REEMPLAZOS) y los recomendados por RRHH. Una
   * fuente que falla no frena a las otras.
   */
  private async reemplazantesConCodigo(ids: number[], empId: string) {
    type Conocido = { empId: string; nombre: string };
    const leer = async (consulta: () => Promise<{ empId: unknown; nombre: unknown }[]>): Promise<Conocido[]> => {
      try {
        return (await consulta())
          .map((c) => ({ empId: String(c.empId ?? '').trim(), nombre: String(c.nombre ?? '').trim() }))
          .filter((c) => c.empId !== '');
      } catch {
        return [];
      }
    };
    const [deLasSolicitudes, asignados, recomendados] = await Promise.all([
      leer(async () => (await this.query(
        `SELECT "EMP_ID", "NOMBRE" FROM "MINOILDES"."VAC_REEMPLAZANTES"
         WHERE "ID_SOLICITUD" IN (${ids.map(() => '?').join(', ')})`,
        ids, 'VAC_REEMPLAZANTES')).map((r) => ({ empId: r.EMP_ID, nombre: r.NOMBRE }))),
      leer(async () => (await this.reemplazanteVacation(empId)).data
        .map((r: Row) => ({ empId: r.emp_id, nombre: r.nombre }))),
      leer(async () => (await this.recomendarReemplazante(empId)).reemplazantes
        .map((r) => ({ empId: r.REEMPLAZANTE_EMP_ID ?? r.emp_id, nombre: r.REEMPLAZANTE_NOMBRE ?? r.nombre }))),
    ]);
    return { deLasSolicitudes, todos: [...deLasSolicitudes, ...asignados, ...recomendados] };
  }

  /** Fechas de la solicitud (ISO, ordenadas), cuáles ya pasaron y las filas con su turno. */
  private async fechasDeSolicitud(idSolicitud: number) {
    const detalle = await this.query(
      'SELECT "FECHA", "TURNO" FROM "MINOILDES"."VAC_DETALLE_FECHAS" WHERE "ID_SOLICITUD" = ?',
      [idSolicitud], 'VAC_DETALLE_FECHAS');

    const fechas = detalle
      .map((d) => toIsoDate(d.FECHA))
      .filter((f): f is string => f !== null)
      .sort();

    const hoy = hoyLaPaz();
    return { fechas, vencidas: fechas.filter((f) => f < hoy), filas: detalle };
  }

  /**
   * Los avisos del día anterior para `fecha` (AAAA-MM-DD): uno por persona que tiene ese
   * día sin aprobar, con ese día y los que le siguen sin aprobar.
   *
   * Por qué no se mira cada solicitud por separado: las programadas se guardan una por
   * día. Avisando la víspera de cada solicitud, una semana de vacación eran cinco avisos,
   * uno cada mañana y con la persona ya de vacaciones. Acá van juntos los días sin aprobar
   * de la persona mientras entre uno y el siguiente no pase más de una semana: 4, 5, 6, 7 y
   * 9 de enero salen en un solo aviso, la víspera del 4. Un día que llega más de una semana
   * después del anterior empieza otro aviso: quien programa el año entero de una vez recibe
   * uno antes de cada tanda, y no uno en enero que ya liste los días de julio. Si la persona
   * tiene otro día sin aprobar en la semana anterior a `fecha`, el aviso ya salió con ese.
   *
   * Un día con una solicitud aprobada ya está resuelto, aunque tenga otra pendiente: no va
   * en el aviso. Las aprobadas no tienen este aviso: reciben la boleta en PDF al aprobarse
   * (RRHH, 28/12/2026). Un rechazo parcial deja la original en RECHAZADO y crea otra
   * aprobada con los días que quedan, así que acá solo aparecen días vigentes.
   */
  async sinAprobarQueEmpiezan(fecha: string) {
    const vigentes = ['APROBADO', ...ESTADOS_SIN_APROBAR];
    const lista = (estados: string[]) => estados.map(() => '?').join(', ');
    const desde = sumarDias(fecha, -SEPARACION_EN_UN_AVISO);
    const hasta = sumarDias(fecha, VENTANA_VACACION);
    // Los días vigentes, de la semana anterior a dos meses después, de quien tiene `fecha` sin aprobar.
    const filas = await this.query(
      `SELECT s."ID_SOLICITUD", s."EMP_ID", s."ESTADO", d."FECHA", d."TURNO"
       FROM "MINOILDES"."VAC_SOLICITUD" s
       JOIN "MINOILDES"."VAC_DETALLE_FECHAS" d ON d."ID_SOLICITUD" = s."ID_SOLICITUD"
       WHERE UPPER(TRIM(s."ESTADO")) IN (${lista(vigentes)})
         AND d."FECHA" BETWEEN TO_DATE(?, 'YYYY-MM-DD') AND TO_DATE(?, 'YYYY-MM-DD')
         AND s."EMP_ID" IN (
           SELECT s2."EMP_ID"
           FROM "MINOILDES"."VAC_SOLICITUD" s2
           JOIN "MINOILDES"."VAC_DETALLE_FECHAS" d2 ON d2."ID_SOLICITUD" = s2."ID_SOLICITUD"
           WHERE UPPER(TRIM(s2."ESTADO")) IN (${lista(ESTADOS_SIN_APROBAR)})
             AND d2."FECHA" = TO_DATE(?, 'YYYY-MM-DD'))`,
      [...vigentes, desde, hasta, ...ESTADOS_SIN_APROBAR, fecha],
      'vacaciones sin aprobar que empiezan');

    const porPersona = new Map<string, Map<string, DiaDeVacacion>>();
    for (const fila of filas) {
      const empId = String(fila.EMP_ID ?? '').trim();
      const iso = toIsoDate(fila.FECHA);
      const id = Number(fila.ID_SOLICITUD);
      if (!empId || !iso || !Number.isInteger(id) || id <= 0) continue;
      let dias = porPersona.get(empId);
      if (!dias) porPersona.set(empId, (dias = new Map()));
      let dia = dias.get(iso);
      if (!dia) dias.set(iso, (dia = { aprobado: false, pendientes: [], turnos: new Set() }));
      if (String(fila.ESTADO ?? '').trim().toUpperCase() === 'APROBADO') dia.aprobado = true;
      else {
        dia.pendientes.push(id);
        dia.turnos.add(String(fila.TURNO ?? '').trim().toUpperCase() || 'COMPLETO');
      }
    }

    return [...porPersona].flatMap(([empId, dias]) => {
      const primero = dias.get(fecha);
      // La base ya filtró; esto cubre una FECHA que llegara con hora o en otro formato.
      if (!primero || primero.aprobado) return [];
      // AAAA-MM-DD se ordena y se compara como texto.
      const sinAprobar = [...dias].filter(([, d]) => !d.aprobado).map(([iso]) => iso).sort();
      if (sinAprobar.some((iso) => iso >= desde && iso < fecha)) return [];

      const fechas = [fecha];
      for (const iso of sinAprobar) {
        if (iso <= fecha) continue;
        const ultima = fechas[fechas.length - 1];
        if (iso > hasta || iso > sumarDias(ultima, SEPARACION_EN_UN_AVISO) || fechas.length >= MAX_FECHAS_AVISO) break;
        fechas.push(iso);
      }
      // Hay medios días; la MAÑANA y la TARDE del mismo día suman uno.
      const total = fechas.reduce((t, iso) => t + Math.min(1,
        [...dias.get(iso)!.turnos].reduce((s, turno) => s + VacacionesService.diasPorTurno(turno), 0)), 0);
      return [{ solicitudId: Math.min(...primero.pendientes), empId, fechas, dias: total }];
    });
  }

  /**
   * Programadas sin aprobar cuyos días YA pasaron todos. Las más viejas primero.
   *
   * Solo TIPO = PROGRAMADA: una SOLICITADA o una SUGERIDA sin aprobar que venció es
   * otra conversación (la pidió la persona, o se la ofreció su jefatura), y no entra acá.
   *
   * Se exige que haya pasado la ÚLTIMA fecha, no cualquiera: en una solicitud de varios
   * días con la mitad por venir todavía queda algo que aprobar.
   */
  async programadasVencidasSinAprobar(limite: number) {
    const filas = await this.query(
      `SELECT s."ID_SOLICITUD", s."EMP_ID", s."ESTADO", MIN(d."FECHA") AS "PRIMERA", MAX(d."FECHA") AS "ULTIMA"
       FROM "MINOILDES"."VAC_SOLICITUD" s
       JOIN "MINOILDES"."VAC_DETALLE_FECHAS" d ON d."ID_SOLICITUD" = s."ID_SOLICITUD"
       WHERE UPPER(TRIM(s."TIPO")) = \'PROGRAMADA\'
         AND UPPER(TRIM(s."ESTADO")) IN (${ESTADOS_SIN_APROBAR.map(() => '?').join(', ')})
       GROUP BY s."ID_SOLICITUD", s."EMP_ID", s."ESTADO"
       HAVING MAX(d."FECHA") < TO_DATE(?, \'YYYY-MM-DD\')
       ORDER BY MAX(d."FECHA")
       LIMIT ?`,
      [...ESTADOS_SIN_APROBAR, hoyLaPaz(), limite], 'programadas vencidas');

    return filas.flatMap((f) => {
      const id = Number(f.ID_SOLICITUD);
      const primera = toIsoDate(f.PRIMERA);
      const ultima = toIsoDate(f.ULTIMA);
      if (!Number.isInteger(id) || id <= 0 || !primera || !ultima) return [];
      return [{ solicitudId: id, empId: String(f.EMP_ID ?? '').trim(), estado: String(f.ESTADO ?? '').trim(), primera, ultima }];
    });
  }

  /**
   * Pasa a RECHAZADO una programada que venció sin aprobarse.
   *
   * No pasa por actualizarEstado a propósito, por dos razones. Una, que ahí se publica
   * el aviso al Hub: esto es una barrida de mantenimiento sobre un año de atraso y
   * mandaría cientos de mensajes de vacaciones de enero. La persona ya tuvo su aviso
   * el día anterior, el de "mañana empieza y sigue sin aprobar". Dos, que ese camino
   * espera una decisión de la jefatura y esto no lo es.
   *
   * Vuelve a leer el estado justo antes de escribir: entre el SELECT de la lista y esta
   * llamada la jefatura pudo aprobarla, y rechazar algo recién aprobado sería peor que
   * dejarlo vencido un día más.
   */
  async vencerProgramada(idSolicitud: number): Promise<'rechazada' | 'omitida'> {
    const [fila] = await this.query(
      'SELECT "ESTADO", "TIPO" FROM "MINOILDES"."VAC_SOLICITUD" WHERE "ID_SOLICITUD" = ?',
      [idSolicitud], 'VAC_SOLICITUD');
    if (!fila) return 'omitida';
    if (String(fila.TIPO ?? '').trim().toUpperCase() !== 'PROGRAMADA') return 'omitida';
    if (!ESTADOS_SIN_APROBAR.includes(String(fila.ESTADO ?? '').trim().toUpperCase())) return 'omitida';

    const { fechas, vencidas } = await this.fechasDeSolicitud(idSolicitud);
    // Sin fechas no se toca, y basta un día por venir para que siga habiendo qué aprobar.
    if (!fechas.length || vencidas.length !== fechas.length) return 'omitida';

    await this.query('CALL "MINOILDES"."VAC_ACTUALIZAR_ESTADO"(?, ?, ?)',
      [idSolicitud, 'RECHAZADO', 'Rechazada automáticamente: la fecha programada pasó sin aprobación.'],
      'VAC_ACTUALIZAR_ESTADO (vencimiento)');
    return 'rechazada';
  }

  /**
   * Impide rechazar una vacación aprobada cuyos días ya pasaron.
   *
   * El empleado ya se tomó esos días y la boleta de @PLVCH los respalda. Anularla
   * ahora deja el R-300 diciendo que nunca se gozaron, que es reescribir el pasado:
   * los días vuelven al saldo y la planilla deja de cuadrar con lo que de verdad
   * ocurrió. Aprobar tarde ya estaba frenado; esto cierra el lado opuesto.
   *
   * Solo frena a las aprobadas. Una pendiente vencida se sigue pudiendo rechazar:
   * es la única salida que tiene la jefatura para limpiar lo que quedó colgado de
   * campañas anteriores, y ahí no hay boleta que anular.
   */
  private async verificarRechazable(idSolicitud: number) {
    const [solicitud] = await this.query(
      'SELECT "ESTADO" FROM "MINOILDES"."VAC_SOLICITUD" WHERE "ID_SOLICITUD" = ?',
      [idSolicitud], 'VAC_SOLICITUD');
    // Que la inexistencia la resuelva el procedimiento, como venía haciendo.
    if (!solicitud) return;
    if (String(solicitud.ESTADO ?? '').toUpperCase() !== 'APROBADO') return;

    const { fechas, vencidas } = await this.fechasDeSolicitud(idSolicitud);
    if (!fechas.length || !vencidas.length) return;

    const porque = vencidas.length === fechas.length
      ? `${fechas.length === 1 ? 'Su fecha ya pasó' : 'Todas sus fechas ya pasaron'} ` +
        `(${vencidas.map(dmy).join(', ')}).`
      : `${vencidas.length} de sus ${fechas.length} días ya pasaron (${vencidas.map(dmy).join(', ')}), ` +
        'y la boleta se anula entera.';

    throw new BadRequestException(
      `No se puede rechazar la solicitud ${idSolicitud}: ya está aprobada y esos días se tomaron. ` +
      `${porque} Anular la boleta ahora dejaría el R-300 diciendo que nunca se gozaron. ` +
      'Si el empleado no llegó a tomarlos, corregilo en SAP.',
    );
  }

  /**
   * Mismo criterio, pero sobre las filas de @PLVCH: acá no hay ID_SOLICITUD, solo la
   * boleta. Toda fila de @PLVCH es por definición una aprobación, así que no hace
   * falta mirar estado: si cubre un día que ya pasó, no se anula.
   */
  private verificarBoletaRechazable(filas: Row[]) {
    const columnas = ['U_FROMDATE', 'U_TODATE',
      'U_FROMDATE1', 'U_TODATE1', 'U_FROMDATE2', 'U_TODATE2',
      'U_FROMDATE3', 'U_TODATE3', 'U_FROMDATE4', 'U_TODATE4'];

    const fechas = [...new Set(filas
      .flatMap((f) => columnas.map((c) => toIsoDate(f[c])))
      .filter((f): f is string => f !== null))].sort();
    // Sin fechas legibles no se bloquea, igual que en la guarda de aprobación.
    if (!fechas.length) return;

    const vencidas = fechas.filter((f) => f < hoyLaPaz());
    if (!vencidas.length) return;

    throw new BadRequestException(
      'No se puede anular esta boleta: cubre días que ya pasaron ' +
      `(${vencidas.map(dmy).join(', ')}). El empleado ya se tomó esas vacaciones, así que ` +
      'anularla dejaría el R-300 diciendo que nunca se gozaron. Si no llegó a tomarlas, ' +
      'corregilo en SAP.',
    );
  }

  /** Agrupa las filas (una por fecha) en solicitudes con su arreglo de fechas. */
  private groupSolicitudes(rows: Row[]) {
    const solicitudes = new Map<unknown, Row>();
    for (const row of rows) {
      if (!solicitudes.has(row.ID_SOLICITUD)) {
        solicitudes.set(row.ID_SOLICITUD, {
          id_solicitud: row.ID_SOLICITUD, emp_id: row.EMP_ID, fecha_solicitud: row.FECHA_SOLICITUD,
          estado: row.ESTADO, tipo: row.TIPO, total_dias: row.TOTAL_DIAS, fechas: [],
        });
      }
      solicitudes.get(row.ID_SOLICITUD)!.fechas.push({ fecha: row.FECHA, turno: row.TURNO, observacion: row.OBSERVACION });
    }
    return [...solicitudes.values()];
  }

  async getVacacionesPorManager(manager: unknown) {
    const rows = await this.query('CALL "MINOILDES"."VACACIONES_POR_MANAGER"(?)', [text(manager, 'manager', 20)],
      'VACACIONES_POR_MANAGER');
    return { success: true, data: this.groupSolicitudes(rows) };
  }

  async getVacacionesPorEmpleado(empId: unknown) {
    const rows = await this.query('CALL "MINOILDES"."VACACIONES_POR_EMPLEADO"(?)', [text(empId, 'emp_id', 20)],
      'VACACIONES_POR_EMPLEADO');
    const solicitudes: Row[] = this.groupSolicitudes(rows).map((s) => ({ ...s, reemplazantes: [] }));
    if (solicitudes.length) {
      const ids = solicitudes.map((s) => s.id_solicitud);
      const reemplazantes = await this.query(
        `SELECT "ID_SOLICITUD", "ID_REEMPLAZO", "NOMBRE", "CARGO", "TELEFONO", "TIPO"
         FROM "MINOILDES"."VAC_REEMPLAZANTES" WHERE "ID_SOLICITUD" IN (${ids.map(() => '?').join(', ')})`,
        ids, 'VAC_REEMPLAZANTES');
      for (const s of solicitudes) {
        s.reemplazantes = reemplazantes
          .filter((r) => String(r.ID_SOLICITUD) === String(s.id_solicitud))
          .map(({ ID_SOLICITUD, ...r }) => r);
      }
    }
    return { success: true, data: solicitudes };
  }

  async reemplazanteVacation(empId: unknown) {
    const rows = await this.query('CALL "MINOILDES"."EMP_REEMPLAZOS"(?)', [text(empId, 'emp_id', 20)],
      'EMP_REEMPLAZOS');
    const row = rows[0];
    if (!row || isBlank(row.REEMPLAZOS_NOMBRES)) return { success: true, data: [] };

    const ids = splitList(row.REEMPLAZOS_EMPIDS, ',');
    const cargos = splitList(row.REEMPLAZOS_CARGOS, ',');
    const phones = splitList(row.REEMPLAZOS_PHONES, ',');
    const tipos = splitList(row.REEMPLAZOS_TIPO, ',');
    const data = splitList(row.REEMPLAZOS_NOMBRES, ',').map((nombre, i) => ({
      emp_id: ids[i] ?? null, nombre, cargo: cargos[i] ?? null, telefono: phones[i] ?? null, tipo: tipos[i] ?? null,
    }));
    return { success: true, data };
  }

  async guardarReemplazante(body: Body) {
    const params = [
      integer(body.id_solicitud, 'id_solicitud'),
      text(body.emp_id, 'emp_id', 20),
      text(body.nombre, 'nombre', 150),
      text(body.cargo, 'cargo', 150),
      isBlank(body.telefono) ? null : text(body.telefono, 'telefono', 50),
      isBlank(body.tipo) ? null : text(body.tipo, 'tipo', 50),
    ];
    await this.query(
      `INSERT INTO "MINOILDES"."VAC_REEMPLAZANTES" ("ID_SOLICITUD", "EMP_ID", "NOMBRE", "CARGO", "TELEFONO", "TIPO")
       VALUES (?, ?, ?, ?, ?, ?)`, params, 'INSERT VAC_REEMPLAZANTES');
    return { success: true, message: 'Reemplazante registrado correctamente.' };
  }

  /** Medio día para MAÑANA/TARDE, día completo para cualquier otro turno. */
  static diasPorTurno(turno: unknown): number {
    const value = String(turno ?? 'COMPLETO').toUpperCase();
    return value === 'MAÑANA' || value === 'TARDE' ? 0.5 : 1;
  }

  private validateStore(body: Body) {
    const errors: Record<string, string[]> = {};
    const check = (ok: boolean, field: string, message: string) => { if (!ok) (errors[field] ??= []).push(message); };
    const str = (v: unknown, max = Infinity) => (typeof v === 'string' || typeof v === 'number') && String(v).trim() !== '' && String(v).length <= max;
    const optStr = (v: unknown) => isBlank(v) || typeof v === 'string';

    check(str(body.emp_id, 20), 'emp_id', 'Obligatorio, texto de máximo 20 caracteres.');
    check(str(body.tipo), 'tipo', 'Obligatorio.');
    check(optStr(body.comentario), 'comentario', 'Debe ser texto.');
    check(str(body.manager_id, 20), 'manager_id', 'Obligatorio, texto de máximo 20 caracteres.');
    check(Array.isArray(body.detalle) && body.detalle.length > 0, 'detalle', 'Debe incluir al menos una fecha.');
    (Array.isArray(body.detalle) ? body.detalle : []).forEach((d: Row, i: number) => {
      check(toIsoDate(d?.fecha) !== null, `detalle.${i}.fecha`, 'Fecha inválida.');
      check(str(d?.turno), `detalle.${i}.turno`, 'Obligatorio.');
    });
    check(isBlank(body.reemplazantes) || Array.isArray(body.reemplazantes), 'reemplazantes', 'Debe ser un arreglo.');
    (Array.isArray(body.reemplazantes) ? body.reemplazantes : []).forEach((r: Row, i: number) => {
      check(str(r?.nombre), `reemplazantes.${i}.nombre`, 'Obligatorio.');
      for (const field of ['cargo', 'telefono', 'tipo']) {
        check(optStr(r?.[field]), `reemplazantes.${i}.${field}`, 'Debe ser texto.');
      }
    });
    if (Object.keys(errors).length) throw new UnprocessableEntityException({ status: 'error', errors });
  }

  async storeVacationData(body: Body) {
    this.validateStore(body);
    const detalle: Row[] = body.detalle;
    const reemplazantes: Row[] = Array.isArray(body.reemplazantes) ? body.reemplazantes : [];
    const totalDias = detalle.reduce((sum, d) => sum + VacacionesService.diasPorTurno(d.turno), 0);
    const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/La_Paz' });

    try {
      const solicitudId = await this.db.transaction(async (query) => {
        await query(
          `INSERT INTO "MINOILDES"."VAC_SOLICITUD"
           ("EMP_ID", "FECHA_SOLICITUD", "ESTADO", "TIPO", "TOTAL_DIAS", "COMENTARIO", "MANAGER_ID", "ANTIGUEDAD")
           VALUES (?, TO_DATE(?, 'YYYY-MM-DD'), ?, ?, ?, ?, ?, ?)`,
          [body.emp_id, hoy, 'PROCESO', body.tipo, totalDias, optional(body.comentario), body.manager_id,
            optional(body.antiguedad)]);

        // Igual que la versión anterior: el ID es el máximo dentro de esta misma transacción.
        const [{ ID: id }] = await query('SELECT MAX("ID_SOLICITUD") AS ID FROM "MINOILDES"."VAC_SOLICITUD"');

        for (const d of detalle) {
          await query(
            `INSERT INTO "MINOILDES"."VAC_DETALLE_FECHAS" ("ID_SOLICITUD", "FECHA", "TURNO", "OBSERVACION")
             VALUES (?, TO_DATE(?, 'YYYY-MM-DD'), ?, ?)`,
            [id, toIsoDate(d.fecha), d.turno, optional(d.observacion)]);
        }
        for (const r of reemplazantes) {
          await query(
            `INSERT INTO "MINOILDES"."VAC_REEMPLAZANTES" ("ID_SOLICITUD", "EMP_ID", "NOMBRE", "CARGO", "TELEFONO", "TIPO")
             VALUES (?, ?, ?, ?, ?, ?)`,
            [id, optional(r.emp_id), r.nombre, optional(r.cargo), optional(r.telefono), r.tipo || 'TEMPORAL']);
        }
        return id;
      });
      return { status: 'success', solicitud_id: solicitudId, total_dias: totalDias };
    } catch (error: any) {
      console.error(`[VACACIONES] Falló registro de solicitud; código HANA: ${error.code ?? 'no disponible'}`);
      throw new HttpException({ status: 'error', message: 'No se pudo registrar la solicitud de vacación.' }, 500);
    }
  }

  /** Filas de @PLVCH del empleado (más recientes primero). `docvac` es el N° que imprime el R-300. */
  async getVacacionesSap(empId: unknown) {
    const id = integer(empId, 'emp_id');
    const rows = await this.query(
      `SELECT TOP 200 "Code", "U_DOCVAC", "U_FECHA", "U_COMMENT", "U_FROMDATE", "U_TODATE", "U_NUMDIAS", "U_ESTADO"
       FROM "BD_MINOIL_PROD"."@PLVCH" WHERE "U_EMPID" = ? ORDER BY "Code" DESC`, [id], 'consulta @PLVCH');
    return {
      success: true,
      data: rows.map((r) => ({
        // `comment` sale en el formato largo aunque SAP guarde el corto: la app busca
        // la boleta de una fecha con comment.includes('DD-MM-AAAA').
        code: r.Code, docvac: r.U_DOCVAC, fecha: r.U_FECHA, comment: this.commentLargo(r.U_COMMENT),
        fechas: this.fechasDeComment(r.U_COMMENT),
        fromdate: r.U_FROMDATE, todate: r.U_TODATE, numdias: r.U_NUMDIAS, estado: r.U_ESTADO,
      })),
    };
  }

  /** U_COMMENT como lo arma la app (`texto, DD-MM-AAAA: TURNO, ...`), lo guarde SAP como lo guarde. */
  private commentLargo(comment: unknown) {
    const leido = leerComment(comment);
    if (!leido?.corto) return comment ?? null;
    return [leido.texto, ...leido.dias.map((d) => `${d.ddmm}: ${d.turno}`)].filter(Boolean).join(', ');
  }

  /**
   * Filtro SQL de las filas que pueden tener alguna de estas fechas, en cualquiera de los
   * dos formatos de U_COMMENT: la fecha entera (largo) o su "/MM/AAAA" (corto). Es solo
   * para no traer todo el historial; la comprobación exacta la hace conFechas.
   */
  private filtroFechasComment(ddmm: string[]) {
    const params = [...new Set([...ddmm, ...ddmm.map((f) => `/${f.slice(3).replace('-', '/')}`)])];
    return { sql: `(${params.map(() => `"U_COMMENT" LIKE '%' || ? || '%'`).join(' OR ')})`, params };
  }

  /**
   * Inserta una fila en @PLVCH con el Code siguiente, reintentando si otro se lo llevó.
   *
   * El Code sale de MAX("Code") + 1, que no es atómico. El backend usa una sola conexión
   * a HANA, así que dos operaciones simultáneas no se pisan a mitad de una consulta, pero
   * sí se intercalan entre consultas: las dos leen el mismo máximo y las dos piden el
   * mismo número. La segunda chocaba contra la clave primaria y el INSERT fallaba.
   *
   * Eso no era un error inocuo. En reemitirBoleta el INSERT va después de anular la
   * boleta vieja, y el catch la devuelve a 'A' para no dejar al empleado sin nada: con la
   * boleta nueva ya emitida por la otra operación, quedaban las dos vivas y el empleado
   * con días contados dos veces en SAP. Es lo que les pasó a tres personas el 29/12/2026.
   *
   * `construir` recibe el Code y devuelve las columnas, y se vuelve a llamar en cada
   * intento porque Code, Name y U_DOCVAC dependen de él.
   */
  private async insertarEnPlvch(construir: (code: string) => [string, unknown][]): Promise<string> {
    for (let intento = 1; ; intento++) {
      const [last] = await this.query(
        'SELECT MAX("Code") AS LAST_CODE FROM "BD_MINOIL_PROD"."@PLVCH"', [], 'último Code @PLVCH');
      const lastCode = last?.LAST_CODE;
      const code = lastCode ? String(parseInt(lastCode, 10) + 1).padStart(8, '0') : '00000001';
      const columns = construir(code);

      try {
        await this.db.query(
          `INSERT INTO "BD_MINOIL_PROD"."@PLVCH" (${columns.map(([c]) => `"${c}"`).join(', ')})
           VALUES (${columns.map(() => '?').join(', ')})`, columns.map(([, v]) => v), true);
        return code;
      } catch (error: any) {
        if (!VacacionesService.esCodeOcupado(error) || intento >= INTENTOS_CODE) throw error;
        this.log.warn(`El Code ${code} de @PLVCH ya estaba tomado; reintento ${intento} de ${INTENTOS_CODE}.`);
      }
    }
  }

  /** Si el INSERT falló porque ese Code ya existe. El texto cubre drivers que no traen código. */
  private static esCodeOcupado(error: any): boolean {
    if (error?.code === HANA_CLAVE_DUPLICADA) return true;
    return /unique constraint|duplicate key/i.test(String(error?.message ?? ''));
  }

  /** Las filas cuyo U_COMMENT tiene de verdad alguna de estas fechas. */
  private conFechas(filas: Row[], ddmm: string[]) {
    const buscadas = new Set(ddmm);
    return filas.filter((f) => this.fechasDeComment(f.U_COMMENT).some((fecha) => buscadas.has(fecha)));
  }

  async addVacation(input: Body) {
    const data: Row = { ...input };
    for (const field of SAP_DATE_FIELDS) {
      if (isBlank(data[field])) data[field] = null;
      else if (!(data[field] = toIsoDate(data[field]))) throw new BadRequestException(`El campo ${field} no es una fecha válida.`);
    }
    data.EMPID = integer(data.EMPID, 'EMPID');

    // La app manda COMMENT en el formato largo y así se guarda mientras entre en la
    // columna. Solo si no entra se pasa al corto (ver leerComment). Si trae algo que
    // no se sabe leer, va tal cual.
    const leido = leerComment(data.COMMENT);
    if (leido && String(data.COMMENT ?? '').length > await this.maxComment()) {
      data.COMMENT = escribirComment(leido.dias, leido.texto);
    }

    // Evitar duplicados con las fechas que trae COMMENT, en DD-MM-AAAA.
    const fechas: string[] = [...new Set(leido
      ? leido.dias.map((d) => d.ddmm)
      : String(data.COMMENT ?? '').match(FECHA_DDMM) ?? [])];
    if (fechas.length) {
      const filtro = this.filtroFechasComment(fechas);
      const registros = this.conFechas(await this.query(
        `SELECT "U_COMMENT" FROM "BD_MINOIL_PROD"."@PLVCH"
         WHERE "U_EMPID" = ? AND "U_ESTADO" != 'R' AND ${filtro.sql}`,
        // Sin filtrar por U_FROMDATE/U_TODATE: en SAP esas columnas son solo el primer periodo
        // (los demás van en FROMDATE1..3), así que una fecha repetida en otro periodo se perdería.
        [data.EMPID, ...filtro.params], 'duplicados @PLVCH'), fechas);
      if (registros.length) {
        const duplicadas = fechas.filter((f) => registros.some((r) => this.fechasDeComment(r.U_COMMENT).includes(f)));
        throw new ConflictException({
          success: false,
          message: `Las siguientes fechas ya tienen una vacación registrada: ${duplicadas.join(', ')}`,
          duplicate: true,
          fechas_duplicadas: duplicadas,
        });
      }
    }

    // El Code lo asigna insertarEnPlvch, que reintenta si otra operación se lo lleva.
    const construir = (code: string): [string, unknown][] => [
      ['Code', code], ['Name', code], ['U_DOCVAC', Number(code)], ['U_FECHA', data.FECHA], ['U_HORA', 0],
      ['U_EMPID', data.EMPID], ['U_COMMENT', optional(data.COMMENT)], ['U_AUTOR', '0'],
      ['U_FROMDATE', data.FROMDATE], ['U_TODATE', data.TODATE], ['U_NUMDIAS', optional(data.NUMDIAS)],
      ['U_TIPO', optional(data.TIPO)], ['U_AUTORIZA', optional(data.AUTORIZA)], ['U_ANIO', optional(data.ANIO)],
      ['U_BRANCH', optional(data.BRANCH)], ['U_DEPT', optional(data.DEPT)], ['U_NAMEEMP', optional(data.NAMEEMP)],
      ['U_NAMECREA', optional(data.NAMECREA)], ['U_NAMEAUTORIZ', optional(data.NAMEAUTORIZ)],
      ['U_ESTADO', optional(data.ESTADO)], ['U_STARTDATE', optional(data.STARTDATE)],
      ['U_NUMDIAS1', optional(data.NUMDIAS1)], ['U_NUMDIAS2', optional(data.NUMDIAS2)],
      ['U_NUMDIAS3', optional(data.NUMDIAS3)], ['U_NUMDIAS4', optional(data.NUMDIAS4)],
      ['U_FROMDATE1', data.FROMDATE1], ['U_TODATE1', data.TODATE1], ['U_FROMDATE2', data.FROMDATE2],
      ['U_TODATE2', data.TODATE2], ['U_FROMDATE3', data.FROMDATE3], ['U_TODATE3', data.TODATE3],
      ['U_FROMDATE4', data.FROMDATE4], ['U_TODATE4', data.TODATE4],
    ];

    // El largo de Code es fijo, así que para esta comprobación da igual cuál se asigne.
    const largos = await this.camposQueNoEntran(construir('00000000'));
    if (largos.length) {
      // Solo el nombre del campo y los largos: el valor tiene datos personales.
      console.warn(`[VACACIONES] INSERT @PLVCH no enviado, no entra en SAP: ${
        largos.map((c) => `${c.campo} ${c.largo} de ${c.max} caracteres`).join(', ')}`);
      throw new UnprocessableEntityException({
        success: false,
        message: `SAP no admite un texto tan largo en ${largos.map((c) => `${c.campo} (tiene ${c.largo} caracteres, máximo ${c.max})`).join(', ')}.`,
        campos: largos,
      });
    }

    let code: string;
    try {
      code = await this.insertarEnPlvch(construir);
    } catch (error: any) {
      console.error(`[VACACIONES] Falló INSERT @PLVCH; código HANA: ${error.code ?? 'no disponible'}${
        error.code === 274 ? ' (un valor es más largo que su columna)' : ''}`);
      throw new HttpException({ success: false, message: 'Error al registrar la vacación' }, 500);
    }
    return { success: true, message: 'Vacación registrada correctamente', code };
  }

  /** Largo máximo de cada columna de texto de @PLVCH. Se lee una vez de SYS y queda en memoria. */
  private largosPlvch?: Promise<Map<string, number>>;

  private largosMaximosPlvch(): Promise<Map<string, number>> {
    this.largosPlvch ??= this.db.query(
      `SELECT "COLUMN_NAME", "DATA_TYPE_NAME", "LENGTH" FROM "SYS"."TABLE_COLUMNS"
       WHERE "SCHEMA_NAME" = 'BD_MINOIL_PROD' AND "TABLE_NAME" = '@PLVCH'`, [], true)
      .then((rows: unknown) => {
        const largos = new Map<string, number>();
        for (const r of (Array.isArray(rows) ? rows : []) as Row[]) {
          const max = Number(r.LENGTH);
          if (TIPOS_TEXTO.has(String(r.DATA_TYPE_NAME).toUpperCase()) && max > 0) largos.set(String(r.COLUMN_NAME), max);
        }
        if (!largos.size) this.largosPlvch = undefined; // sin datos: se vuelve a intentar la próxima vez
        return largos;
      })
      .catch((error: any) => {
        this.largosPlvch = undefined;
        console.warn(`[VACACIONES] No se pudo leer el largo de las columnas de @PLVCH; código HANA: ${error?.code ?? 'no disponible'}`);
        return new Map<string, number>();
      });
    return this.largosPlvch;
  }

  /** Campos cuyo valor no entra en su columna de @PLVCH, que HANA rechazaría con el código 274. */
  private async camposQueNoEntran(columns: [string, unknown][]) {
    const maximos = await this.largosMaximosPlvch();
    return columns.flatMap(([columna, valor]) => {
      const max = maximos.get(columna);
      const largo = isBlank(valor) ? 0 : String(valor).length;
      return max !== undefined && largo > max ? [{ campo: columna.replace(/^U_/, ''), largo, max }] : [];
    });
  }

  /**
   * Cambia el U_ESTADO de una vacación ya registrada en @PLVCH (p. ej. aprobada y luego rechazada).
   * La fila se ubica por "code" cuando se conoce, o por las fechas que addVacation dejó en U_COMMENT.
   * Siempre se acota a U_EMPID: un code ajeno no puede tocar el legajo de otro empleado.
   */
  async actualizarEstadoSap(body: Body) {
    const empId = integer(body.emp_id, 'emp_id');
    const nombreEstado = String(body.estado ?? '').toUpperCase();
    const estado = SAP_ESTADOS[nombreEstado];
    if (!estado) {
      throw new BadRequestException(`El estado debe ser uno de: ${Object.keys(SAP_ESTADOS).join(', ')}.`);
    }

    const code = isBlank(body.code) ? null : text(body.code, 'code', 20);
    // U_COMMENT guarda las fechas como DD-MM-AAAA; se acepta cualquier formato y se normaliza.
    const fechas = [...new Set((Array.isArray(body.fechas) ? body.fechas : [])
      .map((f: unknown) => toIsoDate(f))
      .filter((f): f is string => f !== null)
      .map((iso) => iso.split('-').reverse().join('-')))];

    if (!code && !fechas.length) {
      throw new BadRequestException('Indica el "code" de SAP o al menos una fecha válida en "fechas".');
    }
    if (fechas.length > MAX_FECHAS_SAP) {
      throw new BadRequestException(`El campo fechas admite máximo ${MAX_FECHAS_SAP} fechas.`);
    }

    const filtro = code
      ? { sql: '"Code" = ?', params: [code] as unknown[] }
      : this.filtroFechasComment(fechas);

    // SELECT *, no solo las tres columnas que se miran acá: si la boleta cubre días
    // vigentes hay que reemitirla, y reemitirBoleta copia todos los metadatos de la fila
    // (U_EMPID incluido). Con un SELECT acotado la boleta nueva saldría sin empleado.
    const encontradas = await this.query(
      `SELECT * FROM "BD_MINOIL_PROD"."@PLVCH"
       WHERE "U_EMPID" = ? AND ${filtro.sql}`,
      [empId, ...filtro.params], 'localizar @PLVCH');
    const filas = code ? encontradas : this.conFechas(encontradas, fechas);

    if (!filas.length) {
      throw new NotFoundException({
        success: false,
        message: 'No se encontró esa vacación en SAP. Puede que la aprobación nunca llegara a registrarse.',
      });
    }

    if (nombreEstado === 'RECHAZADO') this.verificarBoletaRechazable(filas);

    // El SELECT de arriba no filtra por estado a propósito, porque hace falta distinguir
    // "no existe" de "ya estaba así". Pero solo las filas que de verdad cambian cuentan.
    const aCambiar = filas.filter((f) => String(f.U_ESTADO ?? '') !== estado);
    const porCambiar = aCambiar.map((f) => f.Code);
    const pedidas = new Set(fechas);

    /*
     * Una boleta puede cubrir días que nadie rechazó: al aprobar se agrupan varias
     * solicitudes del mismo empleado en una sola fila. Anularla entera le quita al
     * empleado días que siguen aprobados, y avisarlo no arregla nada.
     *
     * Por eso, cuando se rechaza indicando fechas, se anula y se reemite con el resto,
     * igual que el rechazo parcial. Si se indicó "code" en vez de fechas, el llamador
     * está pidiendo anular esa boleta completa, así que se respeta.
     */
    const reemitirSobrantes = estado === 'R' && fechas.length > 0;
    const reemitidas: { anulada: string; nueva: string | null }[] = [];
    let colapsado = false;

    if (reemitirSobrantes) {
      for (const fila of aCambiar) {
        const r = await this.reemitirBoleta(fila, pedidas);
        reemitidas.push({ anulada: String(fila.Code), nueva: r.nueva });
        if (r.colapsado) colapsado = true;
      }
    } else if (porCambiar.length) {
      await this.query(
        `UPDATE "BD_MINOIL_PROD"."@PLVCH" SET "U_ESTADO" = ?
         WHERE "U_EMPID" = ? AND "Code" IN (${porCambiar.map(() => '?').join(', ')})`,
        [estado, empId, ...porCambiar], 'UPDATE estado @PLVCH');
    }

    // Solo queda que avisar cuando NO se reemite: ahí sí los días sobrantes cambian de estado.
    const arrastradas = !reemitirSobrantes && fechas.length
      ? [...new Set(aCambiar.flatMap((f) => this.fechasDeComment(f.U_COMMENT)
          .filter((fecha) => !pedidas.has(fecha))))]
      : [];

    const nuevas = reemitidas.filter((r) => r.nueva).map((r) => r.nueva as string);

    return {
      success: true,
      message: porCambiar.length
        ? `Vacación actualizada a ${nombreEstado} en SAP.`
        : `La vacación ya estaba en ${nombreEstado} en SAP.`,
      estado,
      codes: filas.map((f) => f.Code),
      actualizados: porCambiar.length,
      ...(reemitidas.length ? { reemitidas } : {}),
      ...(colapsado
        ? {
            advertencia: 'Los días que quedan vigentes forman más de 4 tramos y SAP solo admite 4: ' +
              'la boleta nueva se emitió como un rango corrido de la primera a la última fecha. ' +
              'El total de días es correcto, pero el detalle del R-300 no lo refleja. Conviene revisarla.',
          }
        : nuevas.length
          ? { advertencia: `La boleta cubría días que siguen vigentes, así que se reemitió. Nuevo N°: ${nuevas.join(', ')}.` }
          : arrastradas.length
            ? {
                advertencia: `El registro de SAP también cubre estas fechas, que quedaron en ${nombreEstado}: ${arrastradas.join(', ')}.`,
                fechas_arrastradas: arrastradas,
              }
            : {}),
    };
  }

  /** Fechas DD-MM-AAAA que @PLVCH guarda dentro de U_COMMENT. */
  private fechasDeComment(comment: unknown): string[] {
    const leido = leerComment(comment);
    return leido ? leido.dias.map((d) => d.ddmm) : (String(comment ?? '').match(FECHA_DDMM) ?? []);
  }

  /** Largo máximo de U_COMMENT en SAP. */
  private async maxComment() {
    return (await this.largosMaximosPlvch()).get('U_COMMENT') ?? MAX_COMMENT_SAP;
  }

  /**
   * Reconstruye U_COMMENT quitando las fechas indicadas y conservando turnos y texto libre.
   * Mantiene el formato de la boleta: la corta sigue corta y la larga sigue larga, salvo
   * que no entre en `max`.
   */
  private commentSin(comment: unknown, quitarDdmm: Set<string>, max: number): string {
    const leido = leerComment(comment);
    const quedan = () => escribirComment(leido!.dias.filter((d) => !quitarDdmm.has(d.ddmm)), leido!.texto);
    if (leido?.corto) return quedan();
    const largo = String(comment ?? '')
      .split(', ')
      .filter((parte) => {
        const fecha = parte.match(/^(\d{2}-\d{2}-\d{4})/);
        return !fecha || !quitarDdmm.has(fecha[1]);
      })
      .join(', ');
    return leido && largo.length > max ? quedan() : largo;
  }

  /**
   * Rechaza algunos días de una vacación aprobada sin tocar el resto.
   *
   * En SAP no se edita un documento emitido: se anula la boleta y se emite una nueva con
   * los días que siguen vigentes. Editar en el lugar obligaría a recalcular los periodos, y
   * quitar días del medio puede generar más de 4 tramos, que es lo único que @PLVCH admite;
   * al colapsarlos la boleta diría un rango corrido que no ocurrió, sin aviso ninguno.
   *
   * El orden es obligatorio: primero anular, después insertar. Al revés, el chequeo de
   * duplicados rechaza la boleta nueva, porque la vieja todavía cubre esos mismos días.
   * Si el INSERT falla se devuelve la vieja a 'A', o el empleado se quedaría sin nada.
   */
  async rechazoParcial(body: Body) {
    const idSolicitud = integer(body.id_solicitud, 'id_solicitud');
    const rechazadas = [...new Set(
      (Array.isArray(body.fechas_rechazadas) ? body.fechas_rechazadas : [])
        .map((f: unknown) => toIsoDate(f))
        .filter((f): f is string => f !== null),
    )];
    if (!rechazadas.length) {
      throw new BadRequestException('Indica al menos una fecha válida en "fechas_rechazadas".');
    }
    const comentario = isBlank(body.comentario) ? 'Días rechazados por el jefe' : String(body.comentario).slice(0, 200);

    // 1. La solicitud y sus fechas reales. No se confía en el cliente para la lista completa.
    const [solicitud] = await this.query(
      `SELECT "EMP_ID", "ESTADO", "TIPO", "MANAGER_ID", "ANTIGUEDAD", "COMENTARIO"
       FROM "MINOILDES"."VAC_SOLICITUD" WHERE "ID_SOLICITUD" = ?`,
      [idSolicitud], 'VAC_SOLICITUD');
    if (!solicitud) throw new NotFoundException(`No existe la solicitud ${idSolicitud}.`);
    if (String(solicitud.ESTADO ?? '').toUpperCase() !== 'APROBADO') {
      throw new BadRequestException(
        `La solicitud ${idSolicitud} está en ${solicitud.ESTADO}. El rechazo parcial es solo para las aprobadas; ` +
        'una que no se aprobó no tiene boleta en SAP y se rechaza por el camino normal.',
      );
    }

    const detalle = await this.query(
      `SELECT "FECHA", "TURNO", "OBSERVACION" FROM "MINOILDES"."VAC_DETALLE_FECHAS" WHERE "ID_SOLICITUD" = ?`,
      [idSolicitud], 'VAC_DETALLE_FECHAS');
    const conIso = detalle
      .map((d) => ({ turno: d.TURNO, observacion: d.OBSERVACION, iso: toIsoDate(d.FECHA) }))
      .filter((d): d is { turno: unknown; observacion: unknown; iso: string } => d.iso !== null);
    if (!conIso.length) throw new NotFoundException(`La solicitud ${idSolicitud} no tiene fechas registradas.`);

    const todas = conIso.map((d) => d.iso);
    const ajenas = rechazadas.filter((f) => !todas.includes(f));
    if (ajenas.length) {
      throw new BadRequestException(`Estas fechas no pertenecen a la solicitud ${idSolicitud}: ${ajenas.join(', ')}.`);
    }

    // Acá el rechazo es por fecha, así que se mira solo lo que se está rechazando:
    // en una solicitud mitad pasada y mitad por venir, los días futuros siguen siendo
    // rechazables y los ya tomados no.
    const yaTomadas = rechazadas.filter((f) => f < hoyLaPaz()).sort();
    if (yaTomadas.length) {
      throw new BadRequestException(
        `Estos días ya pasaron y la solicitud está aprobada, así que el empleado ya se los tomó: ` +
        `${yaTomadas.map(dmy).join(', ')}. Anular la boleta dejaría el R-300 diciendo que nunca se ` +
        'gozaron. Si no llegó a tomarlos, corregilo en SAP.',
      );
    }

    const setRechazadas = new Set(rechazadas);
    const quedanLocal = conIso.filter((d) => !setRechazadas.has(d.iso));
    const aDdmm = (iso: string) => iso.split('-').reverse().join('-');
    const rechazadasDdmm = new Set(rechazadas.map(aDdmm));

    // 2. Boleta vigente de SAP que cubre esas fechas.
    const filtro = this.filtroFechasComment([...rechazadasDdmm]);
    const [boleta] = this.conFechas(await this.query(
      `SELECT * FROM "BD_MINOIL_PROD"."@PLVCH"
       WHERE "U_EMPID" = ? AND ("U_ESTADO" IS NULL OR "U_ESTADO" <> 'R')
       AND ${filtro.sql}
       ORDER BY "Code" DESC`,
      [integer(solicitud.EMP_ID, 'emp_id'), ...filtro.params], 'localizar boleta @PLVCH'), [...rechazadasDdmm]);

    const resultadoSap = boleta
      ? await this.reemitirBoleta(boleta, rechazadasDdmm)
      : { estado: 'sin_registro' as const, anulada: null, nueva: null, colapsado: false };

    // 3. Recién ahora la base local, con SAP ya resuelto (misma convención que la aprobación).
    const nuevaSolicitud = await this.partirSolicitud(idSolicitud, solicitud, quedanLocal, comentario);

    // @PLVCH solo tiene 4 casilleros de periodo. Si lo que queda son más tramos, la boleta
    // se emite como un rango corrido que no ocurrió: hay que decirlo, no dejarlo pasar.
    const advertencia = resultadoSap.colapsado
      ? 'Los días que quedan forman más de 4 tramos y SAP solo admite 4: la boleta nueva se emitió como ' +
        'un rango corrido de la primera a la última fecha. El total de días es correcto, pero el detalle ' +
        'del R-300 no refleja los días sueltos. Conviene revisarla.'
      : null;

    // El rechazo parcial es su propio hecho: no es "la rechazaron", es "le sacaron
    // estos días". El servicio de notificaciones necesita las dos listas para redactarlo.
    try {
      const ctx = await this.contextoDeNotificacion(idSolicitud);
      if (ctx) {
        await this.notificaciones.diasRechazados({
          empId: ctx.empId,
          solicitudId: idSolicitud,
          rechazadas,
          vigentes: quedanLocal.map((d) => d.iso),
          comentario,
        });
      }
    } catch (e) {
      this.log.warn(`No se pudo derivar el rechazo parcial de ${idSolicitud}: ${(e as Error)?.message ?? e}`);
    }

    return {
      success: true,
      message: quedanLocal.length
        ? `Se rechazaron ${rechazadas.length} día(s). Quedan ${quedanLocal.length} vigente(s).`
        : `Se rechazaron todos los días de la solicitud ${idSolicitud}.`,
      solicitud_rechazada: idSolicitud,
      solicitud_nueva: nuevaSolicitud,
      fechas_rechazadas: rechazadas,
      fechas_vigentes: quedanLocal.map((d) => d.iso),
      sap: resultadoSap,
      ...(advertencia ? { advertencia } : {}),
    };
  }

  /** Anula la boleta y emite una nueva con lo que queda. Compensa si el INSERT falla. */
  private async reemitirBoleta(boleta: Row, rechazadasDdmm: Set<string>) {
    const code = String(boleta.Code);
    const estadoPrevio = boleta.U_ESTADO ?? null;
    const quedanDdmm = this.fechasDeComment(boleta.U_COMMENT).filter((f) => !rechazadasDdmm.has(f));

    await this.query(
      `UPDATE "BD_MINOIL_PROD"."@PLVCH" SET "U_ESTADO" = 'R' WHERE "Code" = ?`,
      [code], 'anular boleta @PLVCH');

    if (!quedanDdmm.length) {
      return { estado: 'anulada' as const, anulada: code, nueva: null, colapsado: false };
    }

    try {
      const quedanIso = quedanDdmm.map((f) => f.split('-').reverse().join('-')).sort();
      const { periodos, colapsado } = periodosSap(quedanIso);
      const nuevo = await this.insertarBoletaDerivada(boleta, quedanIso, periodos, rechazadasDdmm);
      return { estado: 'reemitida' as const, anulada: code, nueva: nuevo, colapsado };
    } catch (error: any) {
      const motivo = String(error?.response?.message ?? error?.message ?? error);
      // Devolver la boleta vieja a su estado anterior: si no, el empleado pierde todos los días.
      try {
        await this.query(
          `UPDATE "BD_MINOIL_PROD"."@PLVCH" SET "U_ESTADO" = ? WHERE "Code" = ?`,
          [estadoPrevio, code], 'revertir anulación @PLVCH');
      } catch (revertError: any) {
        // Lo peor que puede pasar: la boleta quedó anulada y sin reemplazo. Se dice cuál
        // es y en qué estado estaba, que es lo único que hace falta para arreglarla a mano.
        // Antes este error tapaba al original y nadie sabía qué había quedado abierto.
        this.log.error(
          `La boleta ${code} quedó ANULADA sin reemplazo en SAP y no se pudo revertir a ` +
          `'${estadoPrevio}'. Emitir la nueva falló por: ${motivo}. Revertir falló por: ` +
          `${String(revertError?.message ?? revertError)}.`);
        throw new HttpException({
          success: false,
          message: `No se pudo emitir la boleta nueva en SAP y tampoco revertir la anulación: la boleta ` +
            `${code} quedó anulada y sin reemplazo. El rechazo NO se guardó. Hay que corregirla a mano ` +
            `en SAP (volver "${code}" a estado '${estadoPrevio}') antes de reintentar.`,
        }, 502);
      }
      this.log.warn(`No se pudo reemitir la boleta ${code}; se la devolvió a '${estadoPrevio}'. Motivo: ${motivo}`);
      throw new HttpException({
        success: false,
        message: 'No se pudo emitir la boleta nueva en SAP. La vacación quedó como estaba, sin cambios.',
      }, 502);
    }
  }

  /** Copia la boleta cambiando solo lo que depende de las fechas. */
  private async insertarBoletaDerivada(
    boleta: Row, quedanIso: string[], periodos: { desde: string; hasta: string; dias: number }[], rechazadasDdmm: Set<string>,
  ) {
    const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/La_Paz' });
    const p = (i: number) => periodos[i];
    // Fuera del armado de columnas: insertarEnPlvch puede llamarlo varias veces y esto
    // no depende del Code.
    const comment = this.commentSin(boleta.U_COMMENT, rechazadasDdmm, await this.maxComment());

    const construir = (code: string): [string, unknown][] => [
      ['Code', code], ['Name', code], ['U_DOCVAC', Number(code)], ['U_FECHA', hoy], ['U_HORA', 0],
      ['U_EMPID', boleta.U_EMPID],
      ['U_COMMENT', comment],
      ['U_AUTOR', '0'],
      ['U_FROMDATE', p(0)?.desde ?? null], ['U_TODATE', p(0)?.hasta ?? null],
      ['U_NUMDIAS', quedanIso.length],
      ['U_TIPO', boleta.U_TIPO ?? null], ['U_AUTORIZA', boleta.U_AUTORIZA ?? null],
      ['U_ANIO', boleta.U_ANIO ?? null], ['U_BRANCH', boleta.U_BRANCH ?? null], ['U_DEPT', boleta.U_DEPT ?? null],
      ['U_NAMEEMP', boleta.U_NAMEEMP ?? null], ['U_NAMECREA', boleta.U_NAMECREA ?? null],
      ['U_NAMEAUTORIZ', boleta.U_NAMEAUTORIZ ?? null],
      ['U_ESTADO', 'A'], ['U_STARTDATE', boleta.U_STARTDATE ?? null],
      ['U_NUMDIAS1', p(0)?.dias ?? 0], ['U_NUMDIAS2', p(1)?.dias ?? 0],
      ['U_NUMDIAS3', p(2)?.dias ?? 0], ['U_NUMDIAS4', p(3)?.dias ?? 0],
      ['U_FROMDATE1', p(1)?.desde ?? null], ['U_TODATE1', p(1)?.hasta ?? null],
      ['U_FROMDATE2', p(2)?.desde ?? null], ['U_TODATE2', p(2)?.hasta ?? null],
      ['U_FROMDATE3', p(3)?.desde ?? null], ['U_TODATE3', p(3)?.hasta ?? null],
      ['U_FROMDATE4', null], ['U_TODATE4', null],
    ];

    return this.insertarEnPlvch(construir);
  }

  /** Marca la solicitud como rechazada y crea una nueva, aprobada, con los días que quedan. */
  private async partirSolicitud(idSolicitud: number, solicitud: Row, quedan: { turno: unknown; observacion: unknown; iso: string }[], comentario: string) {
    await this.query('CALL "MINOILDES"."VAC_ACTUALIZAR_ESTADO"(?, ?, ?)',
      [idSolicitud, 'RECHAZADO', comentario.slice(0, 200)], 'VAC_ACTUALIZAR_ESTADO');

    if (!quedan.length) return null;

    const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/La_Paz' });
    const totalDias = quedan.reduce((sum, d) => sum + VacacionesService.diasPorTurno(d.turno), 0);

    return this.db.transaction(async (query) => {
      await query(
        `INSERT INTO "MINOILDES"."VAC_SOLICITUD"
         ("EMP_ID", "FECHA_SOLICITUD", "ESTADO", "TIPO", "TOTAL_DIAS", "COMENTARIO", "MANAGER_ID", "ANTIGUEDAD")
         VALUES (?, TO_DATE(?, 'YYYY-MM-DD'), ?, ?, ?, ?, ?, ?)`,
        [solicitud.EMP_ID, hoy, 'APROBADO', solicitud.TIPO, totalDias,
          `Reemplaza a la solicitud ${idSolicitud}, con días rechazados`, solicitud.MANAGER_ID, solicitud.ANTIGUEDAD]);

      const [{ ID: nuevoId }] = await query('SELECT MAX("ID_SOLICITUD") AS ID FROM "MINOILDES"."VAC_SOLICITUD"');

      for (const d of quedan) {
        await query(
          `INSERT INTO "MINOILDES"."VAC_DETALLE_FECHAS" ("ID_SOLICITUD", "FECHA", "TURNO", "OBSERVACION")
           VALUES (?, TO_DATE(?, 'YYYY-MM-DD'), ?, ?)`,
          [nuevoId, d.iso, d.turno, optional(d.observacion)]);
      }

      // Los reemplazantes siguen siendo los mismos: la vacación es la misma, con menos días.
      const reemplazantes = await query(
        `SELECT "EMP_ID", "NOMBRE", "CARGO", "TELEFONO", "TIPO" FROM "MINOILDES"."VAC_REEMPLAZANTES"
         WHERE "ID_SOLICITUD" = ?`, [idSolicitud]);
      for (const r of reemplazantes) {
        await query(
          `INSERT INTO "MINOILDES"."VAC_REEMPLAZANTES" ("ID_SOLICITUD", "EMP_ID", "NOMBRE", "CARGO", "TELEFONO", "TIPO")
           VALUES (?, ?, ?, ?, ?, ?)`,
          [nuevoId, r.EMP_ID, r.NOMBRE, r.CARGO, r.TELEFONO, r.TIPO]);
      }
      return nuevoId;
    });
  }
}
