# Kairoi Pulse v1 preview — security and exposure audit

Owner: security audit. Branch: `dry-run/kairoi-pulse`. Never commit this report to `main`.

This report records verified findings for the Kairoi Pulse v1 preview. It is public-repo safe. It describes each issue, root cause, blast radius, concrete fix, and regression status. It does not include exploit steps, payloads, secrets, tokens, or credentials.

## Scope & Target

| Field | Value |
| --- | --- |
| Repository | `kairoistudios/sales-assistant` |
| Branch | `dry-run/kairoi-pulse` |
| Deployed Worker commit | `6b72fb75304cb34c2e00884701a8eaaa8ed6c5f3` |
| Branch head at audit | `aafddc8ccc8d1c6d1c5be49a5e9ec4ec78c8e72a` |
| Worker | `kairoi-pulse-preview` |
| Worker version ID | `b68fd576-ffec-4995-9c8c-9789b9d322e2` |
| Live preview URL | https://kairoi-pulse-preview.johnny-f67.workers.dev |
| Audited | 2026-12-27 |

Worker sources under `workers/kairoi-pulse/` are identical at the deployed commit `6b72fb7` and at branch head `aafddc8`. Commits after the deploy add documentation only.

Live Worker settings confirm version `b68fd576-ffec-4995-9c8c-9789b9d322e2` serves 100% of traffic, tag `6b72fb75304cb34c2e00884701a8eaaa8ed6c5f3`, compatibility date `2026-12-27`, and a single binding: KV namespace `PULSE_KV`. No rate-limit binding is present.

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

Verification method: source review on the checked-out branch, live HTTP checks against the preview URL, Cloudflare deployment and settings read, lockfile version check, advisory ID check, and a repository secret/exposure scan.

## Verdict

**1 Medium, 5 Low, 3 Info. No Critical or High findings. No committed secrets in the repo.**

KP-01 requires a build-bot patch before the preview write path is bounded. Low findings are open. KP-07 is accepted for the v1 dry run. KP-09 is out of scope for the Worker.

## Findings table

| ID | Severity | Title | Status |
| --- | --- | --- | --- |
| KP-01 | Medium | Unbounded public writes and no task-count cap | Open (assigned to build-bot) |
| KP-02 | Low | `Content-Type` header not enforced on JSON writes | Open (recommended with KP-01 patch) |
| KP-03 | Low | 8 KiB body cap enforced after full request buffering | Open |
| KP-04 | Low | Malformed percent-encoding in task ID returns 500 | Open |
| KP-05 | Low | Stored `status` not revalidated against enum on KV read | Open |
| KP-06 | Low | Dev-only dependency advisories in `package-lock.json` | Open (non-blocking) |
| KP-07 | Info | Unauthenticated public preview | Accepted for v1 |
| KP-08 | Info | `.dev.vars` and `.env*` missing from `workers/kairoi-pulse/.gitignore` | Open |
| KP-09 | Info | Unrelated root Next.js app default `SESSION_SECRET` fallback | Out of scope for Worker |

## Finding details

### KP-01 (Medium) — Unbounded public writes and no task-count cap

**Locations**

- `workers/kairoi-pulse/src/store.ts`: `KvTaskStore.create` (lines 126–141), `KvTaskStore.patch` (lines 143–157), `writeAll` (lines 117–119), key `tasks:v1` (line 9)
- `workers/kairoi-pulse/src/index.ts`: `POST /api/tasks` (lines 132–136), `PATCH /api/tasks/:id` (lines 141–156)
- `workers/kairoi-pulse/wrangler.toml`: KV binding only (lines 10–12). No rate-limit binding.

**Issue.** Any client can create and patch tasks on the public preview. `KvTaskStore.create` appends to the in-memory list and writes the full array to `tasks:v1`. `KvTaskStore.patch` rewrites the same key. Neither path checks a stored-task cap. `wrangler.toml` and live Worker settings declare no rate-limit binding. The API exposes no delete route (`DELETE` returns 405).

**Root cause.** Write handlers persist every accepted request. Storage is one unbounded JSON array. Abuse controls are absent.

**Blast radius.** Preview board availability. Free-tier KV write quota (1,000 writes/day). Unbounded growth of the `tasks:v1` value. Operators cannot remove tasks through the public API.

