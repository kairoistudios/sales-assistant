# Kairoi Pulse — Scope (v1 Hello-World Dry Run)

- **Status:** Confirmed by Johnny Ramondino (2026-12-27)
- **Owner:** scope-interrogator
- **Repository:** `kairoistudios/sales-assistant`
- **Branch:** `dry-run/kairoi-pulse` (isolated dry-run branch; never commit to `main`)

## 1. Problem & Target Users

Kairoi Pulse is a tiny internal web tool for a small studio team (5–15 people) to track active tasks, owners, statuses, and daily blockers without needing a heavy project management suite.

## 2. Core Workflows (v1)

1. **View & filter tasks:** Anyone on the team opens the web page and sees current tasks grouped or filterable by status: `todo`, `in-progress`, `blocked`, `done`.
2. **Add a task:** Create a new task with a title, an owner, and an optional blocker note.
3. **One-click status toggle:** Update a task's status in a single click.

## 3. Technical & Delivery Constraints (v1 Dry Run)

- **Runtime & deployment:** Single Cloudflare Worker deployed to a preview URL only on the `johnny@kairoistudios.com` Cloudflare account (no custom domain yet).
- **Interfaces:** Serves both a clean HTML UI and a small JSON REST API:
  - `GET /api/health`
  - `GET /api/tasks`
  - `POST /api/tasks`
  - `PATCH /api/tasks/:id` (or `PATCH /api/tasks` with task ID)
- **Storage:** Simple in-memory or Cloudflare KV storage.
- **Privacy & security:** Zero user login and zero PII. Use strictly synthetic test data. Never commit secrets, tokens, credentials, or real user data to the public repository.

## 4. Non-Goals (v1)

- User authentication or role-based access control
- Email or Slack notifications
- File uploads or attachments
- Multi-tenant workspaces
- Custom domain / production domain swap

## 5. Success Criteria

1. Live Cloudflare Worker preview URL responds cleanly on `GET /api/health` and task endpoints (`GET`, `POST`, `PATCH`).
2. HTML UI renders tasks grouped/filterable by status, adds tasks with owner + optional blocker note, and toggles status in one click.
3. Full 8-bot dev-lifecycle loop completes on branch `dry-run/kairoi-pulse`:
   - `scope-interrogator`: confirmed scope committed at `docs/scope/kairoi-pulse-dry-run.md`
   - `architecture-designer`: system design committed in `docs/architecture/`
   - `build-bot`: Worker implementation and verification committed on `dry-run/kairoi-pulse`
   - `deploy-bot`: deployed to Cloudflare Workers preview URL, logged in `docs/deploy/releases.md` with rollback procedure
   - `qa-bot`: synthetic test data and live preview URL verification recorded in `docs/qa/`
   - `security-bot`: vulnerability/exposure check recorded in `docs/security/` plus regression order to `qa-bot`
   - `monitor-bot`: preview URL health registered and verified in `docs/monitoring/`
   - `docs-bot`: full flow, roster, handoffs, and dry run indexed in `docs/features/` and `README.md` on `dry-run/kairoi-pulse`

## 6. Interrogation Notes & Pre-Approved Dry-Run Defaults

Questions normally pinned down before a production build, recorded here with confirmed dry-run defaults:

1. **In-memory vs. Cloudflare KV persistence:** Either is accepted for v1 dry run; `architecture-designer` selects the cleanest option and documents the cold-start persistence tradeoff.
2. **Editing blocker notes or deleting tasks:** Not required for v1 core workflows (add + one-click status toggle are required).
3. **Unauthenticated public preview URL:** Accepted strictly for this hello-world dry run using synthetic data only (no real client or team PII).
