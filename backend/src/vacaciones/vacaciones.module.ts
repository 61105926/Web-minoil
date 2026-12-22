import { Module } from '@nestjs/common';
import { NotificacionesModule } from '../notificaciones/notificaciones.module';
import { VacacionesService } from './vacaciones.service';

// Las rutas HTTP están en LegacyApiController (compatibles con Laravel).
@Module({
  imports: [NotificacionesModule],
  providers: [VacacionesService],
  exports: [VacacionesService],
})
export class VacacionesModule {}
