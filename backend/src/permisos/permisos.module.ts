import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module';
import { ModuloGuard } from './modulo.guard';
import { PermisosController } from './permisos.controller';
import { PermisosService } from './permisos.service';

@Module({
  imports: [DatabaseModule],
  providers: [PermisosService, ModuloGuard],
  controllers: [PermisosController],
  exports: [PermisosService, ModuloGuard],
})
export class PermisosModule {}
