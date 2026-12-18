# NightWatch - Autonomous Repository Steward

NightWatch is an overnight developer crew built for the WeMakeDevs Night Shift hackathon. It runs a crash-safe, unattended shift that finds code issues, hands fixes from an Omega triage agent to a Tirion patch agent, checks the SonarQube quality gate on main without weakening rules, and leaves a plain-English morning handover when you wake up.

## What Happened While You Slept (4-Step Handoff)
1. omega-triage (Agent 1 - Omega): Scans target files/issues and emits a structured triage brief.
2. tirion-patch (Agent 2 - Tirion): Receives the brief, applies a surgical fix, and records the branch/diff.
3. sonarqube-gate: Verifies the SonarQube quality gate on main (rules weakened: false).
4. morning-handover: Writes MORNING_HANDOVER.md, morning-report.html, and a signed SHA-256 audit manifest.

## Pull-the-Plug Crash Recovery
Every step is persisted atomically (tmp write + rename) to runs/<shiftId>/checkpoint.json alongside a timestamped runs/<shiftId>/shift.log. If the process is killed mid-shift and restarted with autoResume: true, completed steps are skipped and execution resumes at the exact next step.

## Canonical Commands
- npm test : Run full test suite
- npm run demo : Run unified CLI dry-run demo and generate reports
- npm run demo:live : Run offline deterministic patch demo (real file fix + surgical diff)
- npm run shift:6h : Run 6-hour shift entrypoint

## Key Modules
- src/pull-the-plug.js : Atomic checkpointing, persistent runs/ ledger, and auto-resume
- src/agent-handoff.js : 2-agent Omega -> Tirion -> SonarQube -> Morning Handover pipeline
- src/run-nightwatch.js : Unified CLI entrypoint (preflight, heartbeat, fallback chain, Action Pack)
- src/preflight.js : Pre-flight checks and live STATUS.md heartbeat
- src/provider-fallback.js : Ordered fallback chain (LLM -> Secondary -> Deterministic)
- src/loophole-hardening.js : Rollback-safe patch guard, shift lock, and SHA-256 digests
- src/invariant-fuzzer.js : Property-based idempotency, null-safety, and sort invariant fuzzer
- src/report-enhancer.js : Causal chain, side-by-side HTML diff, and reviewer Action Pack
- src/handover-state.js : Rebuilds handover items, failure counter and stop reason from checkpoint.json on --resume
- src/coffee-dedup.js : Collapses repeated handover items into one line with an occurrence count
- src/handover-pro.js : Standalone Pro handover renderer; not called by the shift pipeline

## AI Coding Tools Used
- **Primary Coding Agent:** **Tirion** (by Sonar) ? used for building, refactoring, and automated code-quality verification.
- **Agent Orchestration:** **Omega** (`@future-agi/omega-core`, `@future-agi/omega-sdk`, `@future-agi/omega-memory`) ? crash-safe multi-agent workflow and persistent memory.
- **Local Model Runtime:** **Ollama** (`qwen2.5-coder:7b`) for zero-quota-exhaustion overnight execution.
- **Auxiliary Assistants:** Gemini / GitHub Copilot (used for architecture review and debugging support).

## Pull-the-Plug Crash Recovery (Judge Verification)
1. Start a live shift:
   ```bash
   node src/nightshift-cli.js --target ./sample-workspace --runs-dir ./runs --max-cycles 3 --cooldown-ms 0
   ```
2. Kill the process mid-cycle (`Ctrl+C` or `Stop-Process`).
3. Resume with the printed `shiftId` (stale-PID `.nightwatch.lock` is cleared automatically):
   ```bash
   node src/nightshift-cli.js --target ./sample-workspace --runs-dir ./runs --resume <shiftId> --max-cycles 3 --cooldown-ms 0
   ```
4. Verify in `runs/<shiftId>/shift.log` that completed steps log `SKIPPED ... already_completed=true` with zero duplicated work, and check `runs/<shiftId>/shift-proof.sha256.json` for SHA-256 provenance.


---

## Hackathon Judging Rubric & Verification

