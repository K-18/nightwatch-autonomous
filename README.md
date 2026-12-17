# NightWatch — Autonomous Repository Steward

NightWatch is an autonomous Node.js repository steward engineered for unattended **6-hour shifts**, safety-first patch verification, and auditable morning handovers.

## Canonical Commands
* **Run Full Test Suite:** `npm test`
* **Run Dry-Run Demo (Unified CLI + Reports):** `npm run demo`
* **Run Offline Live Patch Demo (Real File Fix + Surgical Diff):** `npm run demo:live`
* **Run 6-Hour Shift Entrypoint:** `npm run shift:6h`

## Key Modules
* `src/run-nightwatch.js` — Canonical unified CLI entrypoint (`--dry-run`, `--target`, `--max-tasks`, `--json`)
* `src/preflight.js` — Pre-flight environment/git/quota checks & live `STATUS.md` heartbeat
* `src/live-demo-patch.js` — Offline deterministic patcher & surgical diff verifier
* `src/six-hour-guard.js` — 6-hour budget window, checkpointing, and consecutive-failure circuit breaker
* `src/hotspot-radar.js`, `src/prefetch-worktree.js`, `src/quota-pacer.js` — Fragility ranking, warm staging, and adaptive quota pacing
* `src/foolproof-pipeline.js` & `src/competition-runner.js` — Trust audits, memory hygiene, blast-radius budgets, provenance cards, and signed SHA-256 run manifests
