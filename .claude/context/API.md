# API — Boardy

> Endpoint inventory, contracts, and auth requirements. Must match the routers exactly.
> Update in the same task as any route change.

## Conventions
- URL: `/{domain}/api/v1/{persona}/{feature}`. The persona is always `client`.
- Success `{message, data?}`; list `{data, current_page, page_limit, total_count}` (`page`,
  `limit` ≤ 100); errors via `HTTPException` → `{detail}` + `X-Error-Code`; snake_case, ISO UTC.
- Auth: `client` = any signed-in user (`CurrentClientUser`). `verified` = `CurrentVerifiedUser`,
  which also requires a verified email when `REQUIRE_EMAIL_VERIFICATION=true`.
- Access rules: no access → **404**; access but role too low → **403**
  (`src/services/access/access_service.py`).
- Token response: `AuthResponse {access_token, refresh_token, token_type, expires_in, user}`.

## `/users`
| Method | Path | Auth | Rate limit | Purpose | Consumed by (web) |
|--------|------|------|------------|---------|-------------------|
| POST | `/users/api/v1/client/auth/register` | public | REGISTER | create account + personal workspace → 201 AuthResponse | M1b |
| POST | `/users/api/v1/client/auth/login` | public | LOGIN | → AuthResponse; uniform 401 on bad email or password | M1b |
| POST | `/users/api/v1/client/auth/refresh` | refresh JWT | REFRESH_TOKEN | → `{access_token, expires_in}`; re-reads user (verified claim, blocks) | M1b |
| POST | `/users/api/v1/client/auth/logout` | client | — | denylist access jti (+ refresh if sent) | M1b |
| POST | `/users/api/v1/client/auth/verify-email` | typed token | OTP_VERIFICATION | `{token}` from email link | M1b |
| POST | `/users/api/v1/client/auth/resend-verification` | client | OTP_VERIFICATION | 400 if already verified | M1b |
| POST | `/users/api/v1/client/auth/forgot-password` | public | FORGOT_PASSWORD | always 200 | M1b |
| POST | `/users/api/v1/client/auth/reset-password` | typed token | FORGOT_PASSWORD | single-use; revokes all earlier tokens; marks email verified | M1b |
| GET | `/users/api/v1/client/auth/oauth/{provider}/authorize-url` | public | LOGIN | `{authorization_url, state}`; 404 if provider not configured | M1b |
| POST | `/users/api/v1/client/auth/oauth/{provider}/callback` | public | LOGIN | `{code, state}` → AuthResponse (sign in / link verified email / create) | M1b |
| GET | `/users/api/v1/client/profile` | client | — | `UserDetailSchema` (+ `has_password`) | M1b |
| PATCH | `/users/api/v1/client/profile` | client | — | `{full_name}` | M1b |
| PATCH | `/users/api/v1/client/profile/password` | client | LOGIN | `{current_password?, new_password}` | M1b |
| DELETE | `/users/api/v1/client/profile` | client | — | soft delete + anonymise; 409 if owning a shared workspace | M1b |

## `/core`: workspaces & invites
| Method | Path | Auth / role | Purpose | Consumed by (web) |
|--------|------|-------------|---------|-------------------|
| GET | `/core/api/v1/client/workspaces` | verified | my workspaces + my role (paginated) | M1b |
| POST | `/core/api/v1/client/workspaces` | verified | `{name}` → 201, I'm owner | M1b |
| GET | `/core/api/v1/client/workspaces/{workspace_id}` | member | | M1b |
| PATCH | `/core/api/v1/client/workspaces/{workspace_id}` | admin | `{name}` | M1b |
| DELETE | `/core/api/v1/client/workspaces/{workspace_id}` | owner | soft delete; 400 for personal | M1b |
| GET | `/core/api/v1/client/workspaces/{workspace_id}/members` | member | paginated | M1b |
| PATCH | `/core/api/v1/client/workspaces/{workspace_id}/members/{user_id}` | admin (owner for admins / transfer) | `{role}`; `owner` = transfer (caller → admin) | M1b |
| DELETE | `/core/api/v1/client/workspaces/{workspace_id}/members/{user_id}` | admin (owner to remove admins) | owner can't be removed | M1b |
| POST | `/core/api/v1/client/workspaces/{workspace_id}/leave` | member | 409 for owner | M1b |
| GET | `/core/api/v1/client/workspaces/{workspace_id}/invites` | admin | pending invites | M1b |
| POST | `/core/api/v1/client/workspaces/{workspace_id}/invites` | admin | `{emails[≤20], role}` → 201 list with `invite_url` (shown once); emails sent | M1b |
| DELETE | `/core/api/v1/client/workspaces/{workspace_id}/invites/{invite_id}` | admin | revoke | M1b |
| GET | `/core/api/v1/client/invites/{token}` | verified | preview | M1b |
| POST | `/core/api/v1/client/invites/{token}/accept` | verified, email must match | → WorkspaceTableSchema; 410 used/expired/revoked | M1b |

## `/core`: boards
| Method | Path | Auth / role | Purpose | Consumed by (web) |
|--------|------|-------------|---------|-------------------|
| GET | `/core/api/v1/client/boards?workspace_id&search&favorites&page&limit` | member | `BoardListSchema`; members don't see others' private boards | M1b |
| POST | `/core/api/v1/client/boards` | member | `{workspace_id, title?, visibility?}` → 201 detail | M1b |
| GET | `/core/api/v1/client/boards/{board_id}` | viewer | `BoardDetailSchema` (+ workspace name/slug, my role, is_favorite) | M1b, Liveblocks auth route |
| PATCH | `/core/api/v1/client/boards/{board_id}` | editor; visibility: creator/admin | `{title?, visibility?}` | M1b |
| DELETE | `/core/api/v1/client/boards/{board_id}` | creator / workspace admin | soft delete | M1b |
| POST | `/core/api/v1/client/boards/{board_id}/duplicate` | viewer + workspace member | copy (title + " (copy)") | M1b |
| POST / DELETE | `/core/api/v1/client/boards/{board_id}/favorite` | viewer | idempotent | M1b |

## `/utils` and root
| Method | Path | Auth | Purpose | Consumed by (web) |
|--------|------|------|---------|-------------------|
| GET | `/health` | public | `{status, version, checks}`; 200 / 503 | compose healthcheck, CI |
| GET | `/utils/api/v1/platform/ping` | public | liveness | — |
| GET | `/utils/api/v1/client/config` | public | `{oauth_providers, email_verification_required}` | M1b sign-in page |

_Last updated: 2026-11-30_
