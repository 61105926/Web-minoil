import { Body, Controller, Get, Header, Inject, Param, Post, Query, Req, StreamableFile, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ControlVehiculoService, FOTO_MAX_BYTES, type FotoSubida, type UsuarioVehiculo } from './control-vehiculo.service';
import { PerfilVehiculoGuard } from './perfil-vehiculo.guard';
import { PLACAS } from './placas';

const usuarioDe = (req: any): UsuarioVehiculo => ({
  username: req.user.username,
  fullName: req.user.fullName,
  empId: req.user.empId,
  cargo: req.user.cargo,
  perfil: req.perfilVehiculo,
});

// Ojo: la pantalla vive en /control-vehiculo (la sirve SpaController), así que aquí no puede haber un GET en la raíz.
@Controller('control-vehiculo')
@UseGuards(JwtAuthGuard, PerfilVehiculoGuard)
export class ControlVehiculoController {
  constructor(@Inject(ControlVehiculoService) private readonly service: ControlVehiculoService) {}

  @Get('placas')
  @Header('Cache-Control', 'no-store')
  placas() {
    return PLACAS;
  }

  @Get('registros')
  @Header('Cache-Control', 'no-store')
  listar(@Req() req: any, @Query('desde') desde?: string, @Query('hasta') hasta?: string) {
    return this.service.listar(usuarioDe(req), desde, hasta);
  }

  @Post('registros')
  @UseInterceptors(FileInterceptor('foto', { limits: { fileSize: FOTO_MAX_BYTES, files: 1, fields: 10 } }))
  crear(@Req() req: any, @Body() body: Record<string, unknown>, @UploadedFile() foto?: FotoSubida) {
    return this.service.crear(usuarioDe(req), body ?? {}, foto);
  }

  @Get('registros/:id/foto')
  @Header('Cache-Control', 'private, max-age=86400')
  @Header('X-Content-Type-Options', 'nosniff')
  async foto(@Req() req: any, @Param('id') id: string) {
    const { contenido, tipo } = await this.service.foto(usuarioDe(req), Number(id));
    return new StreamableFile(contenido, { type: tipo, disposition: 'inline' });
  }
}
