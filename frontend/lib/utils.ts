import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export const formatDate = (dateString: string): string =>
  new Date(dateString).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });

/** "Ada Lovelace" -> "AL" for avatar fallbacks. */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase() || "?";
}

const PLACEHOLDER_COUNT = 10;

/** Stable placeholder art for boards without a preview thumbnail yet. */
export function boardPlaceholder(boardId: string): string {
  let hash = 0;
  for (const ch of boardId) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return `/placeholders/${(hash % PLACEHOLDER_COUNT) + 1}.svg`;
}

/** Only allow same-site relative redirects (`?next=` must not become an open redirect). */
export function safeNextPath(next: string | null | undefined, fallback = "/"): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return fallback;
  return next;
}
