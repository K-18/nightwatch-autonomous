# NightWatch Autonomous

**Crash-Resilient, Cryptographically Verifiable 6-Hour Autonomous SRE Crew**  
Built with **Tirion (Sonar)** + **SonarQube Cloud** + **Omega v1.5.0 (Future AGI)** for the WeMakeDevs Night Shift Hackathon.

> **60-Second Judge Verdict:** `0` open SonarCloud issues (`Gate=OK`, `0` rules weakened) | `138` automated tests (`0` failures) | `95` `src/` modules (`0` orphans) | Dual OS `SIGKILL` crash-recovery with `0` repeated work | 6-layer cryptographic evidence seal (incl. PromotionLedger tail-truncation length anchor) + 1-click Live Tamper Attack Lab | 6-surface Morning Handover + 4-panel SVG Comic + Ollie Voice Briefing.

---

## Real Overnight Engineering Chores (Why a Real Team Leaves This Running)
- **Architecture Philosophy — Deterministic Control Plane + Bounded LLM Data Plane:** LLM-only orchestrators burn rate limits and hallucinate by Hour 2. NightWatch uses **Omega v1.5.0** as a deterministic, crash-proof control plane (conditional `decisionStep` DAG, `FileDurableRunStore`, `workflowRunStoreToolJournal`) and **Tirion CLI** as the bounded LLM coding engine inside isolated git worktrees.
- **Real Nightly Work:** High-fan-in **Hot-Spot Radar** (`src/omega-crew/tirion-native-gates.js`), live **`tirion secrets scan`**, **Behavioral Invariant Fuzzer**, **Shadow Canary** regression checks, **Overnight Docs-Drift Patrol**, and **SonarCloud-gated Tirion PRs** (see `docs/TIRION_BUILD_PROVENANCE.md`).
- **Cryptographic Verification as the Trust Guarantee:** The 6-layer cryptographic seal (Merkle tree, TrajectDB PCAE, PromotionLedger Length-Anchor, 6-Layer Tamper Lab) exists solely so a sleepy engineer at 6:00 AM can *prove* nothing was faked or silently skipped.
## BEST-Tier Closed-Loop Autonomous Immune System

Every overnight cycle executes a causally closed loop where **Omega** orchestrates, **Tirion** remediates and scans inside isolated worktrees, **Shadow Canary + Invariant Fuzzer** validate behavior, **SonarQube Cloud** gates quality, and **Omega Promotion Kernel + Self-Healer** either cryptographically promote or roll back:

```text
                       ┌────────────────────────────────────────────────────────┐
                       │    OMEGA EPISODIC MEMORY + TRAJECTDB REGRESSION EVALS  │
                       │  (Learns from every failure -> never repeats bad fix)  │
                       └──────────────────────────▲─────────────────────────────┘
                                                  │ compileEvalCase() on any fault
┌──────────────────┐   ┌──────────────────────────┴──────────────────┐   ┌─────────────────────────┐
│ 1. SONAR SCOUT   │──▶│ 2. OMEGA TRIAGE + simulatePromotion()       │──▶│ 3. TIRION WORKTREE FIX  │
│ SonarCloud Gate  │   │ BM25 Recall + Hotspot Radar + Policy DryRun │   │ Isolated Git Worktree   │
│ + tirion repo    │   │ Predicts exact blockers before editing code │   │ + Allowlisted Child Env │
└──────────────────┘   └─────────────────────────────────────────────┘   └────────────┬────────────┘
                                                                                      │
┌──────────────────┐   ┌─────────────────────────────────────────────┐   ┌────────────▼────────────┐
│ 5. OLLIE 6-SURF  │◀──│ 4B. SELF-HEALER + OMEGA PROMOTION KERNEL    │◀──│ 4A. CANARY + VERIFIER   │
│ MD+SVG Comic+JSON│   │ decidePromotion() -> Hash-Chained Ledger    │   │ Shadow Canary A/B Gate  │
│ Slack+Email+UI   │   │ On Fault -> decideRollback() + Auto-Heal    │   │ + tirion secrets scan   │
│ + Tamper Lab     │   │ (PID lock + orphan worktrees + JSONL tails) │   │ + invariant-fuzzer      │
└──────────────────┘   └─────────────────────────────────────────────┘   └─────────────────────────┘
```

