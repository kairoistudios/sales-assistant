# Kairoi Pulse v1 QA test plan

Owner: qa-bot. Branch: `dry-run/kairoi-pulse`. Never commit this plan to `main`.

Sources:

- Scope: `docs/scope/kairoi-pulse-dry-run.md`
- Architecture: `docs/architecture/kairoi-pulse-dry-run.md`
- Release ledger: `docs/deploy/releases.md`

Target: preview Worker `kairoi-pulse-preview` at https://kairoi-pulse-preview.johnny-f67.workers.dev, deployed code commit `6b72fb75304cb34c2e00884701a8eaaa8ed6c5f3`, Worker version `b68fd576-ffec-4995-9c8c-9789b9d322e2`.

## Method

Every case drives the live URL over HTTP and asserts observable responses: status, headers, JSON fields, and rendered HTML. Results are in `docs/qa/results.md`.

Reads after writes poll `GET /api/tasks` for up to 75 seconds, because architecture notes KV eventual consistency of about 60 seconds.

## Synthetic test data

All data is synthetic. No secrets and no real user PII.

| Name | title | owner | blocker |
| --- | --- | --- | --- |
| A | `qa-<run> alpha` | `qa-synth-owner-a` | `qa synthetic blocker` |
| B | `  qa-<run> beta  ` (surrounding spaces) | `  qa-synth-owner-b  ` | omitted |
| C (XSS) | `qa-<run> <script>alert("xss")</script>` | `qa<img src=x onerror=alert(1)>` | `"'><svg/onload=alert(2)>&` |
| D (max lengths) | 140 chars starting `Tqa-<run>` | 60 chars of `o` | 280 chars of `b` |

`<run>` is a UTC timestamp prefix, for example `qa-20261227184041`.

## Test cases

