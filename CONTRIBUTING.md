# Contributing to Boardy

Thanks for helping! Boardy is early, so the most useful thing you can do is pick an item from
the current milestone (see the README roadmap) and open an issue to say you're on it.

## Before you code

- Read [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). It is the contract: endpoints, schema,
  realtime protocol.
- For anything that changes the schema, an API contract, auth/permissions, or adds a dependency,
  **open an issue first** so we agree on the design.

## Local setup

```bash
docker compose up -d postgres redis minio minio-init mailpit   # infra only

cd backend
python -m venv .venv && source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements-dev.txt
cp .env.example .env
aerich upgrade
uvicorn main:app --reload
```

## Backend conventions (short version)

- Routes: `/{users|core|utils}/api/v1/client/{feature}`. Routers stay thin and call a
  controller; all logic lives in `controllers/` and `services/`.
- Errors: raise `HTTPException(status, detail, headers={"X-Error-Code": ...})`. No custom error
  envelopes. Lists return `{data, current_page, page_limit, total_count}`.
- Models extend `TimestampedModel` (UUID PK, timestamps, `deleted_at` soft delete). Register new
  model modules in `configs/database.py` → `ORM_MODELS`, then `aerich migrate --name <change>`
  and commit the migration.
- Use `logging`, never `print`. Never log tokens or emails.

## Checks (run before opening a PR)

```bash
cd backend && ruff check . && pytest -q
```

CI runs the same plus a Docker build and a gitleaks secret scan.

## Pull requests

- One focused change per PR, with a description of *why*.
- Update `docs/ARCHITECTURE.md` / `.claude/context/` when you change a schema, endpoint or
  architectural decision.
- By contributing you agree your work is released under the [MIT licence](LICENSE).

Please follow our [Code of Conduct](CODE_OF_CONDUCT.md).