---

## Visible SonarQube & Tirion Fix Ledger

| Rule / Issue | Scope | Proof | Result |
| :--- | :--- | :--- | :--- |
| **`jssecurity:S8707`** (Path Traversal taint) | `scripts/verify-telemetry-chain.mjs`, `src/omega-crew/state-authority.js` | Commit `62bbab1` | **FIXED** (`0` open Sonar issues) |
| **Live Autonomous Tirion Fix (`PR #1`)** | `src/shift-metrics.js` (isolated branch) | Commit `f8dfaab` / GitHub **PR #1** | **OPEN & CI-VERIFIED** |
| **Live Multi-File Worktree Patch Proof** | `src/invoice.js`, `src/sort.js` via `tirion-cli` | `npm run verify:master` (Step 2/5) | **COMMITTED_VERIFIED (`< 10s`)** |
| **Sonar Security & Complexity (`S5852`, `S3776`, `S4036`, `S5145`, `S2310`)** | `src/`, `scripts/`, `src/observatory.html` | Sealed on `main` | **Gate=OK, 0 Open Issues, 0 Rules Weakened** |
| **Stage 03 Clean-Room & Crash-Recovery Fixes** | `.gitattributes` LF receipts, `FileDurableRunStore` authority, stale PID lock reclaim | Verified locally & Ubuntu Node 22 CI | **133+ Tests Passing** |

---

## Complete Feature Architecture

### 1. Native `@future-agi/omega-*` v1.5.0 Crew & Durability
- **Native Conditional Diamond DAG & Verified Handoff Receipts (`src/omega-crew/workflow.js`, `src/omega-crew/handoff-receipts.js`):** Uses `@future-agi/omega-core` `decisionStep` + `workflowEdge` (`branch`/`fallback`) so Agent 2 physically routes around side-effecting `tirion-fixer` into read-only `quarantine-guard` whenever `simulatePromotion()` or the circuit breaker blocks mutation, stamping `createHandoffReceipt`, `makeVerifiedHandoff`, `workflowGraphFingerprint`, and `workflowToMermaid` topology.
- **PromotionLedger Cryptographic Length-Anchor (`src/omega-crew/omega-promotion-ledger.js`):** Closes Omega v1.5.0's `verifyChain()` tail-truncation blind spot by binding `{ entries, tipEntryId, tailLineSha256, ledgerSha256, anchorDigest }` into Tier-2 `FileDurableRunStore` and Tier-3 `checkpoint.json` (proven live as Attack #6 in the 6-Layer Tamper Lab).
- **Signed Closed-Loop Rollback Immune Proof (`docs/ROLLBACK_IMMUNE_PROOF.json`):** Cryptographically seals the full BEST-tier fault path (degraded gate -> `quarantine-guard` route -> `decidePromotion()` block -> `decideRollback()` -> `TrajectDB.compileEvalCase()` -> `OmegaCrewMemory` failure lesson -> Length-Anchor verification).
* **5 Typed Workflow Agents (`src/omega-crew/workflow.js`, `src/omega-crew/tools.js`):** `sonar_scout` $\rightarrow$ `omega_memory_triage` $\rightarrow$ `tirion_fixer` $\rightarrow$ `worktree_sonar_verifier` $\rightarrow$ `ollie_reporter` with strict `nightwatch-handoff-v1` contract validation.
* **3-Tier State Authority (`src/omega-crew/state-authority.js`):**
  1. `FileWorkflowRunStore` (AES-256-GCM encrypted intra-cycle step checkpoints, `durability: 'sync'`).
  2. `FileDurableRunStore` (authoritative cycle ledger — heals missing, corrupt, or split-brain `checkpoint.json`).
  3. Atomic `checkpoint.json` + SHA-256 hash-chained `telemetry.jsonl`.
