# NightWatch Autonomous

NightWatch is a robust, autonomous maintenance and reliability worker designed for continuous repository health monitoring, SonarQube Cloud issue ingestion, isolated worktree execution, hash-chained cryptographic ledger auditing, and automated pull request publishing.

## 1. Three-Tier Autonomous Architecture

NightWatch operates across a layered, resilient architecture:

- **SonarQube Cloud Ingestion**: Automatically connects to SonarQube Cloud APIs (`/api/issues/search`) to discover open code smells, bugs, and security hotspots. Operates with graceful offline fallback when tokens are unconfigured.
- **Hash-Chained WAL (Write-Ahead Log)**: Every event, cycle state change, and task lifecycle step is appended to an immutable, SHA-256 hash-chained log (`.nightwatch-state/wal.jsonl`). Supports segment rotation, atomic checkpoints (`checkpoint.json`), single-worker file locking (`nightwatch.lock`) with dead-process PID reclamation, and cryptographic verification (`verify-ledger`).
- **Isolated Git Worktree Execution**: Runs maintenance tasks and code modifications inside isolated temporary Git worktrees (`.nightwatch-worktrees/`). Protects the main working tree from unverified or partial edits.
- **Test-Seal Protection**: Computes and verifies cryptographic test-suite seals before task execution to detect unauthorized test tampering or bypass annotations.
- **Automated PR Publishing**: Pushes verified fixes to isolated fix branches (`nightwatch/fix-*`), checks for remote branch/PR duplication (`isBranchOrPROpen`), and creates GitHub PRs via the `gh` CLI (with fallback to structured JSON PR payloads in `reports/prs/`).
- **Circuit-Breaker Supervisor**: Orchestrates worker cycles via a bounded supervisor (`src/supervisor.js`) featuring health check limits, cycle counts, cool-down timers, and automatic circuit-breaking on consecutive failures.

---

## 2. Safety Guardrails

- **Diff Budgets**: Strictly enforces strict file and line change limits per task to prevent scope creep and large unintended refactorings.
- **Test-Seal Enforcement**: Computes file hashes across test directories to ensure test files remain pristine and uncompromised.
- **Branch & PR Deduplication**: Queries remote repository refs (`git ls-remote --heads`) prior to publishing to avoid opening duplicate pull requests for identical tasks.
- **Process Locking & Health Monitoring**: Acquires exclusive worker locks and runs live health evaluations (`src/health-monitor.js`) to safeguard against concurrent execution corruption.

---

## 3. Setup & CLI Commands

Ensure you are using **Node.js >= 20.0.0**.

### Installation
```bash
npm install
```

### Available CLI Scripts (`npm run`)

- **`npm run doctor`** — Runs pre-flight environment checks (Node version, Git availability, Tirion CLI, and state/worktree directory write permissions).
- **`npm run worker:once`** — Executes a single autonomous worker cycle (`node src/worker.js --once`).
- **`npm start` / `npm run supervise`** — Launches the bounded supervisor loop (`node src/supervisor.js`) overseeing autonomous cycles with circuit-breaking and cool-downs.
- **`npm test`** — Executes the complete Node.js test suite (`node --test`).
- **`npm run verify-ledger`** — Verifies the cryptographic integrity of the WAL hash chain (`node src/wal.js --verify`).
