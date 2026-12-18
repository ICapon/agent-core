async def test_swagger_ui_served(client):
    r = await client.get("/api/agent/docs")
    assert r.status_code == 200
    assert "swagger-ui" in r.text
    assert "/api/agent/openapi.json" in r.text


async def test_redoc_served(client):
    r = await client.get("/api/agent/redoc")
    assert r.status_code == 200
    assert "redoc" in r.text.lower()


async def test_openapi_has_chat_and_health_but_no_auth(client):
    r = await client.get("/api/agent/openapi.json")
    assert r.status_code == 200
    spec = r.json()
    assert "/api/agent/v1/chat" in spec["paths"]
    assert "/api/agent/v1/health" in spec["paths"]
    assert not [p for p in spec["paths"] if "/auth" in p]
    assert spec["servers"]
