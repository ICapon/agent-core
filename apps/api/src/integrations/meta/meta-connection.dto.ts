import { ApiProperty } from '@nestjs/swagger';
import { ArrayMaxSize, IsArray, IsUUID } from 'class-validator';

export class MetaAssetDto {
  @ApiProperty({ format: 'uuid', example: '5f1c0d6e-9a7b-4c2e-8d3a-5b6c7d8e9f01', description: 'Id interno del activo (el que se manda a `PUT .../assets`).' })
  id!: string;

  @ApiProperty({ enum: ['page', 'instagram_account', 'ad_account'], example: 'page' })
  kind!: 'page' | 'instagram_account' | 'ad_account';

  @ApiProperty({ example: '1029384756', description: 'Id del activo en Meta (Pagina, cuenta de Instagram o `act_<id>`).' })
  external_id!: string;

  @ApiProperty({ example: 'Taqueria El Sol' })
  name!: string;

  @ApiProperty({ example: true, description: 'Si Agent Core lo usa para este restaurante.' })
  selected!: boolean;

  @ApiProperty({ type: 'object', additionalProperties: true, example: { username: 'taqueria_el_sol', page_id: '1029384756' }, description: 'Datos no secretos del activo (usuario de IG, moneda de la cuenta publicitaria...).' })
  metadata!: Record<string, unknown>;
}

export class MetaConnectionDto {
  @ApiProperty({ enum: ['disconnected', 'pending', 'connected', 'error'], example: 'connected', description: '`disconnected` tambien cuando nunca se conecto.' })
  status!: 'disconnected' | 'pending' | 'connected' | 'error';

  @ApiProperty({ example: true, description: 'Si la integracion con Meta esta configurada en este entorno. Si es `false`, conectar responde 503.' })
  configured!: boolean;

  @ApiProperty({ type: String, format: 'date-time', nullable: true, example: '2026-12-11T18:30:00.000Z' })
  connected_at!: string | null;

  @ApiProperty({ type: [String], example: ['pages_show_list', 'pages_read_engagement'], description: 'Permisos que el usuario concedio.' })
  granted_scopes!: string[];

  @ApiProperty({ type: String, nullable: true, example: null, description: 'Motivo del ultimo fallo (saneado); `null` si no hay.' })
  last_error!: string | null;

  @ApiProperty({ type: [MetaAssetDto], description: 'Paginas, cuentas de Instagram y cuentas publicitarias a las que dio acceso. Vacio sin conexion.' })
  assets!: MetaAssetDto[];
}

export class StartMetaConnectionResponseDto {
  @ApiProperty({ example: 'https://www.facebook.com/v27.0/dialog/oauth?client_id=123&config_id=456&state=Zx3&response_type=code', description: 'URL a la que la web lleva al usuario para autorizar en Facebook.' })
  authorize_url!: string;
}

export class SelectMetaAssetsDto {
  @ApiProperty({
    type: [String], format: 'uuid', example: ['5f1c0d6e-9a7b-4c2e-8d3a-5b6c7d8e9f01', '8a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d'],
    description: 'Ids (de `assets[].id`) de los activos que Agent Core debe usar. Maximo uno por tipo; los demas quedan sin seleccionar. Vacio deselecciona todo.',
  })
  @IsArray() @ArrayMaxSize(3) @IsUUID('all', { each: true })
  asset_ids!: string[];
}
