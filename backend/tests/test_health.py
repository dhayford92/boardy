"""
M0 smoke test: the app boots (lifespan runs DB + Redis init) and /health is green.
Needs Postgres + Redis reachable via DATABASE_URL / REDIS_URL (compose locally, service
containers in CI).
"""
from fastapi.testclient import TestClient

from main import app


def test_health_is_green():
    with TestClient(app) as client:  # context manager runs the lifespan
        response = client.get("/health")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "healthy", body
    assert body["checks"] == {"database": "ok", "redis": "ok"}


def test_request_id_is_echoed():
    with TestClient(app) as client:
        response = client.get("/health", headers={"X-Request-ID": "test-123"})
    assert response.headers["X-Request-ID"] == "test-123"
