import { ApiResponse } from '@nestjs/swagger';
import { ErrorResponseDto, ValidationErrorResponseDto } from './error-response.dto';

/** Respuesta de error documentada: schema `{detail}` + ejemplo. */
export const ApiError = (status: number, description: string, detail: string) =>
  ApiResponse({ status, description, type: ErrorResponseDto, example: { detail } });

export const ApiValidationError = (description = 'Error de validacion del body.') =>
  ApiResponse({
    status: 422,
    description,
    type: ValidationErrorResponseDto,
    example: { detail: ['email must be an email'] },
  });

export const ApiRateLimited = () =>
  ApiResponse({
    status: 429,
    description: 'Rate limit excedido (por IP). Incluye cabecera `Retry-After`.',
    type: ErrorResponseDto,
    example: { detail: 'Demasiados intentos. Intenta de nuevo mas tarde.' },
    headers: { 'Retry-After': { description: 'Segundos para reintentar.', schema: { type: 'integer', example: 42 } } },
  });

/** Nota comun de los endpoints de sesion. */
export const COOKIES_NOTE =
  '\n\nLa sesion se maneja con cookies HttpOnly (`agent_core_access_token`, path `/`, ~15 min; ' +
  '`agent_core_refresh_token`, path `/api/v1/auth`, ~7 dias). Los clientes deben enviar `credentials: include`.';