**Fix.** Cap stored tasks (for example 200). Return 400 or 429 when the store is full. Add a Cloudflare rate-limit binding, or an equivalent per-client limit, on `POST` and `PATCH`.

**Status.** Open (assigned to build-bot).

### KP-02 (Low) — `Content-Type` header not enforced on JSON writes

**Locations**

- `workers/kairoi-pulse/src/validation.ts`: `readJsonBody` (lines 43–67)
- Call sites: `POST /api/tasks` and `PATCH /api/tasks/:id` in `workers/kairoi-pulse/src/index.ts`

**Issue.** `readJsonBody` parses the body as JSON and does not inspect `Content-Type`. Live preview accepted `text/plain` and a missing `Content-Type` on write routes and returned the same JSON parse error as `application/json`. The Worker UI sends `application/json`. Other clients are not required to.

**Root cause.** Body parsing is content-based. Media type is unchecked.

**Blast radius.** Write routes accept JSON bodies under non-JSON media types. Combined with KP-01 and KP-07, this widens the set of clients that can submit writes. It does not bypass field validation.

**Fix.** Require `application/json` (charset optional). Return 415 otherwise.

**Status.** Open (recommended with KP-01 patch).

### KP-03 (Low) — 8 KiB body cap enforced after full request buffering

**Location.** `workers/kairoi-pulse/src/validation.ts`: `readJsonBody` (lines 43–67). Constant `MAX_PAYLOAD_BYTES = 8192` (line 8).

**Issue.** If `Content-Length` is present and greater than 8,192, the handler rejects before reading. Otherwise it calls `request.arrayBuffer()` and then checks `byteLength`. Live preview rejected bodies over 8 KiB with 400, including a body sent without a usable declared length. The oversize body is buffered first.

**Root cause.** Size enforcement happens after full buffering when `Content-Length` is absent or not trusted as the sole check.

**Blast radius.** A client can force the Worker to buffer a body larger than 8 KiB before rejection. The 8 KiB application cap still holds. This is a resource-hardening gap, not a validation bypass.

**Fix.** Stream the body and abort once more than 8,192 bytes arrive.

**Status.** Open.

### KP-04 (Low) — Malformed percent-encoding in task ID returns 500

**Location.** `workers/kairoi-pulse/src/index.ts`: `matchTaskId` (lines 82–85). Uncaught errors fall through to the generic handler (lines 164–177).

**Issue.** `matchTaskId` calls `decodeURIComponent` on the path segment and does not catch `URIError`. Live preview returned HTTP 500 with body `{"error":{"code":"INTERNAL_ERROR","message":"Internal server error."}}`. No stack trace was leaked. Some malformed encodings are rejected at the Cloudflare edge with 400 HTML before the Worker runs. Encodings that reach the Worker still hit the uncaught `URIError`.

**Root cause.** Path decoding treats invalid encodings as unexpected failures instead of client errors.

**Blast radius.** Availability noise and incorrect 500s on a public route. No stack disclosure observed. No data change: the store is not reached.

**Fix.** Catch `URIError` and return 400 `BAD_REQUEST`.

**Status.** Open.

### KP-05 (Low) — Stored `status` not revalidated against enum on KV read

**Locations**

- `workers/kairoi-pulse/src/store.ts`: `isTask` (lines 41–55) accepts any string for `status` (line 50)
- `workers/kairoi-pulse/src/ui.ts`: `renderTask` (lines 11–27) indexes `STATUS_LABELS[task.status]` (line 23)
- `workers/kairoi-pulse/src/types.ts`: `isTaskStatus` (lines 55–57) is used on write and query paths, not on KV read

**Issue.** Write validation requires a known status. KV read keeps any object whose `status` is a string. `renderTask` then calls `escapeHtml` on `STATUS_LABELS[task.status]`. An unexpected stored value makes that argument `undefined` and throws. `GET /` would return 500.

**Root cause.** Read-path type guard is weaker than the write-path enum check.

**Blast radius.** Home-page availability if KV ever holds a task with a non-enum `status`. Current public write paths cannot store such a value. Direct KV mutation or a future writer could.

**Fix.** Require `isTaskStatus(task.status)` in `isTask`.

**Status.** Open.

