# Database Schema — Boardy

> Current tables, key columns, relations, and indexes. Must match the models exactly. Update in
> the same task as any model/migration change.

Postgres, Tortoise ORM, Aerich migrations in `backend/migrations/models/`:
- `0_20261130115322_init.py`: activity_logs
- `1_20261130120755_m1_users_workspaces_boards.py`: users … board_favorites, plus `pg_trgm`
  and the title trigram index (hand-written SQL)
- `2_20261130142118_m2_board_documents.py`: board_documents, board_document_updates

Domain models extend `TimestampedModel` (`src/libs/base_model.py`): `id` UUID PK, `created_at`,
`updated_at`, `deleted_at` (nullable soft delete). These columns are omitted below.

### `users` (`UserModel`)
| Column | Type | Notes |
|--------|------|-------|
| email | varchar(320) | unique; stored lower-cased. Deleted accounts become `deleted+{id}@deleted.invalid` |
| full_name | varchar(120) | |
| password_hash | varchar(255)? | null for OAuth-only accounts |
| avatar_url | text? | OAuth provider picture (external URL) |
| avatar_key | varchar(255)? | uploaded avatar `avatars/{user_id}/{uuid}.png`; wins over avatar_url (ADR-016). Migration `4_20261201143940_m3_avatar_key.py` |
| is_email_verified | bool | default false |
| status | varchar(20) `AccountStatus` | `active` / `blocked` |
| last_login_at | timestamptz? | |

### `oauth_accounts` (`OAuthAccountModel`)
| Column | Type | Notes |
|--------|------|-------|
| user_id | FK users (CASCADE) | related_name `oauth_accounts` |
| provider | varchar(20) `OAuthProvider` | `github` / `google` |
| provider_account_id | varchar(255) | |
| email | varchar(320)? | provider-verified email at link time |

**Constraints:** unique(provider, provider_account_id).

### `workspaces` (`WorkspaceModel`)
| Column | Type | Notes |
|--------|------|-------|
| name | varchar(80) | |
| slug | varchar(100) | unique; `slugified-name-xxxxxx` |
| is_personal | bool | created at sign-up; can't be deleted |
| created_by_id | FK users (RESTRICT) | related_name `created_workspaces` |

### `workspace_members` (`WorkspaceMemberModel`)
| Column | Type | Notes |
|--------|------|-------|
| workspace_id | FK workspaces (CASCADE) | related_name `members` |
| user_id | FK users (CASCADE) | related_name `workspace_memberships`; indexed |
| role | varchar(20) `WorkspaceRole` | `owner` / `admin` / `member`; exactly one owner per workspace |

**Constraints:** unique(workspace_id, user_id). Rows are hard-deleted on removal or leave.

### `workspace_invites` (`WorkspaceInviteModel`)
| Column | Type | Notes |
|--------|------|-------|
| workspace_id | FK workspaces (CASCADE) | related_name `invites` |
| invited_by_id | FK users (CASCADE) | related_name `sent_invites` |
| email | varchar(320) | lower-cased |
| role | varchar(20) `WorkspaceRole` | `member` / `admin` (never `owner`) |
| token_hash | varchar(64) | unique; SHA-256 of the URL token |
| expires_at | timestamptz | `INVITE_EXPIRE_DAYS` (7) |
| accepted_at / revoked_at | timestamptz? | a re-invite revokes the pending one |

**Indexes:** (workspace_id, email).

### `boards` (`BoardModel`)
| Column | Type | Notes |
|--------|------|-------|
| workspace_id | FK workspaces (CASCADE) | related_name `boards` |
| created_by_id | FK users (RESTRICT) | related_name `created_boards` |
| title | varchar(120) | |
| visibility | varchar(20) `BoardVisibility` | `workspace` / `private` |
| thumbnail_key | varchar(255)? | storage key of the verified preview PNG (`{board_id}/thumbnails/{uuid}.png`); null until the first one (ADR-015) |

**Indexes:** (workspace_id, deleted_at); `idx_boards_title_trgm` GIN
`(UPPER(CAST(title AS VARCHAR)) gin_trgm_ops)`. The expression matches Tortoise's
`title__icontains` SQL exactly, and EXPLAIN shows a Bitmap Index Scan.

### `board_members` (`BoardMemberModel`, M3)
| Column | Type | Notes |
|--------|------|-------|
| board_id | FK boards (CASCADE) | related_name `members` |
| user_id | FK users (CASCADE) | related_name `board_memberships` |
| added_by_id | FK users? (SET NULL) | |
| role | varchar(20) `BoardRole` | default `viewer` |

**Indexes:** unique (board_id, user_id); (user_id).

### `board_share_links` (`BoardShareLinkModel`, M3)
| Column | Type | Notes |
|--------|------|-------|
| board_id | FK boards (CASCADE) | |
| created_by_id | FK users (CASCADE) | |
| token_hash | varchar(64) | unique; hash of the URL token (the URL is shown once) |
| role | varchar(20) `BoardRole` | default `viewer` |
| expires_at / revoked_at | timestamptz? | null expiry = never |

