# Kairoi Pulse v1 preview — security and exposure audit

Owner: security audit. Branch: `dry-run/kairoi-pulse`. Never commit this report to `main`.

This report records verified findings for the Kairoi Pulse v1 preview. It is public-repo safe. It describes each issue, root cause, blast radius, concrete fix, and regression status. It does not include exploit steps, payloads, secrets, tokens, or credentials.

## Scope & Target

### Initial audit (Worker v1)

| Field | Value |
| --- | --- |
| Repository | `kairoistudios/sales-assistant` |
| Branch | `dry-run/kairoi-pulse` |
| Deployed Worker commit | `6b72fb75304cb34c2e00884701a8eaaa8ed6c5f3` |
| Branch head at initial audit | `aafddc8ccc8d1c6d1c5be49a5e9ec4ec78c8e72a` |
| Worker | `kairoi-pulse-preview` |
| Worker version ID | `b68fd576-ffec-4995-9c8c-9789b9d322e2` |
| Live preview URL | https://kairoi-pulse-preview.johnny-f67.workers.dev |
| Audited | 2026-12-27 |

Worker sources under `workers/kairoi-pulse/` were identical at deployed commit `6b72fb7` and at branch head `aafddc8`. Live Worker v1 settings confirmed version `b68fd576-ffec-4995-9c8c-9789b9d322e2` at 100% of traffic, tag `6b72fb75304cb34c2e00884701a8eaaa8ed6c5f3`, and a single binding: KV namespace `PULSE_KV`. No rate-limit binding was present.

### Regression verification (Worker v2)

| Field | Value |
| --- | --- |
| Patch | PR #7, merge commit `a5b47fb598ceb41b6805140b97e0e94c38420e1a` |
| Worker version ID | `7b2096bd-2e25-435a-a68d-fa59058e24dc` |
| Version preview URL | https://7b2096bd-kairoi-pulse-preview.johnny-f67.workers.dev |
| Deployed | 2026-12-27 18:52:28Z |
| Bindings | `PULSE_KV`, `WRITE_LIMITER` (`limit` 30, `period` 60) |
| Re-verified | 2026-12-27 |

Live Worker v2 settings confirm version `7b2096bd-2e25-435a-a68d-fa59058e24dc` serves 100% of traffic and is tagged `a5b47fb598ceb41b6805140b97e0e94c38420e1a`. `docs/qa/` has not yet recorded a regression pass for `a5b47fb598ceb41b6805140b97e0e94c38420e1a`. Current `docs/qa/results.md` still reports the v1 run against `6b72fb75304cb34c2e00884701a8eaaa8ed6c5f3`.

In-scope code:

- `workers/kairoi-pulse/src/index.ts`
- `workers/kairoi-pulse/src/store.ts`
- `workers/kairoi-pulse/src/validation.ts`
- `workers/kairoi-pulse/src/ui.ts`
- `workers/kairoi-pulse/src/types.ts`
- `workers/kairoi-pulse/wrangler.toml`
- `workers/kairoi-pulse/package.json`
- `workers/kairoi-pulse/package-lock.json`
- `workers/kairoi-pulse/.gitignore`

Out of scope for the Worker, noted for public-branch hygiene: root Next.js app under `src/`.

Verification method: source review, live HTTP checks against the preview URL, Cloudflare deployment and settings read, lockfile version check, advisory ID check, unit-test review for the PR #7 patch, and a repository secret/exposure scan. Worker v2 live checks used rejected writes only. KV task list hash was unchanged after verification.

## Verdict

**Initial audit (v1):** 1 Medium, 5 Low, 3 Info. No Critical or High findings. No committed secrets in the repo.

**After PR #7 / Worker v2:** KP-01 remains **Open (Partially Mitigated)**. `MAX_TASKS = 200` is in source. Live `WRITE_LIMITER` enforcement was not observed. KP-02, KP-03, KP-04, and KP-08 are closed. KP-05 is code-verified. KP-06 remains open and non-blocking. KP-07 remains accepted for v1. KP-09 remains out of scope for the Worker.

## Findings table

