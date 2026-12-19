<!-- JUDGE-QUICKSTART-BLOCK -->
## 60-Second Judge Verification (Zero-Config, Fresh Clone)

Run the **Pull-the-Plug (`SIGKILL` + Resume)** test directly—no API keys or hidden env vars required:

```bash
# 1. Automated hard-kill (SIGKILL at step 2/7) -> checkpoint resume -> verifies 0 repeated steps
node scripts/verify-pull-the-plug.mjs

# 2. Full 5-Tier Tri-Sponsor Verification (Omega v1.5.0 + Tirion Worktree + SonarCloud Gate + Live HTTP)
npm run verify:master
```

* **Live 6+ Hour Unattended Shift Log:** `runs/shift-6h-proof/shift.log`
* **Executive Morning Report:** `MORNING_HANDOVER.md`
* **Cryptographic Audit Report (SHA-256 receipts):** `docs/JUDGE_AUDIT_REPORT.md`

---
# Nightwatch Autonomous

**An audit-grade, crash-proof autonomous overnight engineering system integrating SonarCloud, Omega, and Tirion with cryptographic provenance.**

Nightwatch runs unattended maintenance shifts, triages static-analysis issues with cross-process episodic memory, executes isolated git worktree patches under strict diff-budget and test-seal guardrails, and hands engineers a verified morning briefing with interactive Human-in-the-Loop (HITL) controls.

---

## One-Command Judge Audit

Verify the entire system—all 6 tiers of hardening tests, live HTTP Observatory security & telemetry endpoints, all 3 SHA-256 core engine receipts, and the auto-generated audit report—in **one command**:

```bash
npm run judge:audit
```

| Command | What It Verifies |
| :--- | :--- |
| npm run judge:audit | **Full release gate:** Tier 1–6 tests + verify:all + live HTTP Observatory test + docs/JUDGE_AUDIT_REPORT.md |
| npm run ship:check | All 10 hardening & 3-way integration tests + verify:all |
| npm run verify:all | All 3 zero-subprocess SHA-256 core engine proofs (SonarCloud + Omega + Tirion) |
| npm run verify:sonar | SonarCloud main gate (0 open issues, 5/OK conditions) |
| npm run verify:omega | Omega 3-PID cross-process memory lifecycle (ATTEMPT_PATCH -> SKIP_BY_MEMORY -> ATTEMPT_PATCH) |
| npm run verify:tirion | Tirion isolated worktree ACCEPTED, test-seal hash integrity, tamper & scope-creep blocking |

See the auto-generated receipt summary in [docs/JUDGE_AUDIT_REPORT.md](docs/JUDGE_AUDIT_REPORT.md).

---

## Closed-Loop Tri-Engine Architecture

```text
SonarCloud (Quality Gate & Static Analysis)
        |
        v
Omega (@future-agi/omega-sdk + omega-memory)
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
| src/nightshift-cli.js | Main autonomous shift orchestrator & --resume CLI |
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
- **Visible Before -> After Fix:** During the 6-hour unattended shift, `Web:InputWithoutLabelCheck` in `src/observatory.html` was safely quarantined 24x due to a dirty working tree. Resolving the labels and pushing to `main` flipped SonarQube Cloud from `ERROR` to **`PASSED`** (0 open issues across 13k LOC).
- **Automated Hard-Kill Test:** Run `node scripts/verify-pull-the-plug.mjs` to spawn a live 2-cycle shift, send `SIGKILL` mid-flight, and verify `--resume` completes `7/7` steps with `restarts=1` and zero duplicate work.
