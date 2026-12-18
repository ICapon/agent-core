"""Limpieza de checkpoints y borrado interno por tenant (Postgres real)."""

import uuid

import pytest

from agent_core.cli import run_cleanup
from agent_core.db.maintenance import cleanup_old_checkpoints

SVC = {"X-Service-Token": "test-service-token-0123456789"}


def url(tenant: uuid.UUID) -> str:
    return f"/internal/tenants/{tenant}/data"


async def chat(client, token_factory, user, tenant) -> uuid.UUID:
    h = {"Authorization": f"Bearer {token_factory(user, tenant)}"}
    r = await client.post("/api/agent/v1/chat", json={"message": "hola"}, headers=h)
    assert r.status_code == 200
    return uuid.UUID(r.text.split('"conversation_id": "')[1].split('"')[0])


async def count(admin, table: str, col: str, val) -> int:
    return await admin.fetchval(f"SELECT count(*) FROM agent.{table} WHERE {col} = $1", val)


async def age_thread(admin, conv: uuid.UUID, days: int) -> None:
    await admin.execute(
        "UPDATE agent.checkpoints SET checkpoint = jsonb_set(checkpoint, '{ts}', "
        "to_jsonb((now() - make_interval(days => $2))::text)) WHERE thread_id = $1",
        str(conv),
        days,
    )


# ---------- limpieza de checkpoints ----------


async def test_cleanup_removes_only_old_threads_and_keeps_messages(client, app, admin, token_factory):
    user, tenant = uuid.uuid4(), uuid.uuid4()
    old = await chat(client, token_factory, user, tenant)
    fresh = await chat(client, token_factory, user, tenant)
    await age_thread(admin, old, 45)
    old_total = await count(admin, "checkpoints", "thread_id", str(old))
    assert old_total > 1
    fresh_total = await count(admin, "checkpoints", "thread_id", str(fresh))

    async with app.state.session_factory() as s, s.begin():
        cleaned = await cleanup_old_checkpoints(s, older_than_days=30)
    assert cleaned >= 1
    # KAN-110: se poda el historial intermedio pero se CONSERVA el ultimo checkpoint del hilo
    assert 0 < await count(admin, "checkpoints", "thread_id", str(old)) < old_total
    assert await count(admin, "checkpoints", "thread_id", str(fresh)) == fresh_total
    # mensajes visibles y conversacion intactos
    assert await count(admin, "messages", "conversation_id", old) == 2
    assert await count(admin, "conversations", "id", old) == 1


async def test_cleanup_respects_configurable_age(client, app, admin, token_factory):
    conv = await chat(client, token_factory, uuid.uuid4(), uuid.uuid4())
    await age_thread(admin, conv, 10)
    async with app.state.session_factory() as s, s.begin():
        assert await cleanup_old_checkpoints(s, older_than_days=30) == 0
    async with app.state.session_factory() as s, s.begin():
        assert await cleanup_old_checkpoints(s, older_than_days=5) >= 1


async def test_cli_cleanup_runs(client, admin, token_factory):
    conv = await chat(client, token_factory, uuid.uuid4(), uuid.uuid4())
    await age_thread(admin, conv, 90)
    before = await count(admin, "checkpoints", "thread_id", str(conv))
    assert await run_cleanup(30) >= 1
    assert 0 < await count(admin, "checkpoints", "thread_id", str(conv)) < before


# ---------- DELETE /internal/tenants/{tenant_id}/data ----------


async def test_internal_requires_service_token(client, token_factory):
    tenant = uuid.uuid4()
    assert (await client.delete(url(tenant))).status_code == 401
    assert (await client.delete(url(tenant), headers={"X-Service-Token": "otro"})).status_code == 403
    # un JWT de usuario no sirve como token de servicio
    r = await client.delete(url(tenant), headers={"X-Service-Token": token_factory(uuid.uuid4(), tenant)})
    assert r.status_code == 403


