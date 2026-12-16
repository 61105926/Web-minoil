import { CanActivate, ExecutionContext, ForbiddenException, Inject, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { type ModuloId, nombreModulo } from './modulos';
import { PermisosService } from './permisos.service';

const MODULO_KEY = 'permisos:modulo';

/**
 * Marca un controlador o endpoint con el módulo que protege. Se usa junto con ModuloGuard.
 * Con varios módulos basta con tener uno (p. ej. /salas lo usan Impostor y Reemplazo).
 */
export const Modulo = (...ids: [ModuloId, ...ModuloId[]]) => SetMetadata(MODULO_KEY, ids);

/**
 * Deja pasar solo si el usuario tiene el módulo (según la pantalla de Permisos) y guarda su nivel en
 * `req.nivelModulo`. Va después de JwtAuthGuard, que es quien llena `req.user`.
 */
@Injectable()
export class ModuloGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(PermisosService) private readonly permisos: PermisosService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const modulos = this.reflector.getAllAndOverride<ModuloId[] | undefined>(MODULO_KEY, [context.getHandler(), context.getClass()]);
    if (!modulos?.length) throw new ForbiddenException('Endpoint sin módulo asignado.');
    const req = context.switchToHttp().getRequest();
    const permisos = await this.permisos.permisosDe(req.user ?? {});
    const modulo = modulos.find((m) => permisos[m]);
    if (!modulo) {
      const usuario = String(req.user?.username ?? 'desconocido').replace(/[\r\n]/g, '');
      const cargo = String(req.user?.cargo ?? 'sin cargo en el token').replace(/[\r\n]/g, ' ');
      const ruta = String(req.originalUrl ?? req.url ?? '').split('?')[0].replace(/[\r\n]/g, '');
      console.warn(`[PERMISOS] ${usuario} (${cargo}) no tiene acceso a ${modulos.join(' / ')}: ${req.method} ${ruta}`);
      throw new ForbiddenException(`No tienes acceso a ${modulos.map(nombreModulo).join(' ni a ')}.`);
    }
    req.nivelModulo = permisos[modulo];
    return true;
  }
}
