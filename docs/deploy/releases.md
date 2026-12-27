# Release gate ledger

Owner: deploy-bot. Branch: `dry-run/kairoi-pulse`. Never commit this ledger to `main`.

This file tracks each Kairoi Pulse version across environments. A version stays `staged` until QA records a pass. Do not promote a version to prod, and do not swap a live prod domain, without the staging and QA gate recorded here and Johnny Ramondino's explicit approval.

States: `staged`, `qa-passed`, `approved`, `shipped`, `rolled-back`.

## Ledger

| Version / commit SHA | Environment | State | Worker name | Worker version ID | Live URL | Bindings | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `6b72fb75304cb34c2e00884701a8eaaa8ed6c5f3` | preview | staged | `kairoi-pulse-preview` | `b68fd576-ffec-4995-9c8c-9789b9d322e2` | https://kairoi-pulse-preview.johnny-f67.workers.dev | `PULSE_KV` (free tier), namespace `kairoi-pulse-preview-PULSE_KV` | QA PR #5 passed 59/59 product cases (QA-58 cleanup failed: 4 synthetic tasks remained in KV); kept `staged` per QA recommendation. Superseded on preview by security patch `a5b47fb598ceb41b6805140b97e0e94c38420e1a`. Rollback target for the current preview. |
| `a5b47fb598ceb41b6805140b97e0e94c38420e1a` | preview | staged | `kairoi-pulse-preview` | `7b2096bd-2e25-435a-a68d-fa59058e24dc` | https://kairoi-pulse-preview.johnny-f67.workers.dev | `PULSE_KV` + `WRITE_LIMITER` | PR #7 security patch (KP-01..KP-05, KP-08). Current preview. Awaiting QA and security regression verification before any promotion. |

## Previous preview release

- Source: commit `6b72fb75304cb34c2e00884701a8eaaa8ed6c5f3`
- Environment: preview
- State: staged. QA PR #5 passed 59/59 product cases (QA-58 cleanup failed: 4 synthetic tasks remained in KV); kept `staged` per QA recommendation. Superseded by security patch `a5b47fb598ceb41b6805140b97e0e94c38420e1a`.
- Worker name: `kairoi-pulse-preview`
- Worker version ID: `b68fd576-ffec-4995-9c8c-9789b9d322e2` (version number 1)
- Deployment ID: `4a48748b-8e77-4790-add3-f75b2945da28`
- Live preview URL at the time: https://kairoi-pulse-preview.johnny-f67.workers.dev
- KV binding: `PULSE_KV` -> namespace `kairoi-pulse-preview-PULSE_KV` (`917f032a9b554e4eadecdddabc32ca97`, free tier)
- Deployed at: 2026-12-27 13:34:38 EST (2026-12-27T18:34:38Z)

## Current preview release