### `assets` (`AssetModel`, M3)
| Column | Type | Notes |
|--------|------|-------|
| board_id | FK boards (CASCADE) | |
| uploaded_by_id | FK users (CASCADE) | |
| storage_key | varchar(255) | unique; `{board_id}/{asset_id}.{ext}`, never the user's filename |
| content_type | varchar(50) | png / jpeg / webp / gif |
| size_bytes | int | verified from storage on complete |
| width / height | int? | |
| status | varchar(20) `AssetStatus` | `pending` → `ready`; pending older than 24 h is purged |

**Indexes:** (board_id, status). Migration `3_20261130172111_m3_sharing_assets.py`.

### `comment_threads` (`CommentThreadModel`, M4)
| Column | Type | Notes |
|--------|------|-------|
| board_id | FK boards (CASCADE) | related_name `threads` |
| created_by_id | FK users (CASCADE) | |
| anchor | jsonb | `{x, y}` + optional `{layer_id, dx, dy}` (ADR-018) |
| resolved_at | timestamptz? | |
| resolved_by_id | FK users? (SET NULL) | |

**Indexes:** (board_id, resolved_at). Soft delete when its last comment is deleted.

### `comments` (`CommentModel`, M4)
| Column | Type | Notes |
|--------|------|-------|
| thread_id | FK comment_threads (CASCADE) | |
| author_id | FK users (CASCADE) | |
| body | text | ≤ 5 000 chars (schema), stripped |
| edited_at | timestamptz? | |

**Indexes:** (thread_id, created_at). Migration `5_20261201152743_m4_comments.py`.

### `board_templates` (`BoardTemplateModel`, M4)
| Column | Type | Notes |
|--------|------|-------|
| workspace_id | FK workspaces (CASCADE) | related_name `templates` |
| created_by_id | FK users (CASCADE) | |
| title | varchar(120) | |
| snapshot | bytea | complete Yjs update; image layers reference `board_template_assets` (ADR-021) |
| layer_count | int | |
| thumbnail_key | varchar(255)? | `templates/{workspace_id}/{id}.png` |

**Indexes:** (workspace_id, deleted_at). Migration `6_20261201155905_m4_board_templates.py`.

### `board_template_assets` (`BoardTemplateAssetModel`, M4, ADR-021)
| Column | Type | Notes |
|--------|------|-------|
| template_id | FK board_templates (CASCADE) | related_name `assets` |
| storage_key | varchar(255) | unique; `templates/{workspace_id}/{template_id}/{id}.{ext}` |
| content_type | varchar(50) | |
| size_bytes | int | |
| width / height | int? | |

**Indexes:** (template_id). Migration `7_20261201165436_m4_template_assets.py`. Image layers in the
template's snapshot reference these ids. Creating a board copies them into `assets`.
Built-in templates have no rows (they're defined in code).

### `board_favorites` (`BoardFavoriteModel`)
| Column | Type | Notes |
|--------|------|-------|
| user_id | FK users (CASCADE) | related_name `favorites` |
| board_id | FK boards (CASCADE) | related_name `favorited_by` |

**Constraints:** unique(user_id, board_id).

### `board_documents` (`BoardDocumentModel`)
Compacted Yjs state per board.
| Column | Type | Notes |
|--------|------|-------|
| board_id | FK boards (CASCADE) | **unique** (1:1); related_name `document` |
| snapshot | bytea | a full Yjs update (merge of everything compacted so far) |
| snapshot_version | int | +1 per compaction |
| compacted_at | timestamptz? | |

### `board_document_updates` (`BoardDocumentUpdateModel`, append-only, no TimestampedModel)
Incremental Yjs updates since the snapshot. Order is irrelevant (CRDT merge is commutative).
| Column | Type | Notes |
|--------|------|-------|
| id | UUID | PK |
| board_id | FK boards (CASCADE) | related_name `document_updates` |
| update | bytea | one Yjs update |
| size_bytes | int | |
| created_at | timestamptz | |

**Indexes:** (board_id, created_at). Compaction deletes exactly the row ids it folded in.

### `activity_logs` (`ActivityLog`, append-only, no TimestampedModel)
| Column | Type | Notes |
|--------|------|-------|
| id | UUID | PK |
| user_id | UUID | indexed |
| user_type | varchar(20) | default `client` |
| action | varchar(50) `ActivityAction` | create/update/delete/share/revoke/login |
| resource_type | varchar(100) | `user`, `workspace`, `workspace_member`, `workspace_invite`, `board` |
| resource_id / resource_name | UUID? / varchar(255)? | |
| metadata | JSONB | PII-redacted |
| ip_address / user_agent | varchar(50)? / text? | |
| created_at | timestamptz | |

## Enums
- `UserType`: `client` · `AccountStatus`: `active`, `blocked` · `OAuthProvider`: `github`, `google`
- `ActivityAction`: `create`, `update`, `delete`, `share`, `revoke`, `login`
- `WorkspaceRole`: `owner`, `admin`, `member` · `BoardRole` (stored on `board_members` and
  share links since M3; otherwise computed): `editor`, `commenter`, `viewer` ·
  `BoardVisibility`: `workspace`, `private` · `AssetStatus`: `pending`, `ready`

## Legacy (frontend/convex, removed in M1b)
`boards`, `userFavorites` (Convex). See git history before M1b.

_Last updated: 2026-11-30_
