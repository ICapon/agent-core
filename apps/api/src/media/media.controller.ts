import {
  Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, UnprocessableEntityException, UploadedFile, UseGuards, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiConsumes, ApiOperation, ApiParam, ApiResponse, ApiTags } from '@nestjs/swagger';
import { AccessTokenGuard, type AuthContext } from '../auth/access-token.guard';
import { Auth } from '../auth/current-user.decorator';
import { ApiError, ApiValidationError } from '../common/swagger';
import { CreateMediaUploadDto, ListMediaQueryDto, MediaDto, MediaListDto, MediaUploadDto, MediaUrlDto, UploadMediaDto } from './media.dto';
import { MediaService, type UploadedFile as UploadedImage } from './media.service';

const uuid = () => new ParseUUIDPipe({ exceptionFactory: () => new UnprocessableEntityException('El identificador debe ser un UUID valido') });
const ORG = { name: 'organization_id', format: 'uuid', example: '1b4e28ba-2fa1-11d2-883f-0016d3cca427', description: 'Id del cliente (organizacion).' } as const;
const ID = { name: 'media_id', format: 'uuid', example: '9b1d2c4e-5f6a-4b7c-8d9e-0a1b2c3d4e5f', description: 'Id de la imagen.' } as const;
const E401 = () => ApiError(401, 'No autenticado.', 'No autenticado');
const E403 = (detail: string) => ApiError(403, 'El rol del usuario no alcanza para esta operacion.', detail);
const E404 = (what = 'Cliente') => ApiError(404, `${what} no existe o el usuario no es miembro del cliente.`, `${what} no encontrad${what === 'Cliente' ? 'o' : 'a'}`);
const E503 = () => ApiError(503, 'El almacenamiento S3 no esta configurado (`S3_BUCKET` vacio).', 'El almacenamiento de imagenes no esta configurado (S3_BUCKET)');
const json = (example: unknown) => ({ content: { 'application/json': { example } } });
const MEDIA_EX = {
  id: '9b1d2c4e-5f6a-4b7c-8d9e-0a1b2c3d4e5f', organization_id: '1b4e28ba-2fa1-11d2-883f-0016d3cca427', restaurant_id: null, kind: 'marketing_post', status: 'ready',
  content_type: 'image/jpeg', size_bytes: 184320, checksum_sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', width: 1080, height: 1350,
  original_filename: 'promo-birria.jpg', visibility: 'private', variants: {}, usage_count: 0,
  url: 'https://BUCKET.s3.us-east-1.amazonaws.com/prod/1b4e28ba-2fa1-11d2-883f-0016d3cca427/marketing_post/9b1d2c4e-5f6a-4b7c-8d9e-0a1b2c3d4e5f/original.jpg?X-Amz-Signature=...',
  created_at: '2026-12-05T18:00:00.000Z', uploaded_at: '2026-12-05T18:00:01.000Z',
};
const ROLE_NOTE = ' Permisos: `owner`/`admin` ven y gestionan todos los tipos; `approver`/`proposer` solo `finance_receipt`; `viewer` nada.';
/** Hard cap for multer's in-memory buffer; the real, configurable limit (`MEDIA_MAX_BYTES`) is enforced by the service (413). */
const HARD_CAP_BYTES = 32 * 1024 * 1024;

/** Image library (KAN-240). Upload goes through the API (multipart); the bytes are stored in S3. */
@ApiTags('media')
@UseGuards(AccessTokenGuard)
@Controller('organizations/:organization_id/media')
export class MediaController {
  constructor(private readonly media: MediaService) {}