### KP-06 (Low) — Dev-only dependency advisories in `package-lock.json`

**Locations**

- `workers/kairoi-pulse/package.json`: no runtime `dependencies`. `devDependencies` include `vitest` `^3.2.4` (line 15).
- `workers/kairoi-pulse/package-lock.json`: `vitest@3.2.7` (lines 2549–2551), `@vitest/mocker@3.2.7` (lines 1648–1649), `tinypool@1.1.1` (lines 2372–2373). Every locked package is marked `dev`.

**Issue.** The deployed Worker has zero runtime dependencies. Dev dependencies include:

- `vitest@3.2.7` / `@vitest/mocker@3.2.7`: CVE-2026-84373 / GHSA-82fw-gwwq-j7x9, CVE-2026-112949 / GHSA-qxg6-89mg-rqv8
- `tinypool@1.1.1`: CVE-2026-104848 / GHSA-5gmw-xhrv-c9v3, CVE-2026-104849 / GHSA-85c8-ppgw-ccpr

**Root cause.** Lockfile pins Vitest 3.2.7 and transitive tinypool 1.1.1, which fall in the published affected ranges.

**Blast radius.** Local developer machine only if a Vitest dev server is exposed. Does not affect the deployed Worker.

**Fix.** Upgrade `vitest` to `>=4.1.12`.

**Status.** Open (non-blocking).

### KP-07 (Info) — Unauthenticated public preview

**Locations.** Live URL https://kairoi-pulse-preview.johnny-f67.workers.dev. Scope and architecture accept public unauthenticated access for the dry run.

**Issue.** The preview has no authentication. Anyone who can reach the URL can read and write tasks.

**Root cause.** Explicit v1 dry-run access model: zero login, synthetic data, zero PII.

**Blast radius.** Acceptable only while stored data remains synthetic and contains no PII. Real or personal data on this URL would be world-readable and world-writable.

**Fix.** Do not store real or PII data on this URL. Add authentication before any non-preview use.

**Status.** Accepted for v1.

### KP-08 (Info) — `.dev.vars` and `.env*` missing from `workers/kairoi-pulse/.gitignore`

**Location.** `workers/kairoi-pulse/.gitignore` (lines 1–5) ignores `node_modules/`, `.wrangler/`, `dist/`, `coverage/`, and `*.tsbuildinfo` only.

**Issue.** Wrangler local secrets file `.dev.vars` and `.env*` are not ignored in the Worker package. None of those files are committed now.

**Root cause.** Incomplete ignore list for local secret files.

**Blast radius.** Accidental future commit of local Worker secrets. No current exposure.

**Fix.** Add `.dev.vars` and `.env*` to `workers/kairoi-pulse/.gitignore`.

**Status.** Open.

### KP-09 (Info) — Unrelated root Next.js app default `SESSION_SECRET` fallback

**Location.** `src/lib/config.ts` line 30: `sessionSecret: process.env.SESSION_SECRET || "dev-only-change-me"`.

**Issue.** The root Next.js sales-assistant app falls back to a fixed development session secret when `SESSION_SECRET` is unset.

**Root cause.** Development default in the unrelated root app.

**Blast radius.** Root app sessions if that app is run without `SESSION_SECRET`. No effect on the Kairoi Pulse Worker.

**Fix.** Out of scope for the Worker. Track under public-branch hygiene for the root app.

**Status.** Out of scope for Worker.

## Verified Controls (Passed)

Checked in source at deployed commit `6b72fb7` and on the live preview on 2026-12-27.

