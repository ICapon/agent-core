from typing import Annotated

from fastapi import Depends, HTTPException, Request, status

from agent_core.core.config import get_settings
from agent_core.core.security import Principal, TokenError, decode_access_token


def _unauthorized(detail: str) -> HTTPException:
    return HTTPException(status.HTTP_401_UNAUTHORIZED, detail, headers={"WWW-Authenticate": "Bearer"})


def _extract_token(request: Request) -> str | None:
    auth = request.headers.get("authorization", "")
    scheme, _, value = auth.partition(" ")
    if scheme.lower() == "bearer" and value.strip():
        return value.strip()
    return request.cookies.get(get_settings().access_cookie_name)


async def get_principal(request: Request) -> Principal:
    """Identidad del JWT de la App API (header `Authorization: Bearer` o cookie HttpOnly)."""
    token = _extract_token(request)
    if not token:
        raise _unauthorized("No autenticado")
    try:
        return decode_access_token(token)
    except TokenError:
        raise _unauthorized("Token invalido o expirado") from None


CurrentPrincipal = Annotated[Principal, Depends(get_principal)]
