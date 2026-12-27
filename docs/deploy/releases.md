# Release gate ledger

Owner: deploy-bot. Branch: `dry-run/kairoi-pulse`. Never commit this ledger to `main`.

This file tracks each Kairoi Pulse version across environments. A version stays `staged` until QA records a pass. Do not promote a version to prod, and do not swap a live prod domain, without the staging and QA gate recorded here and Johnny Ramondino's explicit approval.

States: `staged`, `qa-passed`, `approved`, `shipped`, `rolled-back`.

## Ledger

| Version / commit SHA | Environment | State | Worker name | Worker version ID | Live URL | Bindings | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `6b72fb75304cb34c2e00884701a8eaaa8ed6c5f3` | preview | staged | `kairoi-pulse-preview` | `b68fd576-ffec-4995-9c8c-9789b9d322e2` | https://kairoi-pulse-preview.johnny-f67.workers.dev | `PULSE_KV` (free tier), namespace `kairoi-pulse-preview-PULSE_KV` | v1. Superseded on preview by later versions. |
| `a5b47fb598ceb41b6805140b97e0e94c38420e1a` | preview | staged | `kairoi-pulse-preview` | `7b2096bd-2e25-435a-a68d-fa59058e24dc` | https://kairoi-pulse-preview.johnny-f67.workers.dev | `PULSE_KV` + `WRITE_LIMITER` | v2, PR #7 security patch. QA PR #10: 43/47 passed, 3 message-mismatch failures, 1 not verified live. KP-01 still open in security verification. Superseded by PR #11 `c2d096d03086871197afbb32e46b6b68d21a2acb`. Rollback target for v3. |
| `c2d096d03086871197afbb32e46b6b68d21a2acb` | preview | staged | `kairoi-pulse-preview` | `b6ad0b41-8357-470c-bf56-57be707303fa` | https://kairoi-pulse-preview.johnny-f67.workers.dev | `PULSE_KV` + `WRITE_LIMITER` | v3, PR #11 KP-01 write rate-limit follow-up. Current preview. Awaiting QA pass before any promotion. |

## Previous preview releases

### v1

- Source: commit `6b72fb75304cb34c2e00884701a8eaaa8ed6c5f3`
- Environment: preview
- State: staged
- Worker name: `kairoi-pulse-preview`
- Worker version ID: `b68fd576-ffec-4995-9c8c-9789b9d322e2` (version number 1)
- Deployment ID: `4a48748b-8e77-4790-add3-f75b2945da28`
- KV binding: `PULSE_KV` -> namespace `kairoi-pulse-preview-PULSE_KV` (`917f032a9b554e4eadecdddabc32ca97`, free tier)
- Deployed at: 2026-12-27 13:34:38 EST (2026-12-27T18:34:38Z)

### v2