| ID | Severity | Title | Status |
| --- | --- | --- | --- |
| KP-01 | Medium | Unbounded public writes and no task-count cap | Open (Partially Mitigated). Routed to build-bot and deploy-bot. |
| KP-02 | Low | `Content-Type` header not enforced on JSON writes | Verified Closed |
| KP-03 | Low | 8 KiB body cap enforced after full request buffering | Verified Closed |
| KP-04 | Low | Malformed percent-encoding in task ID returns 500 | Verified Closed |
| KP-05 | Low | Stored `status` not revalidated against enum on KV read | Code-Verified |
| KP-06 | Low | Dev-only dependency advisories in `package-lock.json` | Open (non-blocking) |
| KP-07 | Info | Unauthenticated public preview | Accepted for v1 |
| KP-08 | Info | `.dev.vars` and `.env*` missing from `workers/kairoi-pulse/.gitignore` | Verified Closed |
| KP-09 | Info | Unrelated root Next.js app default `SESSION_SECRET` fallback | Out of scope for Worker |

## Finding details

### KP-01 (Medium) — Unbounded public writes and no task-count cap

**Locations (v1)**

- `workers/kairoi-pulse/src/store.ts`: `KvTaskStore.create`, `KvTaskStore.patch`, `writeAll`, key `tasks:v1`
- `workers/kairoi-pulse/src/index.ts`: `POST /api/tasks`, `PATCH /api/tasks/:id`
- `workers/kairoi-pulse/wrangler.toml`: KV binding only. No rate-limit binding.

**Issue (v1).** Any client could create and patch tasks on the public preview. `KvTaskStore.create` appended to the list and wrote the full array to `tasks:v1`. `KvTaskStore.patch` rewrote the same key. Neither path checked a stored-task cap. No rate-limit binding was declared. The API exposes no delete route (`DELETE` returns 405).

**Root cause (v1).** Write handlers persisted every accepted request. Storage was one unbounded JSON array. Abuse controls were absent.

**Blast radius.** Preview board availability. Free-tier KV write quota (1,000 writes/day). Unbounded growth of the `tasks:v1` value. Operators cannot remove tasks through the public API.

**Fix.** Cap stored tasks (for example 200). Return 400 or 429 when the store is full. Add a Cloudflare rate-limit binding, or an equivalent per-client limit, on `POST` and `PATCH`.

**Patch in `a5b47fb`.** `MAX_TASKS = 200` in `store.ts` (line 11). `KvTaskStore.create` (lines 160–176) and `MemoryTaskStore.create` (lines 98–112) call `assertUnderTaskCap` and surface `TaskLimitError`, mapped to 429. `wrangler.toml` declares `WRITE_LIMITER` at 30 requests / 60 seconds (lines 16–19). `enforceWriteRateLimit` (`index.ts` lines 154–177) runs on `POST` (lines 225–227) and `PATCH` (lines 243–244) before `readJsonBody`. Unit tests cover the cap and a mocked limiter. Live cap behavior was not tested, to avoid writing 200 KV tasks. `MAX_TASKS` applies to `create` only. `patch` still writes `tasks:v1` on every successful update.

**Live limiter result.** `WRITE_LIMITER` is bound on Worker version `7b2096bd-2e25-435a-a68d-fa59058e24dc`. Prior live verification sent about 78 rejected writes (`POST` and `PATCH` with `Content-Type: text/plain`) to https://kairoi-pulse-preview.johnny-f67.workers.dev through the IAD colo, plus 35 more to https://7b2096bd-kairoi-pulse-preview.johnny-f67.workers.dev. Every request returned 415. Zero 429 responses. No `Retry-After` header. A documentation re-check on 2026-12-27 sent 50 rejected writes to the preview URL (40 `POST`, 10 `PATCH`) and 35 to the version URL (20 `POST`, 15 `PATCH`), all on IAD. Result: 85/85 HTTP 415, zero 429, no `Retry-After`. KV task list hash was unchanged.

Because `enforceWriteRateLimit` runs before `readJsonBody`, rejected writes should count toward the limit. When `WRITE_LIMITER` is bound, the in-memory fallback is skipped. Live traffic did not receive 429 after exceeding the configured 30 requests / 60 seconds.

**Residual blast radius.** Repeated `PATCH` traffic can still exhaust free-tier KV writes until the limiter enforces at runtime. The create cap does not bound patch writes.

**Status.** Open (Partially Mitigated). Routed back to build-bot and deploy-bot to diagnose `WRITE_LIMITER` runtime behavior.