| Control | Evidence |
| --- | --- |
| Security headers | Live `GET /` and `/api/*` return `Content-Security-Policy: default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`. Set in `securityHeaders` (`index.ts` lines 21–31). |
| API cache policy | `/api/*` returns `Cache-Control: no-store`. |
| Content types | `GET /` returns `text/html; charset=utf-8`. JSON routes return `application/json; charset=utf-8`. |
| Method allowlists | Unsupported methods return 405 with `Allow`. Confirmed for `POST /api/health`, `DELETE /api/tasks`, `OPTIONS /api/tasks`. |
| Unknown and dotfile paths | `GET /no-such-route`, `GET /.env`, `GET /.git/config`, and `GET /.dev.vars` return 404 JSON `NOT_FOUND`. |
| CORS | Responses omit `Access-Control-Allow-Origin`. No wildcard CORS. |
| 8 KiB byte-cap rejection | Live writes over 8 KiB return 400 `Request body exceeds the 8 KiB limit.` See KP-03 for buffering order. |
| Field validation | Length, enum, and type checks on create, patch, and status query (`validation.ts`). |
| XSS encoding | Server HTML uses `escapeHtml` for stored and reflected values (`ui.ts` `renderTask`, `renderErrorPage`). Client updates use `textContent` and `createElement`. Live home page contains escaped stored markup and does not contain `innerHTML`. |
| Prototype-key safety | Parsers read own expected fields from a JSON object. Extra keys, including prototype-related names, are ignored. Arrays and non-objects are rejected. |
| Generic 500 body | Unhandled errors return `INTERNAL_ERROR` / `Internal server error.` with no stack. Confirmed on KP-04. |
| Secrets | `wrangler.toml` contains no account IDs, API tokens, or credentials. Namespace `id` is commented out. Repository scan found no committed `.env`, `.dev.vars`, private keys, or live tokens. `.env.example` holds placeholders only. |

## Secret and exposure scan

Scan date: 2026-12-27. Branch head: `aafddc8ccc8d1c6d1c5be49a5e9ec4ec78c8e72a`.

- Tracked files contain no `.env`, `.dev.vars`, PEM, or private-key material.
- Pattern scan found no cloud API tokens, GitHub tokens, or live session secrets.
- `workers/kairoi-pulse/wrangler.toml` has no secrets.
- Live preview returns 404 JSON for `/.env`, `/.git/config`, and `/.dev.vars`.
- Result: no additional committed secrets.

## Regression Verification Matrix

Owner: qa-bot. Run after build-bot lands the KP-01 patch, plus any Low fixes included in that change. Target the patched preview Worker. Use synthetic data only. Do not store PII.

| ID | Check | Expected |
| --- | --- | --- |
| RV-01 | `GET /api/health` | 200, `ok: true`, `storage: "kv"` |
| RV-02 | Security headers on `GET /` and `/api/health` | CSP, `nosniff`, `DENY`, `no-referrer` unchanged. `/api/*` still `Cache-Control: no-store`. |
| RV-03 | `POST /api/tasks` with valid JSON under the cap | 201, task stored, `GET /api/tasks` lists it |
| RV-04 | `PATCH /api/tasks/:id` under the cap | 200, status or blocker updated |
| RV-05 | Create until the configured task cap | Further `POST /api/tasks` returns 400 or 429. Stored count does not exceed the cap. |
| RV-06 | Repeated `POST` and `PATCH` from one client | Rate limit engages. Excess writes return 429 or equivalent. Reads still succeed. |
| RV-07 | `DELETE /api/tasks` and `DELETE /api/tasks/:id` | Still 405 unless a delete route is added in the same patch |
| RV-08 | Field validation, 8 KiB rejection, 404, 405 | Prior QA cases QA-28 through QA-57 still pass |
| RV-09 | XSS fixtures on `GET /` | Stored markup remains escaped. Client script still uses `textContent` / `createElement`. |
| RV-10 | If KP-02 landed: write with `Content-Type: text/plain` or missing type | 415. `application/json` still accepted. |
| RV-11 | If KP-03 landed: body over 8 KiB, including undeclared length | 400. Handler does not require full buffering of an oversize body. |
| RV-12 | If KP-04 landed: task ID with invalid percent-encoding that reaches the Worker | 400 `BAD_REQUEST`. Not 500. Body remains generic if any 500 still occurs. |
| RV-13 | If KP-05 landed: unit or fixture read of a stored task with non-enum `status` | Record dropped or rejected. `GET /` does not 500. |
| RV-14 | If KP-06 landed: `workers/kairoi-pulse/package-lock.json` | `vitest` `>=4.1.12`. Worker runtime dependency count remains zero. |
| RV-15 | If KP-08 landed: `workers/kairoi-pulse/.gitignore` | Contains `.dev.vars` and `.env*`. Those files remain untracked. |
| RV-16 | Public preview auth posture | Still unauthenticated only while data is synthetic. No PII on the URL. |

Do not mark KP-01 closed until RV-05 and RV-06 pass on the patched preview.
