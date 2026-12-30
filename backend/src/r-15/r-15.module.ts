import { Module } from '@nestjs/common';
import { PermisosModule } from '../permisos/permisos.module';
import { SalasModule } from '../salas/salas.module';
import { R15Controller } from './r-15.controller';
import { R15Service } from './r-15.service';

@Module({
  imports: [PermisosModule, SalasModule],
  controllers: [R15Controller],
  providers: [R15Service],
})
export class R15Module {}
