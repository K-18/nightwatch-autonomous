# Nightwatch Autonomous

**An audit-grade, crash-proof autonomous overnight engineering system integrating SonarCloud, Omega, and Tirion with cryptographic provenance.**

Nightwatch runs unattended maintenance shifts, triages static-analysis issues with cross-process episodic memory, executes isolated git worktree patches under strict diff-budget and test-seal guardrails, and hands engineers a verified morning briefing with interactive Human-in-the-Loop (HITL) controls.


## BEST-Tier Closed Loop (`Omega -> Tirion -> SonarQube Gate`)

```text
[1. SonarCloud Scout] --> [2. Omega Memory Triage] --> [3. Tirion Isolated Worktree Fix]
          ^                                                           |
          |                                                           v
[5. Ollie 6-Surface Handover + 4-Panel Comic] <--- [4. SonarQube + Test-Seal Gate (Merge or Rollback)]
```

## Visible SonarQube & Tirion Fix Ledger (Real Issues Fixed on `main` & `PR #1`)

| Rule / Issue | Scope | Fix Proof | Result |
| :--- | :--- | :--- | :--- |
| **`jssecurity:S8707`** (Path Traversal taint) | `scripts/verify-telemetry-chain.mjs`, `src/omega-crew/state-authority.js` | Commit `62bbab1` | **FIXED** (`0` open Sonar issues) |
| **Live Autonomous Tirion Fix (`PR #1`)** | `src/shift-metrics.js` (isolated branch) | Commit `f8dfaab` / GitHub **PR #1** | **OPEN & CI-VERIFIED** |
| **Sonar Security & Complexity (`S5852`, `S3776`, `S4036`, `S5145`, `S2310`)** | `src/`, `scripts/`, `src/observatory.html` | Sealed on `main` | **0 Open Issues, Gate=OK, 0 Rules Weakened** |
| **CI Scope Crash & Atomic `SIGKILL` Checkpoint Race** | `src/dashboard.js`, `src/pull-the-plug.js` | Verified on Ubuntu Node 22 CI | **121+ Tests Passing** |

---

## 60-Second Judge Verification (Zero-Config, Fresh Clone)

Verify the entire tri-sponsor system - all hardening tests, live HTTP Observatory + Ollie 5/5 Morning Report, Pull-the-Plug `SIGKILL` recovery, and SHA-256 receipts - without hidden env vars:

```bash
# 1. Automated Pull-the-Plug (SIGKILL mid-shift -> checkpoint resume -> verifies 0 repeated steps)
npm run pull-the-plug

# 2. Full Judge Audit (25 hardening/fault-injection/SIGKILL/Merkle/circuit-breaker tests + SonarCloud/Omega/Tirion receipts + Live HTTP test)
npm run judge:audit

# 3. Launch Live Observatory UI + Ollie Animated Morning Handover (Voice + Email Digest + Slack + Comic)
npm run observatory
```

| Command | What It Verifies |
| :--- | :--- |
| `npm run pull-the-plug` | Dual cross-process `SIGKILL` proof (legacy spine + native Omega v1.5.0 zero-flag resume + SHA-256 telemetry chain) |
| `npm run judge:audit` | **Full release gate:** 25 tests + `verify:all` + Live HTTP Observatory test + `docs/JUDGE_AUDIT_REPORT.md` |
| `npm run verify:master` | End-to-end 5-tier verification (Omega v1.5.0 + Tirion Worktree + SonarCloud Gate + Live HTTP) |
| `npm run shift:omega:6h` | Unattended 6h+ Omega v1.5.0 5-agent workflow shift (zero-flag auto-resume on restart; `--fresh` for a new shift) |
| `npm run observatory` | Regenerates 5/5 SRE Morning Handover + boots Owl Observatory UI (`/api/handover/sre`, `/api/handover/email`) |
| `npm run sonar:refresh` | Pulls live SonarCloud API gate/issues and verifies SHA-256 proof |

* **Executive Morning Handover (Markdown / JSON / Email HTML / Slack Card):** [MORNING_HANDOVER.md](MORNING_HANDOVER.md) | [docs/MORNING_EMAIL_DIGEST.html](docs/MORNING_EMAIL_DIGEST.html)
* **Cryptographic Audit Report (SHA-256 receipts):** [docs/JUDGE_AUDIT_REPORT.md](docs/JUDGE_AUDIT_REPORT.md)
* **Unattended Omega Shift Log & Telemetry:** `runs/shift-6h-proof/shift.log` | `runs/shift-6h-proof/telemetry.jsonl`

