import { Module } from '@nestjs/common';
import { PermisosModule } from '../permisos/permisos.module';
import { ProductosController, ProductosMobileController } from './productos.controller';
import { ProductosService } from './productos.service';

@Module({
  imports: [PermisosModule],
  controllers: [ProductosController, ProductosMobileController],
  providers: [ProductosService],
  exports: [ProductosService],
})
export class ProductosModule {}

