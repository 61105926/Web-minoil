import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module';
import { MinioModule } from '../minio/minio.module';
import { PermisosModule } from '../permisos/permisos.module';
import { ControlVehiculoController } from './control-vehiculo.controller';
import { ControlVehiculoService } from './control-vehiculo.service';

@Module({
  imports: [DatabaseModule, MinioModule, PermisosModule],
  providers: [ControlVehiculoService],
  controllers: [ControlVehiculoController],
})
export class ControlVehiculoModule {}
