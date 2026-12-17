import { Injectable, OnModuleInit, OnModuleDestroy, Inject } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as hana from '@sap/hana-client';

@Injectable()
export class DatabaseService implements OnModuleInit, OnModuleDestroy {
  private connection: any;

  constructor(
    @Inject(ConfigService) private configService: ConfigService
  ) {}

  async onModuleInit(): Promise<void> {
    console.log('🔎 Verificando conexión y acceso a SAP HANA...');
    try {
      await this.query('SELECT 1 FROM DUMMY', [], true);
      console.log('✅ SAP HANA disponible: conexión y consulta verificadas');
    } catch (error: any) {
      console.error('❌ SAP HANA no disponible para consultas:', error.message);
      if (String(error.message).toLowerCase().includes('alter password required')) {
        console.error('🔑 El usuario de HANA debe cambiar su contraseña. Actualice HANA_PASS y reinicie el backend.');
      }
    }
  }

  async connect(): Promise<void> {
    if (this.connection) {
      return;
    }

    const host = this.configService.get<string>('HANA_HOST');
    const user = this.configService.get<string>('HANA_USER');
    const password = this.configService.get<string>('HANA_PASS');

    // Si no hay credenciales, no intentar conectar (modo demo)
    if (!host || !user || !password) {
      console.log('⚠️  Credenciales HANA no configuradas - Modo DEMO activo');
      return;
    }

    const connectionParams = {
      host,
      port: this.configService.get<number>('HANA_PORT') || 30015,
      user,
      password,
    };

    try {
      this.connection = hana.createConnection();

      return new Promise((resolve, reject) => {
        // Timeout de 5 segundos para evitar que se cuelgue
        const timeout = setTimeout(() => {
          this.connection = null;
          console.error('⏱️  Timeout conectando a SAP HANA (5s)');
          reject(new Error('Timeout conectando a SAP HANA'));
        }, 5000);

        this.connection.connect(connectionParams, (err) => {
          clearTimeout(timeout);
          if (err) {
            console.error('❌ Error conectando a SAP HANA:', err.message);
            this.connection = null;
            reject(err);
          } else {
            console.log('🔌 Sesión establecida con SAP HANA');
            resolve();
          }
        });
      });
    } catch (error: any) {
      console.error('❌ Error creando conexión HANA:', error.message);
      this.connection = null;
      throw error;
    }
  }

  private async execQuery(sql: string, params: any[]): Promise<any[]> {
    return new Promise((resolve, reject) => {
      this.connection.exec(sql, params, (err, rows) => {
        if (err) reject(err);
        else resolve(rows || []);
      });
    });
  }

  async query(sql: string, params: any[] = [], silent = false): Promise<any[]> {
    try {
      if (!this.connection) {
        try {
          await this.connect();
        } catch (error: any) {
          throw new Error(`No se pudo conectar a SAP HANA: ${error.message}`);
        }
      }

      if (!this.connection) {
        throw new Error('Conexión a SAP HANA no disponible - Modo DEMO');
      }

      try {
        return await this.execQuery(sql, params);
      } catch (execError: any) {
        // Si parece un error de conexión caída, reconectar y reintentar una vez
        const msg = String(execError.message ?? '').toLowerCase();
        if (msg.includes('connection') || msg.includes('socket') || msg.includes('closed') || msg.includes('network')) {
          console.warn('⚠️  Conexión HANA caída, reconectando...', execError.message);
          this.connection = null;
          await this.connect();
          return await this.execQuery(sql, params);
        }
        if (!silent) console.error('Error ejecutando query:', execError.message);
        throw execError;
      }
    } catch (error: any) {
      if (!silent) console.error('Error en query:', error.message);
      throw error;
    }
  }

