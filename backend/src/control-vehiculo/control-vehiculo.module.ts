import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module';
import { MinioModule } from '../minio/minio.module';
import { ControlVehiculoController } from './control-vehiculo.controller';
import { ControlVehiculoService } from './control-vehiculo.service';
import { PerfilVehiculoGuard } from './perfil-vehiculo.guard';

@Module({
  imports: [DatabaseModule, MinioModule],
  providers: [ControlVehiculoService, PerfilVehiculoGuard],
  controllers: [ControlVehiculoController],
})
export class ControlVehiculoModule {}