async def test_internal_fails_closed_without_configured_token(client, monkeypatch, settings):
    monkeypatch.setattr(settings, "service_token", "")
    r = await client.delete(url(uuid.uuid4()), headers={"X-Service-Token": "cualquiera"})
    assert r.status_code == 403
    r = await client.delete(url(uuid.uuid4()), headers={"X-Service-Token": " "})
    assert r.status_code in (401, 403)


async def test_delete_tenant_data_isolated_between_tenants(client, app, admin, token_factory):
    t1, t2 = uuid.uuid4(), uuid.uuid4()
    u1, u2 = uuid.uuid4(), uuid.uuid4()
    c1a = await chat(client, token_factory, u1, t1)
    c1b = await chat(client, token_factory, u2, t1)
    c2 = await chat(client, token_factory, u1, t2)  # mismo user id, otro tenant

    r = await client.delete(url(t1), headers=SVC)
    assert r.status_code == 200
    body = r.json()
    assert body["tenant_id"] == str(t1)
    assert body["conversations_deleted"] == 2
    assert body["messages_deleted"] == 4
    assert body["checkpoint_threads_deleted"] == 2

    for c in (c1a, c1b):
        assert await count(admin, "conversations", "id", c) == 0
        assert await count(admin, "messages", "conversation_id", c) == 0
        for t in ("checkpoints", "checkpoint_blobs", "checkpoint_writes"):
            assert await count(admin, t, "thread_id", str(c)) == 0
    # el otro tenant no se toca
    assert await count(admin, "conversations", "id", c2) == 1
    assert await count(admin, "messages", "conversation_id", c2) == 2
    assert await count(admin, "checkpoints", "thread_id", str(c2)) > 0

    # segunda llamada: ya no hay datos
    again = await client.delete(url(t1), headers=SVC)
    assert again.status_code == 404
    assert again.json() == {"detail": "El tenant no tiene datos"}


async def test_delete_tenant_data_for_single_user(client, admin, token_factory):
    tenant, u1, u2 = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
    c1 = await chat(client, token_factory, u1, tenant)
    c2 = await chat(client, token_factory, u2, tenant)
    r = await client.delete(url(tenant), params={"user_id": str(u1)}, headers=SVC)
    assert r.status_code == 200
    assert r.json()["conversations_deleted"] == 1
    assert r.json()["user_id"] == str(u1)
    assert await count(admin, "conversations", "id", c1) == 0
    assert await count(admin, "checkpoints", "thread_id", str(c1)) == 0
    assert await count(admin, "conversations", "id", c2) == 1
    assert await count(admin, "checkpoints", "thread_id", str(c2)) > 0
    missing = await client.delete(url(tenant), params={"user_id": str(uuid.uuid4())}, headers=SVC)
    assert missing.status_code == 404


async def test_delete_tenant_unknown_returns_404(client):
    assert (await client.delete(url(uuid.uuid4()), headers=SVC)).status_code == 404


async def test_delete_tenant_invalid_uuid_422(client):
    assert (await client.delete("/internal/tenants/no-es-uuid/data", headers=SVC)).status_code == 422


async def test_internal_route_excluded_from_public_openapi(app):
    spec = app.openapi()
    assert "/internal/tenants/{tenant_id}/data" not in spec["paths"]
    assert "TenantDataDeletedOut" not in spec["components"]["schemas"]
    assert "deleteTenantData" not in str(spec)


def test_internal_route_keeps_operation_id():
    from agent_core.api.internal import router

    route = next(r for r in router.routes if getattr(r, "path", "") == "/internal/tenants/{tenant_id}/data")
    assert route.operation_id == "deleteTenantData"


@pytest.mark.parametrize("path", ["/api/agent/v1/internal/tenants/x/data"])
async def test_internal_not_under_public_prefix(client, path):
    assert (await client.delete(path, headers=SVC)).status_code == 404
