import { Module } from '@nestjs/common';
import { DirectorioSapService } from './directorio-sap.service';
import { NotificacionesService } from './notificaciones.service';
import { SincronizarDirectorioService } from './sincronizar-directorio.service';

/**
 * Sin controladores: nadie llama esto por HTTP, lo usan los servicios de adentro.
 * SincronizarDirectorioService corre solo: carga el personal de SAP en el Hub cada día.
 */
@Module({
  providers: [NotificacionesService, DirectorioSapService, SincronizarDirectorioService],
  exports: [NotificacionesService],
})
export class NotificacionesModule {}
