<div align="center">

# NightWatch Autonomous

**An autonomous SRE maintenance and reliability crew built with Tirion, orchestrated on Omega v1.5.0, and strictly gated by SonarQube Cloud.**

[![SonarQube Cloud](https://img.shields.io/badge/SonarQube_Cloud-PASSED-34D399?style=for-the-badge&logo=sonarcloud)](https://k-18.github.io/nightwatch-autonomous)
[![Open Issues](https://img.shields.io/badge/Open_Issues-0-38BDF8?style=for-the-badge)](#static-analysis--automated-remediation)
[![Coverage](https://img.shields.io/badge/Coverage-80.8%25_%7C_81.4%25_New-A78BFA?style=for-the-badge)](#static-analysis--automated-remediation)
[![Omega Runtime](https://img.shields.io/badge/Omega_DAG-v1.5.0-38BDF8?style=for-the-badge)](#durable-execution--crash-recovery)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D22.18.0-339933?style=for-the-badge&logo=node.js)](./package.json)
[![License: MIT](https://img.shields.io/badge/License-MIT-F59E0B?style=for-the-badge)](./LICENSE)

[Live Observatory & Merkle Verifier](https://k-18.github.io/nightwatch-autonomous) | [Unattended Run Logs](./runs/) | [Architecture](#system-architecture) | [Pull-the-Plug Test](#pull-the-plug-crash-recovery-test) | [CLI Reference](#verification--audit-cli-reference)

</div>

---

Most autonomous coding agents are unsafe to leave running unattended overnight. **NightWatch** is engineered for real on-call reliability: it caught our own red CI at 3:00 AM and refused to ship, survived a hard OS `SIGKILL` mid-shift without repeating a single completed step, and delivers an honest, human-readable 6:00 AM handover instead of raw JSON logs.

### Production Telemetry Snapshot (`commit 4a0779cf`)

| Metric | Verified Value | Audit Artifact |
| :--- | :--- | :--- |
| **Unattended Soak Duration** | `6.26 hours` (`25` cycles: `19.5m` active / `360m` pacing) | [`runs/`](./runs/) |
| **Hard OS `SIGKILL` Recovery** | `0` repeated completed steps (SHA-256 Merkle WAL) | `npm run pull-the-plug` |
| **SonarQube Cloud Quality Gate** | `PASSED` (`0` open issues, `A / A / A` ratings) | `npm run verify:sonar` |
| **Test Coverage** | `80.8%` overall / `81.4%` on new code | `npm run test:coverage` |
| **Merge Safety Policy** | `ZERO AUTO-MERGE` (isolated PRs: `PR #2`, `K-18/mo#1`) | `npm run verify:governor` |
| **Runaway Cost Guardrail** | Hard `$0.42` budget cap per shift | `npm run verify:all` |
| **Cryptographic Evidence** | `35 / 35` sealed SHA-256 Merkle leaves | `npm run verify:merkle` |

---

## System Architecture

NightWatch binds multi-agent orchestration (**Omega v1.5.0**), automated code remediation (**Tirion v0.5.0**), and static analysis (**SonarQube Cloud**) into a closed-loop Conditional Diamond DAG with a hard human-approval boundary.

```mermaid
flowchart LR
    subgraph OMEGA["Omega v1.5.0 Conditional Diamond DAG"]
        direction TB
        W["Watcher / Triage Agent<br/>CI, Logs & Sonar Signals"]
        WAL[("SHA-256 Merkle WAL<br/>src/wal.js (35 Leaves)")]
        BUD["Budget & Guardrail Governor<br/>Hard $0.42 Cap"]
    end

    subgraph TIRION["Tirion v0.5.0 + Vortex OAuth"]
        direction TB
        T["Tirion Worker Agent<br/>Isolated Patch & S4036 Fixes"]
        TEST["Tier-1 & Regression Suite<br/>Node Test Runner"]
    end

    subgraph SONAR["SonarQube Cloud Gate"]
        direction TB
        QG{"Unmodified Quality Gate<br/>0 Issues | A/A/A | 81.4% New"}
    end

    subgraph HANDOVER["6:00 AM Morning Handover"]
        direction TB
        PR["Isolated Human PR<br/>ZERO AUTO-MERGE"]
        BR["The NightWatch Daily<br/>Broadsheet + Confessions"]
        AV["Ollie 6 AM Voicemail<br/>4-Panel Comic + Slack/Email"]
        OBS["Live Web Observatory<br/>Browser Merkle Verifier"]
    end

    W -->|Dispatch Defect| T
    W <-->|Seal & Resume| WAL
    BUD -.->|Enforce Cap| W
    T --> TEST
    TEST --> QG
    QG -->|FAIL / RED| T
    QG -->|PASS / GREEN| PR
    PR --> BR
    WAL --> BR
    BR --> AV
    WAL --> OBS
```

### Agent Crew & Handoff Topology

| Agent Role | Responsibility | Downstream Handoff |
| :--- | :--- | :--- |
| **Watcher / Triage Agent** | Monitors CI status, repository health, and SonarQube issues across overnight pacing cycles. | Dispatches failing targets to **Tirion Worker** |
| **Tirion Worker Agent** | Generates isolated patches and security remediations (e.g., rule `S4036`, test fixes) without touching `main`. | Submits verified diffs to **SonarQube Gatekeeper** |
| **SonarQube Gatekeeper** | Evaluates the unmodified Quality Gate and blocks any non-compliant change from advancing. | Surfaces passing PRs to **Morning Handover Agent** |
| **Morning Handover Agent** | Seals the 35-leaf SHA-256 Merkle ledger and generates all 6:00 AM team briefings. | Publishes broadsheet, voicemail, comic, and Slack/email digests |

---

## Durable Execution & Crash Recovery

NightWatch runs on `@future-agi/omega-core`, `@future-agi/omega-memory`, `@future-agi/omega-sdk`, and `@future-agi/omega-workflow-graph-provider` (`^1.5.0`), paired with an append-only **SHA-256 Merkle Write-Ahead Log** (`src/wal.js`).

```mermaid
sequenceDiagram
    autonumber
    participant S as Supervisor / Omega DAG
    participant W as Worker Process
    participant L as SHA-256 Merkle WAL
    participant OS as Operating System

    S->>W: Start Shift (Cycle N, Steps 1..K)
    W->>L: Execute Step 1 -> Seal SHA-256 Leaf
    W->>L: Execute Step 2 -> Seal SHA-256 Leaf
    Note over W,OS: Mid-Job Fault Injection (Pull-the-Plug)
    OS--xW: Hard SIGKILL (Stop-Process -Force / kill -9)
    Note over W: Process Terminated Instantly
    S->>W: Restart (--resume)
    W->>L: Read & Verify Merkle Chain Integrity
    L-->>W: Steps 1..2 Sealed (Verified)
    W->>W: Skip Steps 1..2 (0 Repeated Completed Steps)
    W->>L: Resume Exact Line -> Execute Step 3 -> Seal Leaf
    W-->>S: Shift Complete | Judge Scorecard GREEN
```

---

## Static Analysis & Automated Remediation

NightWatch was engineered from scratch with **Tirion v0.5.0** connected directly to **SonarQube Cloud** via **Vortex OAuth**:

* **Tier-1 Engineering:** Built the core security layer and SHA-256 WAL, passing `11/11` Tier-1 verification tests.
* **Tier-2 Live Remediation:** Caught and fixed **SonarQube rule `S4036`** live across `security.js` and `git-ops.js`.
* **Unmodified Quality Gate on `main`:** `PASSED` | `0` open issues | `A / A / A` (Security, Reliability, Maintainability) | `80.8%` overall coverage | `81.4%` new code coverage.
* **Verified PR Gating & External Proof:** Proven on internal `PR #2` (blocked on `ERROR`, remediated by Tirion, flipped to `OK`) and external repository `K-18/mo#1` with **zero auto-merge**.

---

## 6:00 AM Morning Handover & Live Observatory

Instead of forcing engineers to parse raw JSON logs at 6:00 AM, NightWatch produces **five synchronized handover artifacts**:

1. **The NightWatch Daily:** Editorial broadsheet featuring **honest failure confessions** (what broke, why the crew refused to ship, and what needs human review) alongside active-vs-pacing telemetry.
2. **Ollie's 6:00 AM Voicemail:** Synthesized spoken audio brief summarizing overnight incidents and outcomes.
3. **4-Panel Ollie Comic Recap:** Scannable visual digest of the night's events.
4. **Slack & Email Handover Payloads:** Pre-formatted team notifications with direct links to every change.
5. **Public Web Observatory:** Live at [k-18.github.io/nightwatch-autonomous](https://k-18.github.io/nightwatch-autonomous), including an interactive crash-to-clean simulator and a **zero-trust 35-leaf browser SHA-256 Merkle verifier** (flip 1 byte -> instant SHA-256 mismatch -> restore -> `35/35` leaves verified).

### Morning Handover Gallery

<div align="center">
  <img src="./docs/screenshots/02-omega-diamond-dag.png" alt="Native Omega v1.5.0 Conditional Diamond DAG" width="100%" />
  <p><em>Native Omega v1.5.0 Conditional Diamond DAG routing between TirionFixer and QuarantineGuard.</em></p>
</div>

| The NightWatch Daily (6:00 AM Broadsheet) | Honest Failure Confessions |
| :---: | :---: |
| <img src="./docs/screenshots/01-morning-sparkline.png" alt="Shift Cycle Sparkline and Pull-the-Plug Map" width="100%" /> | <img src="./docs/screenshots/04-honest-confessions.png" alt="Honest Failure Confessions" width="100%" /> |
| **4-Panel Dynamic SVG Ollie Comic** | **Ollie's 6:00 AM Audio Voicemail Brief** |
| <img src="./docs/screenshots/03-ollie-4panel-comic.png" alt="4-Panel Ollie Comic Recap" width="100%" /> | <img src="./docs/screenshots/05-ollie-voicemail.png" alt="Ollie 6 AM Voicemail" width="100%" /> |


---

## Deep-Dive Telemetry, Security & Enterprise Controls

<details>
<summary><strong>Click to expand: 7-Layer Tamper Defense, 3D Merkle Lattice, Acoustic Telemetry & Governance</strong></summary>

* **7-Layer Cryptographic Tamper Defense Matrix (`7/7`):** End-to-end integrity checks across WAL entries, hash chains, inclusion proofs, and live byte-flip detection.
* **3D 35-Leaf Merkle Lattice & Deep Workbench:** Interactive inspection of all 35 sealed leaves, SHA-256 hash chains, and 25-cycle flow ribbons.
* **Acoustic & Anomaly Telemetry:** Polar acoustic radar and cymatic resonance visualizers mapping runtime health and pacing anomalies.
* **Enterprise Governance:** Hard `$0.42` runaway budget ring, autonomy guardrail simulator, enterprise HMAC signing, 20-repo queuing, rollback proof generation, and Dark Observatory 6-chain health monitoring.

</details>

---

## Quick Start

### Prerequisites
* **Node.js `>= 22.18.0`**
* **Git**

```bash
git clone [https://github.com/K-18/nightwatch-autonomous.git](https://github.com/K-18/nightwatch-autonomous.git)
cd nightwatch-autonomous
npm install
```

### Diagnostics, Dry-Run & Local Observatory
```bash
# Run preflight checks and ledger diagnostics
npm run doctor

# Execute a 3-task dry-run shift
npm run demo

# Generate morning briefings & launch the local Observatory dashboard
npm run observatory
```

---

## Pull-the-Plug Crash Recovery Test

Verify crash-safe resumption using either the automated fault-injection harness or a manual kill:

```bash
# Automated OS SIGKILL pull-the-plug demonstration & verification
npm run demo:pull-the-plug
npm run pull-the-plug
```

**Manual verification:**
1. Start an unattended Omega shift: `npm run shift:omega:6h` (or `npm run shift:handoff`).
2. Kill the process abruptly mid-job (`Ctrl+C`, close the terminal, `Stop-Process -Force`, or `kill -9`).
3. Resume from the sealed WAL: `npm run shift:omega:resume` (or `npm run shift:resume`).
4. Confirm `0` repeated completed steps and ledger integrity: `npm run verify-ledger`.

---

## Verification & Audit CLI Reference

Every capability in this repository is backed by an executable script in [`package.json`](./package.json):

| Category | Command | Description |
| :--- | :--- | :--- |
| **Full Suite** | `npm run ship:check` | Runs all 26 integration, hardening, and fault-injection test suites plus `verify:all`. |
| **Tri-Engine** | `npm run verify:all` | Runs `verify:sonar`, `verify:omega`, and `verify:tirion` proof verifiers sequentially. |
| **Crash Recovery** | `npm run verify:sigkill` | Executes the Omega OS `SIGKILL` fault-injection test suite (`test/omega-fault-injection.test.js`). |
| **Cryptography** | `npm run verify:merkle` | Verifies the 35-leaf SHA-256 Merkle evidence bundle (`scripts/verify-evidence-bundle.mjs`). |
| **Hash Chain** | `npm run verify:chain` | Audits the cryptographic telemetry hash chain (`scripts/verify-telemetry-chain.mjs`). |
| **Long-Run Soak** | `npm run verify:soak25` | Runs the 25-cycle soak verification (`scripts/run-soak-25.mjs`). |
| **Anti-Tamper** | `npm run verify:anticheat` | Verifies SonarQube MCP integrity and anti-tamper guards. |
| **Governance** | `npm run verify:governor` | Validates Omega release governor and zero auto-merge guardrails. |
| **Chaos Matrix** | `npm run verify:chaos` | Runs the chaos engineering fault matrix (`scripts/verify-chaos-matrix.mjs`). |
| **Coverage** | `npm run test:coverage` | Runs the full Node test suite with native experimental coverage reporting. |
| **Onboarding** | `npm run onboard` | Onboards a target repository into the NightWatch autonomous workflow. |

---

## License

Released under the **MIT License**. See [`LICENSE`](./LICENSE) for details.

---

## AI Tools Used (Besides Tirion)

Per the Night Shift Hackathon disclosure rules, all autonomous code remediation, workflow orchestration, and quality gating in NightWatch Autonomous are powered by **Sonar Tirion v0.5.0**, **Future AGI Omega v1.5.0**, and **SonarQube Cloud**. Additional AI tools used solely for media, audio, and submission polish:

- **ElevenLabs** — Voice synthesis and audio generation for the 6 AM morning handover voicemail and demo narration.
- **Google Gemini** — Technical review of the demo video cut, programmatic thumbnail generation scripts (PowerShell/HTML), documentation refinement, and launch copy for YouTube, LinkedIn, and X.
