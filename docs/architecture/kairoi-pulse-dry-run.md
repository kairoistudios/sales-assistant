# Kairoi Pulse — System Architecture (v1 Hello-World Dry Run)

- **Status:** Confirmed by Johnny Ramondino (2026-12-27)
- **Owner:** architecture-designer
- **Repository:** `kairoistudios/sales-assistant`
- **Branch:** `dry-run/kairoi-pulse` (isolated dry-run branch; never commit to `main`)
- **Scope Reference:** `docs/scope/kairoi-pulse-dry-run.md` (commit `43f45db0f52cefd4ce4b3d7b95ffa8757b5753e3`)

## 1. Core Data Shapes

All state centers on one record type (`Task`) and four fixed statuses:

```ts
export const TASK_STATUSES = ["todo", "in-progress", "blocked", "done"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export interface Task {
  id: string;             // crypto.randomUUID()
  title: string;          // required, trimmed, 1..140 chars
  owner: string;          // required, trimmed, 1..60 chars (synthetic handle/name, no PII)
  status: TaskStatus;     // defaults to "todo"
  blocker: string | null; // optional, trimmed, max 280 chars; null when omitted/empty
  createdAt: string;      // ISO-8601 UTC timestamp
  updatedAt: string;      // ISO-8601 UTC timestamp
}

export interface CreateTaskInput {
  title: string;
  owner: string;
  blocker?: string | null;
}

export interface PatchTaskInput {
  status?: TaskStatus;    // if omitted, advances along one-click cycle
  blocker?: string | null;
}

export interface HealthResponse {
  ok: true;
  service: "kairoi-pulse";
  storage: "kv" | "memory";
  timestamp: string;
}

export interface ErrorResponse {
  error: {
    code: "BAD_REQUEST" | "NOT_FOUND" | "METHOD_NOT_ALLOWED" | "INTERNAL_ERROR";
    message: string;
  };
}
```

**One-click status cycle:** `todo` -> `in-progress` -> `blocked` -> `done` -> `todo`. Clients may either send an explicit `status` in `PATCH /api/tasks/:id` or omit `status` to advance one step.

## 2. Service & Module Boundaries

`kairoistudios/sales-assistant` already hosts an unrelated Next.js application in `src/` on `main`. To keep zero coupling and avoid touching root dependencies, Kairoi Pulse lives in its own self-contained package directory on `dry-run/kairoi-pulse`:

```text
workers/kairoi-pulse/
├── package.json        # wrangler, vitest, typescript, @cloudflare/workers-types
├── tsconfig.json
├── wrangler.toml       # Worker name, compatibility_date, PULSE_KV binding
├── src/
│   ├── types.ts        # Core domain & API types + TASK_STATUSES
│   ├── validation.ts   # Pure input parsers & HTML escaper
│   ├── store.ts        # TaskStore interface, KvTaskStore, MemoryTaskStore
│   ├── ui.ts           # Server-rendered HTML UI (inline CSS + minimal vanilla JS)
│   └── index.ts        # Cloudflare Worker fetch handler + route dispatcher
└── test/
    └── worker.test.ts  # Vitest unit/integration tests against MemoryTaskStore
```

- **No frontend build pipeline:** `GET /` serves clean server-rendered HTML with inline CSS and minimal vanilla JS (`fetch` calls to `/api/tasks`). Zero external CDN scripts, stylesheets, or fonts.
- **Clean storage seam:** Route handlers depend only on the `TaskStore` interface (`list`, `create`, `patch`), keeping unit tests fast and deterministic with `MemoryTaskStore` while production/preview runs `KvTaskStore`.

## 3. HTTP & REST API Contract

| Method & Path | Purpose | Request | Response |
| --- | --- | --- | --- |
| `GET /` | HTML UI grouped/filterable by status, add-task form, one-click status toggle | Optional `?status=<TaskStatus>` | `200 text/html; charset=utf-8` |
| `GET /api/health` | Liveness & storage mode check | — | `200 application/json` (`HealthResponse`) |
| `GET /api/tasks` | List tasks (newest first) | Optional `?status=<TaskStatus>` | `200 application/json` (`{ tasks: Task[] }`) |
| `POST /api/tasks` | Create a new task | JSON `CreateTaskInput` | `201 application/json` (`{ task: Task }`) |
| `PATCH /api/tasks/:id` | Update or one-click toggle task status (and optional blocker) | JSON `PatchTaskInput` | `200 application/json` (`{ task: Task }`) or `404` |

Validation failures return `400` with `ErrorResponse`. Unknown routes return `404`; unsupported methods return `405`.

## 4. Storage Choice & Tradeoffs (Confirmed: Cloudflare KV)

