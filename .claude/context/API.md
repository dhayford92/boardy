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
| POST | `/users/api/v1/client/auth/register` | public | REGISTER | create account + personal workspace → 201 AuthResponse | `registerAction` → register-form |
| POST | `/users/api/v1/client/auth/login` | public | LOGIN | → AuthResponse; uniform 401 on bad email or password | `loginAction` → login-form |
| POST | `/users/api/v1/client/auth/refresh` | refresh JWT | REFRESH_TOKEN | → `{access_token, expires_in}`; re-reads user (verified claim, blocks) | `proxy.ts` (direct fetch), `refreshTokenAction` |
| POST | `/users/api/v1/client/auth/logout` | client | — | denylist access jti (+ refresh if sent) | `logoutAction` → user-menu |
| POST | `/users/api/v1/client/auth/verify-email` | typed token | OTP_VERIFICATION | `{token}` from email link | `verifyEmailAction` → /verify-email |
| POST | `/users/api/v1/client/auth/resend-verification` | client | OTP_VERIFICATION | 400 if already verified | `resendVerificationAction` → verify-email-banner |
| POST | `/users/api/v1/client/auth/forgot-password` | public | FORGOT_PASSWORD | always 200 | `forgotPasswordAction` → /forgot-password |
| POST | `/users/api/v1/client/auth/reset-password` | typed token | FORGOT_PASSWORD | single-use; revokes all earlier tokens; marks email verified | `resetPasswordAction` → /reset-password |
| GET | `/users/api/v1/client/auth/oauth/{provider}/authorize-url` | public | LOGIN | `{authorization_url, state}`; 404 if provider not configured | `oauthAuthorizeAction` → oauth-buttons |
| POST | `/users/api/v1/client/auth/oauth/{provider}/callback` | public | LOGIN | `{code, state}` → AuthResponse (sign in / link verified email / create) | `oauthCallbackAction` → /oauth/callback/[provider] |
| GET | `/users/api/v1/client/profile` | client | — | `UserDetailSchema` (+ `has_password`) | `getProfile` → `useProfile()` |
| PATCH | `/users/api/v1/client/profile` | client | — | `{full_name}` | `updateProfile` → profile-settings |
| PATCH | `/users/api/v1/client/profile/password` | client | LOGIN | `{current_password?, new_password}` | `changePassword` → profile-settings |
| DELETE | `/users/api/v1/client/profile` | client | — | soft delete + anonymise (avatar files deleted); 409 if owning a shared workspace | `deleteAccount` → profile-settings |
| POST | `/users/api/v1/client/profile/avatar` | client | `AVATAR_UPLOAD` 10/min | 201 `{avatar_id, upload_url, upload_headers, expires_in, max_bytes}`; presigned PUT, `image/png` only | `createAvatarUpload` → `uploadAvatar` (profile-settings) |
| POST | `/users/api/v1/client/profile/avatar/complete` | client | — | `{avatar_id}` → `UserDetailSchema`; size (`AVATAR_MAX_BYTES`) + PNG check, 400 `INVALID_INPUT` / `ASSET_TOO_LARGE` / `ASSET_TYPE_NOT_ALLOWED`; replaces and deletes the old one; idempotent | `completeAvatar` → `uploadAvatar` |
| DELETE | `/users/api/v1/client/profile/avatar` | client | — | remove the uploaded and OAuth picture → `UserDetailSchema`; idempotent | `removeAvatar` → profile-settings |

`avatar_url` in every user/member payload is the uploaded avatar's presigned GET (1 h) when
there is one, else the OAuth picture, else null (ADR-016).