- Product: Kairoi Pulse v1 security patch
- Source: `kairoistudios/sales-assistant` branch `dry-run/kairoi-pulse`, commit `a5b47fb598ceb41b6805140b97e0e94c38420e1a` (PR #7, KP-01..KP-05, KP-08)
- Environment: preview
- State: staged. Awaiting QA and security regression verification before any promotion.
- Worker name: `kairoi-pulse-preview`
- Worker version ID: `7b2096bd-2e25-435a-a68d-fa59058e24dc` (version number 2, 100% of traffic)
- Deployment ID: `63d7bf67-b274-44ec-8ebb-42c17993ddfe`
- Live preview URL: https://kairoi-pulse-preview.johnny-f67.workers.dev
- Version preview URL: https://7b2096bd-kairoi-pulse-preview.johnny-f67.workers.dev
- workers.dev subdomain: enabled
- KV binding: `PULSE_KV` -> namespace `kairoi-pulse-preview-PULSE_KV` (`917f032a9b554e4eadecdddabc32ca97`, free tier, reused)
- Rate limit binding: `WRITE_LIMITER` -> `ratelimit`, `namespace_id` `1001`, `simple.limit` 30, `simple.period` 60
- Compatibility date: `2026-12-27`
- Cloudflare account: `johnny@kairoistudios.com`
- Deployed at: 2026-12-27 13:52:28 EST (2026-12-27T18:52:28Z)
- Custom domain: none. Prod domain swap is deferred until Johnny's explicit approval.
- Rollback target: `b68fd576-ffec-4995-9c8c-9789b9d322e2` (commit `6b72fb75304cb34c2e00884701a8eaaa8ed6c5f3`)

Bindings were verified on version `7b2096bd-2e25-435a-a68d-fa59058e24dc` through the Versions API and `workers_diagram`. The current deployment `63d7bf67-b274-44ec-8ebb-42c17993ddfe` serves that version at 100%.

## Health checks

Checked with curl at 2026-12-27 13:52:41 EST (2026-12-27T18:52:41Z) against https://kairoi-pulse-preview.johnny-f67.workers.dev.

| Request | HTTP status | Result |
| --- | --- | --- |
| `GET /api/health` | 200 | `{"ok":true,"service":"kairoi-pulse","storage":"kv","timestamp":"2026-12-27T18:52:41.217Z"}` |
| `GET /` | 200 | HTML, `<title>Kairoi Pulse</title>` |
| `GET /api/tasks` | 200 | `{"tasks":[...]}`, 4 existing QA tasks. This read goes through `PULSE_KV`. |
| `GET /api/tasks/%E0%A4%A` | 400 | `{"error":{"code":"BAD_REQUEST","message":"Malformed task id."}}` |
| `POST /api/tasks` with `Content-Type: text/plain` and body `hi` | 415 | `{"error":{"code":"UNSUPPORTED_MEDIA_TYPE","message":"Content-Type must be application/json."}}` |
| `GET /no-such-route` | 404 | `{"error":{"code":"NOT_FOUND","message":"No route for GET /no-such-route."}}` |
| `POST /api/health` | 405 | `{"error":{"code":"METHOD_NOT_ALLOWED","message":"Method not allowed. Use GET."}}` |

The rejected `text/plain` POST wrote nothing. KV key `tasks:v1` still held the same 4 QA tasks afterward, and none of them had title `hi`.

Security headers observed on these responses: `Content-Security-Policy`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, and `Cache-Control: no-store` on `/api/*`.

## Rollback

Roll the current preview back to Worker version `b68fd576-ffec-4995-9c8c-9789b9d322e2` (commit `6b72fb75304cb34c2e00884701a8eaaa8ed6c5f3`) if the security-patch preview fails health checks or QA.

### wrangler

Run from `workers/kairoi-pulse/` with credentials for `johnny@kairoistudios.com`. Do not put tokens in the repo.

1. List versions and confirm the target version ID:

```bash
npx wrangler versions list --name kairoi-pulse-preview
```

2. Roll back to the previous preview version:

```bash
npx wrangler rollback b68fd576-ffec-4995-9c8c-9789b9d322e2 --name kairoi-pulse-preview --message "Rollback preview to 6b72fb75"
```

3. Confirm the live URL is healthy:

```bash
curl -sS -D - https://kairoi-pulse-preview.johnny-f67.workers.dev/api/health
curl -sS -o /dev/null -w "%{http_code}\n" https://kairoi-pulse-preview.johnny-f67.workers.dev/
curl -sS https://kairoi-pulse-preview.johnny-f67.workers.dev/api/tasks
```

Expect `GET /api/health` HTTP 200 with `"ok":true` and `"storage":"kv"`, `GET /` HTTP 200, and `GET /api/tasks` HTTP 200.

4. Update this ledger: set `a5b47fb598ceb41b6805140b97e0e94c38420e1a` to `rolled-back`, and record the restored version ID `b68fd576-ffec-4995-9c8c-9789b9d322e2`, URL, and health-check time.

### Cloudflare API fallback

Use this when wrangler is unavailable. Authenticate with the platform secret settings. Do not commit the token.

1. List versions:

```http
GET /accounts/{account_id}/workers/scripts/kairoi-pulse-preview/versions
```

2. Point 100% of traffic at `b68fd576-ffec-4995-9c8c-9789b9d322e2`:

```http
POST /accounts/{account_id}/workers/scripts/kairoi-pulse-preview/deployments
Content-Type: application/json

{
  "strategy": "percentage",
  "versions": [
    { "version_id": "b68fd576-ffec-4995-9c8c-9789b9d322e2", "percentage": 100 }
  ],
  "annotations": {
    "workers/message": "Rollback preview to 6b72fb75"
  }
}
```

3. Confirm the deployment serves that version:

```http
GET /accounts/{account_id}/workers/scripts/kairoi-pulse-preview/deployments
```

4. Repeat the curl health checks above, then update this ledger.

Do not delete the Worker or the KV namespace as part of a rollback.
