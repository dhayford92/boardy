"""
Smoke tests: the app boots (lifespan runs DB + Redis init) and /health is green.
"""


def test_health_is_green(client):
    response = client.get("/health")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "healthy", body
    assert body["checks"] == {"database": "ok", "redis": "ok", "storage": "ok"}


def test_request_id_is_echoed(client):
    response = client.get("/health", headers={"X-Request-ID": "test-123"})
    assert response.headers["X-Request-ID"] == "test-123"


def test_public_config_lists_enabled_providers(client):
    body = client.get("/utils/api/v1/client/config").json()
    assert body == {"oauth_providers": ["github"], "email_verification_required": False}


def test_uvicorn_has_a_websocket_implementation():
    # Starlette's TestClient doesn't need one, so the realtime tests can't catch this: without
    # `websockets`/`wsproto` installed, real uvicorn rejects every WS upgrade.
    import importlib.util

    assert importlib.util.find_spec("websockets") or importlib.util.find_spec("wsproto")
