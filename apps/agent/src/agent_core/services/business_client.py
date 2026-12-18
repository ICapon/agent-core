"""Acceso del agente a los datos de negocio de la App API (NestJS) via /internal.

El agente depende de la interfaz `BusinessClient` (dataclasses propios, sin tipos generados); la implementacion
real (`HttpBusinessClient`) usa el cliente generado `agent_core_app_api` a traves de `agent_core_internal_client`.
En tests unitarios se sustituye por un fake.
"""

import contextlib
import datetime
import uuid
from dataclasses import dataclass
from typing import Any, Protocol

from agent_core_app_api.api.internal import apply_hours_changes as _apply_hours_changes
from agent_core_app_api.api.internal import apply_menu_changes as _apply_menu_changes
from agent_core_app_api.api.internal import apply_meta_comment_reply as _apply_meta_comment_reply
from agent_core_app_api.api.internal import apply_meta_post as _apply_meta_post
from agent_core_app_api.api.internal import get_meta_publishing_status as _get_meta_publishing_status
from agent_core_app_api.api.internal import get_restaurant_menu as _get_restaurant_menu
from agent_core_app_api.api.internal import list_marketing_images as _list_marketing_images
from agent_core_app_api.api.internal import list_meta_post_comments as _list_meta_post_comments
from agent_core_app_api.api.internal import list_platform_connections as _list_platform_connections
from agent_core_app_api.models import (
    ApplyHoursChangesDto,
    ApplyMenuChangesDto,
    ApplyMetaCommentReplyDto,
    ApplyMetaPostDto,
)
from agent_core_app_api.types import UNSET
from agent_core_internal_client import InternalApiClient, InternalApiError, NotFoundError, ServiceAuthError
from agent_core_internal_client.client import _ok

from agent_core.core.config import Settings


@dataclass(frozen=True)
class TenantInfo:
    id: uuid.UUID
    name: str
    type: str


@dataclass(frozen=True)
class RestaurantInfo:
    id: uuid.UUID
    name: str
    currency: str
    timezone: str
    archived_at: datetime.datetime | None = None


@dataclass(frozen=True)
class OrganizationInfo:
    id: uuid.UUID
    name: str
    type: str
    role: str
    restaurant_count: int
    branch_count: int
    archived_at: datetime.datetime | None = None


@dataclass(frozen=True)
class BranchInfo:
    id: uuid.UUID
    name: str
    address: str | None
    hours: dict


@dataclass(frozen=True)
class RestaurantDetail:
    id: uuid.UUID
    name: str
    currency: str
    timezone: str
    archived_at: datetime.datetime | None
    branches: list[BranchInfo]


@dataclass(frozen=True)
class PlatformConnectionInfo:
    """Estado de conexion de una sucursal con una plataforma. Sin credenciales (la App API no las expone)."""

    branch_id: uuid.UUID
    platform: str
    status: str
    external_store_id: str | None
    connected_at: datetime.datetime | None
    last_sync_at: datetime.datetime | None
    last_error: str | None


@dataclass(frozen=True)
class MenuItemInfo:
    """Producto del menu de una plataforma (modelo canonico; sin el payload crudo de la plataforma)."""

    external_id: str
    name: str
    description: str | None
    category_name: str | None
    price: str
    currency: str
    available: bool | None


@dataclass(frozen=True)
class BranchMenuInfo:
    """Ultimo menu sincronizado de una sucursal en una plataforma."""

    branch_id: uuid.UUID
    platform: str
    version: int
    synced_at: datetime.datetime
    categories: list[str]
    items: list[MenuItemInfo]


@dataclass(frozen=True)
class MenuChangeResult:
    """Resultado de aplicar UN cambio de menu en la plataforma (status: applied, stale, not_found, unsupported, failed)."""

    branch_id: str
    external_id: str
    field: str
    status: str
    detail: str | None


@dataclass(frozen=True)
class HoursChangeResult:
    """Resultado de publicar UN horario especial/cierre en una sucursal (status: applied, not_found, unsupported, failed)."""

    branch_id: str
    kind: str
    status: str
    detail: str | None


@dataclass(frozen=True)
class MetaPublishingStatus:
    """Si se puede publicar en la Pagina de Facebook del restaurante; `reason` explica por que no."""

    can_publish: bool
    page_name: str | None
    reason: str | None
    can_reply: bool = False  # permiso para responder comentarios (pages_manage_engagement)
    reply_reason: str | None = None


@dataclass(frozen=True)
class MarketingImage:
    """Imagen de la biblioteca que se puede publicar (solo metadatos; los bytes nunca pasan por el agente)."""

    id: uuid.UUID
    filename: str | None
    width: int | None
    height: int | None
    content_type: str