  async execute(sql: string, params: any[] = []): Promise<void> {
    try {
      // Intentar conectar si no hay conexión
      if (!this.connection) {
        try {
          await this.connect();
        } catch (error: any) {
          throw new Error(`No se pudo conectar a SAP HANA: ${error.message}`);
        }
      }

      // Si aún no hay conexión (modo demo), lanzar error
      if (!this.connection) {
        throw new Error('Conexión a SAP HANA no disponible - Modo DEMO');
      }

      return new Promise((resolve, reject) => {
        // Para INSERT, UPDATE, DELETE usamos exec directamente
        // SAP HANA hace auto-commit por defecto, pero podemos hacer commit explícito
        this.connection.exec(sql, params, (err, result) => {
          if (err) {
            console.error('❌ Error ejecutando comando:', err.message);
            console.error('❌ SQL:', sql.substring(0, 200));
            console.error('❌ Params:', params.length, 'parámetros');
            reject(err);
          } else {
            // Intentar hacer commit explícito si el método existe
            if (typeof this.connection.commit === 'function') {
              this.connection.commit((commitErr) => {
                if (commitErr) {
                  console.error('❌ Error haciendo commit:', commitErr.message);
                  // No rechazamos si el commit falla, ya que SAP HANA puede hacer auto-commit
                  console.warn('⚠️  Commit falló, pero la operación puede haberse completado');
                }
                resolve();
              });
            } else {
              // Si no hay método commit, asumimos auto-commit
              console.log('✅ Comando ejecutado (auto-commit)');
              resolve();
            }
          }
        });
      });
    } catch (error: any) {
      console.error('❌ Error en execute:', error.message);
      console.error('❌ Stack:', error.stack);
      throw error;
    }
  }

  /**
   * Ejecuta `work` en una conexión propia sin auto-commit, para no mezclar
   * sentencias con otras peticiones que usan la conexión compartida.
   *
   * - `lote(sql, filas)` manda muchas filas con la misma sentencia en un solo envío (prepare + execBatch),
   *   en vez de una ida y vuelta a HANA por fila.
   * - Si la conexión no responde en `conectarMs` (15 s), falla en vez de quedarse esperando.
   * - Con `esperaBloqueoMs`, si otra transacción tiene bloqueadas las filas, HANA corta a ese tiempo
   *   (error 131) en vez de esperar hasta su límite general.
   */
  async transaction<T>(
    work: (
      query: (sql: string, params?: any[]) => Promise<any[]>,
      lote: (sql: string, filas: any[][]) => Promise<void>,
    ) => Promise<T>,
    opciones: { conectarMs?: number; esperaBloqueoMs?: number } = {},
  ): Promise<T> {
    const host = this.configService.get<string>('HANA_HOST');
    const user = this.configService.get<string>('HANA_USER');
    const password = this.configService.get<string>('HANA_PASS');
    if (!host || !user || !password) {
      throw new Error('Conexión a SAP HANA no disponible - Modo DEMO');
    }

    const conn = hana.createConnection();
    const call = (method: string, ...args: any[]) => new Promise<any>((resolve, reject) =>
      conn[method](...args, (err, result) => (err ? reject(err) : resolve(result))));

    const conectarMs = opciones.conectarMs ?? 15_000;
    let limite: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        call('connect', { host, port: this.configService.get<number>('HANA_PORT') || 30015, user, password }),
        new Promise((_, reject) => {
          limite = setTimeout(() => reject(new Error(`Timeout conectando a SAP HANA (${conectarMs / 1000}s)`)), conectarMs);
        }),
      ]);
    } catch (error) {
      try {
        conn.disconnect(() => undefined);
      } catch {
        // la conexión nunca llegó a abrirse
      }
      throw error;
    } finally {
      clearTimeout(limite);
    }

    const lote = async (sql: string, filas: any[][]) => {
      if (!filas.length) return;
      const stmt = await call('prepare', sql);
      try {
        await new Promise((resolve, reject) => stmt.execBatch(filas, (err, result) => (err ? reject(err) : resolve(result))));
      } finally {
        await new Promise<void>((resolve) => stmt.drop(() => resolve()));
      }
    };

    try {
      if (opciones.esperaBloqueoMs) {
        // Si esta versión de HANA no lo acepta, se sigue con su límite general.
        await call('exec', `SET TRANSACTION LOCK WAIT TIMEOUT ${Math.round(opciones.esperaBloqueoMs)}`, []).catch(() => undefined);
      }
      conn.setAutoCommit(false);
      const result = await work(async (sql, params = []) => (await call('exec', sql, params)) || [], lote);
      await call('commit');
      return result;
    } catch (error) {
      await call('rollback').catch(() => undefined);
      throw error;
    } finally {
      await call('disconnect').catch(() => undefined);
    }
  }

  async disconnect(): Promise<void> {
    if (this.connection) {
      return new Promise((resolve, reject) => {
        this.connection.disconnect((err) => {
          if (err) {
            reject(err);
          } else {
            console.log('Desconectado de SAP HANA');
            this.connection = null;
            resolve();
          }
        });
      });
    }
  }

  onModuleDestroy() {
    this.disconnect();
  }
}
