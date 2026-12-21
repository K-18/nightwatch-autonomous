# NightWatch Autonomous

**Crash-Resilient, Cryptographically Verifiable 6-Hour Autonomous SRE Crew**  
Built with **Omega v1.5.0 (Future AGI)** + **Tirion CLI (Sonar)** + **SonarQube Cloud** for the WeMakeDevs Night Shift Hackathon.

> **20-Second Audit Snapshot:** **6.28h** continuous unattended overnight shift (**25/25** cycles passed, `0` failures, `1` verified Pull-the-Plug restart with `0` repeated work) | **0** open SonarCloud issues (`Gate=OK`, `0` rules weakened) | **150+** automated tests passing | **35-leaf** Merkle evidence bundle + **7-Layer** Live Tamper Lab | Declarative `.nightwatch.json` policy guardrails + Active Isolated-Worktree Unit-Test & `S3776` Complexity Autopatchers | 6-Tab Morning Broadsheet (`/morning`).

---

## Why a Real Engineering Team Leaves This Running Overnight

* **Deterministic Control Plane + Bounded Coding Engine:** Pure LLM loops burn quotas and drift by Hour 2. NightWatch uses **Omega v1.5.0** as a deterministic, crash-proof control plane (conditional `decisionStep` diamond DAG, `FileDurableRunStore`, `workflowRunStoreToolJournal`, `TrajectDB` causal replay) and **Tirion CLI** as the bounded coding & security engine inside ephemeral git worktrees.
* **Declarative Team Policy Contract (`.nightwatch.json`):** Teams declare `protectedPaths`, `maxDiffLines`, `maxFilesPerPatch`, and `allowedChores`. If a hotspot touches a protected path, Omega's `decisionStep` physically routes around `tirion-fixer` into read-only `quarantine-guard`.
* **Active Overnight SRE Chores (Ready at 6:00 AM, `main` Untouched):**
  * **Live SonarCloud-Gated Code Fixes:** Verified headless `tirion-cli` remediation on **GitHub PR #2** (`ERROR -> OK`, test-seal intact).
  * **Autonomous Unit-Test Autopatcher (`src/omega-crew/overnight-sre-autopatcher.js`):** Targets untested exports, generates & runs passing `node:test` files inside an isolated worktree, checks `existingTestsIntact`, and exports a SHA-256-sealed `sre-autopatch.patch`.
  * **Pre-Sonar `S3776` Complexity Autopatcher (`src/omega-crew/sre-complexity-autopatcher.js`):** Extracts pure boolean guard helpers from complex functions inside an isolated worktree, verifies strict complexity reduction + targeted `node --test`, and exports `sre-complexity-refactor.patch`.
  * **Continuous Guardrails:** Live `tirion secrets scan`, Hot-Spot Radar, Shadow Canary A/B gate, Behavioral Invariant Fuzzer, and Docs-Drift Patrol.
* **Closed-Loop Causal Learning (`src/omega-crew/omega-eval-replay.js`):** Every human `REJECT` from `/morning` and every shift anomaly compiles into an Omega `TrajectDB` regression eval case (`compileEvalCase`) and replays offline (`runTrajectEvalCase`) before promotion so mistakes are never repeated.

---

## Closed-Loop Autonomous Architecture

```text
                    +-------------------------------------------------------+
                    |  OMEGA EPISODIC MEMORY + TRAJECTDB CAUSAL EVAL SUITE  |
                    |   (Human REJECT / Fault -> compileEvalCase + Replay)  |
                    +---------------------------^---------------------------+
                                                |
+--------------------+   +----------------------+------------------+   +-------------------------+
| 1. SONAR SCOUT     |-->| 2. OMEGA TRIAGE + .nightwatch.json      |-->| 3A. TIRION FIXER (WT)   |
| Live Quality Gate  |   | BM25 Recall + Policy Guard + Preflight  |   | Isolated Git Worktree   |
| + Hotspot Radar    |   | decisionStep -> execute OR quarantine   |   | + Unit-Test / S3776 Gen |
+--------------------+   +----------------------+------------------+   +------------+------------+
                                                | (protected / breaker OPEN)        |
                                                v                                   |
                                    +-----------------------+                       |
                                    | 3B. QUARANTINE GUARD  |                       |
                                    | Read-Only Safe Bypass |                       |
                                    +-----------+-----------+                       |
                                                +-----------------+-----------------+
                                                                  v
+--------------------+   +----------------------------------+   +-------------------------+
| 5. OLLIE BROADSHEET|<--| 4B. PROMOTION KERNEL + SELF-HEAL |<--| 4A. INDEPENDENT VERIFIER|
| /morning 6-Tab UI  |   | decidePromotion() + Length-Anchor|   | tirion secrets scan     |
| + 25-Cycle Scrubber|   | On Fault -> decideRollback()     |   | + Shadow Canary + Fuzz  |
| + 4-Panel Comic    |   | + 35-Leaf Merkle Bundle          |   | + Existing Test-Seal    |
+--------------------+   +----------------------------------+   +-------------------------+
```