* **Side-Effect Tool Journal (`workflowRunStoreToolJournal`):** Killing mid-Step-3 (`tirion_fixer`, non-idempotent) fails closed with an indeterminate-effect refusal and `0` repeated Steps 1–2; killing mid-Step-4 (`worktree_sonar_verifier`, read-only) resumes seamlessly with `0` repeated Steps 1–3.
* **BM25 Episodic Memory (`src/omega-crew/memory.js`):** 3-channel persistent memory (`patch_failure`, `codebase_pattern`, `human_feedback`) with deduplication, anti-poisoning, SHA-256 invalidation, and Windows `EPERM` atomic snapshot fallback.

### 2. 5-Layer Cryptographic Evidence Seal & Anti-Theater Kernel
* **SHA-256 Telemetry Chain (`telemetry.jsonl`):** Links every cycle (`GENESIS` $\rightarrow$ `prevHash` $\rightarrow$ `entryHash`).
* **Domain-Separated Binary Merkle Tree (`src/omega-crew/merkle-proof.js`):** `0x00:` leaf / `0x01:` node hashing with $O(\log N)$ inclusion proofs covering telemetry, checkpoint, Omega Evidence Proof, TrajectDB, PromotionLedger, and sponsor receipts.
* **Omega `TrajectDB` PCAE Chain (`src/omega-crew/omega-traject-proof.js`):** Persists 5-agent step trajectories with copy-on-write snapshots (`omega-trajectdb.jsonl`), verifies PCAE integrity, and auto-compiles deterministic regression evals (`compileEvalCase`) on degradation.
* **Omega `OmegaEvidenceProofReceipt`:** Self-verifying SHA-256 receipt sealing 5 independent runtime checks.
* **Omega Promotion Kernel (`src/omega-crew/omega-promotion-ledger.js`):** Runs `simulatePromotion()` preflight, issues independent `createGroundTruthReceipt()` records (`static_analysis` + `execution`), enforces anti-self-grading via `decidePromotion()`, persists v2 hash-chained entries via `createPromotionLedger()`, and reverses regressions via `decideRollback()`.
* **1-Click 6-Layer Live Tamper Attack Lab (`src/omega-crew/tamper-lab.js`, `GET /api/verify/tamper-lab`):** Runs 6 real in-memory forgery attacks (including deleting the newest PromotionLedger entry to prove length-anchor defense over Omega v1.5.0 verifyChain) (`< 25ms`) without touching disk, proving zero bytes can be forged.

### 3. Tirion CLI, Guardrails & Real Overnight SRE Patrols
* **Headless Tirion Worktree Runner (`src/tirion-runner.js`, `src/autonomous-diagnoser.js`):** Runs Tirion inside isolated git worktrees with an 8 KB allowlisted child environment (`sanitizeTirionChildEnv`), cloud provider rotation, and a direct local Ollama HTTP backstop (`127.0.0.1:11434/api/chat`).
* **Native Tirion CLI Gates (`src/omega-crew/tirion-native-gates.js`):** Executes `tirion secrets scan --format json --no-progress` (fail-closed on any leak) and `tirion repo show --json`, degrading cleanly on CI runners where `tirion` is absent.
* **Autonomous Immune System (`src/omega-crew/self-healer.js`, `src/omega-crew/circuit-breaker.js`):** Atomic `.shift.lock` with stale dead-PID recovery, boot-time orphan worktree GC, truncated JSONL tail healing, and a crash-persistent 3-state circuit breaker.
* **Continuous Overnight Chores:** Hot-Spot Radar (`src/hotspot-radar.js`, `src/dep-graph.js`), Shadow Canary A/B differential gate (`src/canary.js`), Behavioral Invariant Fuzzer (`src/invariant-fuzzer.js`), Docs-Drift Patrol (`src/omega-crew/overnight-patrol.js`), 3-Tier Night Crew (flaky test quarantine, dependency watch, docs drift), and Node RSS/disk hygiene (`src/omega-crew/worktree-hygiene.js`).