- **Choice:** Cloudflare KV namespace bound as `PULSE_KV`, storing the full task list as a JSON array under a single key `tasks:v1`.
- **Why KV over in-memory:** Cloudflare Workers run across ephemeral V8 isolates. In-memory module state resets on cold starts and diverges across isolates, making live QA verification (`POST` followed by `GET`/`PATCH` and UI reload) flaky. KV is free-tier (100k reads/day, 1k writes/day), persists across cold starts, and requires no database schema migrations.
- **Why a single key (`tasks:v1`) over per-task keys:** For a 5–15 person studio dry run (tens of tasks, well under KV's 25 MiB value limit), a single JSON key avoids KV `list()` eventual-consistency lag and keeps reads to one KV operation.
- **Tradeoff & v2 upgrade path:** KV writes are last-write-wins with ~60s global eventual consistency. That is acceptable for a low-contention dry run; if v2 grows into concurrent multi-user production traffic, swap `KvTaskStore` behind the `TaskStore` interface for Cloudflare D1 (SQLite) or a single Durable Object.
- **Fallback:** If `env.PULSE_KV` is absent (local unit tests), the Worker falls back to `MemoryTaskStore` and reports `storage: "memory"` in `/api/health`.

## 5. Cloudflare & Environment Topology

| Environment | Worker Name | URL | Storage | Status |
| --- | --- | --- | --- | --- |
| `preview` (v1 dry run) | `kairoi-pulse-preview` | Free `*.workers.dev` preview URL on `johnny@kairoistudios.com` | `PULSE_KV` (preview KV namespace, free tier) | Active target for dry run |
| `staging` (optional later) | `kairoi-pulse-staging` | Separate `*.workers.dev` or staging subdomain | Dedicated KV/D1 | Deferred |
| `prod` (deferred) | `kairoi-pulse` | Dedicated custom domain (only after Johnny's explicit swap approval) | Dedicated KV/D1 | Deferred |

- **Cost:** $0 (Cloudflare Workers Free + KV Free).
- **Deploy & Rollback:** `deploy-bot` deploys `workers/kairoi-pulse/` via Wrangler to the preview URL, records the release SHA, Worker version ID, live URL, and `wrangler rollback` command in `docs/deploy/releases.md`.

## 6. Security Boundaries

- **Auth model (dry run only):** Public unauthenticated preview URL, explicitly accepted by Johnny strictly for synthetic test data with zero real user or client PII.
- **XSS prevention:** Every task field (`title`, `owner`, `blocker`, `id`) rendered into HTML must pass through strict HTML entity escaping (`&`, `<`, `>`, `"`, `'`), and client-side DOM updates use `textContent` / safe DOM APIs rather than `innerHTML`.
- **Input hardening:** Strict JSON body parsing with size guard (reject payloads > 8 KiB), enum validation on `status`, length caps on `title` (140), `owner` (60), `blocker` (280).
- **Security headers on every response:**
  - `Content-Security-Policy: default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'` (or nonce-based inline script if preferred by `build-bot`)
  - `X-Content-Type-Options: nosniff`
  - `X-Frame-Options: DENY`
  - `Referrer-Policy: no-referrer`
  - `Cache-Control: no-store` on `/api/*`
- **Secrets:** Zero secrets, tokens, account IDs, or credentials in the repo. KV namespace IDs (non-secret identifiers) or Wrangler bindings are configured cleanly without embedding API tokens.

## 7. Confirmed Irreversible / Key Decisions

Confirmed by Johnny Ramondino on 2026-12-27:
1. **Storage:** Cloudflare KV (`PULSE_KV`, single key `tasks:v1`, free tier) over in-memory.
2. **Hosting & Cost:** Single Cloudflare Worker on free `*.workers.dev` preview URL (`johnny@kairoistudios.com`), no custom domain, no paid services.
3. **Repo Isolation:** Self-contained `workers/kairoi-pulse/` directory on branch `dry-run/kairoi-pulse`; `main` and `src/` remain untouched.
4. **Access Model:** Public unauthenticated preview URL strictly limited to synthetic test data and zero PII.

## 8. Build Order for `build-bot`

1. Scaffold `workers/kairoi-pulse/` (`package.json`, `tsconfig.json`, `wrangler.toml`) on `dry-run/kairoi-pulse`.
2. Implement `src/types.ts`, `src/validation.ts`, and `src/store.ts` (`TaskStore`, `KvTaskStore`, `MemoryTaskStore`).
3. Implement `src/ui.ts` (escaped HTML UI with status filter tabs, add-task form, one-click status toggle) and `src/index.ts` (API routes + security headers).
4. Add and run Vitest tests in `test/worker.test.ts` covering `/api/health`, `GET/POST/PATCH /api/tasks`, status filtering, validation errors, XSS escaping, and `GET /` rendering.
5. Commit and push to `dry-run/kairoi-pulse` (never `main`), then hand off to `deploy-bot` (`priority=true`), and `qa-bot` + `docs-bot` (`priority=false`).