---

## Verified Three-Engine Evidence Ledger

| Verification Surface | Concrete Proof Artifact | Status |
| :--- | :--- | :--- |
| **6.28h Unattended Overnight Shift** | `runs/shift-6h-proof/telemetry.jsonl`, `shift.log`, `checkpoint.json` | **25/25 PASS** (`6.28h`, `1` Pull-the-Plug restart, `0` repeated work) |
| **SonarQube Cloud Quality Gate** | `docs/SONARCLOUD_LIVE_PROOF.json` + `.sha256` | **GATE=OK, 0 Open Issues, 0 Rules Weakened** |
| **Live Headless Tirion PR Gate Flip** | `docs/LIVE_PR_GATE_FLIP_PROOF.json` (GitHub **PR #2**) | **ERROR -> OK** (`tirion-cli`, test-seal intact) |
| **35-Leaf Merkle & Tamper Defense** | `runs/shift-6h-proof/merkle-seal.json`, `src/omega-crew/tamper-lab.js` | **VERIFIED** (**7/7** live tamper attacks caught) |
| **Isolated-Worktree SRE Autopatchers** | `runs/shift-6h-proof/sre-autopatch.patch`, `sre-complexity-refactor.patch` | **VERIFIED GREEN** (`main` working tree untouched) |
| **Closed-Loop Omega Eval Replay** | `runs/shift-6h-proof/omega-eval-replay-receipt.json` | **ALL GUARDS PASSED** (Policy + Human REJECT replay) |
| **Stage 03 Cold Clean-Room Proof** | `npm run verify:cleanroom` + Ubuntu Node 22 GitHub Actions CI | **PASS** (fresh git clone, zero `.env`, zero API keys) |

---

## 6-Tab Morning Broadsheet (`http://127.0.0.1:4173/morning`)

1. **Front Page & 25-Cycle Replay Scrubber:** Honest Active vs. Watch time bar, interactive range slider + `Play Replay` through all 25 overnight cycles (highlighting the Pull-the-Plug recovery frame), 60-second coffee brief, honest confessions, and Approve / Reject & Teach Omega controls.
2. **Live Conditional DAG, Tamper Lab & Eval Replay:** Interactive SVG Diamond DAG, 1-click Adversarial Attack Simulator, 7-Layer Cryptographic Tamper Lab, `.nightwatch.json` Policy Shield, and 1-click Closed-Loop Omega `TrajectDB` Eval Replay.
3. **4-Panel Ollie Shift Comic:** Data-driven SVG strip (`docs/MORNING_COMIC.svg`) generated directly from overnight telemetry.
4. **Slack & Email Channels:** Live Slack Block Kit JSON (`docs/MORNING_SLACK_PAYLOAD.json`) and executive HTML digest (`docs/MORNING_EMAIL_DIGEST.html`).
5. **Ollie's 6 AM Voicemail:** Interactive Web Speech API briefing synced to live shift metrics.
6. **Live PR #2, SRE Backlog & Isolated-Worktree Autopatchers:** Verified GitHub PR #2 diff, 97-file SRE Backlog scanner, and 1-click isolated-worktree generators for both **Unit-Test Autopatching** and **Pre-Sonar `S3776` Complexity Refactoring** with live unified diffs and `git apply` copy buttons.

---

## Quick-Start & Verification Commands (Node.js >= 22.18.0)

```bash
# 1. Install dependencies & run the full 150+ test suite
npm install
npm test

# 2. Launch The NightWatch Daily (/morning) & Observatory (http://127.0.0.1:4173/morning)
npm run dashboard

# 3. Run Stage 03 Cold Clean-Room proof (fresh git clone, zero .env, zero API keys)
npm run verify:cleanroom

# 4. Run individual cryptographic & architecture verifiers
npm run verify:arch
npm run verify:merkle
npm run verify:chain
npm run verify:all
npm run verify:rollback
npm run pull-the-plug

# 5. Start or resume an unattended 6+ hour overnight shift
npm run shift:omega:6h -- --fresh   # fresh shift
npm run shift:omega:6h              # resume after interrupt with 0 repeated work
npm run handover:generate           # regenerate all 6 morning handover surfaces
```

---

## Repository Structure Note (Dual-Spine Compatibility)

* **Primary Production Spine (`81` `src/` files):** Native `@future-agi/omega-*` v1.5.0 5-agent crew (`src/omega-crew/*`, `scripts/run-6h-shift.mjs`), 6-surface handover (`scripts/generate-morning-handover.mjs`), and Observatory (`src/dashboard.js`, `src/observatory.html`).
* **Backward-Compatible CLI Spine (`12` `src/` files):** Preserved (`src/nightshift-cli.js`, `src/run-nightwatch.js`, `src/file-lock.js`, etc.) to maintain full regression coverage across both engines and dual-spine pull-the-plug verification (`npm run verify:arch` enforces `0` orphan files).

---

## License

MIT License — see `LICENSE`.
