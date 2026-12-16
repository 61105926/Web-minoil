import { Controller, Get, Post, Put, Body, Query, UseGuards, Inject } from '@nestjs/common';
import { DistribuidoresService } from './distribuidores.service';
import { CreateDistribuidorDto } from './dto/create-distribuidor.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { MobileJwtGuard } from '../mobile-auth/mobile-jwt.guard';
import { Modulo, ModuloGuard } from '../permisos/modulo.guard';

// Lista, alta, trayectoria y clientes del día son de la pantalla Distribuidores de la web.
// PUT ubicacion lo usa la app de los distribuidores (MobileJwtGuard) y no depende de los permisos de la web.
@Controller('api/v1/mobile/distribuidores')
export class DistribuidoresController {
  constructor(
    @Inject(DistribuidoresService) private distribuidoresService: DistribuidoresService,
  ) {}

  @Post()
  @UseGuards(JwtAuthGuard, ModuloGuard)
  @Modulo('distribuidores')
  create(@Body() dto: CreateDistribuidorDto) {
    return this.distribuidoresService.create(dto);
  }

  @Get()
  @UseGuards(JwtAuthGuard, ModuloGuard)
  @Modulo('distribuidores')
  findAll() {
    return this.distribuidoresService.findAll();
  }

  @Get('trayectoria')
  @UseGuards(JwtAuthGuard, ModuloGuard)
  @Modulo('distribuidores')
  getTrayectoria(
    @Query('nombre') nombre: string,
    @Query('fecha') fecha: string,
  ) {
    return this.distribuidoresService.getTrayectoria(nombre, fecha);
  }

  @Get('clientes-dia')
  @UseGuards(JwtAuthGuard, ModuloGuard)
  @Modulo('distribuidores')
  getClientesDia(
    @Query('nombre') nombre: string,
    @Query('fecha')  fecha?: string,
  ) {
    const hoy = new Date().toISOString().split('T')[0];
    return this.distribuidoresService.getClientesDia(nombre, fecha ?? hoy);
  }

  @Put('ubicacion')
  @UseGuards(MobileJwtGuard)
  updateUbicacion(
    @Body() body: { nombre: string; latitud: number; longitud: number },
  ) {
    return this.distribuidoresService.upsertUbicacion(body.nombre, body.latitud, body.longitud);
  }
}
