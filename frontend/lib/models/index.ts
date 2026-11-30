/**
 * Response types mirroring the backend schemas (backend/src/schemas/**). snake_case on purpose:
 * these are the wire shapes. Keep in sync with .claude/context/API.md.
 */

export type WorkspaceRole = "owner" | "admin" | "member";
export type BoardRole = "editor" | "commenter" | "viewer";
export type BoardVisibility = "workspace" | "private";

export interface User {
  id: string;
  email: string;
  full_name: string;
  avatar_url: string | null;
  is_email_verified: boolean;
  has_password: boolean;
  created_at: string;
}

export interface TokenResponse {
  access_token: string;
  refresh_token?: string | null; // absent on /auth/refresh (stateless refresh)
  token_type?: string;
  expires_in: number;
}

export interface AuthResponse extends TokenResponse {
  refresh_token: string;
  user: User;
}

export interface PublicConfig {
  oauth_providers: OAuthProvider[];
  email_verification_required: boolean;
}

export type OAuthProvider = "github" | "google";

export interface Workspace {
  id: string;
  name: string;
  slug: string;
  is_personal: boolean;
  role: WorkspaceRole;
  created_at: string;
}

export interface WorkspaceMember {
  user_id: string;
  full_name: string;
  email: string;
  avatar_url: string | null;
  role: WorkspaceRole;
  joined_at: string;
}

export interface Invite {
  id: string;
  email: string;
  role: WorkspaceRole;
  invited_by_name: string;
  expires_at: string;
  created_at: string;
  invite_url: string | null; // only on create
}

export interface InvitePreview {
  workspace_id: string;
  workspace_name: string;
  inviter_name: string;
  email: string;
  role: WorkspaceRole;
  expires_at: string;
}

export interface Board {
  id: string;
  workspace_id: string;
  title: string;
  visibility: BoardVisibility;
  thumbnail_url: string | null;
  author: { id: string; full_name: string };
  is_favorite: boolean;
  role: BoardRole;
  created_at: string;
  updated_at: string;
}

export interface BoardDetail extends Board {
  workspace_name: string;
  workspace_slug: string;
}

export interface BoardMember {
  user_id: string;
  full_name: string;
  email: string;
  avatar_url: string | null;
  role: BoardRole;
  added_at: string;
}

export interface ShareLink {
  id: string;
  role: BoardRole;
  created_by_name: string;
  expires_at: string | null;
  created_at: string;
  url: string | null; // only on create
}

export interface ShareLinkPreview {
  board_id: string;
  board_title: string;
  workspace_name: string;
  role: BoardRole;
  created_by_name: string;
}
