import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, IsNotEmpty, IsString, MaxLength, MinLength } from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const normalizeEmail = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;

/** Datos para crear una cuenta. El email se normaliza a minusculas. */
export class RegisterDto {
  @ApiProperty({ format: 'email', example: 'ana@example.com', description: 'Email (se guarda en minusculas).' })
  @Transform(normalizeEmail)
  @IsEmail()
  email!: string;

  @ApiProperty({
    minLength: 1,
    maxLength: 200,
    example: 'Ana Lopez',
    description: 'Nombre visible. No puede estar vacio (max. 200).',
  })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name!: string;

  @ApiProperty({
    minLength: 8,
    maxLength: 128,
    example: 'correct-horse-battery',
    description: 'Contrasena, entre 8 y 128 caracteres.',
  })
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  password!: string;
}

/** Credenciales de acceso. */
export class LoginDto {
  @ApiProperty({ format: 'email', example: 'ana@example.com' })
  @Transform(normalizeEmail)
  @IsEmail()
  email!: string;

  @ApiProperty({ minLength: 1, maxLength: 128, example: 'correct-horse-battery' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  password!: string;
}

/** Usuario autenticado (nunca incluye datos de credenciales). */
export class UserDto {
  @ApiProperty({ format: 'uuid', example: '3fa85f64-5717-4562-b3fc-2c963f66afa6' })
  id!: string;

  @ApiProperty({ example: 'Ana Lopez' })
  name!: string;

  @ApiProperty({ format: 'email', example: 'ana@example.com' })
  email!: string;

  @ApiProperty({ example: true })
  is_active!: boolean;

  @ApiProperty({ format: 'date-time', example: '2026-11-23T20:15:00Z' })
  created_at!: string;
}
