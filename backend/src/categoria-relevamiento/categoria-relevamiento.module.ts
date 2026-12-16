import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module';
import { PermisosModule } from '../permisos/permisos.module';
import { MobileAuthModule } from '../mobile-auth/mobile-auth.module';
import { CategoriaRelevamientoService } from './categoria-relevamiento.service';
import { CategoriaRelevamientoController } from './categoria-relevamiento.controller';
import { CategoriaRelevamientoMobileController } from './categoria-relevamiento-mobile.controller';

@Module({
  imports: [DatabaseModule, MobileAuthModule, PermisosModule],
  controllers: [CategoriaRelevamientoController, CategoriaRelevamientoMobileController],
  providers: [CategoriaRelevamientoService],
  exports: [CategoriaRelevamientoService],
})
export class CategoriaRelevamientoModule {}