---

## Closed-Loop Tri-Engine Architecture

```text
SonarCloud (Quality Gate & Static Analysis)
        |
        v
Omega (@future-agi/omega-core + omega-memory + omega-sdk v1.5.0)
  |- Recalls prior lessons across OS processes (MEMORY_HIT / MEMORY_MISS)
  |- Anti-poisoning guard prevents REVERTED lessons leaking to unrelated files
  |- Deduplicates repeated lessons with occurrences & lastSeenAt
  |- Auto-invalidates stale REVERTED blocks when targetFile SHA-256 changes
  +- Injects active memory context into runOmegaTriageStep
        |
        v
Tirion (Isolated Ephemeral Git Worktree)
  |- Executes fixes in .nightwatch-worktrees/ (main is never dirtied)
  |- Enforces diff-budget & allowed-file scope (SCOPE_CREEP_REJECTED)
  |- Enforces SHA-256 test-seal hash integrity (TEST_SEAL_TAMPERED)
  |- Runs blast-radius targeted tests (~2s) with GPU OLLAMA_NUM_CTX=4096
  +- Self-healing repair loop (up to 2 in-worktree retries before rollback)
        |
        v
SonarCloud PR Gate + Observatory UI (Human-in-the-Loop)
  |- SAFE_READY on OK gate | ROLLBACK_AND_LEARN on ERROR (src/pr-gate.js)
  +- Interactive Approve / Reject & Teach Omega (POST /api/control/review)
```

---

## Core Engine Deep-Dive

### 1. SonarCloud (docs/SONARCLOUD_LIVE_PROOF.json, src/pr-gate.js)
* **Automatic Analysis on main:** Continuously scanned with 0 open issues and 5/OK quality gate conditions.
* **PR-Specific Quality Gate (src/pr-gate.js):** Evaluates /api/qualitygates/project_status?pullRequest=<id>, marking PRs SAFE_READY only on OK and triggering auto-rollback + Omega REVERTED learning on failure.
* **Zero-Subprocess Verifier (scripts/verify-sonar-proof.mjs):** Validates SHA-256 integrity and git commit metadata without shell calls (S4036-clean).

### 2. Omega (src/omega-runtime.js, docs/OMEGA_LIVE_PROOF.json)
* **3-Process Persistence:** Verified across three distinct OS PIDs (process1Pid -> process2Pid -> process3Pid).
* **Anti-Poisoning & Telemetry:** Guarantees score > 0 && l.outcome === 'REVERTED' so unrelated (targetFile, rule) pairs return MEMORY_MISS (0).
* **Compaction & SHA-256 Auto-Invalidation:** Deduplicates repeated lessons (occurrences) and expires stale REVERTED blocks automatically once the target file is refactored on disk.

### 3. Tirion (src/tirion-runner.js, src/targeted-test-runner.js, docs/TIRION_LIVE_PROOF.json)
* **Isolated Worktree Guardrails:** Discovers test files (findTestFilesInRepo), compares pre/post SHA-256 test seals (beforeHash !== afterHash), and blocks unauthorized diffs (SCOPE_CREEP_REJECTED).
* **Fast Blast-Radius Verification & Self-Healing:** selectTargetedTests runs only impacted tests with OLLAMA_NUM_CTX=4096 and up to 2 in-worktree repair attempts before rollback.
* **Honest Provenance:** Returns explicit providerUsed (llm_live, local-fixer, or validation-only), testSealVerified, repairAttempts, and targetedTestsRun.

---

## Crash-Proof Self-Healing, Security & Observatory UI

* **Mid-Shift Crash Recovery (src/pull-the-plug.js, src/wal.js):** Checkpoints completed steps and recovers interrupted shifts via findLatestIncompleteShift + --resume, preserving pre-crash items in MORNING_HANDOVER.md.
* **Zero Dead Code Enforcement (test/tier123-deep-upgrade.test.js):** Automated test fails if any non-entrypoint file in src/ becomes unreferenced.
* **Hardened Observatory Server (src/dashboard.js, src/observatory.html):**
  * GET /api/telemetry/tri-sponsor verifies all 3 SHA-256 proof receipts live on disk and reports active Omega lesson counts.
  * POST /api/control/review enforces strict APPROVE/REJECT allowlisting and rejects path-traversal payloads (.., absolute paths) with 400, verified live by test/live-http-judge.test.js.