[![Quality Gate Status](https://sonarcloud.io/api/project_badges/measure?project=K-18_nightwatch-autonomous&metric=alert_status)](https://sonarcloud.io/summary/new_code?id=K-18_nightwatch-autonomous)

| Official Rubric Criterion | NightWatch Implementation |
| :--- | :--- |
| **Tirion & SonarQube (25 pts)** | Tirion configured globally on local `ollama/qwen2.5-coder:7b` (zero cloud quota exhaustion) + live SonarCloud Quality Gate verification (`src/sonar-live-gate.js`) passing on `main`. |
| **Omega Usage (25 pts)** | `@future-agi/omega-sdk` + `@future-agi/omega-memory` multi-agent loop (Triage ? Patcher ? Gatekeeper) with atomic checkpoints and crash-safe `--resume`. |
| **Tools Working Together (20 pts)** | Omega scans multi-file issues (`src/multi-file-scanner.js`), hands surgical fixes to Tirion/Ollama inside a blast-radius cap, and blocks merge readiness until tests + SonarQube pass. |
| **Real-Team Readiness (20 pts)** | Atomic PID lock (`src/file-lock.js`), auto-revert on test failure, tamper-evident `shift-proof.sha256.json`, and honest `MORNING_HANDOVER.md` (`renderCoffeeHandover` in `src/shift-safety.js`, deduplicated by `src/coffee-dedup.js`). |

### 60-Second Judge Verification (Pull-the-Plug + Rubric Checks)
```bash
# 1. Verify rubric modules, multi-file scanner, and live Sonar gate
node scripts/judge-verify.mjs

# 2. Pull-the-Plug crash recovery test: interrupt mid-shift (Ctrl+C), then resume with zero repeated work
node src/nightshift-cli.js --target ./sample-workspace --runs-dir ./runs --max-cycles 2 --cooldown-ms 5000
node src/nightshift-cli.js --resume --target ./sample-workspace --runs-dir ./runs
```

### AI Tools & Models Disclosure
* **Coding Agent:** Sonar Tirion CLI (`v0.5.0.983`) routed to local Ollama (`qwen2.5-coder:7b`) for zero-quota overnight execution.
* **Orchestration & Memory:** Future AGI Omega (`@future-agi/omega-sdk`, `@future-agi/omega-memory`).
* **Static Analysis & Quality Gate:** SonarQube Cloud (`K-18_nightwatch-autonomous`).

### Gate & Branch Transparency Note
- Quality Gate rules are never weakened; if SonarCloud reports `ERROR` on `main`, inspect `failedConditions` via `node scripts/judge-verify.mjs` before merging.
- Branch references in handover reports map to local/remote `nightwatch/fix-javascript-S2871` / `nightwatch/fix-javascript-S2871-demo`.

## Resume semantics
On `--resume` the shift reloads `checkpoint.json`, skips completed steps, and rebuilds the handover items, the consecutive-failure counter, and the stop reason from the checkpointed step results. The morning handover therefore lists work from both before and after a crash. The `--duration-ms` time budget restarts with each process start. Raw per-cycle events stay in `shift.log` and `checkpoint.json`; the handover collapses repeated identical findings into one line with an occurrence count, e.g. `file_missing (x3)`.

## Patch execution paths
The `tirion-patch` step uses one of two primary paths, then the fallback chain:
1. **Local Ollama**, when `OLLAMA_MODEL` is set (`OLLAMA_BASE_URL` defaults to `http://localhost:11434/v1`). It runs under an open-branch cap and a per-file lock, and the patch is validated before it is kept.
2. **`tirion` CLI (cloud-backed)**, when `OLLAMA_MODEL` is not set. This path is subject to provider quota limits.
3. If the primary path fails, the fallback chain runs and logs `PROVIDER_FALLBACK`. After `--max-failures` consecutive failures the circuit breaker stops the shift (`CIRCUIT_BREAKER_TRIPPED`).

## Run evidence
- `runs/nightshift-6h-20261218-0811`: ~30-minute resilience run. Path used: `tirion.exe` cloud CLI -> daily quota exhausted (`RESOURCE_EXHAUSTED`) -> `deterministic_engine` fallback (`PROVIDER_FALLBACK`) -> `CIRCUIT_BREAKER_TRIPPED` on missing `src/strings.js` (`javascript:S2871`), exiting cleanly.