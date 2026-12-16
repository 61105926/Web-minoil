import { Controller, Get, UseGuards, Request, Inject } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { Modulo, ModuloGuard } from '../permisos/modulo.guard';
import { SalasService } from './salas.service';

// Las salas las usan las pantallas de Impostor y de Reemplazo de cerveza.
@Controller('salas')
@UseGuards(JwtAuthGuard, ModuloGuard)
@Modulo('relevamiento-impostor', 'reemplazo-cerveza')
export class SalasController {
  constructor(
    @Inject(SalasService) private salasService: SalasService,
  ) {}

  @Get()
  async getSalas(@Request() req: any) {
    const territorio = parseInt(req.user?.codeRegional ?? req.user?.territorio ?? '2', 10) || 2;
    console.log(`🔵 SalasController: Usuario ${req.user?.username}, regional=${req.user?.regional}, territorio=${territorio}`);
    
    const salas = await this.salasService.getSalasPorTerritorio(territorio);
    console.log(`✅ SalasController: Devolviendo ${salas.length} salas`);
    return salas;
  }
}

