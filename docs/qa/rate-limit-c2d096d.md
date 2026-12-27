# Kairoi Pulse v1 preview rate-limit verification, PR #11

Owner: qa-bot. Branch: `dry-run/kairoi-pulse`. Never commit this report to `main`.

## Run metadata

| Field | Value |
| --- | --- |
| Environment | preview (ledger state `staged`) |
| Live URL | https://kairoi-pulse-preview.johnny-f67.workers.dev |
| Deployed code commit | `c2d096d03086871197afbb32e46b6b68d21a2acb` (PR #11) |
| Worker | `kairoi-pulse-preview` |
| Worker version ID | `b6ad0b41-8357-470c-bf56-57be707303fa` (v3) |
| Deployment ID | `83305be7-8788-47df-a5d4-3110527d9647` |
| Bindings | `PULSE_KV`, `WRITE_LIMITER` (`ratelimit`, namespace `1001`, 30 requests per 60 s) |
| Prescribed run start | 2026-12-27 14:08:27 EST (2026-12-27T19:08:27Z) |
| Prescribed run end | 2026-12-27 14:08:29 EST (2026-12-27T19:08:29Z) |
| Diagnostic rerun | 2026-12-27 14:09:58 EST (2026-12-27T19:09:58Z) |
| Diagnostic continuity run | 2026-12-27 14:11:12 EST (2026-12-27T19:11:12Z) |
| Script | `/workspace/qa-pulse/verify-c2d096d.mjs` (local evidence, not committed) |
| Data | Synthetic only. Every write attempt used an invalid body, so no task was created. |

## Verdict

FAIL. The prescribed 40-request burst returned no 429. Both PATCH requests right after the burst returned 400, not 429.

The limiter does reject later. In two diagnostic runs after the window expired, the first 429 came at write 59 and at write 61. After that first 429, every later write returned 429, including both PATCHes. The v2 leak, where a 400 followed a 429, did not recur once 429 started.

Checks: 14. Passed: 9. Failed: 5.

## What PR #11 changed

Read from the PR #11 diff and `workers/kairoi-pulse/src/index.ts` at `c2d096d0` on `dry-run/kairoi-pulse`.

- `enforceWriteRateLimit` calls `WRITE_LIMITER` first. If the binding returns `success: false`, the response is 429. If the binding allows the write, the code no longer returns. It always runs the per-isolate sliding window next, 30 writes per 60 s.
- The rate-limit key is `CF-Connecting-IP` only. `X-Forwarded-For` is ignored. A request without `CF-Connecting-IP` uses the key `anonymous`.
- The per-isolate map is capped at 2048 keys. Expired keys are pruned, and the oldest key is evicted when a new key arrives at the cap.
- The limiter runs on `POST /api/tasks` and `PATCH /api/tasks/:id` before the body is read. An invalid body still counts as a write attempt.
- `PATCH /api/tasks/%E0%A4%A` fails in `matchTaskId` before the limiter runs, so it does not count as a write attempt.
- 429 body is `{"error":{"code":"TOO_MANY_REQUESTS","message":"Too many requests. Try again later."}}` with `Retry-After: 60`.

## Prescribed run results

| ID | Check | Expected | Result | Observed |
| --- | --- | --- | --- | --- |
| BASE-HEALTH | `GET /api/health` | 200, `storage: "kv"` | PASS | 200 `{"ok":true,"service":"kairoi-pulse","storage":"kv","timestamp":"2026-12-27T19:08:28.127Z"}` |
| BASE-ROOT | `GET /` | 200 HTML with security headers | PASS | 200 `text/html; charset=utf-8`. CSP, `nosniff`, `DENY`, `no-referrer` present. |
| BASE-TASKS | `GET /api/tasks` | 200 task list | PASS | 200, 6 tasks. `Cache-Control: no-store`. |
| REG-415 | `POST /api/tasks`, `Content-Type: text/plain` | 415 `UNSUPPORTED_MEDIA_TYPE` | PASS | 415 `{"error":{"code":"UNSUPPORTED_MEDIA_TYPE","message":"Content-Type must be application/json."}}` |
| REG-KP04 | `PATCH /api/tasks/%E0%A4%A` | 400 `Malformed task id.` | PASS | 400 `{"error":{"code":"BAD_REQUEST","message":"Malformed task id."}}`. No stack trace. |
| REG-8193 | `POST /api/tasks`, 8,193-byte body | 400 `Payload too large` | PASS | 400 `{"error":{"code":"BAD_REQUEST","message":"Payload too large"}}` |
| RL-BURST-429 | 40 sequential invalid `POST /api/tasks` | 429 appears in the burst | FAIL | All 40 returned 400 `Request body must be valid JSON.` No 429. |
| RL-CONTINUOUS | 429 stays continuous after the first 429 | zero non-429 responses after the first 429 | FAIL | No 429 occurred, so continuity could not be shown in this burst. |
| RL-429-SHAPE | 429 shape | `Retry-After: 60`, `TOO_MANY_REQUESTS` | FAIL | No 429 response in the burst. |
| RL-ONLY-400-429 | Burst statuses are only 400 or 429 | no other status | PASS | 40 responses of 400. |
| RL-PATCH-1 | PATCH nonexistent id, first after burst | 429 | FAIL | 400 `{"error":{"code":"BAD_REQUEST","message":"Request body must be valid JSON."}}`, no `Retry-After`. |
| RL-PATCH-2 | PATCH nonexistent id, second after burst | 429 | FAIL | 400 `{"error":{"code":"BAD_REQUEST","message":"Request body must be valid JSON."}}`, no `Retry-After`. |
| READ-AFTER | `GET /api/health`, `GET /`, `GET /api/tasks` after the burst | 200 each | PASS | 200, 200, 200. |
| KV-UNCHANGED | Stored task count and ids | unchanged | PASS | 6 before, 6 after. Same 6 ids. |

READ-AFTER is one row covering three reads.

Security headers on `GET /` and `GET /api/tasks` were confirmed with `curl -D -` at 2026-12-27 14:09 EST, because the script logged a template literal instead of the header comparison. The script's pass condition still required the headers to match.

## Burst sequence, prescribed run

Burst requests 1 through 40, in order:

`400` x 40.

Every burst response body was `{"error":{"code":"BAD_REQUEST","message":"Request body must be valid JSON."}}`. No burst response had a `Retry-After` header.

PATCH `/api/tasks/00000000-0000-4000-8000-000000000000` after the burst:

1. 400 `{"error":{"code":"BAD_REQUEST","message":"Request body must be valid JSON."}}`
2. 400 `{"error":{"code":"BAD_REQUEST","message":"Request body must be valid JSON."}}`

Write attempts counted by the limiter before the burst ended: the `text/plain` POST, the 8,193-byte POST, and 40 burst POSTs, 42 in total. The malformed-id PATCH did not count. The two PATCHes after the burst made 44 counted writes with no 429.

The burst took 769 ms. The whole prescribed run took about 1.2 s, inside one 60 s window.

## Why 40 writes did not reach 429

The `cf-ray` suffix alternated on every sequential request in all three runs. In the prescribed run the suffixes were `ad11-IAD` and `1972-IAD`. Odd requests carried one suffix and even requests carried the other.

In the continuity run, each suffix group returned 400 for its first 30 writes and 429 from its 31st write. Odd requests 1 through 59 were 400, and odd request 61 was 429. Even requests 2 through 60 were 400, and even request 62 was 429.

Inference: sequential requests from this client alternate between two Worker isolates. The PR #11 guard counts per isolate, so each isolate allows 30 writes. A single client then gets about 60 writes per window before 429. `WRITE_LIMITER` did not reject any write before the per-isolate counters filled. The suffix is not proof of isolate identity. The 30-per-suffix count is the evidence.

On v2, the same 40-request burst reached 429 at request 37, with leaks back to 400. On v3, 40 requests did not reach 429 at all.

## Diagnostic runs

Both diagnostic runs used invalid bodies only and started after the prior 60 s window had expired. They are not part of the prescribed check count.

### Rerun, 14:09:58 EST

- 40 invalid POSTs: all 400.
- 2 invalid PATCHes: both 400.
- Continued invalid POSTs: 41 through 58 returned 400. Requests 59, 60, and 61 returned 429 with `Retry-After: 60` and `{"error":{"code":"TOO_MANY_REQUESTS","message":"Too many requests. Try again later."}}`.
- Stored count 6 before and 6 after.

### Continuity run, 14:11:12 EST

- 75 invalid POSTs, then 2 invalid PATCHes.
- Requests 1 through 60 returned 400.
- Requests 61 through 75 returned 429, `Retry-After: 60`.
- PATCH 1 and PATCH 2 after request 75 both returned 429, `Retry-After: 60`.
- Non-429 responses after the first 429: 0.
- Reads after: `GET /api/health` 200, `GET /` 200, `GET /api/tasks` 200.
- Stored count 6 before and 6 after.

## Preview KV

| Point | Task count |
| --- | --- |
| Before prescribed run | 6 |
| After prescribed run | 6 |
| After diagnostic runs | 6 |

Task ids before and after, unchanged:

- `17fd3394-0c07-427e-b82e-beb648f6016e`
- `3866f0be-42bc-4eec-9efb-5fc7ded357da`
- `04efb032-d6a1-419d-82e5-88298a31d728`
- `653b3d8c-cedb-45ae-a7db-f318fcee3df1`
- `f1eea5b6-b13d-4011-96ba-fbd93c4351d5`
- `18f34c50-ad79-4a58-888b-8bd2d4549b93`

## Failure and repro

Failing URL: https://kairoi-pulse-preview.johnny-f67.workers.dev/api/tasks

Expected: within 40 sequential invalid `POST /api/tasks` requests, later requests return 429 `TOO_MANY_REQUESTS` with `Retry-After: 60`, and the two PATCHes right after return 429.

Observed: 40 of 40 returned 400. Both PATCHes returned 400.

Minimal repro, run after at least 60 s with no writes from the same client:

```bash
B=https://kairoi-pulse-preview.johnny-f67.workers.dev
for i in $(seq 1 40); do
  curl -sS -o /dev/null -w "%{http_code} " -X POST "$B/api/tasks" \
    -H 'Content-Type: application/json' --data '{'
done; echo
for i in 1 2; do
  curl -sS -w " %{http_code}\n" -X PATCH "$B/api/tasks/00000000-0000-4000-8000-000000000000" \
    -H 'Content-Type: application/json' --data '{'
done
```

Observed with Node `fetch` on 2026-12-27 at 14:08:28 EST: forty `400` responses, then two PATCH `400` responses. The curl loop above is the equivalent request sequence and was not itself executed.

## Not verified

- The 200-task cap was not exercised. Filling preview KV to 200 was not attempted.
- The 2048-key map cap and `X-Forwarded-For` handling are covered by PR #11 unit tests only. They were not observable from the live HTTP responses in this run.
