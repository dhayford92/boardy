# Database Schema — Boardy

> Current tables, key columns, relations, and indexes. Must match the models exactly. Update in
> the same task as any model/migration change.

**Current backend: Convex (prototype, `convex/schema.ts`).** It will be replaced by the
Postgres schema in `docs/ARCHITECTURE.md` §7. That schema is not built yet, and this file will
be rewritten when the first Tortoise models land (M1).

## Tables (Convex)

### `boards`
| Column | Type | Notes |
|--------|------|-------|
| _id | Id<"boards"> | Convex PK |
| title | string | |
| orgId | string | Clerk organisation id |
| authorId | string | Clerk user id |
| authorName | string | |
| imageUrl | string | random placeholder image |

**Indexes:** `by_org` (orgId); search index `search_title` (title, filter orgId).

### `userFavorites`
| Column | Type | Notes |
|--------|------|-------|
| orgId | string | |
| userId | string | Clerk user id |
| boardId | Id<"boards"> | |

**Indexes:** `by_board`, `by_user_org`, `by_user_board`, `by_user_board_org`.

_Last updated: 2026-11-30_
