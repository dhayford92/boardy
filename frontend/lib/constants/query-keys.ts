/**
 * Query key factory — the single source for cache keys. Every useQuery/invalidateQueries goes
 * through this; never inline string arrays. Bare list() must be a PREFIX of list(params) so
 * invalidateQueries({ queryKey: list() }) matches every filtered variant.
 */
export const queryKeys = {
  config: {
    all: ["config"] as const,
  },
  profile: {
    all: ["profile"] as const,
    me: () => [...queryKeys.profile.all, "me"] as const,
  },
  workspaces: {
    all: ["workspaces"] as const,
    list: () => [...queryKeys.workspaces.all, "list"] as const,
    members: (id: string) => [...queryKeys.workspaces.all, "members", id] as const,
    invites: (id: string) => [...queryKeys.workspaces.all, "invites", id] as const,
  },
  invites: {
    all: ["invites"] as const,
    preview: (token: string) => [...queryKeys.invites.all, "preview", token] as const,
  },
  boards: {
    all: ["boards"] as const,
    list: (params?: Record<string, unknown>) =>
      params ? ([...queryKeys.boards.all, "list", params] as const) : ([...queryKeys.boards.all, "list"] as const),
    detail: (id: string) => [...queryKeys.boards.all, "detail", id] as const,
    shared: () => [...queryKeys.boards.all, "shared"] as const,
    members: (id: string) => [...queryKeys.boards.all, "members", id] as const,
    shareLinks: (id: string) => [...queryKeys.boards.all, "share-links", id] as const,
    sharePreview: (token: string) => [...queryKeys.boards.all, "share-preview", token] as const,
  },
  templates: {
    all: ["templates"] as const,
    list: (workspaceId: string) => [...queryKeys.templates.all, "list", workspaceId] as const,
  },
  comments: {
    all: ["comments"] as const,
    board: (boardId: string) => [...queryKeys.comments.all, boardId] as const,
    threads: (boardId: string, status: string) => [...queryKeys.comments.all, boardId, status] as const,
  },
} as const;

export default queryKeys;