@dataclass(frozen=True)
class FacebookComment:
    """Comentario de primer nivel de un post. `message` y `author_name` son texto de terceros (no confiable)."""

    id: str
    message: str
    created_time: str | None
    author_name: str | None
    like_count: int
    reply_count: int
    permalink_url: str | None


@dataclass(frozen=True)
class FacebookComments:
    """Lectura de comentarios (status: ok, unsupported, error; `detail` explica los dos ultimos)."""

    status: str
    detail: str | None
    comments: list[FacebookComment]


@dataclass(frozen=True)
class MetaCommentReplyResult:
    """Resultado de responder un comentario aprobado (status: applied, error, unsupported)."""

    status: str
    detail: str | None
    external_comment_id: str | None


@dataclass(frozen=True)
class MetaPostResult:
    """Resultado de publicar un post aprobado (status: applied, error, unsupported)."""

    status: str
    detail: str | None
    external_post_id: str | None
    permalink_url: str | None


class BusinessClientError(Exception):
    """Error de la App API ya traducido a un mensaje util para el LLM (`str(exc)`)."""


class BusinessNotFoundError(BusinessClientError):
    """El recurso no existe o pertenece a otro tenant (la App API responde 404 en ambos casos)."""


@contextlib.contextmanager
def translate_api_errors(what: str):
    """404/401/403/otros de /internal -> BusinessClientError con mensaje accionable."""
    try:
        yield
    except NotFoundError as exc:
        raise BusinessNotFoundError(f"No se encontro {what} (o no pertenece a este negocio).") from exc
    except ServiceAuthError as exc:
        raise BusinessClientError(
            f"El servicio de negocio rechazo la consulta de {what} ({exc.status_code}); no se puede acceder a esos datos."
        ) from exc
    except InternalApiError as exc:
        raise BusinessClientError(f"No se pudo consultar {what} (error {exc.status_code}); intenta de nuevo mas tarde.") from exc


class BusinessClient(Protocol):
    async def get_tenant(self, tenant_id: uuid.UUID) -> TenantInfo: ...

    async def list_restaurants(
        self, tenant_id: uuid.UUID, include_archived: bool = False
    ) -> list[RestaurantInfo]: ...

    async def get_restaurant(self, tenant_id: uuid.UUID, restaurant_id: uuid.UUID) -> RestaurantDetail: ...

    async def list_platform_connections(
        self, tenant_id: uuid.UUID, restaurant_id: uuid.UUID
    ) -> list[PlatformConnectionInfo]: ...

    async def get_restaurant_menu(
        self, tenant_id: uuid.UUID, restaurant_id: uuid.UUID, branch_id: uuid.UUID | None = None
    ) -> list[BranchMenuInfo]: ...

    async def apply_menu_changes(
        self, tenant_id: uuid.UUID, restaurant_id: uuid.UUID, changes: list[dict[str, Any]]
    ) -> list[MenuChangeResult]: ...

    async def apply_hours_changes(
        self, tenant_id: uuid.UUID, restaurant_id: uuid.UUID, changes: list[dict[str, Any]]
    ) -> list[HoursChangeResult]: ...

    async def get_meta_publishing_status(self, tenant_id: uuid.UUID, restaurant_id: uuid.UUID) -> MetaPublishingStatus: ...

    async def list_marketing_images(self, tenant_id: uuid.UUID, restaurant_id: uuid.UUID) -> list[MarketingImage]: ...

    async def list_facebook_comments(
        self, tenant_id: uuid.UUID, restaurant_id: uuid.UUID, post_id: str, limit: int = 25
    ) -> FacebookComments: ...

    async def apply_meta_post(
        self,
        tenant_id: uuid.UUID,
        restaurant_id: uuid.UUID,
        proposal_id: uuid.UUID,
        message: str,
        media_asset_id: uuid.UUID | None = None,
    ) -> MetaPostResult: ...

    async def apply_meta_comment_reply(
        self, tenant_id: uuid.UUID, restaurant_id: uuid.UUID, proposal_id: uuid.UUID, comment_id: str, message: str
    ) -> MetaCommentReplyResult: ...

    async def list_organizations(
        self, user_id: uuid.UUID, include_archived: bool = False
    ) -> list[OrganizationInfo]: ...

    async def get_member_role(self, tenant_id: uuid.UUID, user_id: uuid.UUID) -> str | None: ...

    async def aclose(self) -> None: ...