- Source: commit `a5b47fb598ceb41b6805140b97e0e94c38420e1a` (PR #7)
- Environment: preview
- State: staged. QA PR #10: 43/47 passed, 3 message-mismatch failures, 1 not verified live. KP-01 still open in security verification. Superseded by PR #11 `c2d096d03086871197afbb32e46b6b68d21a2acb`. Rollback target for v3.
- Worker name: `kairoi-pulse-preview`
- Worker version ID: `7b2096bd-2e25-435a-a68d-fa59058e24dc` (version number 2)
- Deployment ID: `63d7bf67-b274-44ec-8ebb-42c17993ddfe`
- Bindings: `PULSE_KV` -> `917f032a9b554e4eadecdddabc32ca97`; `WRITE_LIMITER` -> `ratelimit`, namespace `1001`, limit 30, period 60
- Deployed at: 2026-12-27 13:52:28 EST (2026-12-27T18:52:28Z)

## Current preview release

- Product: Kairoi Pulse KP-01 write rate-limit follow-up
- Source: `kairoistudios/sales-assistant` branch `dry-run/kairoi-pulse`, commit `c2d096d03086871197afbb32e46b6b68d21a2acb` (PR #11)
- Environment: preview
- State: staged. Awaiting QA pass before any promotion.
- Worker name: `kairoi-pulse-preview`
- Worker version ID: `b6ad0b41-8357-470c-bf56-57be707303fa` (version number 3, 100% of traffic)
- Deployment ID: `83305be7-8788-47df-a5d4-3110527d9647`
- Live preview URL: https://kairoi-pulse-preview.johnny-f67.workers.dev
- workers.dev subdomain: enabled
- KV binding: `PULSE_KV` -> namespace `kairoi-pulse-preview-PULSE_KV` (`917f032a9b554e4eadecdddabc32ca97`, free tier, reused)
- Rate limit binding: `WRITE_LIMITER` -> `ratelimit`, `namespace_id` `1001`, `simple.limit` 30, `simple.period` 60
- Compatibility date: `2026-12-27`
- Cloudflare account: `johnny@kairoistudios.com`
- Deployed at: 2026-12-27 14:04:37 EST (2026-12-27T19:04:37Z)
- Custom domain: none. Prod domain swap is deferred until Johnny's explicit approval.
- Rollback target: `7b2096bd-2e25-435a-a68d-fa59058e24dc` (commit `a5b47fb598ceb41b6805140b97e0e94c38420e1a`)

Both bindings were verified on version `b6ad0b41-8357-470c-bf56-57be707303fa` through the Versions API. Deployment `83305be7-8788-47df-a5d4-3110527d9647` serves that version at 100%.

## Health checks

Checked with curl at 2026-12-27 14:04:44 EST (2026-12-27T19:04:44Z) against https://kairoi-pulse-preview.johnny-f67.workers.dev.

| Request | HTTP status | Result |
| --- | --- | --- |
| `GET /api/health` | 200 | `{"ok":true,"service":"kairoi-pulse","storage":"kv","timestamp":"2026-12-27T19:04:44.739Z"}` |
| `GET /` | 200 | HTML, `<title>Kairoi Pulse</title>` |
| `GET /api/tasks` | 200 | `{"tasks":[...]}`, 6 existing tasks. This read goes through `PULSE_KV`. |
| `GET /api/tasks/%E0%A4%A` | 400 | `{"error":{"code":"BAD_REQUEST","message":"Malformed task id."}}` |
| `POST /api/tasks` with `Content-Type: text/plain` and body `hi` | 415 | `{"error":{"code":"UNSUPPORTED_MEDIA_TYPE","message":"Content-Type must be application/json."}}` |
| `GET /no-such-route` | 404 | `{"error":{"code":"NOT_FOUND","message":"No route for GET /no-such-route."}}` |
| `POST /api/health` | 405 | `{"error":{"code":"METHOD_NOT_ALLOWED","message":"Method not allowed. Use GET."}}` |

The rejected `text/plain` POST wrote nothing. KV key `tasks:v1` held the same 6 task IDs before and after the checks, and none had title `hi`.

No 429 burst was sent from this deploy. Live 429 burst verification is left to security-bot and qa-bot.

## Rollback

Roll the current preview back to Worker version `7b2096bd-2e25-435a-a68d-fa59058e24dc` (commit `a5b47fb598ceb41b6805140b97e0e94c38420e1a`) if the KP-01 follow-up preview fails health checks or QA.

### wrangler

Run from `workers/kairoi-pulse/` with credentials for `johnny@kairoistudios.com`. Do not put tokens in the repo.

1. List versions and confirm the target version ID:

```bash
npx wrangler versions list --name kairoi-pulse-preview
```

2. Roll back to the v2 preview version:

```bash
npx wrangler rollback 7b2096bd-2e25-435a-a68d-fa59058e24dc --name kairoi-pulse-preview --message "Rollback preview to a5b47fb5"
```

3. Confirm the live URL is healthy:

```bash
curl -sS -D - https://kairoi-pulse-preview.johnny-f67.workers.dev/api/health
curl -sS -o /dev/null -w "%{http_code}\n" https://kairoi-pulse-preview.johnny-f67.workers.dev/
curl -sS https://kairoi-pulse-preview.johnny-f67.workers.dev/api/tasks
```

Expect `GET /api/health` HTTP 200 with `"ok":true` and `"storage":"kv"`, `GET /` HTTP 200, and `GET /api/tasks` HTTP 200.

4. Update this ledger: set `c2d096d03086871197afbb32e46b6b68d21a2acb` to `rolled-back`, and record the restored version ID `7b2096bd-2e25-435a-a68d-fa59058e24dc`, URL, and health-check time.

### Cloudflare API fallback

Use this when wrangler is unavailable. Authenticate with the platform secret settings. Do not commit the token.

1. List versions:

```http
GET /accounts/{account_id}/workers/scripts/kairoi-pulse-preview/versions
```

2. Point 100% of traffic at `7b2096bd-2e25-435a-a68d-fa59058e24dc`:

```http
POST /accounts/{account_id}/workers/scripts/kairoi-pulse-preview/deployments
Content-Type: application/json

{
  "strategy": "percentage",
  "versions": [
    { "version_id": "7b2096bd-2e25-435a-a68d-fa59058e24dc", "percentage": 100 }
  ],
  "annotations": {
    "workers/message": "Rollback preview to a5b47fb5"
  }
}
```

3. Confirm the deployment serves that version:

```http
GET /accounts/{account_id}/workers/scripts/kairoi-pulse-preview/deployments
```

4. Repeat the curl health checks above, then update this ledger.

Do not delete the Worker or the KV namespace as part of a rollback.