## `/core`: workspaces & invites
| Method | Path | Auth / role | Purpose | Consumed by (web) |
|--------|------|-------------|---------|-------------------|
| GET | `/core/api/v1/client/workspaces` | verified | my workspaces + my role (paginated) | `listWorkspaces` → `useWorkspaces()` |
| POST | `/core/api/v1/client/workspaces` | verified | `{name}` → 201, I'm owner | `createWorkspace` → create-workspace-dialog |
| GET | `/core/api/v1/client/workspaces/{workspace_id}` | member | | — (resolved from the list by slug) |
| PATCH | `/core/api/v1/client/workspaces/{workspace_id}` | admin | `{name}` | `updateWorkspace` → workspace-settings |
| DELETE | `/core/api/v1/client/workspaces/{workspace_id}` | owner | soft delete; 400 for personal | `deleteWorkspace` → workspace-settings |
| GET | `/core/api/v1/client/workspaces/{workspace_id}/members` | member | paginated | `listMembers` → members-panel |
| PATCH | `/core/api/v1/client/workspaces/{workspace_id}/members/{user_id}` | admin (owner for admins / transfer) | `{role}`; `owner` = transfer (caller → admin) | `updateMemberRole` → members-panel |
| DELETE | `/core/api/v1/client/workspaces/{workspace_id}/members/{user_id}` | admin (owner to remove admins) | owner can't be removed | `removeMember` → members-panel |
| POST | `/core/api/v1/client/workspaces/{workspace_id}/leave` | member | 409 for owner | `leaveWorkspace` → workspace-settings |
| GET | `/core/api/v1/client/workspaces/{workspace_id}/invites` | admin | pending invites | `listInvites` → members-panel |
| POST | `/core/api/v1/client/workspaces/{workspace_id}/invites` | admin | `{emails[≤20], role}` → 201 list with `invite_url` (shown once); emails sent | `createInvites` → invite-dialog |
| DELETE | `/core/api/v1/client/workspaces/{workspace_id}/invites/{invite_id}` | admin | revoke | `revokeInvite` → members-panel |
| GET | `/core/api/v1/client/invites/{token}` | verified | preview | `previewInvite` → /invite/[token] |
| POST | `/core/api/v1/client/invites/{token}/accept` | verified, email must match | → WorkspaceTableSchema; 410 used/expired/revoked | `acceptInvite` → /invite/[token] |

## `/core`: boards
| Method | Path | Auth / role | Purpose | Consumed by (web) |
|--------|------|-------------|---------|-------------------|
| GET | `/core/api/v1/client/boards?workspace_id&search&favorites&page&limit` | member | `BoardListSchema`; members don't see others' private boards | `listBoards` → board-grid |
| POST | `/core/api/v1/client/boards` | member | `{workspace_id, title?, visibility?, template_id?}` → 201 detail | `createBoard` → new-board-tile, template-strip |
| GET | `/core/api/v1/client/boards/{board_id}` | viewer | `BoardDetailSchema` (+ workspace name/slug, my role, is_favorite) | `getBoard` → /board/[boardId] |
| PATCH | `/core/api/v1/client/boards/{board_id}` | editor; visibility: creator/admin | `{title?, visibility?}` | `updateBoard` → rename-board-provider |
| DELETE | `/core/api/v1/client/boards/{board_id}` | creator / workspace admin | soft delete | `deleteBoard` → board-actions |
| POST | `/core/api/v1/client/boards/{board_id}/duplicate` | viewer + workspace member | copy (title + " (copy)") | `duplicateBoard` → board-actions |
| POST / DELETE | `/core/api/v1/client/boards/{board_id}/favorite` | viewer | idempotent | `setFavorite` → board-card |
| GET | `/core/api/v1/client/boards/shared-with-me?page&limit` | verified | boards I'm a board member of outside my workspaces | `listSharedWithMe` → /shared |
| POST | `/core/api/v1/client/boards/{board_id}/thumbnail` | editor (rate limit `THUMBNAIL_UPLOAD` 10/min) | 201 `{thumbnail_id, upload_url, upload_headers, expires_in, max_bytes}`; presigned PUT, `image/png` only | `createThumbnailUpload` → `useThumbnailSync` |
| POST | `/core/api/v1/client/boards/{board_id}/thumbnail/complete` | editor | `{thumbnail_id}` → `{thumbnail_url}`; HEAD + size (`THUMBNAIL_MAX_BYTES`) + PNG magic check; 400 `INVALID_INPUT` (not uploaded) / `ASSET_TOO_LARGE` / `ASSET_TYPE_NOT_ALLOWED` (object deleted); replaces and deletes the previous preview; idempotent | `completeThumbnail` → `useThumbnailSync` |

