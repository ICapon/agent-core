"""Tools que consultan datos de negocio en la App API (via `BusinessClient`). Solo lectura.

Alcance: `tenant_id` y `user_id` salen SIEMPRE de la config de la conversacion (`configurable`), nunca de
argumentos del modelo. El unico id que el modelo aporta es el `restaurant_id` (que se resuelve dentro del tenant
de la conversacion: la App API responde 404 si pertenece a otro). Si no lo aporta, se usa el restaurante de la
conversacion (`configurable.restaurant_id`, validado por el servicio de chat).
"""

import datetime
import unicodedata
import uuid
from collections.abc import Callable
from typing import Any
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from langchain_core.runnables import RunnableConfig
from langchain_core.tools import BaseTool, tool

from agent_core.services.business_client import (
    BranchInfo,
    BranchMenuInfo,
    BusinessClient,
    BusinessClientError,
    MenuItemInfo,
)


def _ctx(config: RunnableConfig, key: str) -> uuid.UUID:
    return uuid.UUID(config["configurable"][key])


def _default_restaurant(config: RunnableConfig) -> uuid.UUID | None:
    """Restaurante de la conversacion (ya validado contra el tenant del JWT en ChatService.start_turn)."""
    raw = config["configurable"].get("restaurant_id")
    return uuid.UUID(raw) if raw else None


def _iso(value) -> str | None:
    return value.isoformat() if value is not None else None


def _utc_now() -> datetime.datetime:
    return datetime.datetime.now(datetime.UTC)


MENU_MAX_ITEMS = 200
SEARCH_MAX_RESULTS = 20
NO_MENU_NOTE = (
    "Aun no hay un menu sincronizado para este restaurante. El menu viene de la plataforma conectada (hoy Uber Eats): "
    "revisa list_platform_connections y pide sincronizarlo desde la app."
)


def _fold(text: str | None) -> str:
    """Minusculas sin acentos: 'Birría' == 'birria'."""
    base = unicodedata.normalize("NFKD", (text or "").casefold())
    return "".join(c for c in base if not unicodedata.combining(c)).strip()


def _item_view(i: MenuItemInfo) -> dict[str, Any]:
    return {
        "name": i.name,
        "description": i.description,
        "category": i.category_name,
        "price": i.price,
        "currency": i.currency,
        "available": i.available,  # None = la plataforma no lo informa
    }


def resolve_branch(branches: list[BranchInfo], raw: str) -> tuple[BranchInfo | None, str | None]:
    """Sucursal por UUID o nombre (sin acentos/mayusculas, unica). Devuelve (sucursal, error)."""
    needle = (raw or "").strip()
    found = [b for b in branches if str(b.id) == needle] or [b for b in branches if _fold(b.name) == _fold(needle)]
    if len(found) == 1:
        return found[0], None
    names = ", ".join(b.name for b in branches) or "(ninguna)"
    if not found:
        return None, f"No se encontro la sucursal '{needle}'. Sucursales: {names}."
    return None, f"Hay {len(found)} sucursales con ese nombre; usa el id de la sucursal."


