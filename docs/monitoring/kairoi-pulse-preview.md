# Kairoi Pulse preview monitoring

Owner: monitor-bot. Branch: `dry-run/kairoi-pulse`. Never commit this file to `main`.

Registration and initial health summary for the Kairoi Pulse v1 preview Worker. This is a monitoring record, not a release-gate decision. The release ledger remains `docs/deploy/releases.md`.

## Registration

| Field | Value |
| --- | --- |
| Product | Kairoi Pulse v1 |
| Repo | `kairoistudios/sales-assistant` |
| Branch | `dry-run/kairoi-pulse` |
| Environment | preview |
| Release state | staged |
| Deployed code commit | `6b72fb75304cb34c2e00884701a8eaaa8ed6c5f3` |
| Worker | `kairoi-pulse-preview` |
| Worker version ID | `b68fd576-ffec-4995-9c8c-9789b9d322e2` |
| Deployment ID | `4a48748b-8e77-4790-add3-f75b2945da28` |
| Live preview URL | https://kairoi-pulse-preview.johnny-f67.workers.dev |
| Health endpoint | https://kairoi-pulse-preview.johnny-f67.workers.dev/api/health |
| Status | healthy |

## Live probes

Checked with curl at 2026-12-27 13:39:23 EST (2026-12-27T18:39:23Z). Three GET requests to each path. Times below are milliseconds.

| Path | HTTP status | TTFB min / avg / max (ms) | Total min / avg / max (ms) | Samples TTFB (ms) | Samples total (ms) |
| --- | --- | --- | --- | --- | --- |
| `GET /` | 200, 200, 200 | 84.679 / 116.455 / 166.634 | 84.820 / 116.605 / 166.796 | 166.634, 98.051, 84.679 | 166.796, 98.200, 84.820 |
| `GET /api/health` | 200, 200, 200 | 76.213 / 80.200 / 87.148 | 76.291 / 80.307 / 87.294 | 76.213, 87.148, 77.239 | 76.291, 87.294, 77.337 |

`GET /` returned HTML with `<title>Kairoi Pulse</title>` on all three requests.

`GET /api/health` bodies:

1. `{"ok":true,"service":"kairoi-pulse","storage":"kv","timestamp":"2026-12-27T18:39:23.577Z"}`
2. `{"ok":true,"service":"kairoi-pulse","storage":"kv","timestamp":"2026-12-27T18:39:23.671Z"}`
3. `{"ok":true,"service":"kairoi-pulse","storage":"kv","timestamp":"2026-12-27T18:39:23.757Z"}`

No non-200 response, unexpected body, error spike, or severe latency regression was observed. There is no earlier preview baseline, so latency is recorded as the initial baseline rather than compared with a prior deploy.

## Cloudflare verification

Verified through the Cloudflare API.

- Worker `kairoi-pulse-preview` exists. Created 2026-12-27 13:34:38 EST (2026-12-27T18:34:38Z). Handler: `fetch`. workers.dev subdomain enabled.
- Active deployment `4a48748b-8e77-4790-add3-f75b2945da28` serves version `b68fd576-ffec-4995-9c8c-9789b9d322e2` at 100% of traffic. Version number 1. Version annotation tag: `6b72fb75304cb34c2e00884701a8eaaa8ed6c5f3`.
- Workers analytics (`workersInvocationsAdaptive`), hour starting 2026-12-27 13:00 EST (2026-12-27T18:00:00Z), queried after the live probes: 11 requests, 0 errors, status `success` only, 0 subrequests.
- Analytics quantiles for that hour, as returned: cpuTimeP50 1160, cpuTimeP99 2660, durationP50 0.00116, durationP99 0.011821875, wallTimeP50 5157, wallTimeP99 94575. Units are the API's native units and were not independently converted.
- Runtime logs: not verified. Script settings report `observability: null` and `logpush: false`. A Workers Observability events query for `kairoi-pulse-preview` over the prior 3 hours returned 0 events, and an unfiltered events query over the prior 6 hours also returned 0 events. No log stream was available to inspect.

## Notes

- `docs/monitoring/` did not exist on `dry-run/kairoi-pulse` before this registration. Existing docs folders were `docs/architecture/`, `docs/deploy/`, and `docs/scope/`.
- No secrets, tokens, credentials, or raw user PII are recorded here.
