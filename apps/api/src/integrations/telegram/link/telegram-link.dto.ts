import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsUUID } from 'class-validator';

export class CreateTelegramLinkTokenDto {
  @ApiPropertyOptional({
    format: 'uuid',
    example: '7c9e6679-7425-40de-944b-e07fc1f90ae7',
    description: 'Restaurante activo inicial del chat. Si se omite se usa el primer restaurante no archivado de la organizacion.',
  })
  @IsOptional() @IsUUID()
  restaurant_id?: string;
}

export class TelegramLinkTokenDto {
  @ApiProperty({
    example: 'https://t.me/agent_core_bot?start=Zk3m0o2c9XqJ1l7yV8b5nT4rQ6wE1uA0pS2dF3gH4jK',
    description: 'Enlace profundo a abrir en Telegram. Contiene el token de un solo uso; mostrarlo solo al usuario autenticado.',
  })
  deep_link!: string;

  @ApiProperty({ format: 'date-time', example: '2026-12-09T15:10:00.000Z', description: 'Expiracion del token (10 minutos por defecto).' })
  expires_at!: string;
}

export class TelegramLinkDto {
  @ApiProperty({ example: true, description: 'true si el usuario tiene una cuenta de Telegram vinculada.' })
  linked!: boolean;

  @ApiProperty({ type: String, nullable: true, example: 'ana_mx', description: 'Username de Telegram (si lo tiene).' })
  telegram_username!: string | null;

  @ApiProperty({ type: String, format: 'uuid', nullable: true, example: '7c9e6679-7425-40de-944b-e07fc1f90ae7', description: 'Restaurante activo del chat.' })
  restaurant_id!: string | null;

  @ApiProperty({ type: String, format: 'uuid', nullable: true, example: null, description: 'Sucursal activa del chat.' })
  branch_id!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true, example: '2026-12-09T15:02:11.000Z', description: 'Fecha de vinculacion.' })
  linked_at!: string | null;
}
