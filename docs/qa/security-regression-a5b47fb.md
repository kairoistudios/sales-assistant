# Kairoi Pulse v1 preview security regression, PR #7

Owner: qa-bot. Branch: `dry-run/kairoi-pulse`. Never commit these results to `main`.

## Run

| Field | Value |
| --- | --- |
| Environment | preview (ledger state `staged`) |
| Live URL | https://kairoi-pulse-preview.johnny-f67.workers.dev |
| Repository | `kairoistudios/sales-assistant` |
| Branch | `dry-run/kairoi-pulse` |
| Deployed code commit | `a5b47fb598ceb41b6805140b97e0e94c38420e1a` (PR #7) |
| Worker | `kairoi-pulse-preview` |
| Worker version ID | `7b2096bd-2e25-435a-a68d-fa59058e24dc` |
| Deployment ID | `63d7bf67-b274-44ec-8ebb-42c17993ddfe` |
| Bindings | `PULSE_KV` (`kairoi-pulse-preview-PULSE_KV`) and `WRITE_LIMITER` (`ratelimit`, namespace_id `1001`, 30 req/60s) |
| Run start | 2026-12-27 13:58:08 EST (2026-12-27T18:58:08Z) |
| Run end | 2026-12-27 13:58:12 EST (2026-12-27T18:58:12Z) |
| Follow-up count read | 2026-12-27 13:58:53 EST (2026-12-27T18:58:53Z) |
| Data | Synthetic only. No PII. No secrets. |
| Script | Local verification script `verify-a5b47fb.mjs`. Evidence in the run log for this QA pass. Not committed as part of this note. |
| Source of expected behavior | security-bot regression order of 8 checks, PR #7 diff and source at `a5b47fb`, and the audit text on the unmerged PR #6 head `cursor/docs-security-kairoi-pulse-dry-run-dbc1` because `docs/security/` is not on `dry-run/kairoi-pulse`. |

`WRITE_LIMITER` runs in `index.ts` on `POST /api/tasks` and on `PATCH /api/tasks/:id` after the method is accepted and before `readJsonBody`, field validation, and the store write. An invalid JSON body therefore still counts as a write attempt and can return 429 without creating a task. Task cap is `MAX_TASKS = 200` in `store.ts`. Cap rejection is 429 `TOO_MANY_REQUESTS` with message `Task limit of ${maxTasks} reached.` Rate-limit rejection is 429 `TOO_MANY_REQUESTS` with message `Too many requests. Try again later.` and header `Retry-After: 60`.

## Summary

Recorded rows: 47. Passed: 43. Failed: 3. Not verified: 1.

The 3 failed rows are one finding. Oversized bodies are rejected with HTTP 400 and code `BAD_REQUEST`, but the message is `Payload too large`, not `Request body exceeds the 8 KiB limit.` security-bot check 2 asked for that exact older message.

Product defects that block the security patch: none observed beyond that message mismatch.

| Item | Status | Evidence |
| --- | --- | --- |
| Check 1. Security headers | PASS | CSP exact, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer` on `GET /`, `GET /api/health`, `GET /api/tasks`, 404, and 405. `Cache-Control: no-store` on the `/api/*` responses checked, including API 404 and API 405. `GET /` had no `Cache-Control`. |
| Check 2. 8 KiB body cap | FAIL on exact message. Size rejection itself passed. | 8,192-byte invalid body returned 400 `Request body must be valid JSON.` and was not rejected for size. 8,193-byte body and chunked bodies over 8,192 bytes returned 400 `{"error":{"code":"BAD_REQUEST","message":"Payload too large"}}`. Expected text from the order was `Request body exceeds the 8 KiB limit.` |
| Check 3. Validation 400s | PASS | Malformed JSON, missing title, missing owner, title >140, owner >60, blocker >280, and invalid PATCH status each returned 400 `BAD_REQUEST` with the prior messages. Stored count unchanged across those rejects. |
| Check 4. KP-02 Content-Type | PASS | `POST /api/tasks` with `Content-Type: text/plain` returned 415 `UNSUPPORTED_MEDIA_TYPE` and did not create a task. Missing Content-Type also 415. `PATCH` with `text/plain` returned 415 and left status unchanged. `application/json; charset=utf-8` still created a task with 201. |
| Check 5. KP-04 malformed task id | PASS | `PATCH /api/tasks/%E0%A4%A` and `GET /api/tasks/%E0%A4%A` returned 400 `{"error":{"code":"BAD_REQUEST","message":"Malformed task id."}}`. Not 500. No stack trace. |
| Check 6. Escaping | PASS | Stored XSS fixture remained entity-escaped on `GET /`. No raw `<script>alert`. No raw `<img src=x onerror`. `GET /?status=<script>alert(1)</script>` returned 400 HTML with `&lt;script&gt;alert(1)&lt;/script&gt;` and no raw payload. |
| Check 7. KP-01 rate limit | PASS with caveat | A burst of 40 invalid `POST /api/tasks` bodies, run last, returned 429 twice. Body `{"error":{"code":"TOO_MANY_REQUESTS","message":"Too many requests. Try again later."}}`. Header `Retry-After: 60`. Stored count stayed 6 before and after the burst. A following invalid PATCH returned 429. Reads after the burst stayed 200. Caveat below. |
| Check 7. KP-01 task cap | NOT VERIFIED on live preview | Cap is 200. Live stored count was 6. Filling to 200 was not attempted, to avoid polluting preview KV and spending the daily KV write quota. |
| Check 8. Method allowlists and 404 | PASS | Unsupported methods returned 405 with `Allow`. Unknown paths and `/.env`, `/.git/config`, `/.dev.vars` returned 404 JSON `NOT_FOUND`. |
| KP-01 | Rate limit observed live. Task-cap exhaustion not verified live. | See check 7. Source at `a5b47fb` sets cap 200 and maps cap and limiter rejection to 429. Unit test in PR #7 covers a small in-memory cap of 2 and does not grow the store. That unit test was not rerun here. No CI check runs were recorded on PR head `8e5e1b961c09fa36b7129fef906807b3cde66a54` or merge `a5b47fb`. |
| KP-02 | PASS | 415 without creating or changing a task. Charset JSON accepted. |
| KP-03 | PASS on live oversize rejection, including chunked body without a client Content-Length. | Live response is 400 size rejection. Streaming abort before later chunks is an internal behavior. It is covered by the PR #7 unit test named for KP-03. That internal abort was not observed from HTTP. |
| KP-04 | PASS | 400 `Malformed task id.` on malformed percent-encoding. |
| KP-05 | NOT VERIFIED live as a corrupt-record read | Public write paths cannot store a non-enum status. Live `GET /` returned 200 with the current synthetic store. The corrupt-status drop is in PR #7 source and its unit test. It was not injected into preview KV. |
| KP-08 | PASS by source inspection | `workers/kairoi-pulse/.gitignore` at `a5b47fb` contains `.dev.vars` and `.env*`. Recursive tree at that commit lists no tracked `.dev.vars` and no tracked Worker `.env` file. Root `.env.example` is tracked and is unrelated placeholders noted by the audit. |
| Functional smoke | PASS | Health 200 `storage: "kv"`. UI 200 HTML. `GET /api/tasks` 200. Valid POST 201. Valid PATCH 200 to `in-progress`. |

## Rate-limit caveat

Burst statuses, request index 1 through 40:

`400` x 36, then `429`, `400`, `429`, `400`.

The first 429 was burst request 37. Burst request 38 returned 400 `Request body must be valid JSON.` Burst request 39 returned 429. Burst request 40 returned 400. The invalid PATCH immediately after the burst returned 429.

So the limiter did return 429 for excess write attempts, and it did not reject every later request in that same short burst. Cloudflare's rate-limit binding can be approximate. This run does not prove a hard lockout of every request after the first 429. It does prove 429 with `Retry-After: 60` occurred, and that the stored task count did not grow during the burst.

Earlier checks in the same run also sent write-method requests. The limiter runs before body validation, so those invalid POSTs counted as write attempts for the limiter without writing KV. The burst was last so a 429 window would not hide earlier checks. The whole script finished in about 3.2 seconds, inside one 60-second window.

## Failures and repro

One finding, three recorded rows. Oversized body rejection uses a new message.

Expected by security-bot check 2: HTTP 400 and message `Request body exceeds the 8 KiB limit.`

Observed on live preview at commit `a5b47fb598ceb41b6805140b97e0e94c38420e1a`:

- 8,193-byte body: HTTP 400 `{"error":{"code":"BAD_REQUEST","message":"Payload too large"}}`
- chunked HTTP/1.1 body of 9,000 bytes: HTTP 400 `{"error":{"code":"BAD_REQUEST","message":"Payload too large"}}`
- chunked HTTP/1.1 body of 8,193 bytes: HTTP 400 `{"error":{"code":"BAD_REQUEST","message":"Payload too large"}}`

PR #7 source changed both oversize messages from `Request body exceeds the 8 KiB limit.` to `Payload too large`. The status and error code still match a size rejection. The exact text requested by the regression order does not match.

Minimal repro for the 8,193-byte body with Content-Length:

```bash
python3 -c 'import sys; sys.stdout.buffer.write(b"{not-json" + b"x"*(8193-len(b"{not-json")))' > /tmp/qa-8193.bin
wc -c /tmp/qa-8193.bin
# expect 8193
curl -sS -D - -X POST 'https://kairoi-pulse-preview.johnny-f67.workers.dev/api/tasks' \
  -H 'Content-Type: application/json' \
  --data-binary @/tmp/qa-8193.bin
# HTTP 400
# {"error":{"code":"BAD_REQUEST","message":"Payload too large"}}
```

Chunked repro used HTTP/1.1 with `Transfer-Encoding: chunked` and no `Content-Length`, ALPN `http/1.1`. A normal curl upload with a known file size sends `Content-Length` and does not prove the chunked path. The chunked request in this run was a raw TLS HTTP/1.1 write.

8,192-byte invalid body was not a failure:

```bash
python3 -c 'import sys; sys.stdout.buffer.write(b"{not-json" + b"x"*(8192-len(b"{not-json")))' > /tmp/qa-8192.bin
wc -c /tmp/qa-8192.bin
# expect 8192
curl -sS -X POST 'https://kairoi-pulse-preview.johnny-f67.workers.dev/api/tasks' \
  -H 'Content-Type: application/json' \
  --data-binary @/tmp/qa-8192.bin
# HTTP 400
# {"error":{"code":"BAD_REQUEST","message":"Request body must be valid JSON."}}
```

## Not verified live

- Task-cap exhaustion. Cap is 200. Live stored count after this run was 6. not verified on live preview (cap is 200; avoided exhausting KV quota).
- KP-05 corrupt stored status. Public API cannot write a non-enum status. not verified on live preview.
- KP-03 cancel of unread stream chunks after the 8 KiB cap. Live HTTP shows the oversize rejection only. not verified from the response whether later chunks were left unread.
- PR #7 unit tests were not rerun in this QA pass. GitHub check runs on PR head `8e5e1b961c09fa36b7129fef906807b3cde66a54` and on merge commit `a5b47fb598ceb41b6805140b97e0e94c38420e1a` returned total_count 0.

## Preview KV state

Baseline before this run, 2026-12-27 13:57:12 EST: 4 synthetic tasks.

After the run, 2026-12-27 13:58:12 EST: 6 synthetic tasks.

Follow-up read, 2026-12-27 13:58:53 EST: 6 synthetic tasks.

This run created 2 synthetic tasks. No delete route exists in v1, so they remain.

| ID | Status | Title |
| --- | --- | --- |
| `3866f0be-42bc-4eec-9efb-5fc7ded357da` | in-progress | `qa-sec-20261227185808 alpha` |
| `17fd3394-0c07-427e-b82e-beb648f6016e` | todo | `qa-sec-20261227185808 charset` |

The 4 earlier synthetic tasks from the v1 QA run remain, including the stored XSS fixture `653b3d8c-cedb-45ae-a7db-f318fcee3df1`.

Rate-limit burst and rejected writes did not add tasks. Count before burst was 6. Count after burst was 6.

## Evidence

| ID | Case | Result | Observed |
| --- | --- | --- | --- |
| SM-01 | GET /api/health | PASS | 200 {"ok":true,"service":"kairoi-pulse","storage":"kv"} |
| SM-02 | GET / UI | PASS | 200 text/html; charset=utf-8, title and add form present |
| SM-03 | GET /api/tasks | PASS | 200, count 4 at start of scored reads after baseline |
| SM-04 | POST valid JSON | PASS | 201 id `3866f0be-42bc-4eec-9efb-5fc7ded357da` status todo |
| SM-05 | Created task listed | PASS | 200 found=true count=5 |
| SM-06 | PATCH explicit status | PASS | 200 status in-progress |
| KP02-POS | POST application/json; charset=utf-8 | PASS | 201 title `qa-sec-20261227185808 charset` |
| HDR-GET-ROOT | GET / headers | PASS | CSP exact, nosniff, DENY, no-referrer, cache-control absent |
| HDR-HEALTH | GET /api/health headers | PASS | CSP exact, nosniff, DENY, no-referrer, Cache-Control no-store |
| HDR-TASKS | GET /api/tasks headers | PASS | CSP exact, nosniff, DENY, no-referrer, Cache-Control no-store |
| HDR-404 | GET unknown path headers | PASS | 404 JSON, CSP exact, nosniff, DENY, no-referrer |
| HDR-405 | POST / headers | PASS | 405 Allow GET, CSP exact |
| HDR-API-404 | GET /api/unknown-qa headers | PASS | 404, Cache-Control no-store, security headers present |
| HDR-API-405 | POST /api/health headers | PASS | 405 Allow GET, Cache-Control no-store |
| CAP-8192 | 8192-byte invalid body | PASS | 400 Request body must be valid JSON. |
| CAP-8193 | 8193-byte body exact old message | FAIL | 400 BAD_REQUEST message "Payload too large" |
| CAP-CHUNKED | chunked body over 8192 exact old message | FAIL | 400 HTTP/1.1 message "Payload too large" |
| CAP-CHUNKED-8193 | chunked 8193-byte body exact old message | FAIL | 400 BAD_REQUEST message "Payload too large" |
| VAL-MALFORMED | POST malformed JSON | PASS | 400 Request body must be valid JSON. |
| VAL-MISSING-TITLE | POST missing title | PASS | 400 title is required and must be a string. |
| VAL-MISSING-OWNER | POST missing owner | PASS | 400 owner is required and must be a string. |
| VAL-TITLE-141 | POST title 141 | PASS | 400 title must be between 1 and 140 characters after trimming. |
| VAL-OWNER-61 | POST owner 61 | PASS | 400 owner must be between 1 and 60 characters after trimming. |
| VAL-BLOCKER-281 | POST blocker 281 | PASS | 400 blocker must be at most 280 characters. |
| VAL-PATCH-STATUS | PATCH invalid status | PASS | 400 status must be one of: todo, in-progress, blocked, done. Status unchanged. |
| VAL-NO-CREATE | Validation rejects did not create tasks | PASS | before=6 after=6 |
| KP02-TEXTPLAIN | POST text/plain | PASS | 415 UNSUPPORTED_MEDIA_TYPE, count unchanged, no new title |
| KP02-MISSING-CT | POST missing Content-Type | PASS | 415 UNSUPPORTED_MEDIA_TYPE, count unchanged |
| KP02-PATCH-TEXTPLAIN | PATCH text/plain | PASS | 415, status unchanged |
| KP04-PATCH | PATCH malformed percent id | PASS | 400 Malformed task id. |
| KP04-GET | GET malformed percent id | PASS | 400 Malformed task id. |
| XSS-STORED | Stored XSS on GET / | PASS | escaped script and img entities, no raw script alert |
| XSS-REFLECTED | Reflected status query | PASS | 400 HTML escaped entities, raw payload false |
| METH-HEALTH-POST | POST /api/health | PASS | 405 Allow GET |
| METH-TASKS-PUT | PUT /api/tasks | PASS | 405 Allow GET, POST |
| METH-TASKS-DELETE | DELETE /api/tasks | PASS | 405 Allow GET, POST |
| METH-ROOT-POST | POST / | PASS | 405 Allow GET |
| METH-TASKID-DELETE | DELETE /api/tasks/:id | PASS | 405 Allow PATCH |
| METH-TASKID-GET | GET /api/tasks/:id | PASS | 405 Allow PATCH |
| NF-UNKNOWN | GET /no-such-route | PASS | 404 JSON NOT_FOUND |
| NF-API | GET /api/unknown | PASS | 404 JSON NOT_FOUND |
| NF-DOTENV | GET /.env | PASS | 404 JSON NOT_FOUND |
| NF-GIT | GET /.git/config | PASS | 404 JSON NOT_FOUND |
| NF-DEVVARS | GET /.dev.vars | PASS | 404 JSON NOT_FOUND |
| RL-BURST | 40 invalid POST writes last | PASS with caveat | 2 responses 429 TOO_MANY_REQUESTS Retry-After 60. Count stayed 6. Later requests in the same burst returned 400 again. |
| RL-PATCH-AFTER | invalid PATCH after burst | PASS | 429 Too many requests. Try again later. Retry-After 60 |
| CAP-TASKS-LIVE | live task-cap exhaustion | NOT VERIFIED | stored count 6. cap is 200. live exhaustion not attempted |

## Verdict

security-bot checks 1, 3, 4, 5, 6, and 8 passed on the live preview. Check 2 rejects oversized bodies with 400, including chunked bodies, but fails the exact message text in the order. Check 7 rate limiting returned 429 without growing the store, with the caveat that rejection was not continuous after the first 429. Live task-cap exhaustion is not verified.

Do not treat this run as a clean close of every security regression item until the message mismatch is accepted or corrected, and until task-cap exhaustion is either tested safely or left marked not verified.
