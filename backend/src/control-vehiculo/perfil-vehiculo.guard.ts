import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { perfilVehiculo } from './perfil';

/**
 * Deja pasar solo a choferes y jefes de distribución (según el `cargo` del token) y guarda el perfil en
 * `req.perfilVehiculo`. Va después de JwtAuthGuard, que es quien llena `req.user`.
 */
@Injectable()
export class PerfilVehiculoGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest();
    const perfil = perfilVehiculo(req.user?.cargo);
    if (!perfil) {
      const usuario = String(req.user?.username ?? 'desconocido').replace(/[\r\n]/g, '');
      const cargo = String(req.user?.cargo ?? 'sin cargo en el token').replace(/[\r\n]/g, ' ');
      console.warn(`[CONTROL-VEHICULO] Acceso denegado a ${usuario} (${cargo})`);
      throw new ForbiddenException('Control de vehículo es solo para choferes y jefes de distribución.');
    }
    req.perfilVehiculo = perfil;
    return true;
  }
}