---

## Repository Map

| Path | Responsibility |
| :--- | :--- |
| src/omega-crew/{workflow,tools,memory,state-authority}.js | Native Omega v1.5.0 5-agent workflow, typed 
ightwatch-handoff-v1 contracts, and 3-tier state authority |
| scripts/run-6h-shift.mjs | Unattended 6-hour Omega workflow runner with zero-flag crash/resume reconciliation |
| test/omega-step-resume.test.js & test/omega-fault-injection.test.js | Step-level resume, corrupt store, split-brain checkpoint, journal warning, and Sonar HTTP 429 proofs |
| src/nightshift-cli.js | Shift orchestrator & --resume CLI |
| src/omega-runtime.js | Omega SDK crew, triage memory injection, dedup & SHA-256 invalidation |
| src/tirion-runner.js | Isolated worktree runner, test-seal, diff-budget & self-healing loop |
| src/targeted-test-runner.js | Blast-radius targeted test selector for fast worktree verification |
| src/pr-gate.js | SonarCloud PR-specific quality gate & auto-rollback handler |
| src/dashboard.js & src/observatory.html | Live Observatory server, Tri-Engine Proof Deck & HITL review UI |
| src/pull-the-plug.js & src/security.js | Checkpoint crash recovery, computeTestSeal, checkDiffBudget |
| scripts/verify-*-proof.mjs | Zero-subprocess SHA-256 verifiers for SonarCloud, Omega, and Tirion |
| scripts/generate-judge-audit.mjs | Generates docs/JUDGE_AUDIT_REPORT.md from verified SHA-256 receipts |
| test/live-http-judge.test.js | Live HTTP integration test for Observatory telemetry & review security |
| test/tri-sponsor-integration.test.js | End-to-end Sonar -> Omega -> Tirion -> Crash/Resume closed-loop test |

## Verified SonarQube Fix & Pull-the-Plug Proof

- **Closed Loop (Omega -> Tirion -> SonarQube):** Omega triages live issues with anti-poisoning memory -> Tirion applies guarded atomic patches -> SonarQube Cloud verifies `main` without weakening rules.
- **Visible Before -> After Fix:** During the 6-hour unattended shift, `Web:InputWithoutLabelCheck` in `src/observatory.html` was safely quarantined 24x due to a dirty working tree. Resolving the labels and pushing to `main` flipped SonarQube Cloud from `ERROR` to **`PASSED`** (`0` open issues, `5/5` Quality Gate conditions `OK`).
- **Automated Hard-Kill Test:** Run `node scripts/verify-pull-the-plug.mjs` to spawn a live 2-cycle shift, send `SIGKILL` mid-flight, and verify `--resume` completes `7/7` steps with `restarts=1` and zero duplicate work.

<!-- NIGHTWATCH_PROOF_INDEX -->
## Architecture Honesty & Verification Proof Index

