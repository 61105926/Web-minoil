import { Module } from '@nestjs/common';
import { KeycloakDirectorioService } from './keycloak-directorio.service';
import { NotificacionesService } from './notificaciones.service';

/** Sin controladores: nadie llama esto por HTTP, lo usan los servicios de adentro. */
@Module({
  providers: [NotificacionesService, KeycloakDirectorioService],
  exports: [NotificacionesService],
})
export class NotificacionesModule {}
