"""Validacion del JWT emitido por la App API (NestJS). El agente nunca emite tokens ni tiene login propio.

Claims esperados (HS256, clave compartida):
    sub        UUID del usuario
    tenant_id  UUID del tenant
    exp        expiracion (obligatoria)
    type       opcional; si viene, debe ser "access"
"""

import uuid
from dataclasses import dataclass

import jwt

from agent_core.core.config import get_settings


class TokenError(Exception):
    """Token invalido, expirado, con firma mala o sin los claims requeridos."""


@dataclass(frozen=True)
class Principal:
    """Identidad autenticada. tenant_id y user_id salen SIEMPRE de aqui, nunca del body."""

    user_id: uuid.UUID
    tenant_id: uuid.UUID


def decode_access_token(token: str) -> Principal:
    s = get_settings()
    try:
        data = jwt.decode(
            token,
            s.jwt_secret,
            algorithms=[s.jwt_algorithm],
            options={"require": ["exp", "sub", "tenant_id"]},
        )
        if data.get("type", "access") != "access":
            raise TokenError("tipo de token incorrecto")
        return Principal(user_id=uuid.UUID(str(data["sub"])), tenant_id=uuid.UUID(str(data["tenant_id"])))
    except (jwt.PyJWTError, ValueError, KeyError) as e:
        raise TokenError(str(e)) from e
