import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { ConsumosService } from './consumos.service';

class ExtraerConsumoDto {
  imageBase64!: string;
}

@Controller('api/consumos')
export class ConsumosController {
  constructor(private readonly consumosService: ConsumosService) {}

  @Post('extraer')
  @HttpCode(HttpStatus.OK)
  async extraer(@Body() body: ExtraerConsumoDto) {
    return this.consumosService.extraerDesdeImagen(body.imageBase64);
  }
}