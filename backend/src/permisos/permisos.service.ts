import { BadRequestException, ConflictException, Inject, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { perfilVehiculo } from '../control-vehiculo/perfil';
import { DatabaseService } from '../database/database.service';
import { MODULOS, type ModuloId, type Permisos, esModulo, nivelMayor, nivelValido, normalizarCargo, todosLosModulos } from './modulos';

const T_CARGO = '"MINOILDES"."WEB_PERMISO_CARGO"';
const T_USUARIO = '"MINOILDES"."WEB_PERMISO_USUARIO"';
/** Los permisos se leen de HANA como mucho una vez por minuto (y al instante después de guardar). */
const CACHE_MS = 60_000;
const EMPLEADOS_MS = 5 * 60_000;
const SEP = '\u0000';

export interface UsuarioToken {
  username?: string | null;
  cargo?: string | null;
}

export interface Empleado {
  usuario: string;
  nombre: string;
  cargo: string;
}

interface Configuracion {
  porCargo: Map<string, Permisos>;
  porUsuario: Map<string, { nombre: string | null; permisos: Permisos }>;
}

interface EstadoConfiguracion {
  /** null = modo inicial: las tablas están vacías o no existen y rigen los permisos por defecto. */
  config: Configuracion | null;
  tablaFalta: boolean;
  hasta: number;
}

const MODULOS_GENERALES: ModuloId[] = ['relevamiento-impostor', 'reemplazo-cerveza', 'programacion-relevamiento', 'materiales', 'distribuidores'];

/** Los permisos de antes de la pantalla de Permisos. Rigen mientras las tablas estén vacías o no existan. */
export function permisosPorDefecto(cargo: unknown): Permisos {
  const perfil = perfilVehiculo(cargo);
  if (perfil === 'chofer') return { 'control-vehiculo': 'registrar' };
  if (perfil === 'jefe') return { distribuidores: 'ver', 'control-vehiculo': 'todos' };
  return Object.fromEntries(MODULOS_GENERALES.map((m) => [m, 'ver'])) as Permisos;
}

/** Pantalla de inicio: el primer módulo del menú que el usuario puede ver (null si no ve ninguno). */
export function rutaInicio(permisos: Permisos): string | null {
  const modulo = MODULOS.find((m) => permisos[m.id]);
  return modulo ? `/${modulo.id}` : null;
}

const esTablaFaltante = (error: any) => error?.code === 259 || /invalid table name/i.test(String(error?.message));
/** HANA 131: otra transacción tenía las filas bloqueadas más tiempo del que esperamos. */
const esBloqueo = (error: any) => error?.code === 131 || /lock wait timeout/i.test(String(error?.message));
/** Si otra persona está guardando, esperar como mucho esto antes de avisar (en vez de dejar la pantalla esperando). */
const ESPERA_BLOQUEO_MS = 15_000;
const limpio = (v: unknown) => String(v ?? '').replace(/[\r\n]/g, ' ');

@Injectable()
export class PermisosService {
  private estado: EstadoConfiguracion | null = null;
  private empleadosCache: { lista: Empleado[]; hasta: number } | null = null;
  private avisoTablaFalta = false;

  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(ConfigService) private readonly config: ConfigService,
  ) {}

  /**
   * Usuarios de PERMISOS_ADMINS (.env, separados por coma): ven todos los módulos con el nivel más alto (Permisos
   * incluido), aunque su cargo no tenga ninguno. Un módulo nuevo les aparece sin tener que marcarlo en la matriz.
   */
  adminsFijos(): string[] {
    return String(this.config.get<string>('PERMISOS_ADMINS') ?? '')
      .split(',')
      .map((u) => u.trim().toLowerCase())
      .filter(Boolean);
  }

  esAdminFijo(username: unknown): boolean {
    return this.adminsFijos().includes(String(username ?? '').trim().toLowerCase());
  }

  private async configuracion(fresca = false): Promise<EstadoConfiguracion> {
    if (!fresca && this.estado && this.estado.hasta > Date.now()) return this.estado;
    try {
      const cargos = await this.db.query(`SELECT "CARGO", "MODULO", "NIVEL" FROM ${T_CARGO}`, [], true);
      const usuarios = await this.db.query(`SELECT "USUARIO", "MODULO", "NIVEL", "NOMBRE" FROM ${T_USUARIO}`, [], true);
      let config: Configuracion | null = null;
      if (cargos.length || usuarios.length) {
        config = { porCargo: new Map(), porUsuario: new Map() };
        for (const f of cargos) {
          if (!esModulo(f.MODULO) || !nivelValido(f.MODULO, f.NIVEL)) continue;
          const permisos = config.porCargo.get(String(f.CARGO)) ?? {};
          permisos[f.MODULO] = String(f.NIVEL);
          config.porCargo.set(String(f.CARGO), permisos);
        }
        for (const f of usuarios) {
          if (!esModulo(f.MODULO) || !nivelValido(f.MODULO, f.NIVEL)) continue;
          const usuario = String(f.USUARIO).toLowerCase();
          const actual = config.porUsuario.get(usuario) ?? { nombre: f.NOMBRE ?? null, permisos: {} };
          actual.permisos[f.MODULO] = String(f.NIVEL);
          config.porUsuario.set(usuario, actual);
        }
      }
      this.estado = { config, tablaFalta: false, hasta: Date.now() + CACHE_MS };
    } catch (error: any) {
      if (esTablaFaltante(error)) {
        if (!this.avisoTablaFalta) {
          console.warn('[PERMISOS] Faltan las tablas WEB_PERMISO_*: rigen los permisos por defecto (ejecutar backend/sql/permisos.sql).');
          this.avisoTablaFalta = true;
        }
        this.estado = { config: null, tablaFalta: true, hasta: Date.now() + CACHE_MS };
      } else if (this.estado) {
        // HANA no respondió: seguimos con los últimos permisos leídos y reintentamos en 10 s.
        console.error(`[PERMISOS] No se pudieron leer los permisos; código HANA: ${error?.code ?? 'no disponible'}. Se usan los últimos leídos.`);
        this.estado = { ...this.estado, hasta: Date.now() + 10_000 };
      } else {
        console.error(`[PERMISOS] No se pudieron leer los permisos; código HANA: ${error?.code ?? 'no disponible'}`);
        throw new ServiceUnavailableException('No se pudieron cargar los permisos. Intenta de nuevo en unos minutos.');
      }
    }
    return this.estado!;
  }

  /** Módulos que ve un usuario: los de su cargo más sus excepciones (o los por defecto en modo inicial); un admin del servidor, todos. */
  async permisosDe(usuario: UsuarioToken): Promise<Permisos> {
    if (this.esAdminFijo(usuario.username)) return todosLosModulos();
    const { config } = await this.configuracion();
    let permisos: Permisos;
    if (!config) {
      permisos = permisosPorDefecto(usuario.cargo);
    } else {
      permisos = { ...(config.porCargo.get(normalizarCargo(usuario.cargo)) ?? {}) };
      const extra = config.porUsuario.get(String(usuario.username ?? '').toLowerCase());
      for (const [modulo, nivel] of Object.entries(extra?.permisos ?? {})) {
        permisos[modulo as ModuloId] = nivelMayor(modulo as ModuloId, permisos[modulo as ModuloId], nivel);
      }
    }
    return permisos;
  }

  async mios(usuario: UsuarioToken) {
    const { config } = await this.configuracion();
    const permisos = await this.permisosDe(usuario);
    // El inicio sale de los módulos de su cargo: una excepción (p. ej. Materiales a un chofer) o ser admin del servidor
    // no le cambia la pantalla de entrada.
    const delCargo = config ? (config.porCargo.get(normalizarCargo(usuario.cargo)) ?? {}) : permisosPorDefecto(usuario.cargo);
    return { permisos, inicio: rutaInicio(delCargo) ?? rutaInicio(permisos) };
  }

  /** Empleados de SAP (la misma fuente que usa la sincronización con Keycloak). Usuario = AD o, si no tiene, CI. */
  async empleados(): Promise<Empleado[]> {
    if (this.empleadosCache && this.empleadosCache.hasta > Date.now()) return this.empleadosCache.lista;
    let filas: any[];
    try {
      filas = await this.db.query('CALL "MINOILDES"."R030EncuestadetrabajoDev"', [], true);
    } catch (error: any) {
      console.error(`[PERMISOS] Falló R030EncuestadetrabajoDev; código HANA: ${error?.code ?? 'no disponible'}`);
      throw new ServiceUnavailableException('No se pudo cargar la lista de empleados. Intenta de nuevo en unos minutos.');
    }
    const lista = filas
      .map((f) => ({
        usuario: (String(f.ExtEmpNo ?? '').trim() || String(f.ci ?? '').trim()).toLowerCase(),
        nombre: String(f.fullName ?? '').trim(),
        cargo: String(f.jobTitle ?? '').trim(),
      }))
      .filter((e) => e.usuario);
    this.empleadosCache = { lista, hasta: Date.now() + EMPLEADOS_MS };
    return lista;
  }

  /** Todo lo que muestra la pantalla de Permisos. */
  async matriz() {
    const { config, tablaFalta } = await this.configuracion(true);
    const empleados = await this.empleados();

    const grupos = new Map<string, { variantes: Map<string, number>; personas: number }>();
    for (const e of empleados) {
      const clave = normalizarCargo(e.cargo);
      const grupo = grupos.get(clave) ?? { variantes: new Map(), personas: 0 };
      grupo.personas += 1;
      grupo.variantes.set(e.cargo, (grupo.variantes.get(e.cargo) ?? 0) + 1);
      grupos.set(clave, grupo);
    }
    // Cargos con permisos guardados que ya no tiene nadie: se muestran igual para poder limpiarlos.
    for (const clave of config?.porCargo.keys() ?? []) {
      if (!grupos.has(clave)) grupos.set(clave, { variantes: new Map([[clave, 0]]), personas: 0 });
    }

    const cargos = [...grupos].map(([cargo, g]) => {
      const etiqueta = [...g.variantes].sort((a, b) => b[1] - a[1])[0]?.[0] || 'Sin cargo';
      return {
        cargo,
        etiqueta,
        personas: g.personas,
        permisos: config ? (config.porCargo.get(cargo) ?? {}) : permisosPorDefecto(cargo),
      };
    });
    cargos.sort((a, b) => b.personas - a.personas || a.etiqueta.localeCompare(b.etiqueta, 'es'));

    const excepciones = [...(config?.porUsuario ?? [])].flatMap(([usuario, { nombre, permisos }]) =>
      Object.entries(permisos).map(([modulo, nivel]) => ({ usuario, nombre, modulo, nivel })),
    );

    return { modulos: MODULOS, modoInicial: !config, tablaFalta, cargos, excepciones, admins: this.adminsFijos() };
  }

  private async conHana<T>(operacion: string, mensaje: string, fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (error: any) {
      const falta = esTablaFaltante(error);
      const bloqueo = esBloqueo(error);
      console.error(
        `[PERMISOS] Falló ${operacion}; código HANA: ${error?.code ?? 'no disponible'}` +
          (falta ? ' (faltan las tablas: ejecutar backend/sql/permisos.sql)' : bloqueo ? ' (otra transacción tenía las filas bloqueadas)' : ''),
      );
      throw new ServiceUnavailableException(
        falta
          ? 'Faltan las tablas de permisos en HANA (backend/sql/permisos.sql).'
          : bloqueo
            ? 'Alguien más está guardando permisos en este momento. Intenta de nuevo en unos segundos.'
            : mensaje,
      );
    }
  }

  /** Reemplaza los permisos por cargo con los que manda la pantalla (solo escribe lo que cambió). */
  async guardarMatriz(body: any, admin: UsuarioToken) {
    if (!Array.isArray(body?.cargos)) throw new BadRequestException('Faltan los permisos por cargo.');
    const nuevo = new Map<string, string>();
    for (const fila of body.cargos) {
      const cargo = normalizarCargo(fila?.cargo);
      if (cargo.length > 100) throw new BadRequestException('Hay un cargo demasiado largo.');
      for (const [modulo, nivel] of Object.entries(fila?.permisos ?? {})) {
        if (!nivel) continue;
        if (!esModulo(modulo) || !nivelValido(modulo, nivel)) throw new BadRequestException(`Permiso no válido: ${modulo} = ${String(nivel)}.`);
        nuevo.set(`${cargo}${SEP}${modulo}`, nivel);
      }
    }
    if (!nuevo.size) throw new BadRequestException('Asigna al menos un módulo a algún cargo antes de guardar.');

    const quien = String(admin.username ?? '');
    const inicio = Date.now();
    const cambios = await this.conHana('el guardado de permisos', 'No se pudieron guardar los permisos. Intenta de nuevo.', () =>
      this.db.transaction(
        async (q, lote) => {
          const antes = new Map<string, string>(
            (await q(`SELECT "CARGO", "MODULO", "NIVEL" FROM ${T_CARGO}`)).map((f: any) => [`${f.CARGO}${SEP}${f.MODULO}`, String(f.NIVEL)]),
          );
          const borrar = [...antes.keys()].filter((clave) => !nuevo.has(clave)).map((clave) => clave.split(SEP));
          const escribir = [...nuevo]
            .filter(([clave, nivel]) => antes.get(clave) !== nivel)
            .map(([clave, nivel]) => [...clave.split(SEP), nivel, quien]);
          // Un envío por tipo de sentencia, no uno por fila: el primer guardado escribe cada cargo × módulo (cientos de filas).
          await lote(`DELETE FROM ${T_CARGO} WHERE "CARGO" = ? AND "MODULO" = ?`, borrar);
          await lote(
            `UPSERT ${T_CARGO} ("CARGO", "MODULO", "NIVEL", "UPDATED_BY", "UPDATED_AT")
             VALUES (?, ?, ?, ?, CURRENT_UTCTIMESTAMP) WITH PRIMARY KEY`,
            escribir,
          );
          return borrar.length + escribir.length;
        },
        { esperaBloqueoMs: ESPERA_BLOQUEO_MS },
      ),
    );
    this.estado = null;
    console.log(`[PERMISOS] ${limpio(quien)} guardó los permisos por cargo (${cambios} cambios, ${Date.now() - inicio} ms).`);
    return { success: true, cambios };
  }

  async agregarExcepcion(body: any, admin: UsuarioToken) {
    const usuario = String(body?.usuario ?? '').trim().toLowerCase();
    if (!usuario || usuario.length > 100) throw new BadRequestException('Elige una persona.');
    const modulo = body?.modulo;
    if (!esModulo(modulo) || !nivelValido(modulo, body?.nivel)) throw new BadRequestException('Elige un módulo válido.');

    const { config, tablaFalta } = await this.configuracion(true);
    if (tablaFalta) throw new ServiceUnavailableException('Faltan las tablas de permisos en HANA (backend/sql/permisos.sql).');
    // Con las tablas vacías, una excepción sola dejaría a todos los demás sin módulos.
    if (!config?.porCargo.size) throw new ConflictException('Guarda primero los permisos por cargo.');

    const nombre = (await this.empleados().catch(() => [] as Empleado[])).find((e) => e.usuario === usuario)?.nombre || null;
    await this.conHana('el guardado de la excepción', 'No se pudo guardar la excepción. Intenta de nuevo.', () =>
      this.db.execute(
        `UPSERT ${T_USUARIO} ("USUARIO", "MODULO", "NIVEL", "NOMBRE", "UPDATED_BY", "UPDATED_AT")
         VALUES (?, ?, ?, ?, ?, CURRENT_UTCTIMESTAMP) WITH PRIMARY KEY`,
        [usuario, modulo, body.nivel, nombre, String(admin.username ?? '')],
      ),
    );
    this.estado = null;
    console.log(`[PERMISOS] ${limpio(admin.username)} dio ${modulo} (${body.nivel}) a ${limpio(usuario)}.`);
    return { success: true };
  }

  async quitarExcepcion(usuario: string, modulo: string, admin: UsuarioToken) {
    if (!esModulo(modulo)) throw new BadRequestException('Módulo no válido.');
    await this.conHana('el borrado de la excepción', 'No se pudo quitar la excepción. Intenta de nuevo.', () =>
      this.db.execute(`DELETE FROM ${T_USUARIO} WHERE "USUARIO" = ? AND "MODULO" = ?`, [String(usuario).toLowerCase(), modulo]),
    );
    this.estado = null;
    console.log(`[PERMISOS] ${limpio(admin.username)} quitó ${modulo} a ${limpio(usuario)}.`);
    return { success: true };
  }
}