| ID | Case | Expected | Source |
| --- | --- | --- | --- |
| QA-00 | Baseline `GET /api/tasks` before writes | 200, record existing tasks | QA hygiene |
| QA-01 | `GET /api/health` body | 200, `ok: true`, `service: "kairoi-pulse"`, `storage: "kv"`, ISO timestamp | Architecture 1, 3 |
| QA-02 | `GET /api/health` content type | `application/json; charset=utf-8` | Architecture 3 |
| QA-03 | `GET /api/health` security headers | CSP as architecture, `nosniff`, `DENY`, `no-referrer`, `no-store` | Architecture 6 |
| QA-04 | `GET /` status and content type | 200 `text/html; charset=utf-8` | Architecture 3 |
| QA-05 | `GET /` security headers | CSP, `nosniff`, `DENY`, `no-referrer` | Architecture 6 |
| QA-06 | `GET /` structure | Title, add-task form with title, owner, blocker fields and maxlength, five status tabs, POST and PATCH scripts | Scope 2, architecture 2 |
| QA-07 | `GET /` external assets | No external scripts, styles, or fonts | Architecture 2 |
| QA-08 | Client DOM writes | `textContent` used, no `innerHTML` or other HTML sinks | Architecture 6 |
| QA-09 | `GET /?status=` for each of the four statuses | 200, matching tab marked `aria-current="page"` | Scope 2.1 |
| QA-10 | `GET /?status=archived` | 400 HTML error page | Architecture 3 |
| QA-11 | `GET /?status=<script>alert(1)</script>` | 400, payload escaped | Architecture 6 |
| QA-12 | `POST /api/tasks` with A | 201, UUID id, status `todo`, blocker kept, ISO timestamps | Scope 2.2 |
| QA-13 | `POST /api/tasks` with B, no blocker | 201, fields trimmed, `blocker: null` | Architecture 1 |
| QA-14 | `POST /api/tasks` with C | 201, strings stored verbatim | Architecture 6 |
| QA-15 | Persistence | Created tasks appear in `GET /api/tasks` with identical fields | Architecture 4 |
| QA-16 | Ordering | Newest first | Architecture 3 |
| QA-18 | `PATCH /api/tasks/:id` with `{}` four times | `todo` to `in-progress` to `blocked` to `done` to `todo` | Scope 2.3, architecture 1 |
| QA-19 | `PATCH` with explicit `status` | 200, status set, persisted, `updatedAt` advances | Architecture 3 |
| QA-20 | `PATCH` with only `blocker` | 200, blocker set and persisted. Status advances one cycle step, because architecture says an omitted `status` advances the cycle | Architecture 1 |
| QA-21 | `PATCH` with `blocker: null` | 200, blocker cleared | Architecture 1 |
| QA-23 | `GET /api/tasks?status=` for each status | 200, only tasks of that status, same set as the unfiltered list | Scope 2.1 |
| QA-24 | `GET /api/tasks?status=archived` | 400 `BAD_REQUEST` | Architecture 3 |
| QA-25 | `GET /?status=` for each status with stored tasks | Server-rendered list equals the API list for that status | Scope 2.1 |
| QA-26 | `GET /` with C stored | Task rendered, no raw payload, escaped entities present | Architecture 6 |
| QA-27 | `GET /api/tasks` with C stored | JSON content type, verbatim strings, `nosniff` | Architecture 6 |
| QA-28 | POST malformed JSON | 400 `BAD_REQUEST` | Architecture 3 |
| QA-29 | POST empty body | 400 `BAD_REQUEST` | Architecture 3 |
| QA-30 | POST JSON array | 400 `BAD_REQUEST` | Architecture 3 |
| QA-31 | POST missing title | 400 `BAD_REQUEST` | Architecture 1 |
| QA-32 | POST missing owner | 400 `BAD_REQUEST` | Architecture 1 |
| QA-33 | POST empty title | 400 `BAD_REQUEST` | Architecture 1 |
| QA-34 | POST whitespace-only title | 400 `BAD_REQUEST` | Architecture 1 |
| QA-35 | POST empty owner | 400 `BAD_REQUEST` | Architecture 1 |
| QA-36 | POST non-string title | 400 `BAD_REQUEST` | Architecture 1 |
| QA-37 | POST title of 141 chars | 400 `BAD_REQUEST` | Architecture 6 |
| QA-38 | POST owner of 61 chars | 400 `BAD_REQUEST` | Architecture 6 |
| QA-39 | POST blocker of 281 chars | 400 `BAD_REQUEST` | Architecture 6 |
| QA-40 | POST non-string blocker | 400 `BAD_REQUEST` | Architecture 1 |
| QA-41 | POST body over 8 KiB | 400 `BAD_REQUEST` | Architecture 6 |
| QA-42 | POST D at max lengths | 201, lengths preserved | Architecture 6 |
| QA-43 | PATCH invalid status `archived` | 400 `BAD_REQUEST` | Architecture 6 |
| QA-44 | PATCH status `Done` | 400 `BAD_REQUEST` | Architecture 6 |
| QA-45 | PATCH malformed JSON | 400 `BAD_REQUEST` | Architecture 3 |
| QA-46 | PATCH blocker of 281 chars | 400 `BAD_REQUEST` | Architecture 6 |
| QA-47 | PATCH unknown ID | 404 `NOT_FOUND` | Architecture 3 |
| QA-48 | Task unchanged after rejected PATCH requests | Status unchanged | Architecture 3 |
| QA-49 | `POST /api/health` | 405 `METHOD_NOT_ALLOWED`, `Allow: GET` | Architecture 3 |
| QA-50 | `PUT /api/tasks` | 405 | Architecture 3 |
| QA-51 | `DELETE /api/tasks` | 405 | Architecture 3 |
| QA-52 | `DELETE /api/tasks/:id` | 405, `Allow: PATCH` | Architecture 3 |
| QA-53 | `GET /api/tasks/:id` | 405, `Allow: PATCH` | Architecture 3 |
| QA-54 | `POST /` | 405 | Architecture 3 |
| QA-55 | `GET /no-such-route` | 404 `NOT_FOUND` | Architecture 3 |
| QA-56 | `GET /api/unknown` | 404 `NOT_FOUND` | Architecture 3 |
| QA-57 | `GET /api/tasks/:id/extra` | 404 `NOT_FOUND` | Architecture 3 |
| QA-58 | Cleanup | Delete every synthetic task, then `GET /api/tasks` equals baseline | QA hygiene |

## Informational checks

These record behavior. They do not count toward pass or fail.

| ID | Case | Note |
| --- | --- | --- |
| QA-17 | `GET /api/tasks/:id` | The contract has no single-task read. Recorded under QA-53. |
| QA-22 | `PATCH /api/tasks` with the ID in the body | Scope lists this as an alternative to `PATCH /api/tasks/:id`. Architecture specifies only the `:id` form. |

## Delete and cleanup

Scope section 6 lists deleting tasks as not required for v1. The API exposes no delete. QA-58 therefore depends on a delete path that the contract does not promise. When cleanup cannot run through the API, results record the leftover synthetic tasks by ID.