### KP-02 (Low) — `Content-Type` header not enforced on JSON writes

**Locations (v1).** `workers/kairoi-pulse/src/validation.ts`: `readJsonBody`. Call sites: `POST /api/tasks` and `PATCH /api/tasks/:id`.

**Issue (v1).** `readJsonBody` parsed JSON and did not inspect `Content-Type`. Live v1 accepted `text/plain` and a missing `Content-Type`.

**Root cause.** Body parsing was content-based. Media type was unchecked.

**Blast radius.** Write routes accepted JSON bodies under non-JSON media types.

**Fix.** Require `application/json` (charset optional). Return 415 otherwise.

**Patch and live result.** `readJsonBody` now rejects a missing or non-JSON media type (`validation.ts` lines 52–62). Live `POST /api/tasks` with `Content-Type: text/plain` and with missing `Content-Type` returned 415 `UNSUPPORTED_MEDIA_TYPE`. `application/json; charset=utf-8` passed media-type validation and returned 400 on schema validation. No task was stored.

**Status.** Verified Closed.

### KP-03 (Low) — 8 KiB body cap enforced after full request buffering

**Location (v1).** `workers/kairoi-pulse/src/validation.ts`: `readJsonBody`. Constant `MAX_PAYLOAD_BYTES = 8192`.

**Issue (v1).** The handler checked `Content-Length` when present, then called `request.arrayBuffer()` before checking `byteLength`. Oversize bodies were rejected with 400 after buffering.

**Root cause.** Size enforcement happened after full buffering when `Content-Length` was absent.

**Blast radius.** A client could force the Worker to buffer a body larger than 8 KiB before rejection.

**Fix.** Stream the body and abort once more than 8,192 bytes arrive.

**Patch and live result.** `readJsonBody` streams with `request.body.getReader()` and cancels once more than 8,192 bytes arrive (`validation.ts` lines 77–92). Unit test confirms cancel without consuming later chunks. Live 8,192-byte invalid JSON passed the size check and returned 400 `Request body must be valid JSON.` Live 8,193-byte and chunked bodies over 8 KiB returned 400 `Payload too large`.

**Status.** Verified Closed.

### KP-04 (Low) — Malformed percent-encoding in task ID returns 500

**Location (v1).** `workers/kairoi-pulse/src/index.ts`: `matchTaskId` called `decodeURIComponent` without catching `URIError`.

**Issue (v1).** Live preview returned HTTP 500 with a generic `INTERNAL_ERROR` body. No stack trace leaked.

**Root cause.** Path decoding treated invalid encodings as unexpected failures.

**Blast radius.** Incorrect 500s on a public route. No stack disclosure observed.

**Fix.** Catch `URIError` and return 400 `BAD_REQUEST`.

**Patch and live result.** `matchTaskId` catches `URIError` and throws `ValidationError("Malformed task id.")` (`index.ts` lines 105–116). Live `PATCH /api/tasks/%E0%A4%A` and `GET /api/tasks/%E0%A4%A` returned 400 `BAD_REQUEST` `Malformed task id.` with security headers and no stack trace.

**Status.** Verified Closed.

### KP-05 (Low) — Stored `status` not revalidated against enum on KV read

**Locations (v1).** `isTask` accepted any string for `status`. `renderTask` indexed `STATUS_LABELS[task.status]`.

**Issue (v1).** An unexpected stored `status` would throw in `renderTask` and return 500 on `GET /`.

**Root cause.** Read-path type guard was weaker than the write-path enum check.

**Blast radius.** Home-page availability if KV held a non-enum `status`.

**Fix.** Require `isTaskStatus(task.status)` in `isTask`.

**Patch result.** `isTask` now requires `isTaskStatus(task.status)` (`store.ts` line 65). Corrupt records are filtered by `parseStoredTasks`. Unit test covers a corrupt KV record and `GET /` rendering. Live KV was not mutated.

**Status.** Code-Verified.

### KP-06 (Low) — Dev-only dependency advisories in `package-lock.json`

**Locations**

- `workers/kairoi-pulse/package.json`: no runtime `dependencies`. `devDependencies` include `vitest` `^3.2.4`.
- `workers/kairoi-pulse/package-lock.json` at `a5b47fb`: `vitest@3.2.7`, `@vitest/mocker@3.2.7`, `tinypool@1.1.1`. Every locked package is marked `dev`.