Every board row (`BoardTableSchema`) has `thumbnail_url`: a presigned GET valid for
`ASSET_READ_URL_SECONDS`, or null before the first preview.

## `/core`: sharing
| Method | Path | Auth / role | Purpose | Consumed by (web) |
|--------|------|-------------|---------|-------------------|
| GET | `/core/api/v1/client/boards/{board_id}/members` | viewer | people with explicit board access (paginated) | `listBoardMembers` → share-dialog |
| PATCH | `/core/api/v1/client/boards/{board_id}/members/{user_id}` | editor | change a member's board role | `updateBoardMember` → share-dialog |
| DELETE | `/core/api/v1/client/boards/{board_id}/members/{user_id}` | editor, or yourself (leave) | remove a member | `removeBoardMember` → share-dialog |
| GET | `/core/api/v1/client/boards/{board_id}/share-links` | editor | active links | `listShareLinks` → share-dialog |
| POST | `/core/api/v1/client/boards/{board_id}/share-links` | editor (rate limit `CREATE_RESOURCE`) | `{role, expires_in_days?: 1–365}` → 201; `url` is returned only here | `createShareLink` → share-dialog |
| DELETE | `/core/api/v1/client/boards/{board_id}/share-links/{link_id}` | editor | revoke | `revokeShareLink` → share-dialog |
| GET | `/core/api/v1/client/share-links/{token}` | verified (rate limit `OTP_VERIFICATION`) | preview a link before joining | `previewShareLink` → /share/[token] |
| POST | `/core/api/v1/client/share-links/{token}/join` | verified (rate limit `OTP_VERIFICATION`) | gain the link's role → `BoardDetailSchema` | `joinShareLink` → /share/[token] |

## `/core`: templates (ADR-019)
| Method | Path | Auth / role | Purpose | Consumed by (web) |
|--------|------|-------------|---------|-------------------|
| GET | `/core/api/v1/client/templates?workspace_id` | workspace member | `{system: [{id: "system:<slug>", title, description, layers}], workspace: [{id, title, created_by, created_at, layer_count, thumbnail_url, can_delete}]}` | `listTemplates` → template-strip |
| POST | `/core/api/v1/client/boards/{board_id}/save-as-template` | editor + workspace member (rate limit `CREATE_RESOURCE`) | `{title?}` → 201 template + `images_removed` (images that couldn't be copied: deleted, or from a board the caller can't see; normally 0, ADR-021); 400 when nothing is left to save | `saveAsTemplate` → save-template-dialog (board menu) |
| DELETE | `/core/api/v1/client/templates/{template_id}` | creator or workspace admin (others: 403; other workspaces: 404) | hard delete + preview object | `deleteTemplate` → template-strip |

`POST /core/api/v1/client/boards` also takes `template_id` (`system:<slug>` or a workspace
template UUID; unknown or other workspace → 404).

