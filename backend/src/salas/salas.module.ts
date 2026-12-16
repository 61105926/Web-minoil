import { Module } from '@nestjs/common';
import { PermisosModule } from '../permisos/permisos.module';
import { SalasController } from './salas.controller';
import { SalasService } from './salas.service';

@Module({
  imports: [PermisosModule],
  controllers: [SalasController],
  providers: [SalasService],
  exports: [SalasService],
})
export class SalasModule {}

