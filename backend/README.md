# Boardy API

FastAPI + Tortoise ORM backend for Boardy. Design: [../docs/ARCHITECTURE.md](../docs/ARCHITECTURE.md).

## Run with Docker (recommended)

From the repo root: `docker compose up --build`, then `GET http://localhost:8000/health`.

## Run locally

```bash
docker compose up -d postgres redis        # from the repo root
cd backend
python -m venv .venv && source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements-dev.txt
cp .env.example .env
aerich upgrade                              # apply migrations
uvicorn main:app --reload
```

## Layout

```
main.py            app factory, middleware, mounts /users /core /utils, /health
configs/           settings, database (ORM_MODELS), lifespan, rate limiting
migrations/        Aerich migrations (commit them)
src/apps/<domain>/ models · controllers · routers
src/schemas/       pydantic request/response schemas
src/services/      auth, email, storage, activity (realtime lands in M2)
src/libs/          auth guards, TimestampedModel, request-id, redaction
src/views/         sub-app assembly
tests/             pytest (needs Postgres + Redis)
```

## Migrations

```bash
aerich migrate --name add_boards_table   # after changing models
aerich upgrade                           # apply
```

## Checks

```bash
ruff check . && pytest -q
```
