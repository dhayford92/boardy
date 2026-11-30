# Boardy web

Next.js 16 (App Router, React 19, Tailwind v4, shadcn/ui, TanStack Query). Architecture:
[../docs/ARCHITECTURE.md](../docs/ARCHITECTURE.md) (Part II).

## Run

With Docker (whole stack): `docker compose up --build` from the repo root, then open
http://localhost:3000.

Locally against a running API:

```bash
cp .env.example .env.local      # API_URL=http://localhost:8000
pnpm install
pnpm dev
```

## How it's wired

- **Auth gate:** `proxy.ts` (Next 16's renamed middleware) is the only guard. It refreshes
  expired access tokens and forwards the new cookie to the same render. Tokens are httpOnly
  cookies, never readable by browser JS.
- **Data:** `hooks/apiFetch.ts` → `lib/actions/*` (server actions returning `ActionResult`) →
  TanStack Query in client components, with keys from `lib/constants/query-keys.ts`.
- **Cache Components is on:** pages and layouts never read cookies. Routes whose client view
  reads URL params render it inside `<Suspense>` with a matching loading fallback.
- **Layout:** `app/(auth)` (public auth pages), `app/(app)` (signed-in: `/w/[slug]`,
  `/board/[boardId]`, `/settings/profile`, `/invite/[token]`), `components/{ui,page,custom}`.

## Checks

```bash
pnpm exec eslint . && pnpm exec tsc --noEmit && pnpm build
```