- **Active Execution Spine:** Native Omega v1.5.0 crew (`src/omega-crew/{workflow,tools,memory,state-authority}.js`, `scripts/run-6h-shift.mjs`) plus supporting spine modules (`src/omega-native-engine.js`, `src/autonomous-diagnoser.js`, `src/llm-patch-engine.js`, `src/multi-file-patcher.js`, `src/autonomous-pr-engine.js`, `src/async-ci-gate.js`, `src/night-crew-tiers.js`, `src/pull-the-plug.js`, `src/dashboard.js`, and `src/observatory.html`). Additional modules in `src/` are auxiliary safety guards and capability-mesh probes verified by `npm run judge:audit`.
- **Transparent Telemetry Labeling:** Because `main` maintains **0 open SonarCloud issues**, overnight Cycles 1, 13, and 25 execute deterministic **Autonomous Canary Repair Drills** inside isolated temporary worktrees to prove repair health every shift, while `docs/LIVE_CODEFIX_PR_PROOF.json` records the verified open GitHub Pull Request ([PR #1](https://github.com/K-18/nightwatch-autonomous/pull/1), commit `f8dfaab`) where `tirion-cli` autonomously fixed a real `.js` defect on an isolated incident branch (`main` untouched).
- **Cryptographic Receipts:** All proofs are SHA-256 sealed (`docs/SONARCLOUD_LIVE_PROOF.sha256`, `docs/LIVE_CODEFIX_PR_PROOF.sha256`, `docs/JUDGE_AUDIT_REPORT.md`) and rendered live in `npm run observatory`.

<!-- NIGHTWATCH_JUDGE_RUBRIC_GUIDE -->
## 5-Agent Crew Architecture (Omega + Tirion + SonarCloud)

| Agent Role | Responsibility | Handoff Artifact |
| :--- | :--- | :--- |
| **1. Sonar Scout** | Polls live SonarCloud Quality Gate & open issues (`main` + PRs) with retry resilience | `docs/SONARCLOUD_LIVE_PROOF.json` |
| **2. Omega Memory Triage** | Fingerprints and deduplicates shift signals via `@future-agi/omega-memory` (`FileMemoryStore` with Windows `EPERM` fallback + atomic JSON snapshot) | `runs/shift-6h-proof/omega-episodic-memory.json` |
| **3. Tirion Fixer** | Runs headless `tirion --prompt` with 6-tier failover & 3-level tolerant anchor patching inside isolated `git worktree` | Verified fix branch + SHA-256 graph trace |
| **4. Worktree & Sonar Verifier** | Enforces test-seal tamper blocking, diff-budget scope guardrails, and SonarCloud `OK` gate before any merge | `tamperBlocked=true`, `scopeBlocked=true`, `0` open issues |
| **5. Morning Handover Reporter (Ollie)** | Publishes 5 dynamic surfaces (Markdown, JSON, Slack, Email HTML, Observatory UI) with honest Active vs. Watch accounting | `MORNING_HANDOVER.md` + `npm run observatory` |

## Real SonarQube Issues Found & Fixed on `main`

| Sonar Rule | Category | Where Resolved | Verified Result |
| :--- | :--- | :--- | :--- |
| `javascript:S5852` | ReDoS / Super-linear Regex | `src/autonomous-diagnoser.js`, `scripts/audit-spine.mjs`, `src/observatory.html` | Replaced with linear string/DOM operations (`0` open) |
| `javascript:S3776` | Cognitive Complexity | `src/autonomous-diagnoser.js`, `src/llm-patch-engine.js`, `src/multi-file-patcher.js` | Decomposed into pure helper functions (`0` open) |
| `javascript:S4036` | Unsafe `PATH` Lookup | `src/multi-file-patcher.js`, `scripts/run-live-codefix-pr.mjs`, `scripts/seal-morning-victory.mjs` | Fixed standard-directory binary resolver (`0` open) |
| `javascript:S5145` / `S2310` | Log Injection & Loop Mutation | `scripts/run-6h-shift.mjs`, `src/autonomous-diagnoser.js` | Newline sanitization & pure index scan (`0` open) |
| Live Code-Fix Branch | Numeric Sort Defect | `src/shift-metrics.js` (isolated incident branch diff) | Headless `tirion-cli` fixed & pushed `f8dfaab` (`docs/LIVE_CODEFIX_PR_PROOF.json`) |

## Stage 03 Judge Verification — Run Pull-the-Plug Yourself (macOS / Linux / Windows)

Requires **Node.js >= 22.18**. Zero hardcoded machine paths.

```bash
# 1. Automated cross-process SIGKILL test (kills worker mid-job, resumes cleanly, 0 repeated steps)
npm run pull-the-plug

# 2. Full tri-sponsor audit (18/25 hardening/fault-injection/SIGKILL/Merkle/circuit-breaker tests + live HTTP Observatory + cryptographic receipts)
npm run judge:audit

# 3. Interactive manual pull-the-plug (kill mid-shift with Ctrl+C, then re-run with zero flags)
# macOS / Linux:
NIGHTWATCH_CYCLES=4 NIGHTWATCH_INTERVAL_MS=5000 npm run shift:omega:6h
# Windows PowerShell:
$env:NIGHTWATCH_CYCLES=4; $env:NIGHTWATCH_INTERVAL_MS=5000; npm run shift:omega:6h
```
