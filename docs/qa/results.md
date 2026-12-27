# Kairoi Pulse v1 preview QA results

Owner: qa-bot. Branch: `dry-run/kairoi-pulse`. Never commit these results to `main`.

## Latest run (PR #11 KP-01 rate-limit follow-up)

| Field | Value |
| --- | --- |
| Environment | preview (ledger state `staged`) |
| Live URL | https://kairoi-pulse-preview.johnny-f67.workers.dev |
| Deployed code commit | `c2d096d03086871197afbb32e46b6b68d21a2acb` (PR #11) |
| Worker | `kairoi-pulse-preview` |
| Worker version ID | `b6ad0b41-8357-470c-bf56-57be707303fa` |
| Deployment ID | `83305be7-8788-47df-a5d4-3110527d9647` |
| Run start | 2026-12-27 14:08:27 EST (2026-12-27T19:08:27Z) |
| Run end | 2026-12-27 14:08:29 EST (2026-12-27T19:08:29Z) |
| Detail report | `docs/qa/rate-limit-c2d096d.md` |
| Data | Synthetic only |

### Summary

Live 429 verification and regression spot checks against the PR #11 preview redeploy.

- Checks: 14. Passed: 9. Failed: 5.
- Baseline reads passed. `GET /api/health` 200 `storage: "kv"`. `GET /` 200 HTML with security headers. `GET /api/tasks` 200 with 6 tasks.
- Regression spot checks passed. `POST /api/tasks` with `text/plain` returned 415. `PATCH /api/tasks/%E0%A4%A` returned 400 `Malformed task id.`. An 8,193-byte POST returned 400 `Payload too large`.
- KP-01 live 429 in the prescribed burst: FAIL. All 40 sequential invalid `POST /api/tasks` requests returned 400 `Request body must be valid JSON.`. No 429 and no `Retry-After`.
- Both invalid PATCHes right after the burst returned 400, not 429.
- Reads after the burst stayed 200. Stored task count stayed 6 before and after, with the same ids.
- Diagnostic runs, outside the check count: after the window expired, a longer sequence of invalid writes first returned 429 at write 59 in one run and at write 61 in another. From that first 429 through the end of the sequence, every write returned 429 with `Retry-After: 60`, including both PATCHes. Zero leaks back to 400.
- Inference: `cf-ray` suffixes alternated on sequential requests, and each suffix group allowed 30 writes before 429. The per-isolate guard in PR #11 appears to count separately on two isolates, so one client got about 60 writes per window before 429.

Verdict: the PR #11 preview redeploy fails the prescribed live 429 check. 429 is enforced only after about 60 writes from this client, not within 40. Do not mark `c2d096d03086871197afbb32e46b6b68d21a2acb` `qa-passed`.

The PR #7 and v1 run records follow below, unchanged.

---

## Latest run (PR #7 security patch)

| Field | Value |
| --- | --- |
| Environment | preview (ledger state `staged`) |
| Live URL | https://kairoi-pulse-preview.johnny-f67.workers.dev |
| Deployed code commit | `a5b47fb598ceb41b6805140b97e0e94c38420e1a` (PR #7) |
| Worker | `kairoi-pulse-preview` |
| Worker version ID | `7b2096bd-2e25-435a-a68d-fa59058e24dc` |
| Deployment ID | `63d7bf67-b274-44ec-8ebb-42c17993ddfe` |
| Run start | 2026-12-27 13:58:08 EST (2026-12-27T18:58:08Z) |
| Run end | 2026-12-27 13:58:12 EST (2026-12-27T18:58:12Z) |
| Detail report | `docs/qa/security-regression-a5b47fb.md` |
| Data | Synthetic only |

### Summary

Live security and functional regression against the PR #7 preview redeploy.

- Recorded rows in the detail report: 47. Passed: 43. Failed: 3. Not verified: 1.
- The 3 failed rows are one finding: oversize body rejection returns HTTP 400 `BAD_REQUEST` with message `Payload too large`, not the text `Request body exceeds the 8 KiB limit.` named by security-bot check 2.
- Size rejection behavior itself was observed. The 8,192-byte invalid body was not rejected for size. Bodies of 8,193 bytes, a 9,000-byte chunked body, and an 8,193-byte chunked body were rejected for size with 400 `BAD_REQUEST` and message `Payload too large`.
- security-bot checks 1, 3, 4, 5, 6, and 8 passed on the live preview.
- Check 2 failed only on that exact-message clause.
- Check 7 rate limit: PASS with caveat. A burst of 40 invalid `POST /api/tasks` returned 429 twice (`TOO_MANY_REQUESTS`, `Retry-After: 60`). Stored count stayed 6. A following invalid PATCH returned 429. Reads after the burst stayed 200. Caveat: burst request 38 returned 400 after burst request 37 returned 429, and burst request 40 returned 400 after burst request 39 returned 429. Rejection was not continuous after the first 429.
- Check 7 task cap: NOT VERIFIED on live preview. Cap is 200. Live stored count was 6. Filling to 200 was not attempted.
- KP-01: rate limit observed live as above. Task-cap exhaustion not verified live.
- KP-02: PASS. `POST /api/tasks` with `Content-Type: text/plain` returned 415 and did not create a task. Missing Content-Type also 415. `PATCH` with `text/plain` returned 415 and left status unchanged. `application/json; charset=utf-8` still created a task with 201.
- KP-03: PASS on live oversize rejection, including chunked body without a client Content-Length. Streaming abort before later chunks is internal and was not observed from HTTP.
- KP-04: PASS. Malformed percent-encoded task id returned 400 `Malformed task id.`, not 500, and no stack trace.
- KP-05: NOT VERIFIED live as a corrupt-record read. Public API cannot write a non-enum status. Live `GET /` returned 200 with the current synthetic store.
- KP-08: PASS by source inspection. `workers/kairoi-pulse/.gitignore` at `a5b47fb598ceb41b6805140b97e0e94c38420e1a` contains `.dev.vars` and `.env*`.
- Functional smoke: PASS. Health 200 `storage: "kv"`. UI 200 HTML. `GET /api/tasks` 200. Valid POST 201. Valid PATCH 200 to `in-progress`.

Preview KV task count before this run: 4. After this run: 6. This run created 2 synthetic tasks. No delete route exists in v1, so they remain. The earlier cleanup item QA-58 is still open in that sense.

Verdict: the PR #7 preview redeploy passes the observed security and functional regression checks except the exact oversize-message text requested by security-bot check 2. Live task-cap exhaustion remains not verified. Do not mark the release `qa-passed` as a clean close of every security regression item on that basis alone.

The original v1 run record follows below, unchanged.

---

# Kairoi Pulse v1 preview QA results

Owner: qa-bot. Branch: `dry-run/kairoi-pulse`. Never commit these results to `main`.

## Run

| Field | Value |
| --- | --- |
| Environment | preview (ledger state `staged`) |
| Live URL | https://kairoi-pulse-preview.johnny-f67.workers.dev |
| Deployed code commit | `6b72fb75304cb34c2e00884701a8eaaa8ed6c5f3` |
| Worker | `kairoi-pulse-preview` |
| Worker version ID | `b68fd576-ffec-4995-9c8c-9789b9d322e2` |
| Branch head when docs were read | `604ed7b8e6f68c69faaf9e6aa5eb7637dfb04700` (release ledger merge, parent `6b72fb7`) |
| Run start | 2026-12-27 13:40:41 EST (2026-12-27T18:40:41Z) |
| Run end | 2026-12-27 13:41:01 EST (2026-12-27T18:41:01Z) |
| Recheck | 2026-12-27 13:41:18 EST (2026-12-27T18:41:18Z) |
| Test plan | `docs/qa/test-plan.md` |
| Data | Synthetic only |

## Summary

- Scored cases: 60. Informational checks: 2.
- First script result: 57 passed, 3 failed (QA-20, QA-25, QA-58).
- After review: 59 passed, 1 failed. QA-20 and QA-25 were test expectation errors, not product defects.
- Product behavior against scope and architecture: 59 of 59 scored product cases passed.
- Open item: QA-58 cleanup failed. 4 synthetic tasks remain in preview KV.

Verdict: the preview passes functional QA. It is not clean. Do not mark the release `qa-passed` as a clean-state run until the leftover synthetic tasks are removed or accepted.

## Review of first-run failures

- QA-20. `PATCH /api/tasks/f1eea5b6-b13d-4011-96ba-fbd93c4351d5` with `{"blocker":"qa synthetic blocker added later"}` returned 200 and set the blocker. Status changed from `todo` to `in-progress`. Architecture section 1 says a PATCH with `status` omitted advances the one-click cycle. A recheck at 13:41:18 EST sent a blocker-only PATCH to the same task while it was `blocked`. The response was 200 with status `done` and the new blocker. This matches the architecture.
- QA-25. The first check expected task B to be absent from `GET /?status=blocked`. QA-21 had moved B to `blocked` before QA-25 ran. The recheck compared each UI filter to `GET /api/tasks`. `/?status=todo` showed the 2 todo tasks. `/?status=blocked` showed the 2 blocked tasks. `/?status=in-progress` and `/?status=done` showed the empty-state message. All four matched.
- QA-58. `DELETE /api/tasks/:id` returned 405 `METHOD_NOT_ALLOWED` with `Allow: PATCH` for each synthetic task. The API has no delete. Scope section 6 says deleting tasks is not required for v1.

## Failures and repro

Product failures: none.

Cleanup failure, QA-58:

```bash
curl -sS -X DELETE https://kairoi-pulse-preview.johnny-f67.workers.dev/api/tasks/18f34c50-ad79-4a58-888b-8bd2d4549b93
# HTTP 405
# {"error":{"code":"METHOD_NOT_ALLOWED","message":"Method not allowed. Use PATCH."}}
curl -sS https://kairoi-pulse-preview.johnny-f67.workers.dev/api/tasks
# HTTP 200, 4 synthetic tasks
```

## Preview KV state after QA

Baseline before writes: `{"tasks":[]}` at 2026-12-27 13:40:41 EST.

State at 2026-12-27 13:41:31 EST (18:41:31Z): 4 synthetic tasks remain. The store is not clean.

| ID | Status | Title prefix |
| --- | --- | --- |
| `04efb032-d6a1-419d-82e5-88298a31d728` | todo | `Tqa-20261227184041` (140-char boundary task) |
| `653b3d8c-cedb-45ae-a7db-f318fcee3df1` | todo | `qa-20261227184041 <script>...` (XSS fixture) |
| `f1eea5b6-b13d-4011-96ba-fbd93c4351d5` | done | `qa-20261227184041 beta` |
| `18f34c50-ad79-4a58-888b-8bd2d4549b93` | blocked | `qa-20261227184041 alpha` |

Removing them needs a KV write to `tasks:v1` in namespace `kairoi-pulse-preview-PULSE_KV`, or a delete endpoint. QA did not change storage outside the public API.

## Informational observations

- `GET /api/tasks/:id` returns 405 with `Allow: PATCH`. The contract defines no single-task read.
- `PATCH /api/tasks` with `{"id":...,"status":"done"}` returns 405 with `Allow: GET, POST`. Scope allows this form as an alternative. Architecture specifies `PATCH /api/tasks/:id`, which works.
- A PATCH that omits `status` advances the status even when it only sets or clears `blocker`.

## Evidence

| ID | Case | Result | Observed |
| --- | --- | --- | --- |
| QA-00 | Baseline list before QA writes | PASS | 200 {"tasks":[]} |
| QA-01 | GET /api/health status and body | PASS | 200 {"ok":true,"service":"kairoi-pulse","storage":"kv","timestamp":"2026-12-27T18:40:41.561Z"} |
| QA-02 | GET /api/health content-type | PASS | application/json; charset=utf-8 |
| QA-03 | GET /api/health security headers | PASS | all present |
| QA-04 | GET / status and content-type | PASS | 200 text/html; charset=utf-8 |
| QA-05 | GET / security headers | PASS | all present; cache-control=(none) |
| QA-06 | GET / HTML structure: title, add form, status tabs, add and toggle scripts | PASS | all 11 markers present; 8371 chars |
| QA-07 | GET / loads no external scripts, styles, or fonts | PASS | none found |
| QA-08 | Client script uses safe DOM APIs | PASS | textContent used; no unsafe sink |
| QA-09-todo | GET /?status=todo renders filtered UI | PASS | 200 activeTab=true |
| QA-09-in-progress | GET /?status=in-progress renders filtered UI | PASS | 200 activeTab=true |
| QA-09-blocked | GET /?status=blocked renders filtered UI | PASS | 200 activeTab=true |
| QA-09-done | GET /?status=done renders filtered UI | PASS | 200 activeTab=true |
| QA-10 | GET /?status=archived invalid filter | PASS | 400 text/html; charset=utf-8 <!DOCTYPE html> <html lang="en"> <head> <meta charset="utf-8"> <meta name="viewport" content="width=device-width, initial-scale=1"> <title>Kairoi Pulse</title> </head> <body> <main> <h1>Kairoi Pulse</  ... |
| QA-11 | GET /?status=<script> reflected XSS | PASS | 400 rawPayloadPresent=false escaped=true |
| QA-12 | POST /api/tasks creates task with title, owner, blocker | PASS | 201 {"task":{"id":"18f34c50-ad79-4a58-888b-8bd2d4549b93","title":"qa-20261227184041 alpha","owner":"qa-synth-owner-a","status":"todo","blocker":"qa synthetic blocker","createdAt":"2026-12-27T18:40:41.851Z","updatedAt":"2026-12-27T ... |
| QA-13 | POST /api/tasks without blocker trims fields | PASS | 201 {"task":{"id":"f1eea5b6-b13d-4011-96ba-fbd93c4351d5","title":"qa-20261227184041 beta","owner":"qa-synth-owner-b","status":"todo","blocker":null,"createdAt":"2026-12-27T18:40:42.177Z","updatedAt":"2026-12-27T18:40:42.177Z"}} |
| QA-14 | POST /api/tasks accepts synthetic XSS strings as data | PASS | 201 {"task":{"id":"653b3d8c-cedb-45ae-a7db-f318fcee3df1","title":"qa-20261227184041 <script>alert(\"xss\")</script>","owner":"qa<img src=x onerror=alert(1)>","status":"todo","blocker":"\"'><svg/onload=alert(2)>&","createdAt":"2026 ... |
| QA-15 | Created tasks persist and appear in GET /api/tasks | PASS | 200 found=true polls=1 waitedMs=71 count=3 |
| QA-16 | GET /api/tasks lists newest first | PASS | order indices C,B,A=0,1,2 descending=true |
| QA-17 | GET /api/tasks/:id (no single-task read in contract) | INFO | 405 allow=PATCH {"error":{"code":"METHOD_NOT_ALLOWED","message":"Method not allowed. Use PATCH."}} |
| QA-18 | PATCH /api/tasks/:id with {} advances one-click cycle | PASS | todo->in-progress (200), in-progress->blocked (200), blocked->done (200), done->todo (200) |
| QA-19 | PATCH /api/tasks/:id with explicit status | PASS | 200 {"task":{"id":"18f34c50-ad79-4a58-888b-8bd2d4549b93","title":"qa-20261227184041 alpha","owner":"qa-synth-owner-a","status":"blocked","blocker":"qa synthetic blocker","createdAt":"2026-12-27T18:40:41.851Z","updatedAt":"2026-12- ... |
| QA-20 | PATCH /api/tasks/:id sets blocker | PASS (reclassified) | 200 {"task":{"id":"f1eea5b6-b13d-4011-96ba-fbd93c4351d5","title":"qa-20261227184041 beta","owner":"qa-synth-owner-b","status":"in-progress","blocker":"qa synthetic blocker added later","createdAt":"2026-12-27T18:40:42.177Z","updat ... |
| QA-21 | PATCH /api/tasks/:id clears blocker with null | PASS | 200 {"task":{"id":"f1eea5b6-b13d-4011-96ba-fbd93c4351d5","title":"qa-20261227184041 beta","owner":"qa-synth-owner-b","status":"blocked","blocker":null,"createdAt":"2026-12-27T18:40:42.177Z","updatedAt":"2026-12-27T18:40:44.462Z"}} |
| QA-22 | PATCH /api/tasks with task ID in body (scope alternative form) | INFO | 405 {"error":{"code":"METHOD_NOT_ALLOWED","message":"Method not allowed. Use GET, POST."}} |
| QA-23 | GET /api/tasks?status=<status> filters by each status | PASS | todo:200/1 in-progress:200/0 blocked:200/2 done:200/0 |
| QA-24 | GET /api/tasks?status=archived invalid filter | PASS | 400 {"error":{"code":"BAD_REQUEST","message":"Invalid status \"archived\". Expected one of: todo, in-progress, blocked, done."}} |
| QA-25 | GET /?status=blocked server-renders only blocked tasks | PASS (reclassified) | 200 A(blocked)=true B=true |
| QA-26 | GET / escapes stored XSS payloads in title, owner, blocker | PASS | present=true raw=false/false/false escaped=true/true/true |
| QA-27 | GET /api/tasks returns XSS strings as JSON data with JSON content-type | PASS | content-type=application/json; charset=utf-8 verbatim=true |
| QA-28 | POST malformed JSON | PASS | 400 {"error":{"code":"BAD_REQUEST","message":"Request body must be valid JSON."}} |
| QA-29 | POST empty body | PASS | 400 {"error":{"code":"BAD_REQUEST","message":"Request body must be valid JSON."}} |
| QA-30 | POST JSON array body | PASS | 400 {"error":{"code":"BAD_REQUEST","message":"Create payload must be a JSON object."}} |
| QA-31 | POST missing title | PASS | 400 {"error":{"code":"BAD_REQUEST","message":"title is required and must be a string."}} |
| QA-32 | POST missing owner | PASS | 400 {"error":{"code":"BAD_REQUEST","message":"owner is required and must be a string."}} |
| QA-33 | POST empty title | PASS | 400 {"error":{"code":"BAD_REQUEST","message":"title must be between 1 and 140 characters after trimming."}} |
| QA-34 | POST whitespace-only title | PASS | 400 {"error":{"code":"BAD_REQUEST","message":"title must be between 1 and 140 characters after trimming."}} |
| QA-35 | POST empty owner | PASS | 400 {"error":{"code":"BAD_REQUEST","message":"owner must be between 1 and 60 characters after trimming."}} |
| QA-36 | POST non-string title | PASS | 400 {"error":{"code":"BAD_REQUEST","message":"title is required and must be a string."}} |
| QA-37 | POST title 141 chars | PASS | 400 {"error":{"code":"BAD_REQUEST","message":"title must be between 1 and 140 characters after trimming."}} |
| QA-38 | POST owner 61 chars | PASS | 400 {"error":{"code":"BAD_REQUEST","message":"owner must be between 1 and 60 characters after trimming."}} |
| QA-39 | POST blocker 281 chars | PASS | 400 {"error":{"code":"BAD_REQUEST","message":"blocker must be at most 280 characters."}} |
| QA-40 | POST non-string blocker | PASS | 400 {"error":{"code":"BAD_REQUEST","message":"blocker must be a string or null."}} |
| QA-41 | POST body over 8 KiB | PASS | 400 {"error":{"code":"BAD_REQUEST","message":"Request body exceeds the 8 KiB limit."}} |
| QA-42 | POST title 140, owner 60, blocker 280 (max lengths) | PASS | 201 lens=140/60/280 |
| QA-43 | PATCH invalid status enum | PASS | 400 {"error":{"code":"BAD_REQUEST","message":"status must be one of: todo, in-progress, blocked, done."}} |
| QA-44 | PATCH status wrong case | PASS | 400 {"error":{"code":"BAD_REQUEST","message":"status must be one of: todo, in-progress, blocked, done."}} |
| QA-45 | PATCH malformed JSON | PASS | 400 {"error":{"code":"BAD_REQUEST","message":"Request body must be valid JSON."}} |
| QA-46 | PATCH blocker 281 chars | PASS | 400 {"error":{"code":"BAD_REQUEST","message":"blocker must be at most 280 characters."}} |
| QA-47 | PATCH non-existent ID | PASS | 404 {"error":{"code":"NOT_FOUND","message":"Task \"00000000-0000-4000-8000-000000000000\" was not found."}} |
| QA-48 | Rejected PATCH requests leave task unchanged | PASS | status=blocked |
| QA-49 | POST /api/health unsupported method | PASS | 405 {"error":{"code":"METHOD_NOT_ALLOWED","message":"Method not allowed. Use GET."}} allow=GET |
| QA-50 | PUT /api/tasks unsupported method | PASS | 405 {"error":{"code":"METHOD_NOT_ALLOWED","message":"Method not allowed. Use GET, POST."}} allow=GET, POST |
| QA-51 | DELETE /api/tasks unsupported method | PASS | 405 {"error":{"code":"METHOD_NOT_ALLOWED","message":"Method not allowed. Use GET, POST."}} allow=GET, POST |
| QA-52 | DELETE /api/tasks/:id unsupported method | PASS | 405 {"error":{"code":"METHOD_NOT_ALLOWED","message":"Method not allowed. Use PATCH."}} allow=PATCH |
| QA-53 | GET /api/tasks/:id unsupported method | PASS | 405 {"error":{"code":"METHOD_NOT_ALLOWED","message":"Method not allowed. Use PATCH."}} allow=PATCH |
| QA-54 | POST / unsupported method | PASS | 405 {"error":{"code":"METHOD_NOT_ALLOWED","message":"Method not allowed. Use GET."}} allow=GET |
| QA-55 | GET unknown route | PASS | 404 {"error":{"code":"NOT_FOUND","message":"No route for GET /no-such-route."}} |
| QA-56 | GET unknown API route | PASS | 404 {"error":{"code":"NOT_FOUND","message":"No route for GET /api/unknown."}} |
| QA-57 | GET nested unknown task path | PASS | 404 {"error":{"code":"NOT_FOUND","message":"No route for GET /api/tasks/18f34c50-ad79-4a58-888b-8bd2d4549b93/extra."}} |
| QA-58 | Cleanup: synthetic tasks removed, list back to baseline | FAIL | 200 {"tasks":[{"id":"04efb032-d6a1-419d-82e5-88298a31d728","title":"Tqa-20261227184041tttttttttttttttttttttttttttttttttttttttttttttttttttttttttttttttttttttttttttttttttttttttttttttttttttttttttttttttttttttttttt","owner":"ooooooooooo ... |

## Recheck evidence

Command time 2026-12-27 13:41:18 EST.

| Request | Result |
| --- | --- |
| `GET /?status=todo` | 200, tasks `04efb032` and `653b3d8c`, both todo. Matches API. |
| `GET /?status=in-progress` | 200, no tasks, empty-state message. Matches API. |
| `GET /?status=blocked` | 200, tasks `f1eea5b6` and `18f34c50`, both blocked. Matches API. |
| `GET /?status=done` | 200, no tasks, empty-state message. Matches API. |
| `PATCH /api/tasks/f1eea5b6-b13d-4011-96ba-fbd93c4351d5` `{"blocker":"qa synthetic blocker recheck"}` | 200, status `blocked` to `done`, blocker updated. |
