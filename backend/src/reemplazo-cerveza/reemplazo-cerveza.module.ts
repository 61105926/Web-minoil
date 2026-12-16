import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module';
import { PermisosModule } from '../permisos/permisos.module';
import { ReemplazoCervezaService } from './reemplazo-cerveza.service';
import { ReemplazoCervezaController } from './reemplazo-cerveza.controller';

@Module({
  imports: [DatabaseModule, PermisosModule],
  providers: [ReemplazoCervezaService],
  controllers: [ReemplazoCervezaController],
})
export class ReemplazoCervezaModule {}

