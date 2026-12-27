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
| QA report | `docs/qa/security-regression-a5b47fb.md` (PR #10, merge `6a774e238f969f0af4d90e031704dc477a41d918`) |

qa-bot recorded 43/47 passed on Worker v2. The three failed rows were the oversize-body message `Payload too large` versus the older text `Request body exceeds the 8 KiB limit.` That wording is accepted. One row, live task-cap exhaustion, was not verified.

### Final verification (Worker v3)

| Field | Value |
| --- | --- |
| Patch | PR #11, merge commit `c2d096d03086871197afbb32e46b6b68d21a2acb` |
| Worker version ID | `b6ad0b41-8357-470c-bf56-57be707303fa` |
| Deployed | 2026-12-27 19:04:37Z |
| Bindings | `PULSE_KV`, `WRITE_LIMITER` (`limit` 30, `period` 60) |
| Re-verified | 2026-12-27 |

Live Worker v3 settings confirm version `b6ad0b41-8357-470c-bf56-57be707303fa` serves 100% of traffic and is tagged `c2d096d03086871197afbb32e46b6b68d21a2acb`. Worker sources at `c2d096d` match current `dry-run/kairoi-pulse` head for `workers/kairoi-pulse/`.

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

Verification method: source review, live HTTP checks against the preview URL, Cloudflare deployment and settings read, lockfile version check, advisory ID check, unit-test review, qa-bot regression report review, and a repository secret/exposure scan. Worker v3 KP-01 live checks used rejected writes only. KV task count remained 6.

## Verdict

**Final verdict: PASS for v1 preview.**

All actionable findings (KP-01 Medium, KP-02 through KP-04 Low, KP-08 Info) are Verified Closed. KP-05 is Code-Verified. Only KP-06 remains open and non-blocking: dev-only `vitest` / `tinypool` advisories, with zero runtime dependencies in the deployed Worker. Zero Critical or High findings. Zero committed secrets.

KP-07 remains accepted for v1. KP-09 remains out of scope for the Worker.

## Findings table

| ID | Severity | Title | Status |
| --- | --- | --- | --- |
| KP-01 | Medium | Unbounded public writes and no task-count cap | Verified Closed |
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

**PR #7 (`a5b47fb`).** `MAX_TASKS = 200` on `KvTaskStore` and `MemoryTaskStore` (`store.ts` line 11). Create paths call `assertUnderTaskCap` and map `TaskLimitError` to 429. `wrangler.toml` declares `WRITE_LIMITER` at 30 requests / 60 seconds. Live Worker v2 checks that opened a new connection per request did not observe 429. Those loops rotated across a 4-IP egress NAT pool (`104.28.209.112`, `104.28.209.113`, `104.28.241.112`, `104.28.241.113`), which kept each client IP below 30 requests / 60 seconds. qa-bot later observed intermittent 429 responses on v2. Continuous enforcement was not confirmed on v2.

**PR #11 (`c2d096d`, Worker v3 `b6ad0b41`).** `enforceWriteRateLimit` (`index.ts` lines 185–207) now applies `env.WRITE_LIMITER` and then a per-isolate sliding window of 30 writes / 60 seconds. The limiter key is `CF-Connecting-IP` only (`index.ts` lines 125–127). `X-Forwarded-For` is not read. Expired keys are pruned. The map is capped at `MAX_RATE_LIMIT_KEYS = 2048` with oldest-key eviction (`index.ts` lines 18, 142–177). Unit tests cover local 429 while `WRITE_LIMITER` always allows, ignored `X-Forwarded-For`, and key prune / cap.

**Live proof (2026-12-27 2:08 PM ET, re-checked 19:09Z).** Zero KV writes. Over a single keep-alive TCP connection (single client IP), 35 `POST /api/tasks` requests with `Content-Type: text/plain` returned 415 on requests 1–30 and HTTP 429 `TOO_MANY_REQUESTS` on requests 31–35. The 429 body was `{"error":{"code":"TOO_MANY_REQUESTS","message":"Too many requests. Try again later."}}`. The 429 responses carried `Retry-After: 60`, `Cache-Control: no-store`, `Content-Security-Policy`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, and `Referrer-Policy: no-referrer`. KV task count remained 6. Task-cap exhaustion to 200 was not live-tested.

**Status.** Verified Closed (PR #7 `a5b47fb` + PR #11 `c2d096d`, Worker v3 `b6ad0b41`).

### KP-02 (Low) — `Content-Type` header not enforced on JSON writes

**Locations (v1).** `workers/kairoi-pulse/src/validation.ts`: `readJsonBody`. Call sites: `POST /api/tasks` and `PATCH /api/tasks/:id`.

**Issue (v1).** `readJsonBody` parsed JSON and did not inspect `Content-Type`. Live v1 accepted `text/plain` and a missing `Content-Type`.

**Root cause.** Body parsing was content-based. Media type was unchecked.

**Blast radius.** Write routes accepted JSON bodies under non-JSON media types.

**Fix.** Require `application/json` (charset optional). Return 415 otherwise.

**Patch and live result.** `readJsonBody` rejects a missing or non-JSON media type. Live `POST /api/tasks` with `Content-Type: text/plain` and with missing `Content-Type` returned 415 `UNSUPPORTED_MEDIA_TYPE`. `application/json; charset=utf-8` passed media-type validation and returned 400 on schema validation. qa-bot recorded the same 415 behavior on Worker v2. Worker v3 keep-alive probes continued to return 415 for `text/plain` until the rate limit engaged.

**Status.** Verified Closed.

### KP-03 (Low) — 8 KiB body cap enforced after full request buffering

**Location (v1).** `workers/kairoi-pulse/src/validation.ts`: `readJsonBody`. Constant `MAX_PAYLOAD_BYTES = 8192`.

**Issue (v1).** The handler checked `Content-Length` when present, then called `request.arrayBuffer()` before checking `byteLength`. Oversize bodies were rejected with 400 after buffering.

**Root cause.** Size enforcement happened after full buffering when `Content-Length` was absent.

**Blast radius.** A client could force the Worker to buffer a body larger than 8 KiB before rejection.

**Fix.** Stream the body and abort once more than 8,192 bytes arrive.

**Patch and live result.** `readJsonBody` streams with `request.body.getReader()` and cancels once more than 8,192 bytes arrive. Unit test confirms cancel without consuming later chunks. Live 8,192-byte invalid JSON passed the size check and returned 400 `Request body must be valid JSON.` Live 8,193-byte and chunked bodies over 8 KiB returned 400 `Payload too large`. qa-bot recorded the same size rejection. The `Payload too large` wording is accepted.

**Status.** Verified Closed.

### KP-04 (Low) — Malformed percent-encoding in task ID returns 500

**Location (v1).** `workers/kairoi-pulse/src/index.ts`: `matchTaskId` called `decodeURIComponent` without catching `URIError`.

**Issue (v1).** Live preview returned HTTP 500 with a generic `INTERNAL_ERROR` body. No stack trace leaked.

**Root cause.** Path decoding treated invalid encodings as unexpected failures.

**Blast radius.** Incorrect 500s on a public route. No stack disclosure observed.

**Fix.** Catch `URIError` and return 400 `BAD_REQUEST`.

**Patch and live result.** `matchTaskId` catches `URIError` and throws `ValidationError("Malformed task id.")`. Live `PATCH /api/tasks/%E0%A4%A` and `GET /api/tasks/%E0%A4%A` returned 400 `BAD_REQUEST` `Malformed task id.` with security headers and no stack trace. qa-bot recorded the same result on Worker v2.

**Status.** Verified Closed.

### KP-05 (Low) — Stored `status` not revalidated against enum on KV read

**Locations (v1).** `isTask` accepted any string for `status`. `renderTask` indexed `STATUS_LABELS[task.status]`.

**Issue (v1).** An unexpected stored `status` would throw in `renderTask` and return 500 on `GET /`.

**Root cause.** Read-path type guard was weaker than the write-path enum check.

**Blast radius.** Home-page availability if KV held a non-enum `status`.

**Fix.** Require `isTaskStatus(task.status)` in `isTask`.

**Patch result.** `isTask` requires `isTaskStatus(task.status)` (`store.ts` line 65). Corrupt records are filtered by `parseStoredTasks`. Unit test covers a corrupt KV record and `GET /` rendering. Live KV was not mutated. qa-bot marked live corrupt-record injection not verified.

**Status.** Code-Verified.

### KP-06 (Low) — Dev-only dependency advisories in `package-lock.json`

**Locations**

- `workers/kairoi-pulse/package.json`: no runtime `dependencies`. `devDependencies` include `vitest` `^3.2.4`.
- `workers/kairoi-pulse/package-lock.json` at `c2d096d`: `vitest@3.2.7`, `@vitest/mocker@3.2.7`, `tinypool@1.1.1`. Every locked package is marked `dev`.

**Issue.** The deployed Worker has zero runtime dependencies. Dev dependencies include:

- `vitest@3.2.7` / `@vitest/mocker@3.2.7`: CVE-2026-84373 / GHSA-82fw-gwwq-j7x9, CVE-2026-112949 / GHSA-qxg6-89mg-rqv8
- `tinypool@1.1.1`: CVE-2026-104848 / GHSA-5gmw-xhrv-c9v3, CVE-2026-104849 / GHSA-85c8-ppgw-ccpr

**Root cause.** Lockfile pins Vitest 3.2.7 and transitive tinypool 1.1.1, which fall in the published affected ranges. PR #7 and PR #11 did not change the lockfile.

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

**Patch result.** `a5b47fb` adds `.dev.vars` and `.env*` (`workers/kairoi-pulse/.gitignore` lines 6–7). Those files remain untracked at `c2d096d`.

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

Re-verified on 2026-12-27. qa-bot report: `docs/qa/security-regression-a5b47fb.md`.

| Control | Evidence |
| --- | --- |
| Security headers | Live `GET /`, `GET /api/health`, `GET /api/tasks`, and error responses return CSP, `nosniff`, `DENY`, and `no-referrer`. |
| API cache policy | `/api/*` returns `Cache-Control: no-store`. |
| Content types | `GET /` returns `text/html; charset=utf-8`. JSON routes return `application/json; charset=utf-8`. |
| XSS encoding | Live `GET /` contains escaped stored markup, `textContent`, and `createElement`. `innerHTML` is absent. |
| Health | `GET /api/health` returns 200, `ok: true`, `storage: "kv"`. |

### Worker v3 (`c2d096d` / `b6ad0b41`)

Re-verified on 2026-12-27. Zero KV mutations during the KP-01 keep-alive check.

| Control | Evidence |
| --- | --- |
| Security headers | `GET /api/health` and 429 write rejections return CSP, `nosniff`, `DENY`, and `no-referrer`. |
| API cache policy | `/api/health` and 429 responses return `Cache-Control: no-store`. |
| Health | `GET /api/health` returns 200, `ok: true`, `storage: "kv"`. |
| Write rate limit | Keep-alive burst of 35 rejected `POST` writes returned 415 for requests 1–30 and 429 for requests 31–35. |

## Secret and exposure scan

Initial scan date: 2026-12-27. Branch head at initial audit: `aafddc8ccc8d1c6d1c5be49a5e9ec4ec78c8e72a`.

- Tracked files contained no `.env`, `.dev.vars`, PEM, or private-key material.
- Pattern scan found no cloud API tokens, GitHub tokens, or live session secrets.
- `workers/kairoi-pulse/wrangler.toml` had no secrets.
- Live preview returned 404 JSON for `/.env`, `/.git/config`, and `/.dev.vars`.
- Result: no additional committed secrets.

PR #7 added ignore rules for `.dev.vars` and `.env*`. PR #11 did not introduce secret files.

## Regression Verification Matrix

Owner: qa-bot. Worker v2 results are in `docs/qa/security-regression-a5b47fb.md` (PR #10, merge `6a774e238f969f0af4d90e031704dc477a41d918`; 43/47 passed; `Payload too large` wording accepted). Worker v3 KP-01 close was re-checked on 2026-12-27 against `b6ad0b41-8357-470c-bf56-57be707303fa`. Use synthetic data only. Do not store PII.

| ID | Check | Result |
| --- | --- | --- |
| RV-01 | `GET /api/health` | Pass on v2 and v3. 200, `ok: true`, `storage: "kv"`. |
| RV-02 | Security headers on `GET /` and `/api/health` | Pass. CSP, `nosniff`, `DENY`, `no-referrer`. `/api/*` `Cache-Control: no-store`. |
| RV-03 | `POST /api/tasks` with valid JSON under the cap | Pass on qa-bot v2 smoke. 201. |
| RV-04 | `PATCH /api/tasks/:id` under the cap | Pass on qa-bot v2 smoke. 200. |
| RV-05 | Create until the configured task cap | Code-verified `MAX_TASKS = 200` and 429. Live exhaustion not attempted. |
| RV-06 | Repeated `POST` and `PATCH` from one client | Pass on Worker v3. Keep-alive burst: 415 on requests 1–30, 429 with `Retry-After: 60` on requests 31–35. KV count unchanged. |
| RV-07 | `DELETE /api/tasks` and `DELETE /api/tasks/:id` | Pass on qa-bot v2. 405. No delete route. |
| RV-08 | Field validation, 8 KiB rejection, 404, 405 | Pass. qa-bot v2 recorded validation, size rejection, 404, and 405. Oversize message is `Payload too large`. |
| RV-09 | XSS fixtures on `GET /` | Pass. Stored markup remains escaped. |
| RV-10 | Write with `Content-Type: text/plain` or missing type | Pass. 415. `application/json; charset=utf-8` accepted for media type. |
| RV-11 | Body over 8 KiB, including undeclared length | Pass. 400 `Payload too large`. Streaming cancel unit-tested. |
| RV-12 | Task ID with invalid percent-encoding | Pass. 400 `BAD_REQUEST` `Malformed task id.` |
| RV-13 | Stored task with non-enum `status` | Code-verified. Live KV not mutated. |
| RV-14 | `vitest` upgrade | Open. Lockfile still `vitest@3.2.7`. Non-blocking. |
| RV-15 | `.gitignore` contains `.dev.vars` and `.env*` | Pass. |
| RV-16 | Public preview auth posture | Accepted for v1 while data remains synthetic. |

KP-01 is closed on Worker v3. RV-06 passed on the live preview.
