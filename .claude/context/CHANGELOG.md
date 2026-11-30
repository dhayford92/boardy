# Changelog — Boardy

> Append-only record of notable changes, newest first. One entry per meaningful change
> (feature, model, endpoint, integration, migration). Dates are absolute (YYYY-MM-DD).
> Add an entry in the same task that made the change.

## 2026-11-30 (M0 foundation)
- Monorepo: the prototype moved to `frontend/` (`git mv`, history kept); FastAPI backend in
  `backend/`.
- Backend generated from the canonical scaffold, then pruned per ADR-008. Added the
  `TimestampedModel` base, a startup check that refuses a weak `API_SECRET_KEY` when
  `DEBUG=false`, and `/health` returning 503 when degraded (without leaking exception text).
  CORS allows localhost only in DEBUG.
- Root `docker-compose.yml` (Postgres, Redis, MinIO + bucket init, Mailpit, backend) with
  configurable host ports. Backend Dockerfile runs `aerich upgrade` on start.
- CI (`.github/workflows/ci.yml`): backend ruff + aerich upgrade + pytest, Docker build,
  gitleaks. Legacy leaked-key commits allowlisted in `.gitleaks.toml`.
- MIT `LICENSE`, `README.md`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`.
- Frontend: the Liveblocks secret now comes from `LIVEBLOCKS_SECRET_KEY` (`frontend/.env.example`).
- ADR-007 (FastAPI WebSocket + pycrdt), ADR-008 (deviations), ADR-009 (MIT).
- First Aerich migration `0_20261130115322_init.py` (`activity_logs`, `user_type` default
  `client`).
- Fixed a scaffold bug: `/health` always reported Redis down, because `configs/__init__.py`
  re-exports the `lifespan` function, which shadows the `configs.lifespan` module. Added
  `get_redis_client()`.
- Tortoise 0.25 / redis-py deprecations: `primary_key=`, `db_index=`, `aclose()`.
- MinIO removed from compose (Docker Hub no longer serves `minio/minio` or `minio/mc`). The
  replacement S3 dev store is an open question for M3.
- Verified: `docker compose up --build` on a fresh volume applies migrations; `/health` is 200
  when healthy and 503 when Redis is stopped; `pytest` 2/2; ruff clean; container runs as a
  non-root user.

## 2026-11-30 (design)
- `docs/ARCHITECTURE.md`: v1 design for the FastAPI + Postgres + Yjs rewrite (status:
  designing).
- Project context initialized. SCHEMA, API and ARCHITECTURE describe the **current** Convex
  prototype.
- ADR-001 to ADR-006 recorded.