def make_business_tools(
    client: BusinessClient | None, clock: Callable[[], datetime.datetime] = _utc_now
) -> list[BaseTool]:
    """Sin cliente (sin AGENT_CORE_SERVICE_TOKEN) no hay tools de negocio. `clock` (inyectable en tests) devuelve
    la hora actual (aware); get_current_context la convierte a la zona horaria del restaurante."""
    if client is None:
        return []

    @tool
    async def list_clients(config: RunnableConfig, include_archived: bool = False) -> dict[str, Any]:
        """Lista los clientes (organizaciones/negocios) a los que pertenece el usuario: nombre, tipo, su rol,
        numero de restaurantes y sucursales activos. `include_archived=true` incluye los archivados."""
        try:
            orgs = await client.list_organizations(_ctx(config, "user_id"), include_archived)
        except BusinessClientError as exc:
            return {"error": str(exc)}
        return {
            "clients": [
                {
                    "id": str(o.id),
                    "name": o.name,
                    "type": o.type,
                    "role": o.role,
                    "restaurant_count": o.restaurant_count,
                    "branch_count": o.branch_count,
                    "archived_at": _iso(o.archived_at),
                }
                for o in orgs
            ]
        }

    @tool
    async def list_restaurants(config: RunnableConfig, include_archived: bool = False) -> dict[str, Any]:
        """Lista las marcas/restaurantes del negocio actual (id, nombre, moneda, zona horaria).
        Por defecto solo los activos; `include_archived=true` incluye los archivados (con `archived_at`)."""
        tenant_id = _ctx(config, "tenant_id")
        try:
            tenant = await client.get_tenant(tenant_id)
            restaurants = await client.list_restaurants(tenant_id, include_archived)
        except BusinessClientError as exc:
            return {"error": str(exc)}
        return {
            "tenant": tenant.name,
            "restaurants": [
                {
                    "id": str(r.id),
                    "name": r.name,
                    "currency": r.currency,
                    "timezone": r.timezone,
                    "archived_at": _iso(r.archived_at),
                }
                for r in restaurants
            ],
        }

    @tool
    async def get_restaurant(config: RunnableConfig, restaurant_id: str | None = None) -> dict[str, Any]:
        """Obtiene un restaurante del negocio actual con todas sus sucursales (nombre, direccion, horario semanal).
        `restaurant_id` es el UUID devuelto por list_restaurants; si se omite se usa el restaurante de la
        conversacion actual."""
        if restaurant_id is None:
            rid = _default_restaurant(config)
            if rid is None:
                return {"error": "No hay restaurante en contexto; indica restaurant_id (usa list_restaurants)."}
        else:
            try:
                rid = uuid.UUID(restaurant_id)
            except ValueError:
                return {"error": "restaurant_id no es un UUID valido; usa un id devuelto por list_restaurants."}
        try:
            r = await client.get_restaurant(_ctx(config, "tenant_id"), rid)
        except BusinessClientError as exc:
            return {"error": str(exc)}
        return {
            "id": str(r.id),
            "name": r.name,
            "currency": r.currency,
            "timezone": r.timezone,
            "archived_at": _iso(r.archived_at),
            "branches": [{"id": str(b.id), "name": b.name, "address": b.address, "hours": b.hours} for b in r.branches],
        }

    @tool
    async def get_branch(config: RunnableConfig, branch: str) -> dict[str, Any]:
        """Obtiene UNA sucursal del restaurante de la conversacion (direccion, horario semanal y zona horaria).
        `branch` es el UUID de la sucursal o su nombre (sin distinguir mayusculas; debe ser unico)."""
        rid = _default_restaurant(config)
        if rid is None:
            return {"error": "No hay restaurante en contexto; selecciona un restaurante en la conversacion."}
        try:
            r = await client.get_restaurant(_ctx(config, "tenant_id"), rid)
        except BusinessClientError as exc:
            return {"error": str(exc)}
        needle = (branch or "").strip()
        matches = [b for b in r.branches if str(b.id) == needle]
        if not matches:
            matches = [b for b in r.branches if b.name.strip().lower() == needle.lower()]
        if not matches:
            names = ", ".join(b.name for b in r.branches) or "(sin sucursales)"
            return {"error": f"No se encontro la sucursal '{needle}' en este restaurante. Sucursales: {names}."}
        if len(matches) > 1:
            return {"error": f"Hay {len(matches)} sucursales con ese nombre; usa el id de la sucursal."}
        b = matches[0]
        return {
            "id": str(b.id),
            "name": b.name,
            "address": b.address,
            "hours": b.hours,
            "timezone": r.timezone,
            "restaurant": r.name,
        }

    @tool
    async def list_platform_connections(config: RunnableConfig) -> dict[str, Any]:
        """Lista el estado de conexion de las sucursales del restaurante de la conversacion con las plataformas de
        delivery (Uber Eats, Rappi, DiDi Food): por sucursal y plataforma, estado (connected, pending,
        disconnected, error), id de tienda, ultima sincronizacion y ultimo error. Nunca incluye credenciales.
        Una sucursal/plataforma sin fila no tiene cuenta registrada."""
        rid = _default_restaurant(config)
        if rid is None:
            return {"error": "No hay restaurante en contexto; selecciona un restaurante en la conversacion."}
        tenant_id = _ctx(config, "tenant_id")
        try:
            detail = await client.get_restaurant(tenant_id, rid)
            conns = await client.list_platform_connections(tenant_id, rid)
        except BusinessClientError as exc:
            return {"error": str(exc)}
        names = {b.id: b.name for b in detail.branches}
        return {
            "restaurant": detail.name,
            "connections": [
                {
                    "branch_id": str(c.branch_id),
                    "branch": names.get(c.branch_id),
                    "platform": c.platform,
                    "status": c.status,
                    "external_store_id": c.external_store_id,
                    "connected_at": _iso(c.connected_at),
                    "last_sync_at": _iso(c.last_sync_at),
                    "last_error": c.last_error,
                }
                for c in conns
            ],
        }

    async def _menus(
        config: RunnableConfig, branch: str | None
    ) -> tuple[list[BranchMenuInfo], dict[uuid.UUID, str], dict[str, Any] | None]:
        """Menus vigentes del restaurante de la conversacion (opcionalmente de una sucursal) + nombres de sucursal."""
        rid = _default_restaurant(config)
        if rid is None:
            return [], {}, {"error": "No hay restaurante en contexto; selecciona un restaurante en la conversacion."}
        tenant_id = _ctx(config, "tenant_id")
        try:
            detail = await client.get_restaurant(tenant_id, rid)
            branch_id = None
            if branch:
                b, err = resolve_branch(detail.branches, branch)
                if b is None:
                    return [], {}, {"error": err}
                branch_id = b.id
            menus = await client.get_restaurant_menu(tenant_id, rid, branch_id)
        except BusinessClientError as exc:
            return [], {}, {"error": str(exc)}
        return menus, {b.id: b.name for b in detail.branches}, None

    @tool
    async def get_menu(config: RunnableConfig, branch: str | None = None) -> dict[str, Any]:
        """Muestra el menu del restaurante de la conversacion tal como esta en la plataforma (Uber Eats): categorias,
        productos, precios y la fecha de la ultima sincronizacion (`synced_at`). Es una copia de solo lectura: el
        menu real vive en la plataforma. `branch` (UUID o nombre) limita a una sucursal. No inventes productos:
        si no hay menu sincronizado se indica."""
        menus, names, err = await _menus(config, branch)
        if err:
            return err
        if not menus:
            return {"menus": [], "note": NO_MENU_NOTE}
        budget = MENU_MAX_ITEMS
        out = []
        for m in menus:
            shown = m.items[:budget]
            budget -= len(shown)
            out.append({
                "branch": names.get(m.branch_id),
                "branch_id": str(m.branch_id),
                "platform": m.platform,
                "version": m.version,
                "synced_at": _iso(m.synced_at),
                "categories": m.categories,
                "items": [_item_view(i) for i in shown],
                "truncated": len(shown) < len(m.items),
                "total_items": len(m.items),
            })
        return {"menus": out}

    @tool
    async def search_products(config: RunnableConfig, query: str, branch: str | None = None) -> dict[str, Any]:
        """Busca productos en el menu sincronizado del restaurante de la conversacion por nombre, descripcion o
        categoria (sin distinguir mayusculas ni acentos; todas las palabras de `query` deben aparecer). Devuelve
        plataforma, sucursal, precio y fecha de sincronizacion. `branch` (UUID o nombre) limita a una sucursal."""
        words = _fold(query).split()
        if not words:
            return {"error": "Indica que producto buscar (nombre, descripcion o categoria)."}
        menus, names, err = await _menus(config, branch)
        if err:
            return err
        if not menus:
            return {"matches": [], "note": NO_MENU_NOTE}
        matches = []
        for m in menus:
            for i in m.items:
                haystack = _fold(f"{i.name} {i.description or ''} {i.category_name or ''}")
                if all(w in haystack for w in words):
                    matches.append({
                        **_item_view(i),
                        "branch": names.get(m.branch_id),
                        "platform": m.platform,
                        "synced_at": _iso(m.synced_at),
                    })
        return {
            "query": query,
            "matches": matches[:SEARCH_MAX_RESULTS],
            "total_matches": len(matches),
            "note": None if matches else "Sin coincidencias en el menu sincronizado.",
        }

    @tool
    async def get_current_context(config: RunnableConfig) -> dict[str, Any]:
        """Devuelve el contexto actual de la conversacion: negocio (tenant) y restaurante activos, su zona horaria y
        la fecha/hora local del restaurante ahora. Usalo para interpretar 'hoy', 'ahora', 'esta noche', etc."""
        tenant_id = _ctx(config, "tenant_id")
        rid = _default_restaurant(config)
        try:
            tenant = await client.get_tenant(tenant_id)
            restaurant = await client.get_restaurant(tenant_id, rid) if rid is not None else None
        except BusinessClientError as exc:
            return {"error": str(exc)}
        out: dict[str, Any] = {
            "tenant": {"id": str(tenant.id), "name": tenant.name, "type": tenant.type},
            "restaurant": None,
            "now_utc": clock().astimezone(datetime.UTC).isoformat(),
        }
        if restaurant is None:
            out["note"] = "No hay restaurante activo en la conversacion."
            return out
        out["restaurant"] = {"id": str(restaurant.id), "name": restaurant.name, "currency": restaurant.currency}
        out["timezone"] = restaurant.timezone
        try:
            local = clock().astimezone(ZoneInfo(restaurant.timezone))
        except (ZoneInfoNotFoundError, ValueError):
            out["note"] = f"Zona horaria '{restaurant.timezone}' no reconocida; solo se informa la hora UTC."
            return out
        out["local_time"] = local.isoformat()
        out["local_date"] = local.date().isoformat()
        out["weekday"] = local.strftime("%A").lower()
        return out

    return [
        list_clients, list_restaurants, get_restaurant, get_branch, list_platform_connections,
        get_menu, search_products, get_current_context,
    ]
