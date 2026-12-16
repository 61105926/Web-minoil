import { Module } from '@nestjs/common';
import { PermisosModule } from '../permisos/permisos.module';
import { DistribuidoresController } from './distribuidores.controller';
import { DistribuidoresService } from './distribuidores.service';

@Module({
  imports: [PermisosModule],
  controllers: [DistribuidoresController],
  providers: [DistribuidoresService],
})
export class DistribuidoresModule {}