**Issue.** The deployed Worker has zero runtime dependencies. Dev dependencies include:

- `vitest@3.2.7` / `@vitest/mocker@3.2.7`: CVE-2026-84373 / GHSA-82fw-gwwq-j7x9, CVE-2026-112949 / GHSA-qxg6-89mg-rqv8
- `tinypool@1.1.1`: CVE-2026-104848 / GHSA-5gmw-xhrv-c9v3, CVE-2026-104849 / GHSA-85c8-ppgw-ccpr

**Root cause.** Lockfile pins Vitest 3.2.7 and transitive tinypool 1.1.1, which fall in the published affected ranges. PR #7 did not change the lockfile.

**Blast radius.** Local developer machine only if a Vitest dev server is exposed. Does not affect the deployed Worker.

**Fix.** Upgrade `vitest` to `>=4.1.12`.

**Status.** Open (non-blocking).

### KP-07 (Info) — Unauthenticated public preview

**Locations.** Live URL https://kairoi-pulse-preview.johnny-f67.workers.dev. Scope and architecture accept public unauthenticated access for the dry run.

**Issue.** The preview has no authentication. Anyone who can reach the URL can read and write tasks.

**Root cause.** Explicit v1 dry-run access model: zero login, synthetic data, zero PII.

**Blast radius.** Acceptable only while stored data remains synthetic and contains no PII.

**Fix.** Do not store real or PII data on this URL. Add authentication before any non-preview use.

**Status.** Accepted for v1.

### KP-08 (Info) — `.dev.vars` and `.env*` missing from `workers/kairoi-pulse/.gitignore`

**Location (v1).** `workers/kairoi-pulse/.gitignore` ignored `node_modules/`, `.wrangler/`, `dist/`, `coverage/`, and `*.tsbuildinfo` only.

**Issue (v1).** `.dev.vars` and `.env*` were not ignored. None of those files were committed.

**Root cause.** Incomplete ignore list for local secret files.

**Blast radius.** Accidental future commit of local Worker secrets.

**Fix.** Add `.dev.vars` and `.env*` to `workers/kairoi-pulse/.gitignore`.

**Patch result.** `a5b47fb` adds `.dev.vars` and `.env*` (`workers/kairoi-pulse/.gitignore` lines 6–7). Those files remain untracked.

**Status.** Verified Closed.

### KP-09 (Info) — Unrelated root Next.js app default `SESSION_SECRET` fallback

**Location.** `src/lib/config.ts` line 30: `sessionSecret: process.env.SESSION_SECRET || "dev-only-change-me"`.

**Issue.** The root Next.js sales-assistant app falls back to a fixed development session secret when `SESSION_SECRET` is unset.

**Root cause.** Development default in the unrelated root app.

**Blast radius.** Root app sessions if that app is run without `SESSION_SECRET`. No effect on the Kairoi Pulse Worker.

**Fix.** Out of scope for the Worker. Track under public-branch hygiene for the root app.

**Status.** Out of scope for Worker.

## Verified Controls (Passed)

### Worker v1 (`6b72fb7` / `b68fd576`)

Checked in source and on the live preview on 2026-12-27.

