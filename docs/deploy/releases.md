# Release gate ledger

Owner: deploy-bot. Branch: `dry-run/kairoi-pulse`. Never commit this ledger to `main`.

This file tracks each Kairoi Pulse version across environments. A version stays `staged` until QA records a pass. Do not promote a version to prod, and do not swap a live prod domain, without the staging and QA gate recorded here and Johnny Ramondino's explicit approval.

States: `staged`, `qa-passed`, `approved`, `shipped`, `rolled-back`.

## Ledger

| Version / commit SHA | Environment | State | Worker name | Worker version ID | Live URL | KV binding | Health check |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `6b72fb75304cb34c2e00884701a8eaaa8ed6c5f3` | preview | staged | `kairoi-pulse-preview` | `b68fd576-ffec-4995-9c8c-9789b9d322e2` | https://kairoi-pulse-preview.johnny-f67.workers.dev | `PULSE_KV` (free tier), namespace `kairoi-pulse-preview-PULSE_KV` | See health checks below |

## Current preview release

- Product: Kairoi Pulse v1
- Source: `kairoistudios/sales-assistant` branch `dry-run/kairoi-pulse`, commit `6b72fb75304cb34c2e00884701a8eaaa8ed6c5f3`
- Environment: preview
- State: staged. Awaiting QA pass before any promotion.
- Worker name: `kairoi-pulse-preview`
- Worker version ID: `b68fd576-ffec-4995-9c8c-9789b9d322e2` (version number 1, 100% of traffic)
- Deployment ID: `4a48748b-8e77-4790-add3-f75b2945da28`
- Live preview URL: https://kairoi-pulse-preview.johnny-f67.workers.dev
- Version preview URL: https://b68fd576-kairoi-pulse-preview.johnny-f67.workers.dev
- workers.dev subdomain: enabled
- KV binding: `PULSE_KV` -> namespace `kairoi-pulse-preview-PULSE_KV` (free tier). Namespace created for this deploy. Key list was empty after health checks.
- Compatibility date: `2026-12-27`
- Cloudflare account: `johnny@kairoistudios.com`
- Deployed at: 2026-12-27 13:34:38 EST (2026-12-27T18:34:38Z)
- Custom domain: none. Prod domain swap is deferred until Johnny's explicit approval.
- Last known-good version: none yet. This is the first preview version, and it is not QA-passed.

## Health checks

Checked with curl at 2026-12-27 13:34:45 EST (2026-12-27T18:34:45Z) against https://kairoi-pulse-preview.johnny-f67.workers.dev.

| Request | HTTP status | Result |
| --- | --- | --- |
| `GET /api/health` | 200 | `{"ok":true,"service":"kairoi-pulse","storage":"kv","timestamp":"2026-12-27T18:34:45.267Z"}` |
| `GET /` | 200 | HTML, `<title>Kairoi Pulse</title>` |
| `GET /?status=todo` | 200 | HTML, `<title>Kairoi Pulse</title>` |
| `GET /api/tasks` | 200 | `{"tasks":[]}`. This read goes through `PULSE_KV`. |
| `GET /api/tasks?status=done` | 200 | `{"tasks":[]}` |
| `GET /no-such-route` | 404 | `{"error":{"code":"NOT_FOUND","message":"No route for GET /no-such-route."}}` |
| `POST /api/health` | 405 | `{"error":{"code":"METHOD_NOT_ALLOWED","message":"Method not allowed. Use GET."}}` |

`GET /api/health` reports `storage: "kv"` when `PULSE_KV` is bound. It does not read the namespace. `GET /` and `GET /api/tasks` read `tasks:v1`. Both returned 200. No write requests were sent, so no test tasks were left behind.

Security headers observed on these responses: `Content-Security-Policy`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, and `Cache-Control: no-store` on `/api/*`.

## Rollback

This preview version is the first upload of `kairoi-pulse-preview`. There is no earlier Worker version to roll back to. After a later version is deployed, roll preview back to the last known-good version ID recorded in the ledger above.

### wrangler

Run from `workers/kairoi-pulse/` with credentials for `johnny@kairoistudios.com`. Do not put tokens in the repo.

1. List versions and confirm the target version ID:

```bash
npx wrangler versions list --name kairoi-pulse-preview
```

2. Roll back to that version. Replace `<VERSION_ID>` with the last known-good Worker version ID from this ledger:

```bash
npx wrangler rollback <VERSION_ID> --name kairoi-pulse-preview --message "Rollback preview to last known-good version"
```

3. Confirm the live URL is healthy:

```bash
curl -sS -D - https://kairoi-pulse-preview.johnny-f67.workers.dev/api/health
curl -sS -o /dev/null -w "%{http_code}\n" https://kairoi-pulse-preview.johnny-f67.workers.dev/
curl -sS https://kairoi-pulse-preview.johnny-f67.workers.dev/api/tasks
```

Expect `GET /api/health` HTTP 200 with `"ok":true` and `"storage":"kv"`, `GET /` HTTP 200, and `GET /api/tasks` HTTP 200.

4. Update this ledger: set the failed version to `rolled-back`, and record the restored version ID, URL, and health-check time.

Current deployed version, for reference: `b68fd576-ffec-4995-9c8c-9789b9d322e2`.

### Cloudflare API fallback

Use this when wrangler is unavailable. Authenticate with the platform secret settings. Do not commit the token.

1. List versions:

```http
GET /accounts/{account_id}/workers/scripts/kairoi-pulse-preview/versions
```

2. Point 100% of traffic at the last known-good version:

```http
POST /accounts/{account_id}/workers/scripts/kairoi-pulse-preview/deployments
Content-Type: application/json

{
  "strategy": "percentage",
  "versions": [
    { "version_id": "<VERSION_ID>", "percentage": 100 }
  ],
  "annotations": {
    "workers/message": "Rollback preview to last known-good version"
  }
}
```

3. Confirm the deployment serves that version:

```http
GET /accounts/{account_id}/workers/scripts/kairoi-pulse-preview/deployments
```

4. Repeat the curl health checks above, then update this ledger.

Do not delete the Worker or the KV namespace as part of a rollback.