  @Post()
  @ApiOperation({
    summary: 'Subir una imagen',
    description: 'Sube una imagen (multipart/form-data) a la biblioteca del cliente. Se valida por magic bytes (jpeg, png, webp; SVG y otros se rechazan), tamano maximo `MEDIA_MAX_BYTES` (10 MB por defecto) y se guarda en S3 con una key determinista `{env}/{organization_id}/{kind}/{id}/original.{ext}`. `finance_receipt` es siempre privada.' + ROLE_NOTE,
  })
  @ApiParam(ORG) @ApiConsumes('multipart/form-data') @ApiBody({ type: UploadMediaDto })
  @ApiResponse({ status: 201, type: MediaDto, description: 'Imagen creada (`ready`).', ...json(MEDIA_EX) })
  @E401() @E403('Tu rol no puede gestionar este tipo de imagen') @E404()
  @ApiError(413, 'La imagen supera `MEDIA_MAX_BYTES`.', 'La imagen supera el maximo de 10485760 bytes')
  @ApiError(415, 'El contenido no es jpeg, png o webp (por magic bytes).', 'Formato no permitido; se aceptan: image/jpeg, image/png, image/webp')
  @ApiValidationError('Falta el archivo, `kind` invalido o el restaurante no pertenece al cliente.') @E503()
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: HARD_CAP_BYTES, files: 1 } }))
  uploadMedia(@Auth() ctx: AuthContext, @Param('organization_id', uuid()) org: string, @UploadedFile() file: UploadedImage | undefined, @Body() dto: UploadMediaDto) {
    return this.media.upload(ctx.user.id, org, file, dto);
  }

  @Post('uploads')
  @ApiOperation({
    summary: 'Iniciar una subida directa a S3',
    description: 'Flujo A (web): crea un asset `pending` y devuelve un presigned POST ligado a la key exacta, al `Content-Type` y al tamano declarados (S3 rechaza otro tamano o tipo; vigencia `expires_in` s). El navegador hace POST multipart a `url` con `fields` (el campo `file` va al final) y despues llama a `completeMediaUpload`. Los `pending` sin completar caducan solos.' + ROLE_NOTE,
  })
  @ApiParam(ORG)
  @ApiResponse({ status: 201, type: MediaUploadDto, description: 'Asset `pending` y datos del POST.', ...json({ asset_id: MEDIA_EX.id, url: 'https://BUCKET.s3.us-east-1.amazonaws.com/', fields: { key: 'prod/1b4e28ba-2fa1-11d2-883f-0016d3cca427/marketing_post/9b1d2c4e-5f6a-4b7c-8d9e-0a1b2c3d4e5f/original.jpg', 'Content-Type': 'image/jpeg', Policy: '...', 'X-Amz-Signature': '...' }, expires_in: 300 }) })
  @E401() @E403('Tu rol no puede gestionar este tipo de imagen') @E404()
  @ApiError(413, 'El tamano declarado supera `MEDIA_MAX_BYTES` (o `DOCUMENTS_MAX_BYTES` en documentos). En kinds de documento tambien: cuota de organizacion `max_documents` o `max_bytes` excedida (cuerpo con `code: quota_exceeded`, `quota`, `limit` y `used`).', 'La imagen supera el maximo de 10485760 bytes')
  @ApiResponse({ status: 429, description: 'Solo kinds de documento: cuota `max_uploads_per_day` excedida (subidas en las ultimas 24 h).', content: { 'application/json': { example: { detail: 'Alcanzaste el maximo de 200 subidas de documentos en 24 horas; intenta mas tarde', code: 'quota_exceeded', quota: 'max_uploads_per_day', limit: 200, used: 200 } } } })
  @ApiError(415, '`content_type` no esta en `MEDIA_ALLOWED_MIME`.', 'Formato no permitido; se aceptan: image/jpeg, image/png, image/webp')
  @ApiValidationError('Body invalido o el restaurante no pertenece al cliente.') @E503()
  createMediaUpload(@Auth() ctx: AuthContext, @Param('organization_id', uuid()) org: string, @Body() dto: CreateMediaUploadDto) {
    return this.media.createUpload(ctx.user.id, org, dto);
  }

  @Post(':media_id/complete')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Completar una subida directa',
    description: 'Flujo A, paso 2: verifica en S3 el objeto subido (existe, tamano igual al declarado, magic bytes jpeg/png/webp que coinciden con `content_type`), lee las dimensiones y marca el asset `ready`. Si no cumple, el asset pasa a `failed` y se borra el objeto. Es idempotente: completar un asset `ready` devuelve el mismo asset.' + ROLE_NOTE,
  })
  @ApiParam(ORG) @ApiParam(ID)
  @ApiResponse({ status: 200, type: MediaDto, description: 'Imagen `ready`.', ...json(MEDIA_EX) })
  @E401() @E403('Tu rol no tiene acceso a las imagenes de este cliente') @E404('Imagen')
  @ApiError(409, 'El archivo aun no esta en S3, o el asset ya expiro/fallo.', 'El archivo aun no se ha subido a S3')
  @ApiError(415, 'El contenido no coincide con el tipo declarado (asset marcado `failed`).', 'El contenido no coincide con el tipo declarado o no es una imagen permitida')
  @ApiValidationError('Identificador no valido o tamano distinto al declarado (asset marcado `failed`).') @E503()
  completeMediaUpload(@Auth() ctx: AuthContext, @Param('organization_id', uuid()) org: string, @Param('media_id', uuid()) id: string) {
    return this.media.completeUpload(ctx.user.id, org, id);
  }

  @Get()
  @ApiOperation({ summary: 'Listar imagenes', description: 'Imagenes `ready` del cliente, mas recientes primero, con filtros por `kind` y `restaurant_id` y paginacion. Cada item incluye su `url` calculada.' + ROLE_NOTE })
  @ApiParam(ORG)
  @ApiResponse({ status: 200, type: MediaListDto, description: 'Pagina de imagenes.', ...json({ items: [MEDIA_EX], total: 1 }) })
  @E401() @E403('Tu rol no tiene acceso a las imagenes de este cliente') @E404() @ApiValidationError('Filtros invalidos.') @E503()
  listMedia(@Auth() ctx: AuthContext, @Param('organization_id', uuid()) org: string, @Query() q: ListMediaQueryDto) {
    return this.media.list(ctx.user.id, org, q);
  }

  @Get(':media_id')
  @ApiOperation({ summary: 'Detalle de una imagen', description: 'Metadata de la imagen y su `url` calculada (no se guarda en BD).' + ROLE_NOTE })
  @ApiParam(ORG) @ApiParam(ID)
  @ApiResponse({ status: 200, type: MediaDto, description: 'Imagen.', ...json(MEDIA_EX) })
  @E401() @E403('Tu rol no tiene acceso a las imagenes de este cliente') @E404('Imagen') @ApiValidationError('Identificador no valido.') @E503()
  getMedia(@Auth() ctx: AuthContext, @Param('organization_id', uuid()) org: string, @Param('media_id', uuid()) id: string) {
    return this.media.get(ctx.user.id, org, id);
  }

  @Get(':media_id/url')
  @ApiOperation({ summary: 'URL de acceso a una imagen', description: 'URL del CDN (estable) si la imagen es `public` y hay `S3_PUBLIC_BASE_URL`; si no, una URL presigned GET con TTL corto (`MEDIA_PRESIGN_TTL_SECONDS`).' + ROLE_NOTE })
  @ApiParam(ORG) @ApiParam(ID)
  @ApiResponse({ status: 200, type: MediaUrlDto, description: 'URL de acceso.', ...json({ url: MEDIA_EX.url, expires_in: 300 }) })
  @E401() @E403('Tu rol no tiene acceso a las imagenes de este cliente') @E404('Imagen') @ApiValidationError('Identificador no valido.') @E503()
  getMediaUrl(@Auth() ctx: AuthContext, @Param('organization_id', uuid()) org: string, @Param('media_id', uuid()) id: string) {
    return this.media.getUrl(ctx.user.id, org, id);
  }

  @Delete(':media_id')
  @HttpCode(204)
  @ApiOperation({ summary: 'Borrar una imagen', description: 'Borrado logico: la imagen deja de listarse y su objeto se purga a los `MEDIA_DELETED_RETENTION_DAYS` dias. Si otro modulo la referencia (`usage_count` > 0) responde 409.' + ROLE_NOTE })
  @ApiParam(ORG) @ApiParam(ID)
  @ApiResponse({ status: 204, description: 'Imagen borrada.' })
  @E401() @E403('Tu rol no puede gestionar este tipo de imagen') @E404('Imagen') @ApiValidationError('Identificador no valido.')
  @ApiError(409, 'La imagen esta en uso.', 'La imagen esta en uso (1 referencia); quitala de ahi antes de borrarla')
  async deleteMedia(@Auth() ctx: AuthContext, @Param('organization_id', uuid()) org: string, @Param('media_id', uuid()) id: string): Promise<void> {
    await this.media.remove(ctx.user.id, org, id);
  }
}
