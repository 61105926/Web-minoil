import { Controller, Get, UseGuards, Request, Inject } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { Modulo, ModuloGuard } from '../permisos/modulo.guard';
import { SalasService } from './salas.service';
import { territorioDe } from './territorio';

// Las salas las usan las pantallas de Impostor y de Reemplazo de cerveza (R-15 las pide en /r-15/catalogo).
@Controller('salas')
@UseGuards(JwtAuthGuard, ModuloGuard)
@Modulo('relevamiento-impostor', 'reemplazo-cerveza')
export class SalasController {
  constructor(
    @Inject(SalasService) private salasService: SalasService,
  ) {}

  @Get()
  async getSalas(@Request() req: any) {
    const territorio = territorioDe(req.user);
    console.log(`🔵 SalasController: Usuario ${req.user?.username}, regional=${req.user?.regional}, territorio=${territorio}`);
    
    const salas = await this.salasService.getSalasPorTerritorio(territorio);
    console.log(`✅ SalasController: Devolviendo ${salas.length} salas`);
    return salas;
  }
}

