# Kairoi Pulse v1 — feature doc

Owner: docs-bot. Branch: `dry-run/kairoi-pulse`. Never commit this file to `main`.

Kairoi Pulse is a small internal task board for a studio team. Anyone can view and filter tasks by status, add a task with an owner and an optional blocker note, and advance a task's status in one click. v1 is a hello-world dry run of the 8-bot dev lifecycle. See [dev-lifecycle.md](dev-lifecycle.md).

## Status

| Field | Value |
| --- | --- |
| Branch | `dry-run/kairoi-pulse` (branch head `aafddc8ccc8d1c6d1c5be49a5e9ec4ec78c8e72a` when this doc was written) |
| Environment | preview |
| Release state | `staged` ([release ledger](../deploy/releases.md)) |
| Live preview URL | https://kairoi-pulse-preview.johnny-f67.workers.dev |
| Deployed code commit | `6b72fb75304cb34c2e00884701a8eaaa8ed6c5f3` (PR #2) |
| Worker | `kairoi-pulse-preview` |
| Worker version ID | `b68fd576-ffec-4995-9c8c-9789b9d322e2` (version 1, 100% of traffic) |
| Storage | Cloudflare KV, binding `PULSE_KV`, key `tasks:v1` |
| Live health check | Verified 2026-12-27 13:49 EST: `GET /api/health` 200 `{"ok":true,"service":"kairoi-pulse","storage":"kv",...}`; `GET /` 200, `<title>Kairoi Pulse</title>` |
| QA | 59 of 59 scored product cases passed. Cleanup case QA-58 failed ([results](../qa/results.md)) |
| Security | 1 Medium, 5 Low, 3 Info. Report is in [PR #6](https://github.com/kairoistudios/sales-assistant/pull/6), **open, not merged** |
| Monitoring | healthy ([preview record](../monitoring/kairoi-pulse-preview.md)) |
| Auth | None. Public URL, synthetic data only |

The ledger still reads `staged`. QA passed functionally but recommends not marking the release `qa-passed` as a clean-state run until the leftover synthetic tasks are removed or accepted.

## Behavior

Source: [`workers/kairoi-pulse/`](../../workers/kairoi-pulse/) on `dry-run/kairoi-pulse`. Worker sources are unchanged since deployed commit `6b72fb7`.

### Routes

| Method & path | Behavior | Success |
| --- | --- | --- |
| `GET /` | Server-rendered HTML UI. Optional `?status=` filter | 200 `text/html; charset=utf-8` |
| `GET /api/health` | Liveness and storage mode | 200 `{ ok, service, storage, timestamp }` |
| `GET /api/tasks` | List tasks, newest first. Optional `?status=` filter | 200 `{ tasks: Task[] }` |
| `POST /api/tasks` | Create a task. Status starts at `todo` | 201 `{ task: Task }` |
| `PATCH /api/tasks/:id` | Set `status` and/or `blocker`. If `status` is omitted, advances the cycle | 200 `{ task: Task }` |

Errors use `{ "error": { "code", "message" } }`:

- `400 BAD_REQUEST`: invalid JSON, empty body, non-object body, field validation, invalid `?status=`, body over 8 KiB. On `GET /`, a bad filter returns a 400 HTML error page.
- `404 NOT_FOUND`: unknown route, or unknown task ID on `PATCH`.
- `405 METHOD_NOT_ALLOWED`: unsupported method, with an `Allow` header. There is no `DELETE` and no single-task `GET`. `PATCH /api/tasks` (ID in body, the alternative form in scope) returns 405.
- `500 INTERNAL_ERROR`: generic body, no stack trace.

Every response sets `Content-Security-Policy`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, and `Referrer-Policy: no-referrer`. `/api/*` also sets `Cache-Control: no-store`.

### Data model

```ts
type TaskStatus = "todo" | "in-progress" | "blocked" | "done";

interface Task {
  id: string;             // crypto.randomUUID()
  title: string;
  owner: string;
  status: TaskStatus;
  blocker: string | null;
  createdAt: string;      // ISO-8601 UTC
  updatedAt: string;      // ISO-8601 UTC
}
```

One-click cycle: `todo` -> `in-progress` -> `blocked` -> `done` -> `todo`.

### Validation and limits

| Input | Rule |
| --- | --- |
| `title` | Required string, trimmed, 1–140 chars |
| `owner` | Required string, trimmed, 1–60 chars |
| `blocker` | Optional string or null, trimmed, max 280 chars. Empty becomes `null` |
| `status` | One of the four statuses, case-sensitive |
| Request body | Max 8,192 bytes. Must be a JSON object |
| `?status=` | Empty means no filter. Unknown value is 400 |

A `PATCH` that omits `status` advances the cycle even when it only sets or clears `blocker`.

### Storage

- `KvTaskStore`: the full task list is one JSON array under `tasks:v1` in `PULSE_KV`. Used on preview.
- `MemoryTaskStore`: fallback when `PULSE_KV` is not bound (local tests). Health then reports `storage: "memory"`.
- `GET /api/health` reports which store is selected. It does not read KV.
- Newest first by `createdAt`; ties break by `id` descending.
- KV reads keep any stored object whose fields have the right primitive types. A stored `status` outside the enum is not rejected on read (security finding KP-05).
- KV is last-write-wins and eventually consistent. Concurrent writes can overwrite each other.

### HTML UI

- Status tabs: All, Todo, In progress, Blocked, Done. The active tab is marked `aria-current="page"`.
- Add-task form: title, owner, optional blocker, with `maxlength` matching the API limits. Submits `POST /api/tasks`, then reloads the list.
- Each task has an **Advance status** button that sends `PATCH /api/tasks/:id` with `{}`.
- Server rendering escapes `&`, `<`, `>`, `"`, and `'`. Client updates use `textContent`, `createElement`, and `replaceChildren`.
- Inline CSS and JS only. No external scripts, styles, or fonts.

### Automated tests

`workers/kairoi-pulse/test/worker.test.ts` (Vitest): 13 tests covering health and storage mode, listing and filtering, create validation, payload size and invalid JSON, status cycling and explicit status, blocker update and clear, 404/405 routing, HTML rendering with security headers and XSS escaping, and KV persistence under `tasks:v1`.

Run from `workers/kairoi-pulse/`: `npm install && npm test && npm run typecheck`. docs-bot did not rerun this suite; the test count is from reading the file.

## Known gaps and open items

### QA ([results](../qa/results.md))

- **QA-58 cleanup failed.** The API has no delete (`DELETE` returns 405). Four synthetic QA tasks remain in preview KV: `04efb032`, `653b3d8c`, `f1eea5b6`, `18f34c50`. Verified still present by docs-bot at 2026-12-27 13:49 EST. Removing them needs a KV write to `tasks:v1` or a delete endpoint. Scope lists delete as not required for v1.
- `PATCH /api/tasks` with the ID in the body is not implemented, although scope lists it as an allowed alternative.
- A blocker-only `PATCH` also advances the status. This matches the architecture, but it can surprise API clients.

### Security ([PR #6](https://github.com/kairoistudios/sales-assistant/pull/6), open, not merged)

The report is not on `dry-run/kairoi-pulse` yet. Summary from the PR head `d52e9b2`:

| ID | Severity | Finding | Status |
| --- | --- | --- | --- |
| KP-01 | Medium | Unbounded public writes: no task-count cap, no rate limit | Open, assigned to build-bot |
| KP-02 | Low | `Content-Type` not enforced on JSON writes | Open |
| KP-03 | Low | 8 KiB body cap checked after full buffering | Open |
| KP-04 | Low | Malformed percent-encoding in task ID returns 500 | Open |
| KP-05 | Low | Stored `status` not revalidated against enum on KV read | Open |
| KP-06 | Low | Dev-only dependency advisories (Vitest, tinypool) | Open, non-blocking |
| KP-07 | Info | Unauthenticated public preview | Accepted for v1 |
| KP-08 | Info | `.dev.vars` and `.env*` missing from Worker `.gitignore` | Open |
| KP-09 | Info | Root Next.js app default `SESSION_SECRET` fallback | Out of scope for Worker |

No Critical or High findings. No committed secrets reported.

### Monitoring

Runtime logs: not verified. Observability and logpush are off on the Worker ([preview record](../monitoring/kairoi-pulse-preview.md)).

## Lifecycle docs

| Stage | Doc | Owner |
| --- | --- | --- |
| Scope | [docs/scope/kairoi-pulse-dry-run.md](../scope/kairoi-pulse-dry-run.md) | scope-interrogator |
| Architecture | [docs/architecture/kairoi-pulse-dry-run.md](../architecture/kairoi-pulse-dry-run.md) | architecture-designer |
| Build | [workers/kairoi-pulse/](../../workers/kairoi-pulse/) (PR #2) | build-bot |
| Deploy | [docs/deploy/releases.md](../deploy/releases.md) | deploy-bot |
| Monitoring | [docs/monitoring/README.md](../monitoring/README.md), [docs/monitoring/kairoi-pulse-preview.md](../monitoring/kairoi-pulse-preview.md) | monitor-bot |
| QA | [docs/qa/test-plan.md](../qa/test-plan.md), [docs/qa/results.md](../qa/results.md) | qa-bot |
| Security | [PR #6](https://github.com/kairoistudios/sales-assistant/pull/6) (`docs/security/kairoi-pulse-dry-run.md`, not merged) | security-bot |
| Lifecycle | [docs/features/dev-lifecycle.md](dev-lifecycle.md) | docs-bot |