| Control | Evidence |
| --- | --- |
| Security headers | Live `GET /` and `/api/*` returned CSP, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`. |
| API cache policy | `/api/*` returned `Cache-Control: no-store`. |
| Content types | `GET /` returned `text/html; charset=utf-8`. JSON routes returned `application/json; charset=utf-8`. |
| Method allowlists | Unsupported methods returned 405 with `Allow`. |
| Unknown and dotfile paths | `GET /no-such-route`, `GET /.env`, `GET /.git/config`, and `GET /.dev.vars` returned 404 JSON `NOT_FOUND`. |
| CORS | Responses omitted `Access-Control-Allow-Origin`. |
| 8 KiB byte-cap rejection | Live writes over 8 KiB returned 400. |
| Field validation | Length, enum, and type checks on create, patch, and status query. |
| XSS encoding | Server HTML used `escapeHtml`. Client updates used `textContent` and `createElement`. |
| Prototype-key safety | Parsers read expected fields from a JSON object. Extra keys were ignored. |
| Generic 500 body | Unhandled errors returned `INTERNAL_ERROR` / `Internal server error.` with no stack. |
| Secrets | `wrangler.toml` contained no secrets. Repository scan found no committed secrets. |

### Worker v2 (`a5b47fb` / `7b2096bd`)

Re-verified on 2026-12-27. Zero KV mutations during verification.

| Control | Evidence |
| --- | --- |
| Security headers | Live `GET /`, `GET /api/health`, `GET /api/tasks`, and error responses still return CSP, `nosniff`, `DENY`, and `no-referrer`. |
| API cache policy | `/api/*` still returns `Cache-Control: no-store`. |
| Content types | `GET /` returns `text/html; charset=utf-8`. JSON routes return `application/json; charset=utf-8`. |
| XSS encoding | Live `GET /` still contains escaped stored markup, `textContent`, and `createElement`. `innerHTML` is absent. |
| Health | `GET /api/health` returns 200, `ok: true`, `storage: "kv"`. |

## Secret and exposure scan

Initial scan date: 2026-12-27. Branch head at initial audit: `aafddc8ccc8d1c6d1c5be49a5e9ec4ec78c8e72a`.

- Tracked files contained no `.env`, `.dev.vars`, PEM, or private-key material.
- Pattern scan found no cloud API tokens, GitHub tokens, or live session secrets.
- `workers/kairoi-pulse/wrangler.toml` had no secrets.
- Live preview returned 404 JSON for `/.env`, `/.git/config`, and `/.dev.vars`.
- Result: no additional committed secrets.

PR #7 added ignore rules for `.dev.vars` and `.env*`. No secret files were introduced.

## Regression Verification Matrix

Owner: qa-bot. Target Worker v2 `7b2096bd-2e25-435a-a68d-fa59058e24dc` from commit `a5b47fb598ceb41b6805140b97e0e94c38420e1a`. Use synthetic data only. Do not store PII. `docs/qa/` has not yet recorded a regression pass for this commit.

| ID | Check | Result on 2026-12-27 |
| --- | --- | --- |
| RV-01 | `GET /api/health` | Pass. 200, `ok: true`, `storage: "kv"`. |
| RV-02 | Security headers on `GET /` and `/api/health` | Pass. CSP, `nosniff`, `DENY`, `no-referrer`. `/api/*` `Cache-Control: no-store`. |
| RV-03 | `POST /api/tasks` with valid JSON under the cap | Not re-run in this security pass. Avoided successful KV writes. |
| RV-04 | `PATCH /api/tasks/:id` under the cap | Not re-run in this security pass. Avoided successful KV writes. |
| RV-05 | Create until the configured task cap | Code-verified `MAX_TASKS = 200` and 429. Not live-tested. |
| RV-06 | Repeated `POST` and `PATCH` from one client | Fail. Rejected writes above 30/60s returned 415, not 429. No `Retry-After`. |
| RV-07 | `DELETE /api/tasks` and `DELETE /api/tasks/:id` | Unchanged contract. No delete route in the patch. |
| RV-08 | Field validation, 8 KiB rejection, 404, 405 | Partial. Size rejection re-verified. Full QA-28 through QA-57 not re-recorded in `docs/qa/`. |
| RV-09 | XSS fixtures on `GET /` | Pass. Stored markup remains escaped. Client script still uses `textContent` / `createElement`. |
| RV-10 | Write with `Content-Type: text/plain` or missing type | Pass. 415. `application/json; charset=utf-8` accepted for media type. |
| RV-11 | Body over 8 KiB, including undeclared length | Pass. 8,193-byte and chunked oversize bodies return 400 `Payload too large`. Streaming cancel unit-tested. |
| RV-12 | Task ID with invalid percent-encoding | Pass. 400 `BAD_REQUEST` `Malformed task id.` |
| RV-13 | Stored task with non-enum `status` | Code-verified. Live KV not mutated. |
| RV-14 | `vitest` upgrade | Open. Lockfile still `vitest@3.2.7`. |
| RV-15 | `.gitignore` contains `.dev.vars` and `.env*` | Pass. |
| RV-16 | Public preview auth posture | Accepted for v1 while data remains synthetic. |

Do not mark KP-01 closed until RV-06 passes on the live preview: excess `POST` and `PATCH` writes must return 429 with `Retry-After` after the configured limit.