## `/core`: comments (ADR-018)
| Method | Path | Auth / role | Purpose | Consumed by (web) |
|--------|------|-------------|---------|-------------------|
| GET | `/core/api/v1/client/boards/{board_id}/threads?status=open\|resolved\|all` | viewer | `{data: ThreadSchema[]}` (comments embedded, oldest first; max 500 threads) | `listThreads` → `useThreads` (canvas pins, comments panel) |
| POST | `/core/api/v1/client/boards/{board_id}/threads` | commenter (rate limit `CREATE_RESOURCE`) | `{anchor: {x, y, layer_id?, dx?, dy?}, body ≤ 5000}` → 201 thread | `createThread` → comment tool |
| PATCH | `/core/api/v1/client/threads/{thread_id}` | commenter | `{resolved?, anchor?}` → thread | `updateThread` → thread popover |
| POST | `/core/api/v1/client/threads/{thread_id}/comments` | commenter (rate limit `CREATE_RESOURCE`) | `{body}` → 201 thread | `addComment` → thread popover |
| PATCH | `/core/api/v1/client/comments/{comment_id}` | author (still ≥ commenter) | `{body}` → thread (sets `edited_at`) | `editComment` → thread popover |
| DELETE | `/core/api/v1/client/comments/{comment_id}` | author or board editor | soft delete; the last comment deletes the thread ("Thread deleted") | `deleteComment` → thread popover |

Each comment carries `can_edit` / `can_delete` for the caller. Every change sends WS message type
`100` (no payload) to the board's sockets, and clients refetch.

## `/core`: assets
| Method | Path | Auth / role | Purpose | Consumed by (web) |
|--------|------|-------------|---------|-------------------|
| POST | `/core/api/v1/client/boards/{board_id}/assets` | editor (rate limit `CREATE_RESOURCE`) | `{content_type: png/jpeg/webp/gif, size_bytes ≤ ASSET_MAX_BYTES}` → 201 `{asset_id, upload_url, upload_headers, expires_in}` | `createAssetUpload` → `uploadImage` |
| POST | `/core/api/v1/client/assets/{asset_id}/complete` | uploader + editor | `{width?, height?}`; HEAD + magic-byte check, mismatch deletes; idempotent | `completeAsset` → `uploadImage` |
| POST | `/core/api/v1/client/boards/{board_id}/assets/copy` | editor (rate limit `CREATE_RESOURCE`) | `{asset_ids: [≤100]}` → `{assets: {old_id: new_id}}`; copies images from other boards onto this one for cross-board paste. Only images the caller may open are copied (ADR-024) | `copyAssets` → canvas paste |
| GET | `/core/api/v1/client/assets/{asset_id}` | viewer of the board (else 404) | `{url, expires_in}` presigned GET | Next route `/assets/[assetId]` (302) → `<image>` layers |

## `/core`: realtime
| Method | Path | Auth / role | Purpose | Consumed by (web) |
|--------|------|-------------|---------|-------------------|
| POST | `/core/api/v1/client/boards/{board_id}/realtime-ticket` | viewer (rate limit `REALTIME_TICKET` 60/min) | `{ticket, expires_in, role, ws_url}`; ticket = 60 s, single use, board-bound JWT (`type=ws_ticket`) | `getRealtimeTicket` → `useBoardConnection` |
| WS | `/core/api/v1/client/boards/{board_id}/ws?ticket=` | ticket + `Origin` ∈ {FRONTEND_BASE_URL (+localhost:3000 in DEBUG)} | y-websocket protocol: SYNC (0), AWARENESS (1), QUERY_AWARENESS (3); server → client COMMENTS_CHANGED (100, no payload). Close codes: 4401 bad/expired/replayed ticket (fetch a new one), 4403 origin/access revoked, 4404 board gone, 4413 message > 1 MB, 4429 > 50 sockets/user, 1007 malformed, 1012 restart | y-websocket via `useBoardConnection` → board canvas |

Server behaviour: STEP2/UPDATE from non-editors are dropped; awareness `user.id`/`user.name` are
overwritten with the ticket identity; a socket can't update another socket's awareness ids.

## `/utils` and root
| Method | Path | Auth | Purpose | Consumed by (web) |
|--------|------|------|---------|-------------------|
| GET | `/health` | public | `{status, version, checks}`; 200 / 503 | compose healthcheck, CI |
| GET | `/utils/api/v1/platform/ping` | public | liveness | — |
| GET | `/utils/api/v1/client/config` | public | `{oauth_providers, email_verification_required}` | `getPublicConfigAction` → oauth-buttons |

_Last updated: 2026-11-30_