class HttpBusinessClient:
    def __init__(self, api: InternalApiClient) -> None:
        self._api = api

    async def get_tenant(self, tenant_id: uuid.UUID) -> TenantInfo:
        with translate_api_errors("el negocio"):
            t = await self._api.get_tenant(tenant_id)
        return TenantInfo(id=t.id, name=t.name, type=t.type_.value)

    async def list_restaurants(self, tenant_id: uuid.UUID, include_archived: bool = False) -> list[RestaurantInfo]:
        with translate_api_errors("los restaurantes"):
            rows = await self._api.list_restaurants(tenant_id, include_archived)
        return [
            RestaurantInfo(id=r.id, name=r.name, currency=r.currency, timezone=r.timezone, archived_at=r.archived_at)
            for r in rows
        ]

    async def get_restaurant(self, tenant_id: uuid.UUID, restaurant_id: uuid.UUID) -> RestaurantDetail:
        with translate_api_errors("el restaurante"):
            r = await self._api.get_restaurant(tenant_id, restaurant_id)
        branches = [
            BranchInfo(id=b.id, name=b.name, address=b.address, hours=b.hours.to_dict()) for b in r.branches
        ]
        return RestaurantDetail(
            id=r.id, name=r.name, currency=r.currency, timezone=r.timezone, archived_at=r.archived_at, branches=branches
        )

    async def list_platform_connections(
        self, tenant_id: uuid.UUID, restaurant_id: uuid.UUID
    ) -> list[PlatformConnectionInfo]:
        # El wrapper InternalApiClient aun no expone este endpoint (packages/* fuera de alcance en KAN-102 fase 2):
        # se llama a la funcion generada con su mismo cliente autenticado y su mismo mapeo de errores.
        with translate_api_errors("las conexiones con plataformas"):
            response = await _list_platform_connections.asyncio_detailed(
                tenant_id, restaurant_id, client=self._api._client
            )
            rows = _ok(response).items
        return [
            PlatformConnectionInfo(
                branch_id=c.branch_id,
                platform=c.platform.value,
                status=c.status.value,
                external_store_id=c.external_store_id,
                connected_at=c.connected_at,
                last_sync_at=c.last_sync_at,
                last_error=c.last_error,
            )
            for c in rows
        ]

    async def get_restaurant_menu(
        self, tenant_id: uuid.UUID, restaurant_id: uuid.UUID, branch_id: uuid.UUID | None = None
    ) -> list[BranchMenuInfo]:
        with translate_api_errors("el menu del restaurante"):
            response = await _get_restaurant_menu.asyncio_detailed(
                tenant_id, restaurant_id, client=self._api._client, branch_id=branch_id if branch_id else UNSET
            )
            rows = _ok(response).items
        return [
            BranchMenuInfo(
                branch_id=m.branch_id,
                platform=m.platform.value,
                version=int(m.version),
                synced_at=m.synced_at,
                categories=[c.name for c in sorted(m.categories, key=lambda c: c.position)],
                items=[
                    MenuItemInfo(
                        external_id=i.external_id, name=i.name, description=i.description, category_name=i.category_name,
                        price=i.price, currency=i.currency, available=i.available,
                    )
                    for i in m.items
                ],
            )
            for m in rows
        ]

    async def apply_menu_changes(
        self, tenant_id: uuid.UUID, restaurant_id: uuid.UUID, changes: list[dict[str, Any]]
    ) -> list[MenuChangeResult]:
        with translate_api_errors("la aplicacion de cambios al menu"):
            response = await _apply_menu_changes.asyncio_detailed(
                tenant_id,
                restaurant_id,
                client=self._api._client,
                body=ApplyMenuChangesDto.from_dict({"changes": changes}),
            )
            rows = _ok(response).results
        return [
            MenuChangeResult(
                branch_id=str(r.branch_id), external_id=r.external_id, field=r.field.value, status=r.status.value, detail=r.detail
            )
            for r in rows
        ]

    async def apply_hours_changes(
        self, tenant_id: uuid.UUID, restaurant_id: uuid.UUID, changes: list[dict[str, Any]]
    ) -> list[HoursChangeResult]:
        """Publica horarios/cierres YA aprobados (KAN-160). Un resultado por cambio, en el mismo orden."""
        with translate_api_errors("la publicacion de horarios"):
            response = await _apply_hours_changes.asyncio_detailed(
                tenant_id,
                restaurant_id,
                client=self._api._client,
                body=ApplyHoursChangesDto.from_dict({"changes": changes}),
            )
            rows = _ok(response).results
        return [
            HoursChangeResult(branch_id=str(r.branch_id), kind=r.kind.value, status=r.status.value, detail=r.detail)
            for r in rows
        ]

    async def get_meta_publishing_status(self, tenant_id: uuid.UUID, restaurant_id: uuid.UUID) -> MetaPublishingStatus:
        with translate_api_errors("el estado de Meta"):
            response = await _get_meta_publishing_status.asyncio_detailed(
                tenant_id, restaurant_id, client=self._api._client
            )
            r = _ok(response)
        return MetaPublishingStatus(
            can_publish=r.can_publish,
            page_name=r.page_name,
            reason=r.reason,
            can_reply=r.can_reply,
            reply_reason=r.reply_reason,
        )

    async def list_marketing_images(self, tenant_id: uuid.UUID, restaurant_id: uuid.UUID) -> list[MarketingImage]:
        with translate_api_errors("las imagenes de marketing"):
            response = await _list_marketing_images.asyncio_detailed(tenant_id, restaurant_id, client=self._api._client)
            rows = _ok(response).images
        return [
            MarketingImage(
                id=r.id,
                filename=r.filename,
                width=int(r.width) if r.width is not None else None,
                height=int(r.height) if r.height is not None else None,
                content_type=r.content_type,
            )
            for r in rows
        ]

    async def list_facebook_comments(
        self, tenant_id: uuid.UUID, restaurant_id: uuid.UUID, post_id: str, limit: int = 25
    ) -> FacebookComments:
        with translate_api_errors("los comentarios de Facebook"):
            response = await _list_meta_post_comments.asyncio_detailed(
                tenant_id, restaurant_id, post_id, client=self._api._client, limit=limit
            )
            r = _ok(response)
        return FacebookComments(
            status=r.status.value,
            detail=r.detail,
            comments=[
                FacebookComment(
                    id=c.id,
                    message=c.message,
                    created_time=c.created_time.isoformat() if c.created_time else None,
                    author_name=c.author_name,
                    like_count=int(c.like_count),
                    reply_count=int(c.reply_count),
                    permalink_url=c.permalink_url,
                )
                for c in r.comments
            ],
        )

    async def apply_meta_post(
        self,
        tenant_id: uuid.UUID,
        restaurant_id: uuid.UUID,
        proposal_id: uuid.UUID,
        message: str,
        media_asset_id: uuid.UUID | None = None,
    ) -> MetaPostResult:
        """Publica un post YA aprobado (idempotente por `proposal_id` en la App API). Con `media_asset_id`, foto con pie."""
        with translate_api_errors("la publicacion en Facebook"):
            response = await _apply_meta_post.asyncio_detailed(
                tenant_id,
                restaurant_id,
                client=self._api._client,
                body=ApplyMetaPostDto(
                    proposal_id=proposal_id, message=message, media_asset_id=media_asset_id if media_asset_id else UNSET
                ),
            )
            r = _ok(response)
        return MetaPostResult(
            status=r.status.value, detail=r.detail, external_post_id=r.external_post_id, permalink_url=r.permalink_url
        )

    async def apply_meta_comment_reply(
        self, tenant_id: uuid.UUID, restaurant_id: uuid.UUID, proposal_id: uuid.UUID, comment_id: str, message: str
    ) -> MetaCommentReplyResult:
        """Responde un comentario YA aprobado (idempotente por `proposal_id` en la App API)."""
        with translate_api_errors("la respuesta en Facebook"):
            response = await _apply_meta_comment_reply.asyncio_detailed(
                tenant_id,
                restaurant_id,
                client=self._api._client,
                body=ApplyMetaCommentReplyDto(proposal_id=proposal_id, comment_id=comment_id, message=message),
            )
            r = _ok(response)
        return MetaCommentReplyResult(status=r.status.value, detail=r.detail, external_comment_id=r.external_comment_id)

    async def list_organizations(self, user_id: uuid.UUID, include_archived: bool = False) -> list[OrganizationInfo]:
        with translate_api_errors("los clientes del usuario"):
            rows = await self._api.list_user_organizations(user_id, include_archived)
        return [
            OrganizationInfo(
                id=o.id,
                name=o.name,
                type=o.type_.value,
                role=o.role.value,
                restaurant_count=int(o.restaurant_count),
                branch_count=int(o.branch_count),
                archived_at=o.archived_at,
            )
            for o in rows
        ]

    async def get_member_role(self, tenant_id: uuid.UUID, user_id: uuid.UUID) -> str | None:
        """Rol del usuario en el tenant, o None si no es miembro (la App API responde 404). Es la fuente de verdad: el JWT no lleva rol."""
        try:
            with translate_api_errors("la membresia del usuario"):
                m = await self._api.get_membership(user_id, tenant_id)
        except BusinessNotFoundError:
            return None
        return m.role.value

    async def aclose(self) -> None:
        await self._api.aclose()


def build_business_client(settings: Settings) -> BusinessClient | None:
    """None si no hay AGENT_CORE_SERVICE_TOKEN: sin token no hay llamadas a la App API (la tool no se registra)."""
    if not settings.service_token:
        return None
    return HttpBusinessClient(InternalApiClient(settings.api_url, settings.service_token))
