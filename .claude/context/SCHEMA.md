# Database Schema — Boardy

> Current tables, key columns, relations, and indexes. Must match the models exactly. Update in
> the same task as any model/migration change.

**Postgres (backend/).** The models registered in `configs/database.py` `ORM_MODELS` are below.
The first Aerich migration is **not generated yet** (pending a running Postgres). The full
target schema is in `docs/ARCHITECTURE.md` section 7.

### `activity_logs`
Audit trail for mutations (append-only; no `updated_at` / `deleted_at`).
| Column | Type | Notes |
|--------|------|-------|
| id | UUID | PK |
| user_id | UUID | indexed |
| user_type | varchar(20) | default `admin` in the scaffold. **Change to `client` in M1** |
| action | varchar(50) enum `ActivityAction` | create/update/delete/share/revoke/login |
| resource_type | varchar(100) | |
| resource_id | UUID? | |
| resource_name | varchar(255)? | |
| metadata | JSON | PII-redacted |
| ip_address | varchar(50)? | |
| user_agent | text? | |
| created_at | timestamptz | |

## Enums
- `UserType`: `client`
- `AccountStatus`: `active`, `blocked`
- `ActivityAction`: `create`, `update`, `delete`, `share`, `revoke`, `login`

## Legacy (frontend/convex, removed in M1)
- `boards` (title, orgId, authorId, authorName, imageUrl): indexes `by_org`, search
  `search_title`.
- `userFavorites` (orgId, userId, boardId): indexes `by_board`, `by_user_org`,
  `by_user_board`, `by_user_board_org`.

_Last updated: 2026-11-30_
