import { Body, Controller, Get, HttpCode, Inject, Post, Req, Res, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { RateLimit, RateLimitGuard } from '../common/rate-limit.guard';
import { ApiError, ApiRateLimited, ApiValidationError, COOKIES_NOTE } from '../common/swagger';
import { APP_CONFIG, type AppConfig } from '../config/configuration';
import { User } from '../database/entities';
import { AccessTokenGuard, type AuthContext } from './access-token.guard';
import { AuthService } from './auth.service';
import { Auth } from './current-user.decorator';
import { LoginDto, RegisterDto, UserDto } from './dto/auth.dto';
import { clearSessionCookies, setSessionCookies } from './session-cookies';

export const toUserDto = (u: User): UserDto => ({
  id: u.id,
  name: u.name,
  email: u.email,
  is_active: u.isActive,
  created_at: u.createdAt.toISOString(),
});

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  @Post('register')
  @HttpCode(201)
  @UseGuards(RateLimitGuard)
  @RateLimit('register')
  @ApiOperation({
    summary: 'Registrar usuario',
    description:
      'Crea una cuenta nueva (con su tenant/organizacion) e inicia sesion automaticamente (setea las cookies de sesion).' +
      COOKIES_NOTE,
  })
  @ApiResponse({ status: 201, description: 'Usuario creado y sesion iniciada (Set-Cookie).', type: UserDto })
  @ApiError(409, 'El email ya esta registrado.', 'El email ya esta registrado')
  @ApiValidationError('Error de validacion (email invalido, password < 8, name vacio).')
  @ApiRateLimited()
  async register(@Body() dto: RegisterDto, @Res({ passthrough: true }) res: Response): Promise<UserDto> {
    const { user, tokens } = await this.auth.register(dto.name, dto.email, dto.password);
    setSessionCookies(res, tokens, this.config);
    return toUserDto(user);
  }

  @Post('login')
  @HttpCode(200)
  @UseGuards(RateLimitGuard)
  @RateLimit('login')
  @ApiOperation({
    summary: 'Iniciar sesion',
    description:
      'Valida email y password y setea las cookies de sesion. El error es generico: no revela si el email existe.' +
      COOKIES_NOTE,
  })
  @ApiResponse({ status: 200, description: 'Sesion iniciada (Set-Cookie).', type: UserDto })
  @ApiError(401, 'Credenciales invalidas (email o password incorrectos, o usuario inactivo).', 'Credenciales invalidas')
  @ApiValidationError()
  @ApiRateLimited()
  async login(@Body() dto: LoginDto, @Res({ passthrough: true }) res: Response): Promise<UserDto> {
    const { user, tokens } = await this.auth.login(dto.email, dto.password);
    setSessionCookies(res, tokens, this.config);
    return toUserDto(user);
  }

  @Post('refresh')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Renovar sesion',
    description:
      'Rota el refresh token (el anterior queda revocado) y emite un nuevo access token. Reusar un refresh token ' +
      'ya rotado revoca todas las sesiones del usuario.' +
      COOKIES_NOTE,
  })
  @ApiResponse({ status: 200, description: 'Tokens rotados (Set-Cookie).', type: UserDto })
  @ApiError(401, 'Refresh token ausente, invalido, expirado, revocado o reutilizado.', 'Refresh token invalido')
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<UserDto> {
    const token = (req.cookies as Record<string, string> | undefined)?.[this.config.cookies.refreshName];
    try {
      const { user, tokens } = await this.auth.refresh(token);
      setSessionCookies(res, tokens, this.config);
      return toUserDto(user);
    } catch (e) {
      // Sesion irrecuperable: limpia tambien la marcadora para que el proxy deje de tratar al visitante como logueado.
      clearSessionCookies(res, this.config);
      throw e;
    }
  }

  @Post('logout')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Cerrar sesion',
    description: 'Revoca el refresh token actual y limpia las cookies de sesion. Es idempotente: siempre responde 204.',
  })
  @ApiResponse({ status: 204, description: 'Sesion cerrada; cookies eliminadas.' })
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    const token = (req.cookies as Record<string, string> | undefined)?.[this.config.cookies.refreshName];
    await this.auth.logout(token);
    clearSessionCookies(res, this.config);
  }

  @Get('me')
  @UseGuards(AccessTokenGuard)
  @ApiOperation({
    summary: 'Usuario actual',
    description: 'Devuelve el usuario de la sesion actual a partir de la cookie de access token.',
  })
  @ApiResponse({ status: 200, description: 'Usuario autenticado.', type: UserDto })
  @ApiError(401, 'No autenticado: cookie ausente, invalida o expirada.', 'No autenticado')
  getCurrentUser(@Auth() ctx: AuthContext): UserDto {
    return toUserDto(ctx.user);
  }
}
