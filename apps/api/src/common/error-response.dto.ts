import { ApiProperty } from '@nestjs/swagger';

/** Formato de error de la API: `{ "detail": "..." }`. */
export class ErrorResponseDto {
  @ApiProperty({ description: 'Mensaje legible del error.', example: 'Credenciales invalidas' })
  detail!: string;
}

/** Error de validacion (422): `detail` lista los problemas encontrados. */
export class ValidationErrorResponseDto {
  @ApiProperty({
    description: 'Lista de problemas de validacion del body.',
    type: [String],
    example: ['email must be an email', 'password must be longer than or equal to 8 characters'],
  })
  detail!: string[];
}

/** 409 de la cola de documentos (/internal): `code` estructurado que el agente evalua. */
export class DocumentJobConflictResponseDto {
  @ApiProperty({ description: 'Mensaje legible del error.', example: 'El claim ya no es el vigente' })
  detail!: string;

  @ApiProperty({ enum: ['claim_mismatch', 'document_edited', 'document_deleted'], example: 'claim_mismatch', description: 'Token estable del conflicto.' })
  code!: 'claim_mismatch' | 'document_edited' | 'document_deleted';
}
