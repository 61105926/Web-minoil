import {
  BadRequestException,
  HttpException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { SalasService } from '../salas/salas.service';

/**
 * R-15: vencimientos por sala. El mercaderista anota cuántas unidades de cada producto hay en
 * la sala y con qué fecha vencen, y revisa lo que se cargó en el mes.
 *
 * Viene del Laravel R-15-Minoil (pantallas Inventario y Consulta) y guarda en la misma tabla,
 * con sus mismas reglas:
 * - En cada mes hay un registro por sala, producto, tipo de censo y vencimiento: si ya se cargó
 *   este mes, se cambia la cantidad en vez de agregar otro.
 * - La consulta muestra lo cargado en el mes en curso, y desde ahí se puede borrar.
 * - El vencimiento va de hace un año a dentro de tres.
 */

const ZONA = 'America/La_Paz';
const T_LOTES = '"MINOILDES"."TRADE_StockLotes"';
const T_CENSO = '"MINOILDES"."TRADE_TipoCenso"';
const T_OCRD = '"BD_MINOIL_PROD"."OCRD"';
const T_OITM = '"BD_MINOIL_PROD"."OITM"';

/** Si no llega un tipo de censo se usa el 1, como hacía el Laravel. */
export const CENSO_COMUN = 1;
export const CANTIDAD_MAX = 99_999;
/** El Laravel guardaba el texto 'null' en Lote; se sigue igual que las filas que ya existen. */
const LOTE = 'null';

export interface UsuarioR15 {
  username: string;
  /** OCRD."Territory": solo se ven y se cargan salas de esta regional. */
  territorio: number;
  regional: string | null;
}

export interface SalaR15 {
  codigo: string;
  nombre: string;
  alias: string;
  /** OCRD."GlblLocNum", p. ej. HIPERMAXI. */
  cadena: string;
}

export interface ProductoR15 {
  codigo: string;
  nombre: string;
  codigoBarras: string;
}

export interface CensoR15 {
  id: number;
  nombre: string;
}

export interface RegistroR15 {
  sala: string;
  producto: string;
  nombre: string;
  codigoBarras: string;
  censo: number;
  /** AAAA-MM-DD */
  vencimiento: string;
  cantidad: number;
  /** Día en que se cargó, AAAA-MM-DD. */
  cargado: string;
}

const texto = (valor: unknown) => String(valor ?? '').trim();

/** Hoy en Bolivia, AAAA-MM-DD. */
export const hoyBolivia = (ahora = new Date()) => ahora.toLocaleDateString('en-CA', { timeZone: ZONA });

const partes = (fecha: string) => fecha.split('-').map(Number) as [number, number, number];
const iso = (fecha: Date) => fecha.toISOString().slice(0, 10);

/** AAAA-MM-DD que existe en el calendario, o null. */
export function fechaValida(valor: unknown): string | null {
  const t = texto(valor);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t)) return null;
  const [a, m, d] = partes(t);
  const fecha = new Date(Date.UTC(a, m - 1, d));
  return fecha.getUTCFullYear() === a && fecha.getUTCMonth() === m - 1 && fecha.getUTCDate() === d ? t : null;
}

/** Suma años a AAAA-MM-DD. El 29 de febrero pasa al 28 si el año no es bisiesto. */
function sumarAnios(fecha: string, anios: number): string {
  const [a, m, d] = partes(fecha);
  const resultado = new Date(Date.UTC(a + anios, m - 1, d));
  if (resultado.getUTCMonth() !== m - 1) resultado.setUTCDate(0);
  return iso(resultado);
}

const sumarDias = (fecha: string, dias: number) => {
  const [a, m, d] = partes(fecha);
  return iso(new Date(Date.UTC(a, m - 1, d + dias)));
};

/** El mes de `fecha` como rango [desde, hasta): su primer día y el primero del mes siguiente. */
function mesDe(fecha: string) {
  const [a, m] = partes(fecha);
  return { desde: `${fecha.slice(0, 7)}-01`, hasta: iso(new Date(Date.UTC(a, m, 1))) };
}

