import { Body, Controller, Delete, Get, Header, Inject, Param, Put, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { Modulo, ModuloGuard } from './modulo.guard';
import { PermisosService } from './permisos.service';

// Ojo: la pantalla vive en /permisos (la sirve SpaController), así que aquí no puede haber un GET en la raíz.
@Controller('permisos')
@UseGuards(JwtAuthGuard)
export class PermisosController {
  constructor(@Inject(PermisosService) private readonly service: PermisosService) {}

  /** Módulos del usuario con sesión y su pantalla de inicio. Lo pide la web al entrar. */
  @Get('mios')
  @Header('Cache-Control', 'no-store')
  mios(@Req() req: any) {
    return this.service.mios(req.user);
  }

  @Get('matriz')
  @UseGuards(ModuloGuard)
  @Modulo('permisos')
  @Header('Cache-Control', 'no-store')
  matriz() {
    return this.service.matriz();
  }

  @Put('matriz')
  @UseGuards(ModuloGuard)
  @Modulo('permisos')
  guardarMatriz(@Req() req: any, @Body() body: unknown) {
    return this.service.guardarMatriz(body, req.user);
  }

  @Get('empleados')
  @UseGuards(ModuloGuard)
  @Modulo('permisos')
  @Header('Cache-Control', 'no-store')
  empleados() {
    return this.service.empleados();
  }

  @Put('excepciones')
  @UseGuards(ModuloGuard)
  @Modulo('permisos')
  agregarExcepcion(@Req() req: any, @Body() body: unknown) {
    return this.service.agregarExcepcion(body, req.user);
  }

  @Delete('excepciones/:usuario/:modulo')
  @UseGuards(ModuloGuard)
  @Modulo('permisos')
  quitarExcepcion(@Req() req: any, @Param('usuario') usuario: string, @Param('modulo') modulo: string) {
    return this.service.quitarExcepcion(usuario, modulo, req.user);
  }
}
