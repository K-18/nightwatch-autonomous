# NightWatch Autonomous — Core Engine Verification

Every runtime claim below is cryptographically bound into the 35-leaf SHA-256 Merkle seal (`docs/SHIFT_6H_MERKLE_SEAL.json`) and verifiable offline with zero API keys via `npm run verify:cleanroom`.

---

## 1. Omega — Durable Execution Kernel
* **Protocols:** `omega-durable-task-journal-record/v0`, `omega-workflow-tool-node-journal-step/v1`, `omega-handoff-receipt/v0`
* **Crash-Resume Invariant:** Cycle #2 injected `SIGKILL` is caught via tool-journal idempotency refusal and rolled back automatically without duplicate side effects.
* **Memory & Promotion:** `omega-inmemory-with-atomic-snapshot` triage + `omega-simulatePromotion` preflight + circuit-breaker (`CLOSED`).
* **Verify:** `npm run verify:tri-engine` and `npm run verify:chaos`

## 2. SonarCloud — Automated Quality Gate
* **Live Gate:** `GATE=OK` | `0` Open Issues | `A/A/A` (Reliability, Security, Maintainability) | `0` Security Hotspots across `32,732` NCLOC.
* **Gate-Flip Receipt:** Verified `ERROR -> OK` PR gate transition with `SARIF 2.1.0` export and live API receipt (`docs/SONARCLOUD_LIVE_PROOF.json`).
* **Enforced Rules:** `S3516`, `S2819`, `docker:S6470`, and `< 1.5%` new-code duplication enforced before freeze.
* **Verify:** `npm run verify:sonar-deep`

## 3. Tirion — Isolated Worktree Execution & Secret Hygiene
* **Sandboxed Repair:** Autonomous patches execute exclusively inside isolated git worktrees (`src/tirion-runner.js`) guarded by `evaluateBlastRadius` (4/4 unseeded attack vectors blocked).
* **Repair Proof:** `tirion-cli` executed multi-file fixes in an isolated worktree and flipped `PR#2` (`ERROR -> OK`) with `testSealIntact=true`.
* **Secret Scanning:** `tirion-secrets` scans every cycle (`0` findings) alongside `tirionRepoProfile` caching.
* **Verify:** `npm run verify:tirion-deep`
## 4. Unified 9-Crew Autonomous Mission Control
* **Config Drift Checker (`src/config-drift-checker.js`):** Cross-verifies `Dockerfile`, `docker-compose.yml`, GitHub Actions Node version, port parity, non-root `USER`, `HEALTHCHECK`, and `sonar-project.properties`.
* **Alert Triage Desk (`src/alert-triage-desk.js`):** Normalizes volatile tokens, fingerprints duplicate overnight alerts via SHA-256, calculates noise reduction %, and drafts runbook patches.
* **Docs Drift & Flaky Test Crews (`src/docs-drift-checker.js`, `src/flaky-test-hunter.js`):** Catches stale docs/scripts and non-deterministic test jitter.
* **8 AM Remediation Pack (`src/remediation-pack.js`):** Aggregates all 8 crews + HMAC RBAC ledger head into a ready-to-paste GitHub PR handover brief.
* **Issue Triage Desk (`src/issue-triage-desk.js`):** Auto-labels issues, detects duplicates via Jaccard bigram/unigram similarity, verifies mentioned repo files, extracts safe repro commands, and flags Tirion autofix candidates.
* **Kubernetes & Terraform Drift (`src/config-drift-checker.js`):** Audits K8s manifests (`:latest`, privileged containers, limits, readiness probes, port parity) and Terraform configs (`0.0.0.0/0`, unencrypted storage, provider pinning).
* **9-Crew Mission Orchestrator (`src/crew-orchestrator.js`):** Correlates cross-crew root causes, computes a 0–100 Readiness Score, builds cost-gated Tirion worktree dispatch plans, and seals mission receipts into a SHA-256 chain.
* **Concurrency-Safe Atomic State Store (`src/state-store.js`):** Enforces `O_EXCL` (`wx`) lockfile mutexes with automatic stale-lock recovery, atomic temp-file-then-rename JSON writes, and unified SHA-256 chained JSONL ledgers.
* **Closed-Loop Auto-Remediator (`src/crew-executor.js`):** Cost-breaker & `ADMIN`-RBAC gated remediation executor supporting dry-run and live verified drift reduction with SHA-256 patch receipts (`POST /api/crews/auto-remediate`).
* **Webhook Ingestion & HMAC Verification (`src/webhook-ingress.js`):** Timing-safe `sha256=` signature verification for GitHub issue webhooks and Alertmanager payload normalization.
* **Hardened State & Config Guarantees:** Async lock wrapper (`withAsyncStateLock`), amortized `O(1)` ledger head caching, comment-stripped YAML/Dockerfile/HCL scanning, and multi-surface remediation guardrails.
* **Fail-Closed Production Posture:** Both RBAC (`src/enterprise-governance.js`) and Webhooks (`src/webhook-ingress.js`) reject missing secrets automatically whenever `NODE_ENV=production` or `NIGHTWATCH_STRICT_SECURITY=1`.
* **True Non-Blocking Async Persistence & Real Public UI Hydration:** Live queue writes and 9-crew mission commits run on `atomicWriteJsonAsync` / `appendChainedJsonlAsync`; `scripts/sync-morning-report.mjs` hydrates real `prMarkdown`, `runbookPatch`, and `patchHash` directly into `docs/MORNING_HANDOVER.json` for zero-placeholder GitHub Pages operation.
* **Two-Tier Deterministic-First Escalation (`src/worktree-escalator.js`):** Tier-1 deterministic crews run at `$0.00` token cost; Tier-2 executes verified multi-surface patches inside real temporary `git worktree` sandboxes (`POST /api/crews/worktree-remediate`), sealing unified `git diff` SHA-256 receipts without touching the primary working tree.
* **Pure-Async Pluggable State Engine (`src/state-store.js`):** Zero event-loop blocking on async lock/ledger writes (`fs/promises` `O_EXCL` locks + `O(1)` head cache) behind a swappable `createStateBackend` (`FILE_ASYNC` / `MEMORY`) contract.
