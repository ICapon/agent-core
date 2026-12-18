import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiProperty, ApiResponse, ApiTags } from '@nestjs/swagger';

export class HealthResponseDto {
  @ApiProperty({ description: 'Estado del servicio.', example: 'ok' })
  status!: string;
}

@ApiTags('health')
@Controller('health')
export class HealthController {
  @Get()
  @ApiOperation({
    summary: 'Health',
    description: 'Comprueba que la App API responde. No requiere autenticacion ni toca la base de datos.',
  })
  @ApiResponse({ status: 200, description: 'Servicio operativo.', type: HealthResponseDto })
  getHealth(): HealthResponseDto {
    return { status: 'ok' };
  }
}