/** Vencimientos que se aceptan: de hace un año a dentro de tres (la regla del Laravel). */
export function rangoVencimiento(hoy: string) {
  return { desde: sumarAnios(hoy, -1), hasta: sumarAnios(hoy, 3) };
}

const dma = (fecha: string) => `${fecha.slice(8, 10)}/${fecha.slice(5, 7)}/${fecha.slice(0, 4)}`;

/** Un DATE de HANA llega como 'AAAA-MM-DD'; un TIMESTAMP, con la hora detrás. */
const dia = (valor: unknown) => (valor instanceof Date ? valor.toISOString() : String(valor ?? '')).slice(0, 10);

/** UPDATE y DELETE devuelven cuántas filas tocaron; sin filas, DatabaseService devuelve []. */
const filasAfectadas = (resultado: unknown) => (typeof resultado === 'number' ? resultado : 0);

@Injectable()
export class R15Service {
  private readonly log = new Logger('R-15');

  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(SalasService) private readonly salas: SalasService,
  ) {}

  /** Lo que necesita el formulario: salas de la regional, productos, tipos de censo y el rango del vencimiento. */
  async catalogo(usuario: UsuarioR15) {
    const hoy = hoyBolivia();
    const [salas, productos, censos] = await this.enSap('leer las salas y los productos de SAP', () =>
      Promise.all([this.salas.getSalasPorTerritorio(usuario.territorio), this.productos(), this.censos()]),
    );

    const unicas = new Map<string, SalaR15>();
    for (const s of salas) {
      const codigo = texto(s.codigo);
      if (codigo && !unicas.has(codigo)) {
        unicas.set(codigo, { codigo, nombre: texto(s.nombre) || codigo, alias: texto(s.alias), cadena: texto(s.glblLocNum) });
      }
    }

    return {
      regional: usuario.regional,
      /** AAAA-MM: el mes que muestra la consulta. */
      mes: hoy.slice(0, 7),
      vencimiento: rangoVencimiento(hoy),
      salas: [...unicas.values()],
      productos,
      censos,
    };
  }

  /** Lo cargado en la sala este mes, lo último primero. */
  async registros(usuario: UsuarioR15, salaPedida: unknown): Promise<{ mes: string; registros: RegistroR15[] }> {
    const sala = this.codigo(salaPedida, 'sala');
    const hoy = hoyBolivia();
    const { desde, hasta } = mesDe(hoy);

    return this.enSap('leer lo cargado en la sala', async () => {
      await this.exigirSala(usuario, sala);
      const filas = await this.db.query(
        `SELECT t0."ItemCode", t1."ItemName", t1."CodeBars", t0."IdCenso", t0."FV", t0."Stock", t0."CreateDate"
         FROM ${T_LOTES} t0
         LEFT JOIN ${T_OITM} t1 ON t1."ItemCode" = t0."ItemCode"
         WHERE t0."CardCode" = ?
           AND t0."CreateDate" >= TO_DATE(?, 'YYYY-MM-DD') AND t0."CreateDate" < TO_DATE(?, 'YYYY-MM-DD')
         ORDER BY t0."CreateDate" DESC, t1."ItemName", t0."FV"`,
        [sala, desde, hasta],
      );
      return {
        mes: hoy.slice(0, 7),
        registros: filas.map((f: any) => {
          const cantidad = Number(f.Stock);
          return {
            sala,
            producto: texto(f.ItemCode),
            nombre: texto(f.ItemName),
            codigoBarras: texto(f.CodeBars),
            censo: Number(f.IdCenso),
            vencimiento: dia(f.FV),
            cantidad: Number.isFinite(cantidad) ? cantidad : 0,
            cargado: dia(f.CreateDate),
          };
        }),
      };
    });
  }

  /** Guarda la cantidad de un producto en la sala. Si ya se cargó este mes con el mismo censo y vencimiento, la reemplaza. */
  async guardar(usuario: UsuarioR15, body: Record<string, unknown>): Promise<{ accion: 'creado' | 'actualizado'; nombre: string }> {
    const sala = this.codigo(body.sala, 'sala');
    const producto = this.codigo(body.producto, 'producto');
    const censo = this.censoDe(body.censo);
    const hoy = hoyBolivia();
    const vencimiento = this.vencimientoDe(body.vencimiento, hoy);
    const cantidad = this.cantidadDe(body.cantidad);
    const { desde, hasta } = mesDe(hoy);

    return this.enSap('guardar el registro', async () => {
      await this.exigirSala(usuario, sala);
      const nombre = await this.exigirProducto(producto);
      await this.exigirCenso(censo);

      const actualizadas = filasAfectadas(
        await this.db.query(
          `UPDATE ${T_LOTES} SET "Stock" = ?
           WHERE "CardCode" = ? AND "ItemCode" = ? AND "IdCenso" = ? AND "FV" = TO_DATE(?, 'YYYY-MM-DD')
             AND "CreateDate" >= TO_DATE(?, 'YYYY-MM-DD') AND "CreateDate" < TO_DATE(?, 'YYYY-MM-DD')`,
          [cantidad, sala, producto, censo, vencimiento, desde, hasta],
        ),
      );
      if (!actualizadas) {
        await this.db.query(
          `INSERT INTO ${T_LOTES} ("CardCode", "ItemCode", "Lote", "FV", "Stock", "CreateDate", "IdCenso")
           VALUES (?, ?, ?, TO_DATE(?, 'YYYY-MM-DD'), ?, TO_DATE(?, 'YYYY-MM-DD'), ?)`,
          [sala, producto, LOTE, vencimiento, cantidad, hoy, censo],
        );
      }

      const accion = actualizadas ? 'actualizado' : 'creado';
      // La tabla no guarda quién cargó: este log es el único rastro.
      this.log.log(`${usuario.username || 'sin usuario'} ${accion}: ${producto} en ${sala}, ${cantidad} u., vence ${vencimiento}, censo ${censo}`);
      return { accion, nombre };
    });
  }

  /**
   * Borra un registro del mes. La tabla no tiene id: se ubica por todos sus datos, como hacía el
   * Laravel. Si la cantidad cambió desde que se listó, no se borra nada y responde 404.
   */
  async eliminar(usuario: UsuarioR15, body: Record<string, unknown>): Promise<{ borrados: number }> {
    const sala = this.codigo(body.sala, 'sala');
    const producto = this.codigo(body.producto, 'producto');
    // Aquí no hay censo por defecto: borrar el del censo 1 sin que lo pidan sería borrar otro registro.
    const censo = typeof body.censo === 'number' ? body.censo : NaN;
    const vencimiento = fechaValida(body.vencimiento);
    const cargado = fechaValida(body.cargado);
    const cantidad = typeof body.cantidad === 'number' ? body.cantidad : NaN;
    if (!Number.isSafeInteger(censo) || !vencimiento || !cargado || !Number.isFinite(cantidad)) {
      throw new BadRequestException('Faltan datos del registro a borrar: censo, vencimiento, fecha de carga o cantidad.');
    }
    if (cargado < mesDe(hoyBolivia()).desde) throw new BadRequestException('Solo se pueden borrar los registros de este mes.');

    return this.enSap('borrar el registro', async () => {
      await this.exigirSala(usuario, sala);
      const borrados = filasAfectadas(
        await this.db.query(
          `DELETE FROM ${T_LOTES}
           WHERE "CardCode" = ? AND "ItemCode" = ? AND "IdCenso" = ? AND "FV" = TO_DATE(?, 'YYYY-MM-DD')
             AND "CreateDate" >= TO_DATE(?, 'YYYY-MM-DD') AND "CreateDate" < TO_DATE(?, 'YYYY-MM-DD') AND "Stock" = ?`,
          [sala, producto, censo, vencimiento, cargado, sumarDias(cargado, 1), cantidad],
        ),
      );
      if (!borrados) throw new NotFoundException('Ese registro ya no está: puede que lo hayan borrado o cambiado la cantidad.');
      this.log.log(
        `${usuario.username || 'sin usuario'} borró: ${producto} en ${sala}, ${cantidad} u., vence ${vencimiento}, censo ${censo}` +
          (borrados > 1 ? ` (${borrados} filas iguales)` : ''),
      );
      return { borrados };
    });
  }

  // ---------- lecturas ----------

  private async productos(): Promise<ProductoR15[]> {
    const filas = await this.db.query(`SELECT "ItemCode", "ItemName", "CodeBars" FROM ${T_OITM} WHERE "frozenFor" <> 'Y' ORDER BY "ItemName"`);
    return filas
      .map((f: any) => ({ codigo: texto(f.ItemCode), nombre: texto(f.ItemName), codigoBarras: texto(f.CodeBars) }))
      .filter((p: ProductoR15) => p.codigo);
  }

  private async censos(): Promise<CensoR15[]> {
    const filas = await this.db.query(`SELECT "Id", "Descripcion" FROM ${T_CENSO} ORDER BY "Id"`);
    return filas
      .map((f: any) => ({ id: Number(f.Id), nombre: texto(f.Descripcion) || `Censo ${f.Id}` }))
      .filter((c: CensoR15) => Number.isSafeInteger(c.id));
  }

  // ---------- validaciones ----------

  /** La sala tiene que ser una de las que lista el catálogo: cliente activo, con cadena y de la regional del usuario. */
  private async exigirSala(usuario: UsuarioR15, sala: string) {
    const filas = await this.db.query(
      `SELECT "CardCode" FROM ${T_OCRD}
       WHERE "CardCode" = ? AND "CardType" = 'C' AND "frozenFor" <> 'Y' AND IFNULL("GlblLocNum", '') <> '' AND "Territory" = ?`,
      [sala, usuario.territorio],
    );
    if (!filas.length) throw new BadRequestException('Elige una sala de tu regional.');
  }

  private async exigirProducto(producto: string): Promise<string> {
    const [fila] = await this.db.query(`SELECT "ItemName" FROM ${T_OITM} WHERE "ItemCode" = ? AND "frozenFor" <> 'Y'`, [producto]);
    if (!fila) throw new BadRequestException('Ese producto no existe o está congelado en SAP.');
    return texto(fila.ItemName);
  }

  private async exigirCenso(censo: number) {
    const filas = await this.db.query(`SELECT "Id" FROM ${T_CENSO} WHERE "Id" = ?`, [censo]);
    if (!filas.length) throw new BadRequestException('Elige un tipo de censo de la lista.');
  }

  private codigo(valor: unknown, campo: 'sala' | 'producto'): string {
    const t = texto(valor);
    if (!t || t.length > 50) throw new BadRequestException(campo === 'sala' ? 'Elige una sala.' : 'Elige un producto.');
    return t;
  }

  private censoDe(valor: unknown): number {
    const censo = valor == null || valor === '' ? CENSO_COMUN : Number(valor);
    if (!Number.isSafeInteger(censo) || censo < 1) throw new BadRequestException('Elige un tipo de censo de la lista.');
    return censo;
  }

  private vencimientoDe(valor: unknown, hoy: string): string {
    const vencimiento = fechaValida(valor);
    if (!vencimiento) throw new BadRequestException('La fecha de vencimiento debe tener formato AAAA-MM-DD.');
    const { desde, hasta } = rangoVencimiento(hoy);
    if (vencimiento < desde || vencimiento > hasta) {
      throw new BadRequestException(`La fecha de vencimiento debe estar entre el ${dma(desde)} y el ${dma(hasta)}.`);
    }
    return vencimiento;
  }

  private cantidadDe(valor: unknown): number {
    const cantidad = typeof valor === 'number' ? valor : typeof valor === 'string' && valor.trim() ? Number(valor) : NaN;
    if (!Number.isSafeInteger(cantidad) || cantidad < 1 || cantidad > CANTIDAD_MAX) {
      throw new BadRequestException('La cantidad debe ser un número entero entre 1 y 99.999.');
    }
    return cantidad;
  }

  /** Si HANA falla responde 503 con un mensaje para la pantalla; el detalle queda en el log. */
  private async enSap<T>(que: string, trabajo: () => Promise<T>): Promise<T> {
    try {
      return await trabajo();
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.log.error(`No se pudo ${que}: ${(error as Error)?.message ?? error}`);
      throw new ServiceUnavailableException(`No se pudo ${que}. Intenta de nuevo en unos minutos.`);
    }
  }
}
