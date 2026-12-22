import { Module } from '@nestjs/common';
import { DirectorioSapService } from './directorio-sap.service';
import { NotificacionesService } from './notificaciones.service';

/** Sin controladores: nadie llama esto por HTTP, lo usan los servicios de adentro. */
@Module({
  providers: [NotificacionesService, DirectorioSapService],
  exports: [NotificacionesService],
})
export class NotificacionesModule {}
