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
- **Pending:** the first Aerich migration (`activity_logs`) is not generated yet. It needs a
  running Postgres.

## 2026-11-30 (design)
- `docs/ARCHITECTURE.md`: v1 design for the FastAPI + Postgres + Yjs rewrite (status:
  designing).
- Project context initialized. SCHEMA, API and ARCHITECTURE describe the **current** Convex
  prototype.
- ADR-001 to ADR-006 recorded.
