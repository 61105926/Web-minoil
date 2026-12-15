import { BadRequestException, Inject, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import type { Readable } from 'stream';
import { DatabaseService } from '../database/database.service';
import { MinioService, ObjetoNoEncontrado } from '../minio/minio.service';
import { PerfilVehiculo } from './perfil';

export const FOTO_MAX_BYTES = 2 * 1024 * 1024;
const TABLA = '"MINOILDES"."CONTROL_VEHICULO"';
/** Bolivia no tiene horario de verano: las fechas de los filtros se interpretan siempre en UTC-4. */
const ZONA_BOLIVIA = '-04:00';
const DIA_MS = 24 * 60 * 60 * 1000;
const MAX_FILAS = 1000;
const ULTIMOS_DEL_CHOFER = 10;
/** Carpeta dentro del bucket de MinIO. */
const CARPETA_FOTOS = 'control-vehiculo';
const EXTENSION: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

export interface UsuarioVehiculo {
  username: string;
  fullName?: string | null;
  empId?: string | number | null;
  cargo?: string | null;
  perfil: PerfilVehiculo;
}

/** Lo que entrega FileInterceptor (multer en memoria). */
export interface FotoSubida {
  buffer: Buffer;
  mimetype: string;
  size: number;
}

export interface RegistroVehiculo {
  id: number;
  fecha: string;
  usuario: string;
  nombre: string | null;
  placa: string;
  kilometraje: number;
  nivelCombustible: number;
  fotoBytes: number;
}

export interface DatosRegistro {
  placa: string;
  kilometraje: number;
  nivelCombustible: number;
  fotoTipo: string;
}

/** Tipo real de la imagen según sus primeros bytes (no se confía en el mimetype que manda el navegador). */
function tipoImagen(b: Buffer): string | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b.length > 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

export function normalizarPlaca(valor: unknown): string {
  return String(valor ?? '').toUpperCase().replace(/[\s-]/g, '');
}

export function validarRegistro(body: Record<string, unknown>, foto: FotoSubida | undefined): DatosRegistro {
  const placa = normalizarPlaca(body.placa);
  if (!/^[A-Z0-9]{5,8}$/.test(placa)) {
    throw new BadRequestException('La placa no es válida. Escríbela sin espacios, por ejemplo 1393HEN.');
  }

  const km = String(body.kilometraje ?? '').trim();
  if (!/^\d{1,7}$/.test(km)) {
    throw new BadRequestException('El kilometraje debe ser un número entero, sin puntos ni comas.');
  }

  const nivel = String(body.nivelCombustible ?? '').trim();
  if (!/^[1-5]$/.test(nivel)) {
    throw new BadRequestException('El nivel de combustible debe ser un número del 1 al 5.');
  }

  if (!foto?.buffer?.length) throw new BadRequestException('Falta la fotografía.');
  if (foto.size > FOTO_MAX_BYTES) throw new BadRequestException('La fotografía no puede pesar más de 2 MB.');
  const fotoTipo = tipoImagen(foto.buffer);
  if (!fotoTipo) throw new BadRequestException('La fotografía debe ser una imagen JPG, PNG o WebP.');

  return { placa, kilometraje: Number(km), nivelCombustible: Number(nivel), fotoTipo };
}

const FECHA = /^\d{4}-\d{2}-\d{2}$/;

/** Fecha de hoy en Bolivia, como AAAA-MM-DD. */
function hoyBolivia(): string {
  return new Date(Date.now() - 4 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** Ruta de la foto en el bucket: control-vehiculo/AAAA/MM/DD/PLACA-uuid.jpg (fecha de Bolivia). */
export function rutaFoto(placa: string, tipo: string): string {
  const [anio, mes, dia] = hoyBolivia().split('-');
  return `${CARPETA_FOTOS}/${anio}/${mes}/${dia}/${placa}-${randomUUID()}.${EXTENSION[tipo] ?? 'jpg'}`;
}

/** Instante UTC en que empieza el día `fecha` en Bolivia, en el formato que espera TO_TIMESTAMP. */
function inicioDelDia(fecha: string, diasExtra = 0): string {
  const ms = new Date(`${fecha}T00:00:00${ZONA_BOLIVIA}`).getTime() + diasExtra * DIA_MS;
  return new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
}

/** Rango [desde, hasta] en días de Bolivia; por defecto los últimos 7 días. */
export function rangoFechas(desde?: string, hasta?: string): { desde: string; hasta: string } {
  const fin = hasta || hoyBolivia();
  const inicio = desde || new Date(new Date(`${fin}T00:00:00Z`).getTime() - 6 * DIA_MS).toISOString().slice(0, 10);
  for (const f of [inicio, fin]) {
    if (!FECHA.test(f) || Number.isNaN(new Date(`${f}T00:00:00Z`).getTime())) {
      throw new BadRequestException('Las fechas deben tener formato AAAA-MM-DD.');
    }
  }
  if (inicio > fin) throw new BadRequestException('La fecha "desde" no puede ser posterior a "hasta".');
  return { desde: inicio, hasta: fin };
}

/** HANA devuelve los TIMESTAMP como "AAAA-MM-DD HH:MM:SS.fffffff" sin zona; CREATED_AT está en UTC. */
function fechaIso(valor: unknown): string {
  if (valor instanceof Date) return valor.toISOString();
  const texto = String(valor ?? '');
  return /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/.test(texto) ? `${texto.replace(' ', 'T').slice(0, 23)}Z` : texto;
}

function aRegistro(fila: any): RegistroVehiculo {
  return {
    id: Number(fila.ID),
    fecha: fechaIso(fila.CREATED_AT),
    usuario: String(fila.USUARIO ?? ''),
    nombre: fila.NOMBRE ?? null,
    placa: String(fila.PLACA ?? ''),
    kilometraje: Number(fila.KILOMETRAJE),
    nivelCombustible: Number(fila.NIVEL_COMBUSTIBLE),
    fotoBytes: Number(fila.FOTO_BYTES ?? 0),
  };
}

const COLUMNAS = '"ID", "USUARIO", "NOMBRE", "PLACA", "KILOMETRAJE", "NIVEL_COMBUSTIBLE", "FOTO_BYTES", "CREATED_AT"';

@Injectable()
export class ControlVehiculoService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(MinioService) private readonly minio: MinioService,
  ) {}

  /** Envuelve los errores de HANA: registra el código en el log y responde un mensaje claro. */
  private async conHana<T>(operacion: string, mensaje: string, fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (error: any) {
      const tablaFalta = error?.code === 259 || /invalid table name/i.test(String(error?.message));
      console.error(
        `[CONTROL-VEHICULO] Falló ${operacion}; código HANA: ${error?.code ?? 'no disponible'}` +
          (tablaFalta ? ' (falta la tabla: ejecutar backend/sql/control-vehiculo.sql)' : ''),
      );
      throw new ServiceUnavailableException(mensaje);
    }
  }

  /** Envuelve los errores de MinIO igual que los de HANA. */
  private async conMinio<T>(operacion: string, mensaje: string, fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (error: any) {
      if (error instanceof ObjetoNoEncontrado) throw new NotFoundException('Foto no encontrada.');
      console.error(`[CONTROL-VEHICULO] Falló ${operacion} en MinIO: ${error?.code ?? 'error'} ${error?.message ?? ''}`.trim());
      throw new ServiceUnavailableException(mensaje);
    }
  }

  async crear(usuario: UsuarioVehiculo, body: Record<string, unknown>, foto: FotoSubida | undefined) {
    const datos = validarRegistro(body, foto);
    const ruta = rutaFoto(datos.placa, datos.fotoTipo);

    // Primero la foto: si MinIO falla no queda un registro sin foto.
    await this.conMinio('la subida de la foto', 'No se pudo guardar la foto. Intenta de nuevo en unos minutos.', () =>
      this.minio.subir(ruta, foto!.buffer, datos.fotoTipo),
    );

    try {
      await this.conHana('el guardado', 'No se pudo guardar el registro. Intenta de nuevo en unos minutos.', () =>
        this.db.execute(
          `INSERT INTO ${TABLA}
            ("USUARIO", "NOMBRE", "EMP_ID", "CARGO", "PLACA", "KILOMETRAJE", "NIVEL_COMBUSTIBLE",
             "FOTO_RUTA", "FOTO_TIPO", "FOTO_BYTES", "CREATED_AT")
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_UTCTIMESTAMP)`,
          [
            usuario.username,
            usuario.fullName || null,
            usuario.empId != null ? String(usuario.empId) : null,
            usuario.cargo || null,
            datos.placa,
            datos.kilometraje,
            datos.nivelCombustible,
            ruta,
            datos.fotoTipo,
            foto!.buffer.length,
          ],
        ),
      );
    } catch (error) {
      // Sin fila en HANA nadie llegaría a esa foto: se borra para no dejarla huérfana en el bucket.
      await this.minio.borrar(ruta).catch((e: any) =>
        console.error(`[CONTROL-VEHICULO] No se pudo borrar la foto huérfana ${ruta}: ${e?.code ?? e?.message}`),
      );
      throw error;
    }
    return { success: true, message: 'Registro guardado.' };
  }

  /** Chofer: sus últimos registros. Jefe de distribución: todos los del rango de fechas. */
  async listar(usuario: UsuarioVehiculo, desde?: string, hasta?: string): Promise<RegistroVehiculo[]> {
    if (usuario.perfil === 'chofer') {
      const filas = await this.conHana('la consulta', 'No se pudieron cargar tus registros.', () =>
        this.db.query(
          `SELECT ${COLUMNAS} FROM ${TABLA} WHERE "USUARIO" = ? ORDER BY "CREATED_AT" DESC LIMIT ${ULTIMOS_DEL_CHOFER}`,
          [usuario.username],
          true,
        ),
      );
      return filas.map(aRegistro);
    }

    const rango = rangoFechas(desde, hasta);
    const filas = await this.conHana('la consulta', 'No se pudieron cargar los registros.', () =>
      this.db.query(
        `SELECT ${COLUMNAS} FROM ${TABLA}
         WHERE "CREATED_AT" >= TO_TIMESTAMP(?, 'YYYY-MM-DD HH24:MI:SS')
           AND "CREATED_AT" <  TO_TIMESTAMP(?, 'YYYY-MM-DD HH24:MI:SS')
         ORDER BY "CREATED_AT" DESC LIMIT ${MAX_FILAS}`,
        [inicioDelDia(rango.desde), inicioDelDia(rango.hasta, 1)],
        true,
      ),
    );
    return filas.map(aRegistro);
  }

  /** La foto de un registro. Un chofer solo puede ver las suyas (las demás responden 404). */
  async foto(usuario: UsuarioVehiculo, id: number): Promise<{ contenido: Readable; tipo: string }> {
    if (!Number.isSafeInteger(id) || id <= 0) throw new NotFoundException('Foto no encontrada.');
    const filas = await this.conHana('la lectura de la foto', 'No se pudo cargar la foto.', () =>
      this.db.query(`SELECT "USUARIO", "FOTO_RUTA", "FOTO_TIPO" FROM ${TABLA} WHERE "ID" = ?`, [id], true),
    );
    const fila = filas[0];
    if (!fila?.FOTO_RUTA || (usuario.perfil === 'chofer' && fila.USUARIO !== usuario.username)) {
      throw new NotFoundException('Foto no encontrada.');
    }
    const contenido = await this.conMinio('la lectura de la foto', 'No se pudo cargar la foto.', () =>
      this.minio.leer(String(fila.FOTO_RUTA)),
    );
    return { contenido, tipo: String(fila.FOTO_TIPO || 'image/jpeg') };
  }
}
