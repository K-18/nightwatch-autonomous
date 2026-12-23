# NightWatch Autonomous

**An autonomous SRE night-shift crew built with Tirion, orchestrated on Omega, and strictly gated by SonarQube Cloud.**

[![SonarQube Cloud](https://img.shields.io/badge/SonarQube_Cloud-PASSED-34D399?style=for-the-badge&logo=sonarcloud)](https://k-18.github.io/nightwatch-autonomous)
[![Open Issues](https://img.shields.io/badge/Open_Issues-0-38BDF8?style=for-the-badge)](#1-tirion--sonarqube-cloud-25-pts)
[![Coverage](https://img.shields.io/badge/Coverage-80.8%25_%7C_81.4%25_New-A78BFA?style=for-the-badge)](#1-tirion--sonarqube-cloud-25-pts)
[![Omega WAL](https://img.shields.io/badge/OS_SIGKILL-0_Repeated_Steps-F43F5E?style=for-the-badge)](#2-omega-durability--agent-roles-25-pts)
[![Zero Auto-Merge](https://img.shields.io/badge/Merge_Policy-ZERO_AUTO--MERGE-F59E0B?style=for-the-badge)](#3-best-tier-integration-20-pts--tie-breaker)

> **Live Public Observatory & Zero-Trust Merkle Verifier:** [k-18.github.io/nightwatch-autonomous](https://k-18.github.io/nightwatch-autonomous)  
> **Verified Commit:** `4a0779cf` · **6h+ Unattended Run Log:** [`runs/`](./runs/) (`6.26h` · `25 cycles` · `19.5m` active / `360m` pacing)

Most autonomous coding agents are terrifying to leave running overnight. **NightWatch** caught our own red CI at 3 AM and refused to ship—then survived a hard OS `SIGKILL` mid-shift and resumed from its SHA-256 Merkle write-ahead log with **zero repeated completed steps**.

---

## Judge Quick-Audit Scorecard (100 Points + Bonuses)

| Rubric Category | Weight | Verified Proof in This Repository |
| :--- | :---: | :--- |
| **Tirion & SonarQube** *(Sonar)* | **25 pts** | Built from scratch with **Tirion v0.5.0** + **SonarQube Vortex OAuth**. Live fix of rule `S4036` (`security.js`, `git-ops.js`), `11/11` Tier-1 tests, unmodified Quality Gate `PASSED` on real production code (`0` issues, `A/A/A`, `80.8%` overall / `81.4%` new code, `PR #2` `ERROR -> OK`). |
| **Omega Durability** *(Future AGI)* | **25 pts** | Native **Omega v1.5.0 Conditional Diamond DAG** with distinct agent roles, SHA-256 Merkle WAL (`0` repeated steps after hard OS `SIGKILL`), and a readable `6.26h` unattended run log in `runs/`. |
| **Both Tools Together** *(Tie-Breaker)* | **20 pts** | **BEST tier:** Omega agents hand every code change to Tirion; nothing merges until SonarQube passes it. Verified on internal `PR #2` and external OSS PR `K-18/mo#1` with **zero auto-merge**. |
| **Real Team Trust** *(WeMakeDevs)* | **20 pts** | Real overnight SRE chore, hard `$0.42` runaway budget cap, zero auto-merge, no secrets committed, and a live zero-trust browser Merkle verifier. |
| **Demo Video** *(WeMakeDevs)* | **10 pts** | Strict `2:57` (`<= 3:00`) narrated mastercut showing Tirion, Omega, uncut `SIGKILL` recovery, SonarQube Cloud, and the 6 AM Morning Report. |
| **Best Morning Report** *(Bonus)* | **Bonus** | All 5 formats: *The NightWatch Daily* broadsheet (honest failure confessions), Ollie's 6 AM voicemail, 4-panel comic recap, Slack/email digests, and live web observatory. |

---

## For Finalist Judges: Run the Pull-the-Plug Test Yourself

1. **Start a shift:** Run the Omega crew via the repo's start command and watch it seal steps into the SHA-256 Merkle WAL.
2. **Pull the plug mid-job:** Kill the process abruptly (`Ctrl+C`, close the terminal, or `Stop-Process -Force` on Windows / `kill -9` on macOS/Linux).
3. **Restart:** Run the exact same command again. Omega reads the sealed Merkle ledger, skips every completed step, resumes from the exact line it died on, and reports **`0` repeated completed steps** with a green `judge:scorecard`.

---

## 1. Tirion & SonarQube Cloud (25 pts)

Tirion was central to how NightWatch was engineered—not bolted on at the end:

* **Vortex OAuth Integration:** Connected **Tirion v0.5.0** directly to **SonarQube Cloud** via Vortex OAuth.
* **Tier-1 Engineering:** Built the security layer and SHA-256 write-ahead log (WAL), passing all `11/11` Tier-1 tests.
* **Tier-2 Visible Remediation:** Tirion caught and fixed **SonarQube rule `S4036`** live in `security.js` and `git-ops.js`.
* **Unmodified Quality Gate on `main`:** `PASSED` · `0` open issues · `A / A / A` (Security, Reliability, Maintainability) · `80.8%` overall coverage · `81.4%` new code coverage.
* **Visible PR Gate Proof:** `PR #2` was blocked on red (`ERROR`), remediated by Tirion, and turned green (`OK`).

---

## 2. Omega Durability & Agent Roles (25 pts)

NightWatch runs on a **native Omega v1.5.0 Conditional Diamond DAG** where specialized agents hand work to each other cleanly:

| Agent Role | Responsibility | Handoff Target |
| :--- | :--- | :--- |
| **Watcher / Triage Agent** | Monitors CI status, logs, and SonarQube issues across overnight cycles. | Hands failing targets to **Tirion Worker** |
| **Tirion Worker Agent** | Generates isolated fixes and security remediations (`S4036`, test patches). | Hands diffs to **SonarQube Gatekeeper** |
| **SonarQube Gatekeeper** | Verifies the unmodified Quality Gate and enforces **zero auto-merge**. | Hands verified PRs to **Morning Handover Agent** |
| **Morning Handover Agent** | Seals the 35-leaf SHA-256 Merkle ledger and generates all 6 AM reports. | Delivers broadsheet, voicemail, comic & Slack/email digests |

* **6.26-Hour Unattended Log:** Preserved in [`runs/`](./runs/) (`25` cycles, `19.5` minutes active execution, `360` minutes pacing).

---

## 3. BEST-Tier Integration (20 pts · Tie-Breaker)

    [ Omega v1.5.0 Diamond DAG ] ---> [ Tirion v0.5.0 + Vortex ] ---> [ SonarQube Cloud Gate ] ---> [ Isolated Human PR ]
       (Durable Orchestration)            (Autonomous Fixes)            (0 Issues · 81.4%)           (Zero Auto-Merge)

Omega makes sure the work keeps going across crashes and 6+ hour shifts; Tirion and SonarQube make sure the code is right before a human ever sees a pull request—proven on both this repo (`PR #2`) and an external repository (`K-18/mo#1`).

---

## 4. Best Morning Report (Bonus)

At 6:00 AM, instead of raw JSON logs, the on-call engineer wakes up to **five synchronized handover formats**:

1. **The NightWatch Daily:** Editorial broadsheet featuring **honest failure confessions** (what broke, why the crew refused to ship, and what needs human review).
2. **Ollie's 6 AM Voicemail:** Spoken audio brief summarizing the overnight shift.
3. **4-Panel Ollie Comic Recap:** Fun, scannable visual recap of the night's events.
4. **Slack & Email Handover Digests:** Ready-to-send team notifications with links to every change.
5. **Zero-Trust Public Observatory:** Live at [k-18.github.io/nightwatch-autonomous](https://k-18.github.io/nightwatch-autonomous) with an interactive crash-to-clean simulator and a **35-leaf browser SHA-256 Merkle verifier** (flip 1 byte -> instant mismatch -> restore -> `35/35` verified).

---

## 5. Deep-Dive Telemetry & Enterprise Controls

<details>
<summary><strong>Click to expand: 7-Layer Tamper Defense, 3D Merkle Lattice, Acoustic Telemetry & Governance</strong></summary>

* **7-Layer Cryptographic Tamper Defense Matrix (`7/7`):** End-to-end integrity checks across WAL entries, inclusion proofs, and live byte-flip detection.
* **3D 35-Leaf Merkle Lattice & Deep Workbench:** Interactive inspection of all 35 sealed leaves, SHA-256 hash chains, and 25-cycle flow ribbons.
* **Acoustic & Anomaly Telemetry:** Polar acoustic radar and cymatic resonance visualizers mapping runtime health and pacing anomalies.
* **Enterprise Governance:** Hard `$0.42` runaway budget ring, autonomy guardrail simulator, enterprise HMAC signing, 20-repo queuing, and Dark Observatory 6-chain health monitoring.

</details>

---

## License & Compliance

* **License:** Open-source (see [`LICENSE`](./LICENSE)).
* **Security:** Public repository, zero secrets committed, zero employer code or data.