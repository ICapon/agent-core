import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsNotEmpty, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';
import { MEDIA_KINDS, MEDIA_VISIBILITIES, type MediaKind, type MediaVisibility } from '../database/entities';

const UUID_EX = '9b1d2c4e-5f6a-4b7c-8d9e-0a1b2c3d4e5f';
export const MEDIA_STATUSES = ['pending', 'ready', 'failed', 'deleted'] as const;

export class MediaVariantDto {
  @ApiProperty({ example: 'prod/1b4e28ba-2fa1-11d2-883f-0016d3cca427/marketing_post/9b1d2c4e-5f6a-4b7c-8d9e-0a1b2c3d4e5f/thumb.webp' }) key!: string;
  @ApiProperty({ example: 320 }) w!: number;
  @ApiProperty({ example: 320 }) h!: number;
  @ApiProperty({ example: 'https://BUCKET.s3.us-east-1.amazonaws.com/prod/.../thumb.webp?X-Amz-Signature=...', description: 'URL de la variante (misma politica que `url`).' }) url!: string;
}

export class MediaDto {
  @ApiProperty({ format: 'uuid', example: UUID_EX, description: 'Mismo uuid que aparece en la key de S3. Los otros modulos lo guardan como `media_asset_id`.' }) id!: string;
  @ApiProperty({ format: 'uuid' }) organization_id!: string;
  @ApiProperty({ format: 'uuid', nullable: true, type: String }) restaurant_id!: string | null;
  @ApiProperty({ enum: MEDIA_KINDS }) kind!: MediaKind;
  @ApiProperty({ enum: MEDIA_STATUSES }) status!: string;
  @ApiProperty({ example: 'image/jpeg', description: 'MIME detectado por magic bytes (no el declarado por el cliente).' }) content_type!: string;
  @ApiProperty({ example: 184320 }) size_bytes!: number;
  @ApiProperty({ nullable: true, type: String, example: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855' }) checksum_sha256!: string | null;
  @ApiProperty({ nullable: true, type: Number, example: 1080 }) width!: number | null;
  @ApiProperty({ nullable: true, type: Number, example: 1350 }) height!: number | null;
  @ApiProperty({ nullable: true, type: String, example: 'promo-birria.jpg', description: 'Solo para mostrar; saneado.' }) original_filename!: string | null;
  @ApiProperty({ enum: MEDIA_VISIBILITIES }) visibility!: MediaVisibility;
  @ApiProperty({ type: 'object', additionalProperties: { $ref: '#/components/schemas/MediaVariantDto' }, description: 'Variantes WebP generadas al subir: `thumb` (recorte cuadrado de hasta 320 px) y `w1080` (ancho maximo 1080 px). Sin ampliar imagenes pequenas. Vacio en imagenes anteriores a la fase de variantes.' }) variants!: Record<string, MediaVariantDto>;
  @ApiProperty({ example: 0, description: 'Cuantos modulos referencian la imagen (`media_usages`). Mientras sea > 0 no se puede borrar (409).' }) usage_count!: number;
  @ApiProperty({ example: 'https://BUCKET.s3.us-east-1.amazonaws.com/prod/.../original.jpg?X-Amz-Signature=...', description: 'Calculada al leer (URL del CDN si es publica y hay dominio; si no, presigned GET con TTL corto). No se guarda.' }) url!: string;
  @ApiProperty({ example: '2026-12-05T18:00:00.000Z' }) created_at!: string;
  @ApiProperty({ nullable: true, type: String, example: '2026-12-05T18:00:01.000Z' }) uploaded_at!: string | null;
}

export class MediaListDto {
  @ApiProperty({ type: [MediaDto] }) items!: MediaDto[];
  @ApiProperty({ example: 12, description: 'Total que cumple el filtro (sin paginar).' }) total!: number;
}

export class MediaUrlDto {
  @ApiProperty({ example: 'https://BUCKET.s3.us-east-1.amazonaws.com/prod/.../original.jpg?X-Amz-Signature=...' }) url!: string;
  @ApiProperty({ nullable: true, type: Number, example: 300, description: 'Segundos de vigencia de la URL; null si es una URL publica estable (CDN).' }) expires_in!: number | null;
}

/** Multipart body of `uploadMedia`. `file` is documented here but read from the multipart stream (not validated by the pipe). */
export class UploadMediaDto {
  @ApiProperty({ type: 'string', format: 'binary', description: 'Imagen jpeg, png o webp (maximo `MEDIA_MAX_BYTES`, 10 MB por defecto). SVG y otros formatos se rechazan.' }) file?: unknown;
  @ApiProperty({ enum: MEDIA_KINDS, description: 'Tipo de imagen; define la carpeta en S3 y los permisos.' }) @IsIn(MEDIA_KINDS) kind!: MediaKind;
  @ApiPropertyOptional({ format: 'uuid', description: 'Restaurante al que pertenece (debe ser del mismo cliente).' }) @IsOptional() @IsUUID() restaurant_id?: string;
  @ApiPropertyOptional({ enum: MEDIA_VISIBILITIES, default: 'private', description: '`finance_receipt` siempre es `private`.' }) @IsOptional() @IsIn(MEDIA_VISIBILITIES) visibility?: MediaVisibility;
}

export class ListMediaQueryDto {
  @ApiPropertyOptional({ enum: MEDIA_KINDS }) @IsOptional() @IsIn(MEDIA_KINDS) kind?: MediaKind;
  @ApiPropertyOptional({ format: 'uuid' }) @IsOptional() @IsUUID() restaurant_id?: string;
  @ApiPropertyOptional({ default: 50, maximum: 200 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(200) limit?: number;
  @ApiPropertyOptional({ default: 0 }) @IsOptional() @Type(() => Number) @IsInt() @Min(0) offset?: number;
}

export class CreateMediaUploadDto {
  @ApiProperty({ enum: MEDIA_KINDS }) @IsIn(MEDIA_KINDS) kind!: MediaKind;
  @ApiProperty({ example: 'image/jpeg', description: 'MIME declarado; debe estar en `MEDIA_ALLOWED_MIME`. Se verifica por magic bytes al completar.' }) @IsString() @IsNotEmpty() @MaxLength(128) content_type!: string;
  @ApiProperty({ example: 184320, description: 'Tamano exacto en bytes (maximo `MEDIA_MAX_BYTES`). S3 rechaza un archivo de otro tamano.' }) @Type(() => Number) @IsInt() @Min(1) size_bytes!: number;
  @ApiProperty({ example: 'promo-birria.jpg', description: 'Solo para mostrar; nunca forma parte de la key.' }) @IsString() @IsNotEmpty() @MaxLength(200) filename!: string;
  @ApiPropertyOptional({ format: 'uuid' }) @IsOptional() @IsUUID() restaurant_id?: string;
  @ApiPropertyOptional({ enum: MEDIA_VISIBILITIES, default: 'private', description: '`finance_receipt` siempre es `private`.' }) @IsOptional() @IsIn(MEDIA_VISIBILITIES) visibility?: MediaVisibility;
}

export class MediaUploadDto {
  @ApiProperty({ format: 'uuid', example: UUID_EX, description: 'Id del asset `pending`; se usa en `completeMediaUpload`.' }) asset_id!: string;
  @ApiProperty({ example: 'https://BUCKET.s3.us-east-1.amazonaws.com/', description: 'URL a la que el navegador hace POST multipart/form-data.' }) url!: string;
  @ApiProperty({ type: 'object', additionalProperties: { type: 'string' }, example: { key: 'prod/<org>/marketing_post/<asset_id>/original.jpg', 'Content-Type': 'image/jpeg', Policy: '...', 'X-Amz-Signature': '...' }, description: 'Campos que se envian tal cual en el form, ANTES del campo `file` (que debe ir al final).' }) fields!: Record<string, string>;
  @ApiProperty({ example: 300, description: 'Segundos de vigencia del POST.' }) expires_in!: number;
}
