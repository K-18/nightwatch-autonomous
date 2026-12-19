# Nightwatch Autonomous — `src/` Architecture Map

Total active modules in `src/`: **78** (0 dead/unused files — unified via `src/nightshift-cli.js`, `src/dashboard.js`, and `src/capability-mesh.js`).

## Core Execution Spine
- **`nightshift-cli.js`** — Single-spine overnight orchestrator (Omega workflow, 3-Tier Night Crew, async CI gate, SHA-256 receipts)
- **`omega-native-engine.js`** — Native `@future-agi/omega-core`, `@future-agi/omega-memory` (BM25), and `@future-agi/omega-workflow-graph-provider` runtime
- **`multi-file-patcher.js`** & **`autonomous-diagnoser.js`** — Isolated `git worktree` atomic multi-file patcher & zero-hardcode diagnoser
- **`autonomous-pr-engine.js`** & **`night-crew-tiers.js`** — 3-Tier Night Crew (Flaky Tests, Dependency Watch, Docs Drift) wired to real GitHub PR creation
- **`pull-the-plug.js`** — Hard-kill `SIGKILL` crash recovery with SHA-256 checkpoint integrity
- **`async-ci-gate.js`** — Non-blocking local test gate & async GitHub Actions Check Runs poller
- **`dashboard.js`** & **`observatory.html`** — Live Observatory v4 API & UI
- **`capability-mesh.js`** — 5-Layer Capability Mesh uniting all Pre-Flight, Radar, Execution, Canary/Chaos, and Handover/Audit subsystems
