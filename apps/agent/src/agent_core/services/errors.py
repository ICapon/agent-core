class DomainError(Exception):
    """Error de negocio. La capa HTTP lo traduce a `{"detail": ...}` con `status_code` (ver main.py)."""

    status_code: int = 400
    detail: str = "Error"

    def __init__(self, detail: str | None = None) -> None:
        self.detail = detail or self.detail
        super().__init__(self.detail)


class NotFoundError(DomainError):
    status_code = 404
    detail = "No encontrado"


class ForbiddenError(DomainError):
    status_code = 403
    detail = "No tienes permiso para esta accion"


class InvalidCursorError(DomainError):
    status_code = 422
    detail = "Cursor invalido"


class ConflictError(DomainError):
    status_code = 409
    detail = "Conflicto"


class BadGatewayError(DomainError):
    status_code = 502
    detail = "Error al consultar el servicio de negocio"


class ServiceUnavailableError(DomainError):
    status_code = 503
    detail = "Servicio no disponible"
