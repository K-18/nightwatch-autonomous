# NightWatch Autonomous — Tri-Sponsor Prize Proof Dossier

Every claim below is cryptographically bound into the 35-leaf SHA-256 Merkle seal (`docs/SHIFT_6H_MERKLE_SEAL.json`) and verifiable offline with zero API keys via `npm run verify:cleanroom`.

---

## 1. Omega Track — Durable Autonomous Kernel
* **Native Protocols:** `omega-durable-task-journal-record/v0`, `omega-workflow-tool-node-journal-step/v1`, `omega-handoff-receipt/v0`
* **Crash-Resume Proof:** Cycle #2 injected `SIGKILL` is caught via tool-journal idempotency refusal and rolled back automatically without duplicate side effects.
* **Memory & Promotion:** `omega-inmemory-with-atomic-snapshot` triage + `omega-simulatePromotion` preflight + circuit-breaker (`CLOSED`).
* **Verify in 1 Command:** `npm run verify:tri-engine` and `npm run verify:chaos`

## 2. Sonar Track — Live Quality Gate & Zero-Debt Enforcement
* **Live Production Gate:** `GATE=OK` | `0` Open Issues | `A/A/A` (Reliability, Security, Maintainability) | `0` Security Hotspots across `32,732` NCLOC.
* **Automated Gate-Flip Proof:** Verified `ERROR -> OK` PR gate transition with `SARIF 2.1.0` export and live SonarCloud API receipt (`docs/SONARCLOUD_LIVE_PROOF.json`).
* **Proactive Hygiene:** Enforces `S3516`, `S2819`, `docker:S6470`, and `< 1.5%` new-code duplication before any freeze commit is allowed.
* **Verify in 1 Command:** `npm run verify:sonar-deep`

## 3. Tirion Track — Isolated Worktree Repair & Secret Scanning
* **Sandboxed Execution:** Autonomous repairs run exclusively inside isolated git worktrees (`src/tirion-runner.js`) guarded by `evaluateBlastRadius` (4/4 unseeded attack vectors blocked).
* **Live LLM Repair Proof:** `tirion-cli` executed real multi-file fixes in an isolated worktree and flipped `PR#2` (`ERROR -> OK`) with `testSealIntact=true`.
* **Zero-Secret Guarantee:** `tirion-secrets` scans every cycle (`0` findings) alongside `tirionRepoProfile` caching.
* **Verify in 1 Command:** `npm run verify:tirion-deep`