import { Body, Controller, Delete, Get, Header, Inject, Post, Query, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { Modulo, ModuloGuard } from '../permisos/modulo.guard';
import { territorioDe } from '../salas/territorio';
import { R15Service, type UsuarioR15 } from './r-15.service';

const usuarioDe = (req: any): UsuarioR15 => ({
  username: String(req.user?.username ?? ''),
  territorio: territorioDe(req.user),
  regional: req.user?.regional ?? null,
});

// Ojo: la pantalla vive en /r-15 (la sirve SpaController), así que aquí no puede haber un GET en la raíz.
@Controller('r-15')
@UseGuards(JwtAuthGuard, ModuloGuard)
@Modulo('r-15')
export class R15Controller {
  constructor(@Inject(R15Service) private readonly service: R15Service) {}

  /** Salas de la regional, productos, tipos de censo y el rango aceptado para el vencimiento. */
  @Get('catalogo')
  @Header('Cache-Control', 'no-store')
  catalogo(@Req() req: any) {
    return this.service.catalogo(usuarioDe(req));
  }

  /** Lo cargado este mes en la sala (?sala=CardCode). */
  @Get('registros')
  @Header('Cache-Control', 'no-store')
  registros(@Req() req: any, @Query('sala') sala?: string) {
    return this.service.registros(usuarioDe(req), sala);
  }

  @Post('registros')
  guardar(@Req() req: any, @Body() body: Record<string, unknown>) {
    return this.service.guardar(usuarioDe(req), body ?? {});
  }

  @Delete('registros')
  eliminar(@Req() req: any, @Body() body: Record<string, unknown>) {
    return this.service.eliminar(usuarioDe(req), body ?? {});
  }
}