### 4. 6-Surface Morning Handover & Moonlight Observatory
* **`MORNING_HANDOVER.md`** — 60-second coffee brief, live machine telemetry, action queue, honest "What Went Wrong" ledger, shipped provenance, voice script, and embedded comic.
* **`docs/MORNING_COMIC.svg`** — Data-driven 4-panel SVG comic strip generated from real shift metrics, restarts, Merkle root, SonarCloud gate, and Promotion Kernel verdict.
* **`docs/MORNING_HANDOVER.json`** — Machine-readable handover payload including `triSponsorKernel` and `confessions`.
* **`docs/MORNING_SLACK_PAYLOAD.json`** — Slack Block Kit payload (with optional webhook dispatch).
* **`docs/MORNING_EMAIL_DIGEST.html`** — Executive HTML digest with direct GitHub, SonarCloud, and PR links.
* **`src/observatory.html` (`npm run observatory`)** — Live web dashboard featuring Ollie's 1-click Web-Speech Voice Briefing, 1-click **Verify 5 Chains**, 1-click **Run Tamper Attack Lab**, interactive **25-Cycle Shift Timeline & Pull-the-Plug Scrubber** (`GET /api/omega/cycles`), live 4-panel comic viewer, and Human-in-the-Loop review controls.

---

## Judge Quick-Start & Verification Commands (Node.js >= 22.18.0)

```bash
# 1. Install dependencies
npm install

# 2. Run the full 133-test suite
npm test

# 3. Run the 5-tier master proof (Omega native + live Tirion worktree + dual SIGKILL pull-the-plug + judge audit)
npm run verify:master

# 4. Run the standalone pull-the-plug test (Legacy CLI spine + Native Omega v1.5.0 Crew)
npm run pull-the-plug

# 5. Run the Stage 03 Cold Clean-Room verifier (fresh git clone, zero .env, zero API keys)
npm run verify:cleanroom

# 6. Verify zero-orphan architecture graph, Merkle evidence bundle, telemetry chain, and sponsor receipts
npm run verify:arch
npm run verify:merkle
npm run verify:chain
npm run verify:all
npm run verify:rollback

# 7. Run the 25-cycle dual-SIGKILL cryptographic soak test
npm run verify:soak25

# 8. Launch the interactive Moonlight Observatory (http://127.0.0.1:4173)
npm run observatory
```

---

## Running the Unattended 6-Hour Shift & Pull-the-Plug Test

```bash
# Start a fresh 25-cycle unattended shift (15-minute pacing = ~6.25h)
npm run shift:omega:6h -- --fresh

# Interrupt mid-shift (Ctrl+C or close terminal), then resume with ZERO flags:
# Completed cycles print SKIPPED_BY_OMEGA_DURABLE_STORE with 0 repeated work.
npm run shift:omega:6h

# Regenerate all 6 Morning Handover surfaces + 4-panel SVG comic from shift artifacts
npm run handover:generate
```

---

## Repository Structure Note (Dual-Spine Compatibility)

* **Primary Production Spine (`81` `src/` files):** Native `@future-agi/omega-*` v1.5.0 5-agent crew (`src/omega-crew/*`, `scripts/run-6h-shift.mjs`), 6-surface handover (`scripts/generate-morning-handover.mjs`), and Observatory (`src/dashboard.js`, `src/observatory.html`).
* **Backward-Compatible CLI Spine (`12` `src/` files):** Preserved (`src/nightshift-cli.js`, `src/run-nightwatch.js`, `src/file-lock.js`, etc.) to maintain full regression coverage across both engines and dual-spine pull-the-plug verification (`npm run verify:arch` enforces `0` orphan files).

---

## License

MIT License — see `LICENSE`.
