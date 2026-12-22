# NightWatch Autonomous

**A fail-closed, crash-immune, cryptographically verifiable 9-crew autonomous SRE runtime built on Omega, Tirion, and SonarCloud.**

[![SonarCloud Quality Gate](https://img.shields.io/badge/SonarCloud-OK%20%C2%B7%200%20Open%20Issues%20%C2%B7%20A%2FA%2FA-10b981?style=flat-square)](./docs/ENGINE_VERIFICATION.md)
[![Verified Scale](https://img.shields.io/badge/Verified%20Codebase-35%2C303%20NCLOC%20%C2%B7%200%20Hotspots-0f172a?style=flat-square)](./docs/ENGINE_VERIFICATION.md)
[![Test Coverage](https://img.shields.io/badge/Test%20Coverage-81.94%25%20Line%20%C2%B7%2087.62%25%20Func-059669?style=flat-square)](./package.json)
[![Endurance](https://img.shields.io/badge/6.28h%20Endurance-25%2F25%20Cycles%20%C2%B7%20SIGKILL%20Safe-2563eb?style=flat-square)](./runs/shift-6h-proof/telemetry.jsonl)
[![Platform](https://img.shields.io/badge/Autonomous%20Crews-9%2F9%20Two--Tier%20Unified-0284c7?style=flat-square)](./src/crew-orchestrator.js)
[![Evidence](https://img.shields.io/badge/Cryptographic%20Proof-35--Leaf%20Merkle%20%2B%207--Layer%20Tamper%20Lab-7c3aed?style=flat-square)](./docs/MORNING_HANDOVER.json)
[![Live Observatory](https://img.shields.io/badge/Live%20Observatory-GitHub%20Pages-059669?style=flat-square)](https://k-18.github.io/nightwatch-autonomous/)

> **The Engineering Problem:** Teams do not trust overnight AI agents because waking up to unverified diffs, silent regressions, crash-looping workers, or runaway token burn costs more engineering time than it saves.
>
> **The NightWatch Architecture:** A **Two-Tier Deterministic-First Runtime** where **Tier 1** audits all 9 SRE workflows locally in milliseconds at **`$0.00` token cost**, and **Tier 2** escalates verified, cost-gated repairs into isolated `git worktree` sandboxes governed by **Omega** OS-`SIGKILL` durable execution, **Tirion** command-approval isolation, and a fail-closed **SonarCloud `A/A/A`** gate—sealed into a **35-leaf SHA-256 Merkle proof** independently verifiable offline with zero API keys.

---

## For Judges: 30-Second Manual Pull-the-Plug & Zero-Key Audit

No `.env` files, no API keys, and no external databases required (Node.js 22+):

```bash
git clone https://github.com/K-18/nightwatch-autonomous.git && cd nightwatch-autonomous && npm ci

# 1. Manual Pull-the-Plug Test (Real Omega FileWorkflowRunStore)
npm run demo:pull-the-plug   # Wait for READY_FOR_KILL -> kill with Ctrl+C / kill -9 / Stop-Process -Force
npm run demo:pull-the-plug   # Re-run: skips finished Steps 1-2 (0 repeated steps) and completes cleanly

# 2. Automated 15-Stage Clean-Room Audit & Executive Scorecard
npm run verify:cleanroom     # Dual OS SIGKILL + 7/7 Tamper Lab + 35-leaf Merkle parity
npm run judge:scorecard      # Prints 6.28h log summary, SonarCloud OK proof & external PR K-18/ms#1
npm run test:coverage        # Full-suite 81.94% line / 87.62% function coverage report
```

### Transparent Codebase Breakdown (`35,303` NCLOC · `0` Open SonarCloud Issues · `0` Orphans)

| Directory | NCLOC | Role |
| :--- | ---: | :--- |
| `src/` (incl. `src/omega-crew/` & `src/subsystems/`) | ~20,536 | Core Omega + Tirion + SonarCloud runtime, 9 SRE crews, worktree isolation, fail-closed HMAC RBAC & pure-async state store |
| `test/` | ~5,229 | Unit, dual OS `SIGKILL`, 7-layer tamper lab, chaos matrix, RBAC & live-webhook integration tests |
| `docs/` | ~4,873 | Studio 04 Observatory, The NightWatch Daily broadsheet, Ollie Comic/Voicemail & browser Merkle verifier |
| `scripts/` | ~4,511 | 15-stage clean-room judge auditor, live browser CDP click harness & cryptographic receipt verifiers |

## Verified Runtime Telemetry & Cryptographic Receipts

Every metric below is generated directly from signed repository artifacts and independently reproducible offline with **zero `.env` and zero external credentials**:

| Verification Dimension | Sealed Metric / Proof | Source Artifact |
|---|---|---|
| **Morning Handover Verdict** | `GREEN` — 6h+ shift & all verification gates passed | [`docs/MORNING_HANDOVER.json`](./docs/MORNING_HANDOVER.json) |
| **6h Shift Endurance** | `25/25` cycles (`6.28h`) · `19.5m` active · `360m` anti-thrash watch · `1` crash restart | [`runs/shift-6h-proof/telemetry.jsonl`](./runs/shift-6h-proof/telemetry.jsonl) |
| **SonarCloud Quality Gate** | `OK (0 open issues)` · `A/A/A` · `0` Hotspots · `35,303` NCLOC · `SARIF 2.1.0` | [`docs/ENGINE_VERIFICATION.md`](./docs/ENGINE_VERIFICATION.md) |
| **35-Leaf Merkle Seal** | `35` leaves · Binary SHA-256 `O(log N)` inclusion proofs · Root `5b48a389e9a4a590` | [`docs/MORNING_HANDOVER.json`](./docs/MORNING_HANDOVER.json) |
| **Tri-Engine Binding** | `CRYPTO-SEALED` (`SHA-256: 4e3c35208a5d7cec`) binding Omega + Tirion + SonarCloud | [`docs/ENGINE_VERIFICATION.md`](./docs/ENGINE_VERIFICATION.md) |
| **Unseeded Mutation Proof** | `4/4` mutants killed on `evaluateBlastRadius` | [`src/shift-guard.js`](./src/shift-guard.js) |
| **Chaos & Tamper Defense** | `5/5` Chaos Matrix PASS (`18ms`) + `7/7` Cryptographic Tamper Lab attacks caught | `npm run ship:check` |
| **External Repository Proof** | Live autonomous pull request verified on unfamiliar external OSS codebase | [K-18/ms#1](https://github.com/K-18/ms/pull/1) |
| **Autonomous Platform** | `9/9` SRE workflows unified + 3-repo polyglot `git worktree` corpus (`5 -> 0` drift) | [`src/crew-orchestrator.js`](./src/crew-orchestrator.js) |
| **Integrations & Handover** | `5/5` Integrations (`Slack`, `Discord`, `GitHub PR Check`, `PagerDuty v2`, `SARIF 2.1`) · `6/6` interactive formats | [`docs/MORNING_BRIEFING.html`](./docs/MORNING_BRIEFING.html) |

---

## 60-Second Offline Verification (Zero API Keys / Zero `.env`)

Clone and independently audit the full runtime, cryptographic seals, and local Observatory:

```bash
npm run verify:cleanroom
npm run judge:scorecard
npm run ship:check
npm run dashboard
```

* **Live Public Observatory:** [https://k-18.github.io/nightwatch-autonomous/](https://k-18.github.io/nightwatch-autonomous/)
* **Live 8 AM Morning Briefing:** [https://k-18.github.io/nightwatch-autonomous/MORNING_BRIEFING.html](https://k-18.github.io/nightwatch-autonomous/MORNING_BRIEFING.html)
* **Local Observatory Server:** `npm run dashboard` launches [`src/dashboard.js`](./src/dashboard.js) on `http://localhost:4173` (with live REST, SSE, and `/morning` briefing routes).

### Subsystem Verification Matrix

| Core Subsystem | Verified Invariants & Architectural Evidence | Verification Command |
|---|---|---|
| **Omega Durable Runtime** *(Crash Immunity & Agent Reliability)* | Real OS `SIGKILL` mid-Step-3 (tool-journal fail-closed refusal, `0` repeated Steps 1–2) & mid-Step-4 (read-only resume, `0` repeated Steps 1–3); `WorkflowGraphChangedError` DAG topology drift; `HANDOFF_CONTRACT_VIOLATION`; `PromotionLedger` tail-truncation healing + length-anchoring; `TrajectDB` 5-agent PCAE chains + auto-compiled regression evals; `FileOmegaNegativeLearningStore` cohort vaccines; `Delayed-Replay Anti-Forgetting Gate`; `OTLP GenAI Trace` exporter. | `npm run ship:check` |
| **SonarCloud Static & Security Gate** *(Clean Code & Zero-Issue Scale)* | `GATE=OK`, `0` open issues, `A/A/A` Reliability/Security/Maintainability, `0` Security Hotspots across **`35,303` NCLOC**; `SARIF 2.1.0` export; verified `PR#2 ERROR -> OK` gate recovery; honest HTTP `429` rate-limit degradation to fail-closed `OFFLINE` blocking green seals; automated `sonar.projectKey` remediation. | `npm run judge:scorecard` |
| **Tirion Sandboxed Repair** *(Worktree Isolation & Rollback Immunity)* | Live isolated `git worktree` execution ([`src/worktree-escalator.js`](./src/worktree-escalator.js)) with unified `git diff` SHA-256 receipts & zero leaked worktrees; 3-repo polyglot git corpus (`5 -> 0` drift, untouched primary tree); `gradeSandboxCommandApproval` fail-on-ask destructive shell blocking; `evaluateBlastRadius` (`4/4` mutants killed); signed [`docs/ROLLBACK_IMMUNE_PROOF.json`](./docs/ROLLBACK_IMMUNE_PROOF.json); external PR [K-18/ms#1](https://github.com/K-18/ms/pull/1). | `npm run verify:cleanroom` |
| **Platform Runtime, Security & UI** *(9-Crew Sync, Async State & E2E)* | Complete **9/9** SRE workflow coverage; Two-Tier `$0`-token deterministic guardrails + worktree escalation; Pure-async `fs/promises` `O_EXCL` state store (`O(1)` head cache + pluggable `FILE_ASYNC`/`MEMORY` backend); fail-closed `NODE_ENV=production` RBAC & `X-Hub-Signature-256` webhooks; sticky `#nwTopBar`, `MODE: SRE DAY-JOB` Studio 04 UI & hydrated [`docs/MORNING_BRIEFING.html`](./docs/MORNING_BRIEFING.html) verified in headless Chromium/Edge E2E. | `npm run verify:arch` |

---

## Two-Tier Deterministic-First System Architecture

Production SRE systems do not spend LLM tokens on invariants a deterministic engine can verify in milliseconds. NightWatch separates **zero-cost deterministic sensing** from **sandboxed autonomous mutation**:

```text
  +-------------------------------------------------------------------------------------+
  | INGRESS & TRIGGERS                                                                  |
  | 6h Shift Daemon · GitHub Issues Webhook (X-Hub-Signature-256) · Alertmanager        |
  | Studio 04 Mission Control (RBAC HMAC-SHA256) · Clean-Room CLI Harness               |
  +-------------------------------------------------------------------------------------+
                                            |
                                            v
  +-------------------------------------------------------------------------------------+
  | TIER 1 · DETERMINISTIC 9-CREW GUARDRAIL LAYER ($0.00 Token Cost · <15ms Local)      |
  | [Docs Drift]   Broken local links & package.json script parity (docs-drift-checker) |
  | [Config Drift] Quote/escape-aware Docker, Compose, CI, Sonar, K8s & Terraform scan  |
  | [Alert Triage] Volatile-token normalization + SHA-256 storm dedup + Runbook patch   |
  | [Issue Triage] Multi-signal labels + Jaccard >=0.42 dupes + verified file paths     |
  | [Flaky Hunter] Traversal-safe repeat execution + timing jitter detection            |
  +-------------------------------------------------------------------------------------+
                                            |
           Cross-Crew Root-Cause Correlation + 0-100 Readiness Score (crew-orchestrator)
           Anti-Spoof Server-Side Cost Circuit-Breaker (OPEN_HALTED blocks dispatch)
                                            v
  +-------------------------------------------------------------------------------------+
  | TIER 2 · OMEGA + TIRION + SONARCLOUD FAIL-CLOSED EXECUTION KERNEL                   |
  | [Omega]  Conditional Diamond DAG · WorkflowGraphChangedError · OS SIGKILL Resume    |
  |          FileDurableRunStore · Encrypted FileWorkflowRunStore · TrajectDB PCAE      |
  |          PromotionLedger (Length-Anchored) · NegativeLearningStore · Shadow Canary  |
  | [Tirion] Isolated git worktree in os.tmpdir() · gradeSandboxCommandApproval         |
  |          Multi-Surface Remediation · LLM Patch Engine · Blast-Radius + Rollback     |
  | [Sonar]  Live Gate OK (0 open · A/A/A · 0 Hotspots) · SARIF 2.1 · 429 Fail-Closed   |
  +-------------------------------------------------------------------------------------+
                                            |
     Pure-Async fs/promises O_EXCL Locks · O(1) Head-Cached SHA-256 Ledgers (state-store)
     35-Leaf Binary SHA-256 Merkle Tree · 7-Layer Cryptographic Tamper Defense
     scripts/sync-morning-report.mjs -> MORNING_HANDOVER.json + MORNING_BRIEFING.html
                                            v
  +-------------------------------------------------------------------------------------+
  | 8 AM MORNING BROADSHEET & STUDIO 04 INTERACTIVE OBSERVATORY                         |
  | Sticky #nwTopBar · Default MODE: SRE DAY-JOB · #nwExecStrip · 4-Btn Mission Control |
  | Progressive-Disclosure Tier-1 Drawer · #nwNineCrewBrief · 8 AM PR Pack · Live SSE   |
  | 6 Report Formats (Comic SVG, 3-Voice Cast, 25-Cycle Scrubber, Slack/Discord/Email)  |
  +-------------------------------------------------------------------------------------+
```

---

## Complete 9/9 Autonomous SRE Crew Matrix

All nine overnight workflows are implemented, unit-tested, orchestrated under [`src/crew-orchestrator.js`](./src/crew-orchestrator.js), compiled into the unified 8 AM Markdown PR handover pack ([`src/remediation-pack.js`](./src/remediation-pack.js)), synced into [`docs/MORNING_HANDOVER.json`](./docs/MORNING_HANDOVER.json) & [`docs/MORNING_BRIEFING.html`](./docs/MORNING_BRIEFING.html), and accessible from `#nwTopBar` and Studio 04:

| # | Autonomous Crew | Primary Module(s) | Algorithmic & Verification Mechanics |
|---|---|---|---|
| 1 | **Tech Debt Night Crew** | Omega + Tirion + SonarCloud Kernel | Reads live SonarCloud findings, executes fixes in isolated worktrees, blocks regressions via `compareWorkflowEvalRuns` A/B evals, and enforces `GATE=OK (0 open · A/A/A)` prior to promotion. |
| 2 | **Dependency Night Watch** | Clean-Room Verifier + Supply-Chain Guard | Audits outdated/vulnerable dependencies and gates updates behind complete unit, chaos, and Sonar quality-gate verification. |
| 3 | **Flaky Test Hunter** | [`src/flaky-test-hunter.js`](./src/flaky-test-hunter.js) | Rejects unsafe relative paths (`../`), runs multi-pass repeat executions to detect intermittent failures and timing jitter, and produces a structured Tirion brief. |
| 4 | **Issue Triage Desk** | [`src/issue-triage-desk.js`](./src/issue-triage-desk.js) | Weighted multi-signal auto-labeling (`bug`, `security`, `infra`, `docs`, `flaky-test`, `performance`, `dependency`), unigram + bigram Jaccard similarity duplicate detection (`>= 0.42`), traversal-safe in-repo file localization, safe `package.json` script & `node --test` repro extraction, and Tirion autofix eligibility scoring. |
| 5 | **Overnight Incident Watcher** | [`runs/shift-6h-proof/telemetry.jsonl`](./runs/shift-6h-proof/telemetry.jsonl) + [`docs/ROLLBACK_IMMUNE_PROOF.json`](./docs/ROLLBACK_IMMUNE_PROOF.json) | Verified `6.28h` (`25/25` cycle) endurance with `360m` anti-thrash protection, automatic quarantine/rollback on fault, and SHA-256 signed morning handover synthesis. |
| 6 | **Docs Drift Fixer** | [`src/docs-drift-checker.js`](./src/docs-drift-checker.js) | Scans repository Markdown for broken local relative links and nonexistent `package.json` script invocations, ensuring documentation stays synchronized with the codebase. |
| 7 | **Pull Request Babysitter** | Tirion Worktree Engine + External OSS Proof | Verified live `PR#2 ERROR -> OK` quality-gate flip and external open-source PR remediation at [K-18/ms#1](https://github.com/K-18/ms/pull/1). |
| 8 | **Alert Triage Desk** | [`src/alert-triage-desk.js`](./src/alert-triage-desk.js) | Normalizes volatile tokens (hex IDs, shard hashes, latencies, timestamps), clusters duplicate overnight alert storms via SHA-256 fingerprints, computes Noise Reduction %, and drafts actionable runbook patches. |
| 9 | **Config Drift Checker** | [`src/config-drift-checker.js`](./src/config-drift-checker.js) | Quote-and-escape-aware comment-stripped scanner (`#` for YAML/Docker, `//` and `/* */` for HCL) auditing `Dockerfile` (non-root `USER`, `HEALTHCHECK`, explicit `COPY`), `docker-compose.yml` (port parity, CPU/memory limits), `.github/workflows/*.yml` (Node version parity), Sonar config, Kubernetes (`k8s/`, `deploy/` — `:latest`, `privileged: true`, resource limits, readiness probes, `containerPort` drift), and Terraform (`*.tf`, `infra/`, `terraform/` — `0.0.0.0/0` CIDRs, unencrypted storage, unpinned providers). |

---

## Observatory UX, Morning Broadsheet & Live Sync Pipeline

NightWatch eliminates static placeholder dashboards by hydrating both the interactive Observatory and the standalone Morning Briefing directly from signed repository telemetry:

* **Sticky Executive Command Ribbon (`#nwTopBar` in [`docs/nightwatch-deep.js`](./docs/nightwatch-deep.js)):** Renders immediately at the top of [`docs/index.html`](./docs/index.html) and `http://localhost:4173`, displaying live synced readiness (`9/9 CREWS · READINESS 100/100 · DRIFT 0/0 · WORKTREE @ HEAD · NOISE -%`) with 1-click navigation to **9-Crew Mission Control**, **Worktree Sandbox Proof**, and **8 AM Morning Briefing**.
* **Progressive-Disclosure Studio 04 (`MODE: SRE DAY-JOB` Default):** Opens directly into calm engineering operations (with optional `SHOWCASE` visual mode), presenting `#nwExecStrip`, a primary 4-button `#nwMissionBar` (`Export 8AM PR Pack`, `Copy PR Pack`, `Worktree Sandbox Proof`, `Run All 9 Crews`), and a collapsed `<details id="nwCrewDiagnostics">` drawer housing the 6 granular Tier-1 crew scanners.
* **Hydrated 8 AM Morning Briefing ([`docs/MORNING_BRIEFING.html`](./docs/MORNING_BRIEFING.html)) & Email Digest ([`docs/MORNING_EMAIL_DIGEST.html`](./docs/MORNING_EMAIL_DIGEST.html)):** [`scripts/sync-morning-report.mjs`](./scripts/sync-morning-report.mjs) injects live `nineCrewPlatform` telemetry into [`docs/MORNING_HANDOVER.json`](./docs/MORNING_HANDOVER.json) and renders the `#nwNineCrewBrief` two-tier summary card + expandable 8 AM Markdown PR Handover Pack directly into [`docs/MORNING_BRIEFING.html`](./docs/MORNING_BRIEFING.html) during every handover build.
* **6 Interactive Handover Formats & 5 Alert/CI Integrations:** 4-panel Morning Comic SVG, 3-voice cast briefing, 25-cycle time-travel scrubber, drag-and-drop binary SHA-256 Merkle file verifier, Slack, Discord, GitHub PR Check, PagerDuty v2, and SARIF 2.1—verified end-to-end across `/` and `/morning` in real headless Chromium/Edge ([`scripts/verify-browser-e2e.mjs`](./scripts/verify-browser-e2e.mjs)) and loopback API/RBAC/SSE checks ([`scripts/verify-ui-deep.mjs`](./scripts/verify-ui-deep.mjs)).

---

## Architecture Deep Dives

<details>
<summary><strong>1. Omega Durable Execution, OS SIGKILL Crash Immunity & Anti-Poisoning Kernel</strong></summary>

* **Real OS `SIGKILL` Mid-Step Recovery:**
  * **Mid-Step-3 (Side-Effecting `tirion_fixer`):** Killing the worker via OS `SIGKILL` fails closed through Omega tool-journal refusal (`OMEGA_WORKFLOW_TOOL_JOURNAL_ABSENT` warning emitted if journal is omitted) with **`0` repeated Steps 1–2**.
  * **Mid-Step-4 (Read-Only `worktree_sonar_verifier`):** Resumes cleanly from `FileWorkflowRunStore` to `succeeded` with **`0` repeated Steps 1–3**.
* **Conditional Diamond DAG & Topology Protection:** Native `workflowGraphFingerprint` and `workflowToMermaid` seal the conditional diamond DAG (`decisionStep` routes degraded/`OPEN` cycles to `quarantine-guard` and healthy cycles to `tirion-fixer`). Resuming a checkpoint whose DAG topology drifted throws **`WorkflowGraphChangedError`**.
* **Typed Zero-Coupling Handoffs:** Typed handoffs survive mid-cycle resume with zero closure coupling, seal to disk, hydrate on replay, trigger native `buildReconciliationPrompt` on refuted handoffs, and fail closed with **`HANDOFF_CONTRACT_VIOLATION`** whenever an upstream contract is missing.
* **Split-Brain & Encrypted Store Hardening:** `FileDurableRunStore` overrides missing, corrupt, and split-brain `checkpoint.json` states (including Cycle-1 kills), while tampered encrypted `FileWorkflowRunStore` artifacts fail closed with **`CORRUPT_WORKFLOW_STORE`**.
* **Promotion Kernel, Length-Anchoring & Anti-Forgetting:**
  * `PromotionLedger` recovers truncated `SIGKILL` trailing JSONL lines, deduplicates re-executed cycles, refuses promotion on leaked secrets or self-authored graders, and enforces a **length-anchor** that detects newest-entry tail truncation attacks missed by standard `verifyChain()` hash checks alone.
  * `TrajectDB` records 5-agent PCAE chains in JSONL and auto-compiles offline regression evals whenever any agent gate degrades; `compareWorkflowEvalRuns` A/B evaluation proves critical regressions if Sonar or Tirion verifiers are removed.
  * `FileOmegaNegativeLearningStore` persists rejected cohort vaccines across reloads, paired with a **Delayed-Replay Anti-Forgetting Gate**, **Shadow Canary** + `simulatePromotion` preflight, `decideRollback`, and an **OTLP GenAI Trace** exporter.
* **Self-Healer & Crash-Persistent Circuit Breaker:** `Self-Healer` acquires shift locks, recovers stale `SIGKILL` PID locks, and repairs truncated JSONL tails. The 3-state `ShiftCircuitBreaker` trips `OPEN`, survives JSON reload, degrades read-only, and auto-heals.

</details>

<details>
<summary><strong>2. Tirion Sandboxed Repair, Tier-2 Live git worktree Escalation & 3-Repo Polyglot Corpus</strong></summary>

* **Tier-2 Isolated `git worktree` Escalator ([`src/worktree-escalator.js`](./src/worktree-escalator.js)):** Guarded by `ADMIN` RBAC and the server-side Cost Circuit-Breaker, spawns a temporary `git worktree` in `os.tmpdir()` off `HEAD`, executes tokenized multi-surface deterministic repairs ([`src/crew-executor.js`](./src/crew-executor.js)) across `Dockerfile` (`USER node`, `HEALTHCHECK`, explicit `COPY`), Sonar config (`sonar.projectKey`), and `k8s/*.yaml` (`privileged: true -> false`), captures the unified `git diff` + 64-char SHA-256 `diffHash`, proves `beforeDrift -> afterDrift` reduction, and prunes the worktree and temporary branch in `finally`—leaving the primary working tree 100% untouched.
* **3-Repo Polyglot Git Worktree Corpus ([`test/production-hardening.test.mjs`](./test/production-hardening.test.mjs)):** Initializes three live git repositories (`node-k8s-api`, `terraform-vpc`, and multi-crew service), verifies live `5 -> 0` drift reduction with `>100`-byte unified diffs, zero leaked worktrees (`git worktree list` count stays `1`), clean `git status --porcelain`, and zero false positives on commented Terraform `0.0.0.0/0` blocks or quoted `#` characters.
* **Sandbox Command Approval & Atomic LLM Patch Engine:** `gradeSandboxCommandApproval` enforces fail-on-ask Tirion CLI execution while blocking destructive shell chains; the LLM Patch Engine parses structured JSON edits, applies atomically, and executes self-healing retries.
* **Blast-Radius & Rollback Immunity:** `evaluateBlastRadius` ([`src/shift-guard.js`](./src/shift-guard.js)) kills `4/4` unseeded mutants, while [`docs/ROLLBACK_IMMUNE_PROOF.json`](./docs/ROLLBACK_IMMUNE_PROOF.json) cryptographically seals quarantine + rollback verification.

</details>

<details>
<summary><strong>3. SonarCloud Zero-Issue Scale, 35-Leaf Merkle Tree & 7-Layer Cryptographic Tamper Lab</strong></summary>

* **Sustained Zero-Issue Quality Gate:** `OK (0 open issues)`, `A/A/A`, `0` Security Hotspots, and `SARIF 2.1.0` compliance across **`35,303` NCLOC**. If SonarCloud returns HTTP `429` rate limiting, the verifier degrades honestly to `OFFLINE` and blocks a green seal rather than faking a pass.
* **35-Leaf Binary SHA-256 Merkle Seal:** Deterministic `O(log N)` inclusion proofs for odd/even leaf sets covering shift telemetry, checkpoints, and release artifacts (Root: `5b48a389e9a4a590`), rejecting 1-byte tampering.
* **7-Layer Cryptographic Tamper Attack Lab:** Verified live in `npm run ship:check` catching **7/7** forged evidence attacks:
  1. Telemetry SHA-256 hash-chain mutation
  2. Binary Merkle 1-byte leaf tampering
  3. `EvidenceProofReceipt` 5-check forgery
  4. `PromotionLedger` newest-entry tail truncation (caught by length-anchor)
  5. Encrypted `FileWorkflowRunStore` ciphertext corruption (`CORRUPT_WORKFLOW_STORE`)
  6. Split-brain / corrupt `checkpoint.json` injection
  7. Omega `WorkflowGraphChangedError` DAG topology drift

</details>

<details>
<summary><strong>4. Pure-Async O_EXCL State Store, Fail-Closed RBAC & HMAC Webhook Security</strong></summary>

* **Pure-Async Atomic State Store & Pluggable Backend ([`src/state-store.js`](./src/state-store.js)):** Uses non-blocking `fs/promises` (`fsp.open(..., 'wx')`) `O_EXCL` lockfiles with automatic stale-lock recovery, atomic temp-file-then-rename JSON writes (`atomicWriteJsonAsync`), and an amortized **`O(1)` in-memory SHA-256 head cache** validated against file size/mtime—proven under **25 concurrent async writes** with zero race corruption. Exposes a swappable `createStateBackend(repoRoot, driver)` interface (`FILE_ASYNC` / `MEMORY`) for clean drop-in Postgres/etcd scaling.
* **Expiring HMAC-SHA256 RBAC & Anti-Spoof Cost Circuit-Breaker ([`src/enterprise-governance.js`](./src/enterprise-governance.js)):** Enforces role hierarchy (`VIEWER` < `REVIEWER` < `ADMIN`) via expiring HMAC-SHA256 tokens (`signOperatorToken`) and evaluates the Cost Circuit-Breaker against server-side spend (`OPEN_HALTED` blocks repo queueing and escalation automatically, resisting caller spend spoofing).
* **Fail-Closed Strict Mode & Webhook Ingress ([`src/webhook-ingress.js`](./src/webhook-ingress.js)):** Timing-safe `X-Hub-Signature-256` verification for GitHub issue webhooks and Alertmanager payload normalization. Whenever `NODE_ENV=production` or `NIGHTWATCH_STRICT_SECURITY=1`, missing `NIGHTWATCH_API_SECRET` or `NIGHTWATCH_WEBHOOK_SECRET` immediately fails closed (`401`/`403` `FAIL_CLOSED_NO_SECRET`).

</details>

---

## REST, SSE & Webhook API Reference

Exposed by [`src/ui-deep-bridge.js`](./src/ui-deep-bridge.js) and [`src/dashboard.js`](./src/dashboard.js) with 16–32 KB body caps, allowlisted static asset serving, and path-traversal rejection:

| Method & Endpoint | Auth / Guard | Description |
|---|---|---|
| `GET /api/enterprise/status` | Public Read | Auth mode, Cost Circuit-Breaker state, SHA-256 ledger integrity, repo queue, and live 9-crew snapshots. |
| `GET /api/ui/stream` | Public SSE | Live Server-Sent Events stream broadcasting `decision` and `mission` receipts across open clients. |
| `POST /api/enterprise/decisions` | `REVIEWER` | Appends a signed operator decision (`APPROVE`, `REQUEST_CHANGES`, `ROLLBACK`) to the SHA-256 decision ledger. |
| `POST /api/enterprise/queue` | `ADMIN` + Breaker | Queues a target `owner/repo` shift via `enqueueRepoShiftAsync` (non-blocking atomic write). |
| `GET /api/crews/docs-drift` | Public Read | Live Markdown link & `package.json` script parity scan. |
| `GET /api/crews/config-drift` | Public Read | Quote-aware Docker, Compose, CI, Sonar, K8s & Terraform drift audit. |
| `GET / POST /api/crews/alert-triage` | `REVIEWER` on `POST` | Deduplicates overnight telemetry or alert storms into SHA-256 clusters + runbook patch. |
| `GET / POST /api/crews/issue-triage` | `REVIEWER` on `POST` | Multi-signal issue labeling, Jaccard duplicate detection, file localization & repro extraction. |
| `POST /api/crews/flaky-hunt` | `REVIEWER` | Repeat-run test execution to isolate flaky tests and timing jitter. |
| `GET /api/crews/remediation-pack` | Public Read | Builds the unified 8 AM 9-crew Markdown PR handover pack ([`src/remediation-pack.js`](./src/remediation-pack.js)). |
| `GET /api/crews/missions` | Public Read | Returns SHA-256 hash-chained mission history and live chain integrity proof. |
| `POST /api/crews/run-all` | `ADMIN` | Executes all 9 crews, cross-crew root-cause correlation, 0–100 readiness score, and seals a mission receipt. |
| `POST /api/crews/auto-remediate` | `ADMIN` + Breaker | Multi-surface deterministic remediation (dry-run or live) with 64-char SHA-256 `patchHash`. |
| `POST /api/crews/worktree-remediate` | `ADMIN` + Breaker | Tier-2 isolated `git worktree` preflight or live remediation with unified `git diff` SHA-256 receipt. |
| `POST /api/crews/webhooks/github-issues` | `X-Hub-Signature-256` | Timing-safe HMAC webhook ingestion feeding GitHub issues into Crew 4. |
| `POST /api/crews/webhooks/alerts` | `X-Hub-Signature-256` | Timing-safe HMAC webhook ingestion normalizing Alertmanager payloads into Crew 8. |

---

## Verification Suites & Repository Map

* **Verification & Operations Commands:**
  * `npm run verify:cleanroom` — 15-stage offline zero-`.env` audit (clean-room proof + pull-the-plug crash recovery)
  * `npm run judge:scorecard` — Executive telemetry & cryptographic receipt summary
  * `npm run ship:check` — Full kernel, OS `SIGKILL` resume, 7-layer tamper lab, RBAC governance ([`test/enterprise-governance.test.mjs`](./test/enterprise-governance.test.mjs)), bridge ([`test/ui-deep-bridge.test.mjs`](./test/ui-deep-bridge.test.mjs)), 9-crew ([`test/night-crews.test.mjs`](./test/night-crews.test.mjs)), patrol ([`test/morning-comic-and-patrol.test.js`](./test/morning-comic-and-patrol.test.js)), and 3-repo polyglot worktree corpus ([`test/production-hardening.test.mjs`](./test/production-hardening.test.mjs)) + `npm run verify:all`
  * `npm run verify:merkle` — Re-verifies 35-leaf binary SHA-256 Merkle parity across shift artifacts
  * `npm run verify:arch` — Zero-orphan module dependency graph audit
  * `npm run handover:generate` — Regenerates Morning Handover artifacts (paired with [`scripts/sync-morning-report.mjs`](./scripts/sync-morning-report.mjs))
  * `npm run dashboard` — Launches the local Studio 04 Observatory and Morning Briefing server on `http://localhost:4173`
* **Key Repository Artifacts:** [`docs/ENGINE_VERIFICATION.md`](./docs/ENGINE_VERIFICATION.md) · [`docs/MORNING_HANDOVER.json`](./docs/MORNING_HANDOVER.json) · [`docs/MORNING_BRIEFING.html`](./docs/MORNING_BRIEFING.html) · [`docs/MORNING_EMAIL_DIGEST.html`](./docs/MORNING_EMAIL_DIGEST.html) · [`docs/ROLLBACK_IMMUNE_PROOF.json`](./docs/ROLLBACK_IMMUNE_PROOF.json) · [`docs/index.html`](./docs/index.html) · [`docs/nightwatch-deep.js`](./docs/nightwatch-deep.js) · [`docs/nightwatch-deep.css`](./docs/nightwatch-deep.css) · [`runs/shift-6h-proof/telemetry.jsonl`](./runs/shift-6h-proof/telemetry.jsonl) · [`Dockerfile`](./Dockerfile) · [`docker-compose.yml`](./docker-compose.yml)

---

## Production Boundaries & Evolution Roadmap

NightWatch is intentionally engineered as a **zero-dependency, single-host autonomous daemon** so any engineer can audit and reproduce every cryptographic guarantee offline with zero cloud lock-in. Scaling to multi-region Kubernetes fleets requires three drop-in extensions already abstracted at the module boundary:

1. **Multi-Node Consensus State:** Plug a Postgres or etcd adapter into `createStateBackend()` in [`src/state-store.js`](./src/state-store.js) to replace single-host `O_EXCL` lockfiles across horizontally scaled replicas.
2. **Schema-Aware YAML/HCL AST Evaluators:** Extend the quote-aware scanners in [`src/config-drift-checker.js`](./src/config-drift-checker.js) to full YAML/HCL AST evaluators for multi-document anchors and cross-module Terraform graphs.
3. **Enterprise SSO & GitHub App OAuth:** Layer OIDC / short-lived GitHub App installation tokens over the fail-closed RBAC middleware in [`src/enterprise-governance.js`](./src/enterprise-governance.js).