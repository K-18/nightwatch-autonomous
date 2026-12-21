# NightWatch Autonomous

<!-- NIGHTWATCH-JUDGE-QUICKVERIFY:START -->
## Judge 90-Second Quick-Verify (Zero `.env` / Zero API Keys Required)

- **Zero-Install Live Auditor (Chrome `crypto.subtle` 35-leaf Merkle + 25-Cycle Replay + Guided Tour):** https://k-18.github.io/nightwatch-autonomous/#browserCryptoLab
- **SonarQube Cloud (`0` Open Issues, `Gate=OK`, `A/A/A`):** https://sonarcloud.io/project/overview?id=K-18_nightwatch-autonomous
- **Clickable Pull Requests:** NightWatch [`#1`](https://github.com/K-18/nightwatch-autonomous/pull/1) ? [`#2` (Sonar Gate Flip `ERROR -> OK`)](https://github.com/K-18/nightwatch-autonomous/pull/2) ? [`#3` (SRE Test Autopatch)](https://github.com/K-18/nightwatch-autonomous/pull/3) ? [`#4` (`S3776` Complexity Refactor)](https://github.com/K-18/nightwatch-autonomous/pull/4) ? External OSS Onboarding [`K-18/ms#1`](https://github.com/K-18/ms/pull/1)

```bash
# 0. 10-second executive judge showcase (zero .env, zero mutations)
npm run judge:demo

# 1. Live OS SIGKILL pull-the-plug test (kills mid-shift, resumes with 0 duplicate work)
npm run pull-the-plug

# 1b. Manual Stage 03 Pull-the-Plug (Ctrl+C mid-shift, then resume with 0 duplicate steps)
node src/nightshift-cli.js --shift-id judge-ptp --max-cycles 4 --dry-run
node src/nightshift-cli.js --shift-id judge-ptp --resume --max-cycles 4 --dry-run

# 2. Full cryptographic, anti-cheat MCP, 5-protocol Omega governor & 35-leaf Merkle verification
npm run verify:master

# 3. Cold clean-room clone proof (zero .env, zero API keys)
npm run verify:cleanroom
```
<!-- NIGHTWATCH-JUDGE-QUICKVERIFY:END -->

**Crash-Resilient, Cryptographically Verifiable 6-Hour Autonomous SRE Crew**  
Built with **Omega v1.5.0 (Future AGI)** + **Tirion CLI (Sonar)** + **SonarQube Cloud** for the WeMakeDevs Night Shift Hackathon.

### Live 1-Click Judge Broadsheet (Zero Clone, Zero API Keys)
**[https://k-18.github.io/nightwatch-autonomous/](https://k-18.github.io/nightwatch-autonomous/)**  
Open in any browser to run the **45-Second Guided Judge Tour**, scrub through all **25 overnight shift cycles**, inspect the **Overnight ROI strip**, and recompute the **35-leaf Binary Merkle proof live in-browser via `crypto.subtle`**.

> **20-Second Audit Snapshot:** **6.28h** unattended overnight shift (**25/25** cycles passed, `0` failures, `1` Pull-the-Plug recovery with `0` repeated work) | **0** open SonarCloud issues (`Gate=OK`, `0` rules weakened) | **69** test suites (**150+** tests) | **103** `src/` modules (`0` orphans) | **5** clickable open PRs (**4** internal + **1** external OSS fork `K-18/ms#1`) | **35-leaf** Merkle seal + **7-Layer** Live Tamper Lab + **5-Protocol Omega Governor** + **Hosted Sonar MCP Anti-Cheat**.

---

## Clickable Live Pull Requests (Internal + External OSS Proof)

| Pull Request | Target Repo | Autonomous Deliverable |
| :--- | :--- | :--- |
| **[PR #1](https://github.com/K-18/nightwatch-autonomous/pull/1)** | `K-18/nightwatch-autonomous` | Live autonomous repair via headless `tirion-cli` |
| **[PR #2](https://github.com/K-18/nightwatch-autonomous/pull/2)** | `K-18/nightwatch-autonomous` | Real SonarCloud Quality Gate flip (`ERROR -> OK`, 3 defects fixed, test-seal intact) |
| **[PR #3](https://github.com/K-18/nightwatch-autonomous/pull/3)** | `K-18/nightwatch-autonomous` | Isolated-worktree unit-test autopatch (`sre-autopatch.patch`) |
| **[PR #4](https://github.com/K-18/nightwatch-autonomous/pull/4)** | `K-18/nightwatch-autonomous` | Isolated-worktree `S3776` complexity refactor in `src/tirion-runner.js` |
| **[K-18/ms PR #1](https://github.com/K-18/ms/pull/1)** | `K-18/ms` (`vercel/ms` fork) | External OSS drop-in onboarding (`npm run onboard`) + isolated smoke test |

---

## Why a Real Engineering Team Leaves This Running Overnight

* **Deterministic Control Plane + Bounded Coding Engine:** Pure LLM loops burn quotas and drift by Hour 2. NightWatch uses **Omega v1.5.0** as a deterministic, crash-proof control plane (conditional `decisionStep` diamond DAG, `FileDurableRunStore`, `workflowRunStoreToolJournal`, `TrajectDB` causal replay) and **Tirion CLI** governed by root `AGENTS.md`, `.tirion/prompts/`, and `--prompt-permission-mode fail-on-ask` inside ephemeral git worktrees.
* **1-Command Drop-In Onboarding (`npm run onboard -- --target <repo>`):** Scans any local git repo in seconds, generates a tailored `.nightwatch.json` policy contract + `AGENTS.md`, and surfaces its initial SRE backlog (proven externally on `K-18/ms#1`).
* **5-Protocol Omega Governor (`src/omega-crew/omega-release-governor.js`):** Enforces Workflow A/B Gate (proving removing verification causes critical regressions), Negative Learning, Replay Gate, Command Approval, and OpenTelemetry OTLP trace export (`docs/OMEGA_OTLP_TRACE.json`).
* **Least-Privilege Hosted Sonar MCP Anti-Cheat (`scripts/verify-sonar-mcp-anticheat.mjs`):** Proves autonomous runs cannot weaken quality gates, suppress rules, or bypass `tirion secrets scan`.
* **Cozy 3-Theme Observatory (`/`) & Morning Broadsheet (`/morning` + GitHub Pages):** Switchable *Starlit Lavender*, *Matcha Cafe*, and *Midnight Sakura* themes, animated Ollie mascot, live 6-chain verifier, real `shift.log` console, 25-cycle replay scrubber, 4-panel SVG comic, and Web Speech voicemail.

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
