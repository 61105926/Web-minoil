import { Injectable, Logger } from '@nestjs/common';

/**
 * Resuelve el correo de un empleado consultándole a Keycloak.
 *
 * SAP no guarda correos: de OHEM y de las vistas de vacaciones solo sale el teléfono,
 * y por eso el único canal que hubo hasta ahora fue WhatsApp. Keycloak sí los tiene, y
 * además ya publica `empID` como claim en el token, así que el vínculo empID ↔ correo
 * existe ahí y no hay que inventar una tabla nueva.
 *
 * Reusa el camino que ya usa mobile-auth para cambiar contraseñas: token de admin
 * contra el realm `master` y después el admin API del realm de la empresa.
 */
@Injectable()
export class KeycloakDirectorioService {
  private readonly log = new Logger('KeycloakDirectorio');

  /** El token de admin dura poco; se guarda con su vencimiento para no pedir uno por empleado. */
  private token: { valor: string; vence: number } | null = null;

  /** empId -> correo. Un correo no cambia en el medio de una tanda de aprobaciones. */
  private readonly cache = new Map<string, { email: string | null; vence: number }>();

  private static readonly CACHE_MS = 10 * 60 * 1000;

  private get config() {
    return {
      baseUrl: (process.env.KEYCLOAK_SERVER_URL ?? '').replace(/\/$/, ''),
      realm: process.env.KEYCLOAK_REALM ?? '',
      adminUser: process.env.KEYCLOAK_ADMIN_USER ?? '',
      adminPass: process.env.KEYCLOAK_ADMIN_PASSWORD ?? '',
    };
  }

  /**
   * Correo del empleado, o null si no se pudo averiguar.
   *
   * Nunca lanza: que no haya correo no puede tumbar una aprobación de vacaciones. El
   * evento sale igual con email en null y el servicio de notificaciones decide si cae
   * a WhatsApp o lo deja asentado como no entregable.
   */
  async emailDe(empId: string | number): Promise<string | null> {
    const clave = String(empId);

    const guardado = this.cache.get(clave);
    if (guardado && guardado.vence > Date.now()) return guardado.email;

    let email: string | null = null;
    try {
      email = await this.buscar(clave);
    } catch (e) {
      // Se registra y se sigue: el correo es un dato de contacto, no una precondición.
      this.log.warn(`No se pudo resolver el correo de ${clave}: ${(e as Error)?.message ?? e}`);
      return null; // Sin cachear: que el próximo intento lo vuelva a probar.
    }

    this.cache.set(clave, { email, vence: Date.now() + KeycloakDirectorioService.CACHE_MS });
    return email;
  }

  private async buscar(empId: string): Promise<string | null> {
    const { baseUrl, realm } = this.config;
    if (!baseUrl || !realm) {
      this.log.warn('KEYCLOAK_SERVER_URL o KEYCLOAK_REALM sin configurar: no se buscan correos.');
      return null;
    }

    const token = await this.tokenAdmin();
    if (!token) return null;

    // Búsqueda por atributo: empID es el mismo que Keycloak pone como claim en el token.
    const url = `${baseUrl}/admin/realms/${realm}/users?q=${encodeURIComponent(`empID:${empId}`)}&briefRepresentation=true&max=2`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new Error(`admin API respondió ${res.status}`);

    const usuarios = (await res.json()) as Array<{ email?: string | null }>;
    if (!Array.isArray(usuarios) || !usuarios.length) return null;
    // Con más de uno no se adivina: dos usuarios con el mismo empID es un problema de
    // datos y mandarle el aviso al que salga primero sería peor que no mandarlo.
    if (usuarios.length > 1) {
      this.log.warn(`Hay más de un usuario de Keycloak con empID ${empId}; no se elige ninguno.`);
      return null;
    }

    const email = String(usuarios[0]?.email ?? '').trim();
    return email || null;
  }

  private async tokenAdmin(): Promise<string | null> {
    if (this.token && this.token.vence > Date.now()) return this.token.valor;

    const { baseUrl, adminUser, adminPass } = this.config;
    if (!adminUser || !adminPass) {
      this.log.warn('KEYCLOAK_ADMIN_USER/PASSWORD sin configurar: no se buscan correos.');
      return null;
    }

    const res = await fetch(`${baseUrl}/realms/master/protocol/openid-connect/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'password',
        client_id: 'admin-cli',
        username: adminUser,
        password: adminPass,
      }).toString(),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new Error(`token de admin: ${res.status}`);

    const data = (await res.json()) as { access_token?: string; expires_in?: number };
    if (!data.access_token) throw new Error('el token de admin vino vacío');

    // 30 s de colchón para no usarlo justo cuando está por vencer.
    const duraMs = Math.max(((data.expires_in ?? 60) - 30) * 1000, 10_000);
    this.token = { valor: data.access_token, vence: Date.now() + duraMs };
    return data.access_token;
  }
}
