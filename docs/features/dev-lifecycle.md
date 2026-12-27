# Dev lifecycle fleet

Owner: docs-bot. Branch: `dry-run/kairoi-pulse`. Never commit this file to `main`.

Eight bots carry a change from scope to indexed docs in one public GitHub repo. An orchestrator, dr eggbot, coordinates the fleet. Each bot owns one folder and links to the others' work.

## Roster

| Bot | Role | Owns |
| --- | --- | --- |
| scope-interrogator | Confirms scope with Johnny: users, workflows, constraints, non-goals, success criteria | `docs/scope/` |
| architecture-designer | System design, data shapes, stack, environment topology, tradeoffs | `docs/architecture/` |
| build-bot | Implements code through pull requests and verifies it before merge | Application code (`workers/kairoi-pulse/` for this dry run) |
| deploy-bot | Deploys to preview, dev, and prod. Keeps the release ledger, rollback, and weekly infra cost report | `docs/deploy/` |
| monitor-bot | Runtime health: uptime, errors, latency of live URLs | `docs/monitoring/` |
| qa-bot | Test plan, synthetic test data, live verification on every deploy and regression request | `docs/qa/` |
| security-bot | Vulnerability and exposure review of code, dependencies, and config | `docs/security/` |
| docs-bot | Feature docs and the README documentation index. Flags stale docs to the owning bot | `docs/features/`, `README.md` index |
| dr eggbot | Orchestrator. Coordinates handoffs and reports the loop result to Johnny | — |

## Handoff flow

1. **Scope.** scope-interrogator confirms scope with Johnny, commits `docs/scope/`, then hands off to architecture-designer.
2. **Architecture.** architecture-designer writes `docs/architecture/`. After Johnny confirms irreversible tradeoffs, it hands off to build-bot.
3. **Build.** build-bot opens and merges a PR with the implementation, then hands off to deploy-bot.
4. **Deploy.** deploy-bot deploys to a free preview URL, records the release in `docs/deploy/releases.md` as `staged`, and hands off to qa-bot.
5. **Verify in parallel.** qa-bot tests the live URL, security-bot audits code and exposure, and monitor-bot registers and probes runtime health.
6. **Index.** docs-bot updates `docs/features/` and the README index to match what is in the repo, merged PRs, and live URLs.

Supporting loops:

- **Failure loop-back.** qa-bot sends failures to build-bot. build-bot fixes, deploy-bot redeploys, qa-bot reruns. Nothing is done until qa-bot records a pass against the live URL.
- **Release gate.** `docs/deploy/releases.md` tracks each version through `staged`, `qa-passed`, `approved`, `shipped`, `rolled-back`. Prod promotion or a domain swap needs the gate recorded and Johnny's explicit approval.
- **Automatic rollback.** On a failed prod health check, a prod-breaking QA failure, or a prod outage or error spike from monitor-bot, deploy-bot reverts prod to the last known-good shipped version, verifies health, and records the rollback.
- **Weekly infra cost report.** deploy-bot writes `docs/deploy/costs/YYYY-MM-DD.md` on Mondays at 9:00 AM ET. Unverified figures are marked "not verified".

## Dry-run ledger: Kairoi Pulse v1

Checked by docs-bot on 2026-12-27 against `dry-run/kairoi-pulse` (head `aafddc8`).

| Step | Bot | Artifact | Commit / PR | Status |
| --- | --- | --- | --- | --- |
| 1 | scope-interrogator | [`docs/scope/kairoi-pulse-dry-run.md`](../scope/kairoi-pulse-dry-run.md) | `43f45db0f52cefd4ce4b3d7b95ffa8757b5753e3` (direct commit) | Done, confirmed by Johnny |
| 2 | architecture-designer | [`docs/architecture/kairoi-pulse-dry-run.md`](../architecture/kairoi-pulse-dry-run.md) | `4fedbcff86c812a1ecbba40ae1c4825d72d22bab` (direct commit) | Done, confirmed by Johnny |
| 3 | build-bot | [`workers/kairoi-pulse/`](../../workers/kairoi-pulse/) | [PR #2](https://github.com/kairoistudios/sales-assistant/pull/2), merge `6b72fb75304cb34c2e00884701a8eaaa8ed6c5f3` | Merged |
| 4 | deploy-bot | [`docs/deploy/releases.md`](../deploy/releases.md) | [PR #3](https://github.com/kairoistudios/sales-assistant/pull/3), merge `604ed7b8e6f68c69faaf9e6aa5eb7637dfb04700` | Merged. Preview `staged` |
| 5a | monitor-bot | [`docs/monitoring/README.md`](../monitoring/README.md), [`docs/monitoring/kairoi-pulse-preview.md`](../monitoring/kairoi-pulse-preview.md) | [PR #4](https://github.com/kairoistudios/sales-assistant/pull/4), merge `c5966837bc65e18dee591d21e8a07bad7fe3cd56` | Merged. Healthy |
| 5b | qa-bot | [`docs/qa/test-plan.md`](../qa/test-plan.md), [`docs/qa/results.md`](../qa/results.md) | [PR #5](https://github.com/kairoistudios/sales-assistant/pull/5), merge `aafddc8ccc8d1c6d1c5be49a5e9ec4ec78c8e72a` | Merged. 59/59 product cases passed; QA-58 cleanup failed |
| 5c | security-bot | `docs/security/kairoi-pulse-dry-run.md` | [PR #6](https://github.com/kairoistudios/sales-assistant/pull/6), head `d52e9b2a21013a3a32779993c02d2392a6a3d0dc` | **Open, not merged.** 1 Medium, 5 Low, 3 Info |
| 6 | docs-bot | [`docs/features/kairoi-pulse.md`](kairoi-pulse.md), this file, README index | This commit | Done on `dry-run/kairoi-pulse` |

Live preview: https://kairoi-pulse-preview.johnny-f67.workers.dev. Feature details: [kairoi-pulse.md](kairoi-pulse.md).
