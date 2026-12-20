# Tirion CLI Build & Remediation Provenance

NightWatch Autonomous uses **Tirion CLI** both as its headless overnight remediation engine and as a first-class security/repository guardrail inside every Omega workflow cycle.

## Live Tirion Capabilities Wired in Production
1. **Isolated Git Worktree Code Synthesis (`src/tirion-runner.js`, `src/omega-crew/tools.js`):**
   - Dispatches headless `tirion --prompt` inside ephemeral git worktrees so `main` is never mutated directly.
   - Enforces **test-seal tamper blocking** (`src/security.js`), **diff-budget scope limits**, **Shadow Canary** behavioral checks, and **OmegaCrewMemory** prior-failure avoidance (`avoidedFailurePatterns`).
2. **Native Tirion Secrets Scan (`src/omega-crew/tirion-native-gates.js`):**
   - Runs `tirion secrets scan --json` on every cycle; fails closed on any leaked credential or malformed output.
3. **Native Tirion Repo Profile (`src/omega-crew/tirion-native-gates.js`):**
   - Runs `tirion repo show --json` to ground Agent 1 (`sonar_scout`) and Hot-Spot Radar.
4. **SonarCloud-Gated Promotion & Rollback Immunity:**
   - **Clean Promotion Proof:** `PR #1` (autonomous isolated-branch fix verified by tests and SonarCloud) + `docs/SONARCLOUD_LIVE_PROOF.json` (`Gate=OK`, `0` open issues on `main`, `0` rules weakened).
   - **Fail-Closed Rejection Proof:** `docs/ROLLBACK_IMMUNE_PROOF.json` (SHA-256 sealed proof that a degraded candidate is routed around `tirion-fixer` via Omega `decisionStep` into `quarantine-guard`, rejected by `decidePromotion()`, rolled back via `decideRollback()`, and compiled into a `TrajectDB` regression eval).

5. **Live Multi-Issue SonarCloud PR Gate Flip (`PR #2` — `ERROR -> OK`):**
   - Live headless `tirion-cli` (`google-2/gemini-3.5-flash-lite`) ingested real SonarCloud `PR #2` issues (`javascript:S2871` CRITICAL + `javascript:S3923` MAJOR), authored the fix inside an isolated git worktree under `computeTestSeal` + `tirion secrets scan`, and flipped SonarCloud's PR Quality Gate from **`ERROR` -> `OK` (0 open issues)** (`docs/LIVE_PR_GATE_FLIP_PROOF.json`, SHA-256 sealed).
