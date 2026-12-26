import { BadRequestException, Body, Controller, Get, Inject, Post } from '@nestjs/common';
import { CAMPOS, type Campo, VacationConfigService } from './vacation-config.service';

/**
 * Los interruptores del sistema de vacaciones, que antes vivían en el bot de WhatsApp
 * (wsbot, POST /vacation-config/toggle). Allá el POST exigía un token de API que el
 * panel nunca mandaba, así que devolvía 401 y el interruptor no se movía; acá queda en
 * el mismo backend que el resto de vacaciones.
 *
 * Respuesta con la forma {success, data, message} porque es la que el panel ya espera.
 */
@Controller('api/vacation-config')
export class VacationConfigController {
  constructor(@Inject(VacationConfigService) private readonly config: VacationConfigService) {}

  @Get()
  async obtener() {
    return {
      success: true,
      data: await this.config.leer(),
      message: 'Configuración de vacaciones obtenida',
    };
  }

  @Post('toggle')
  async alternar(@Body() body: { field?: string; updatedBy?: string }) {
    const campo = (body?.field ?? '').trim();
    if (!CAMPOS.includes(campo as Campo)) {
      throw new BadRequestException(
        `Campo no válido: "${campo}". Tiene que ser uno de: ${CAMPOS.join(', ')}.`,
      );
    }

    const data = await this.config.alternar(campo as Campo, body?.updatedBy);
    return {
      success: true,
      data,
      message: `${campo} ${data[campo as Campo] ? 'habilitado' : 'deshabilitado'}`,
    };
  }

  /** Para prender o apagar varios de una, sin pasar por el vaivén del toggle. */
  @Post()
  async actualizar(@Body() body: Record<string, unknown>) {
    const parche: Record<string, boolean | string> = {};
    for (const campo of CAMPOS) {
      if (!(campo in body)) continue;
      if (typeof body[campo] !== 'boolean') {
        throw new BadRequestException(`El campo ${campo} tiene que ser true o false.`);
      }
      parche[campo] = body[campo] as boolean;
    }
    if (!Object.keys(parche).length) {
      throw new BadRequestException(`No vino ningún campo para cambiar. Esperaba alguno de: ${CAMPOS.join(', ')}.`);
    }
    if (typeof body.updatedBy === 'string') parche.updatedBy = body.updatedBy;

    return {
      success: true,
      data: await this.config.guardar(parche),
      message: 'Configuración actualizada correctamente',
    };
  }
}
