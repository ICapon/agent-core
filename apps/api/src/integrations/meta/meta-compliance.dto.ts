import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

/** Body Meta sends (`application/x-www-form-urlencoded`) to the Deauthorize and Data Deletion callbacks. */
export class MetaSignedRequestDto {
  @ApiProperty({
    description: 'Cadena `<firma>.<payload>` (ambos en base64url). La firma es HMAC-SHA256 del payload con el app secret de Meta.',
    example: 'vlXgu64BQGFSQrY0ZcJBZASMvYvTHu9GQ0YM9rjPSso.eyJhbGdvcml0aG0iOiJITUFDLVNIQTI1NiIsInVzZXJfaWQiOiIxMjM0NSJ9',
  })
  @IsString() @IsNotEmpty() @MaxLength(2048)
  signed_request!: string;
}

export class MetaDataDeletionResponseDto {
  @ApiProperty({ description: 'Pagina publica donde la persona consulta el estado de su solicitud.', example: 'https://app.example.com/api/v1/integrations/meta/data-deletion/status?code=4f1c0d6e9a7b4c2e8d3a5b6c7d8e9f01' })
  url!: string;

  @ApiProperty({ description: 'Codigo de confirmacion que Meta muestra a la persona.', example: '4f1c0d6e9a7b4c2e8d3a5b6c7d8e9f01' })
  confirmation_code!: string;
}

export class MetaDataDeletionStatusDto {
  @ApiProperty({ example: '4f1c0d6e9a7b4c2e8d3a5b6c7d8e9f01' })
  confirmation_code!: string;

  @ApiProperty({ enum: ['pending', 'completed', 'failed'], example: 'completed' })
  status!: 'pending' | 'completed' | 'failed';

  @ApiProperty({ format: 'date-time', example: '2026-12-11T18:30:00.000Z' })
  requested_at!: string;

  @ApiProperty({ format: 'date-time', nullable: true, example: '2026-12-11T18:30:05.000Z' })
  completed_at!: string | null;
}
