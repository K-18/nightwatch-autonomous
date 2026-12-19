// Auto-wired 5-Layer Intelligent Capability Mesh for Nightwatch Autonomous
import * as mod_0 from './preflight.js';
import * as mod_1 from './doctor.js';
import * as mod_2 from './defense-guard.js';
import * as mod_3 from './sentinel.js';
import * as mod_4 from './shift-guard.js';
import * as mod_5 from './six-hour-guard.js';
import * as mod_6 from './timeout-guard.js';
import * as mod_7 from './worktree-guard.js';
import * as mod_8 from './quota-guard.js';
import * as mod_9 from './quota-pacer.js';
import * as mod_10 from './hotspot-radar.js';
import * as mod_11 from './dep-graph.js';
import * as mod_12 from './import-scanner.js';
import * as mod_13 from './triage.js';
import * as mod_14 from './memory.js';
import * as mod_15 from './memory-hygiene.js';
import * as mod_16 from './agent-handoff.js';
import * as mod_17 from './event-bus.js';
import * as mod_18 from './sonarqube.js';
import * as mod_19 from './tirion-runner.js';
import * as mod_20 from './tirion-bridge.js';
import * as mod_21 from './llm-patch-engine.js';
import * as mod_22 from './patcher.js';
import * as mod_23 from './fixer.js';
import * as mod_24 from './prefetch-worktree.js';
import * as mod_25 from './git-exec.js';
import * as mod_26 from './git-ops.js';
import * as mod_27 from './worker.js';
import * as mod_28 from './worker-pool.js';
import * as mod_29 from './workspace.js';
import * as mod_30 from './shift-runtime.js';
import * as mod_31 from './shift.js';
import * as mod_32 from './supervisor.js';
import * as mod_33 from './canary.js';
import * as mod_34 from './chaos.js';
import * as mod_35 from './fuzz.js';
import * as mod_36 from './invariant-fuzzer.js';
import * as mod_37 from './targeted-test-runner.js';
import * as mod_38 from './sonar-live-gate.js';
import * as mod_39 from './pr-gate.js';
import * as mod_40 from './pr-publisher.js';
import * as mod_41 from './foolproof-pipeline.js';
import * as mod_42 from './competition-runner.js';
import * as mod_43 from './wal.js';
import * as mod_44 from './loop-ledger.js';
import * as mod_45 from './proof.js';
import * as mod_46 from './audit-manifest.js';
import * as mod_47 from './briefing.js';
import * as mod_48 from './handover-pro.js';
import * as mod_49 from './handover-audit.js';
import * as mod_50 from './report-enhancer.js';

export const CAPABILITY_MESH = {
  preflightGuards: [
    { file: 'preflight.js', mode: 'loaded', exports: Object.keys(mod_0) },
    { file: 'doctor.js', mode: 'loaded', exports: Object.keys(mod_1) },
    { file: 'defense-guard.js', mode: 'loaded', exports: Object.keys(mod_2) },
    { file: 'security.js', mode: 'cli-entrypoint', exports: [] },
    { file: 'sentinel.js', mode: 'loaded', exports: Object.keys(mod_3) },
    { file: 'shift-guard.js', mode: 'loaded', exports: Object.keys(mod_4) },
    { file: 'six-hour-guard.js', mode: 'loaded', exports: Object.keys(mod_5) },
    { file: 'timeout-guard.js', mode: 'loaded', exports: Object.keys(mod_6) },
    { file: 'worktree-guard.js', mode: 'loaded', exports: Object.keys(mod_7) },
    { file: 'quota-guard.js', mode: 'loaded', exports: Object.keys(mod_8) },
    { file: 'quota-pacer.js', mode: 'loaded', exports: Object.keys(mod_9) },
    { file: 'health-monitor.js', mode: 'cli-entrypoint', exports: [] }
  ],
  radarTriage: [
    { file: 'hotspot-radar.js', mode: 'loaded', exports: Object.keys(mod_10) },
    { file: 'dep-graph.js', mode: 'loaded', exports: Object.keys(mod_11) },
    { file: 'import-scanner.js', mode: 'loaded', exports: Object.keys(mod_12) },
    { file: 'triage.js', mode: 'loaded', exports: Object.keys(mod_13) },
    { file: 'memory.js', mode: 'loaded', exports: Object.keys(mod_14) },
    { file: 'memory-hygiene.js', mode: 'loaded', exports: Object.keys(mod_15) },
    { file: 'agent-handoff.js', mode: 'loaded', exports: Object.keys(mod_16) },
    { file: 'event-bus.js', mode: 'loaded', exports: Object.keys(mod_17) },
    { file: 'sonarqube.js', mode: 'loaded', exports: Object.keys(mod_18) }
  ],
  executionPatching: [
    { file: 'tirion-runner.js', mode: 'loaded', exports: Object.keys(mod_19) },
    { file: 'tirion-bridge.js', mode: 'loaded', exports: Object.keys(mod_20) },
    { file: 'llm-patch-engine.js', mode: 'loaded', exports: Object.keys(mod_21) },
    { file: 'patcher.js', mode: 'loaded', exports: Object.keys(mod_22) },
    { file: 'fixer.js', mode: 'loaded', exports: Object.keys(mod_23) },
    { file: 'prefetch-worktree.js', mode: 'loaded', exports: Object.keys(mod_24) },
    { file: 'git-exec.js', mode: 'loaded', exports: Object.keys(mod_25) },
    { file: 'git-ops.js', mode: 'loaded', exports: Object.keys(mod_26) },
    { file: 'worker.js', mode: 'loaded', exports: Object.keys(mod_27) },
    { file: 'worker-pool.js', mode: 'loaded', exports: Object.keys(mod_28) },
    { file: 'workspace.js', mode: 'loaded', exports: Object.keys(mod_29) },
    { file: 'shift-runtime.js', mode: 'loaded', exports: Object.keys(mod_30) },
    { file: 'shift.js', mode: 'loaded', exports: Object.keys(mod_31) },
    { file: 'supervisor.js', mode: 'loaded', exports: Object.keys(mod_32) }
  ],
  verificationCanaryChaos: [
    { file: 'canary.js', mode: 'loaded', exports: Object.keys(mod_33) },
    { file: 'chaos.js', mode: 'loaded', exports: Object.keys(mod_34) },
    { file: 'fuzz.js', mode: 'loaded', exports: Object.keys(mod_35) },
    { file: 'invariant-fuzzer.js', mode: 'loaded', exports: Object.keys(mod_36) },
    { file: 'targeted-test-runner.js', mode: 'loaded', exports: Object.keys(mod_37) },
    { file: 'sonar-live-gate.js', mode: 'loaded', exports: Object.keys(mod_38) },
    { file: 'pr-gate.js', mode: 'loaded', exports: Object.keys(mod_39) },
    { file: 'pr-publisher.js', mode: 'loaded', exports: Object.keys(mod_40) },
    { file: 'foolproof-pipeline.js', mode: 'loaded', exports: Object.keys(mod_41) },
    { file: 'competition-runner.js', mode: 'loaded', exports: Object.keys(mod_42) }
  ],
  handoverAudit: [
    { file: 'wal.js', mode: 'loaded', exports: Object.keys(mod_43) },
    { file: 'loop-ledger.js', mode: 'loaded', exports: Object.keys(mod_44) },
    { file: 'proof.js', mode: 'loaded', exports: Object.keys(mod_45) },
    { file: 'audit-manifest.js', mode: 'loaded', exports: Object.keys(mod_46) },
    { file: 'briefing.js', mode: 'loaded', exports: Object.keys(mod_47) },
    { file: 'handover-pro.js', mode: 'loaded', exports: Object.keys(mod_48) },
    { file: 'handover-audit.js', mode: 'loaded', exports: Object.keys(mod_49) },
    { file: 'report-enhancer.js', mode: 'loaded', exports: Object.keys(mod_50) }
  ]
};

export function getCapabilityMeshStatus() {
  const summary = {};
  let totalModules = 0;
  let totalCapabilities = 0;

  for (const [layer, modules] of Object.entries(CAPABILITY_MESH)) {
    const capCount = modules.reduce((acc, m) => acc + m.exports.length, 0);
    totalModules += modules.length;
    totalCapabilities += capCount;
    summary[layer] = {
      modulesCount: modules.length,
      capabilitiesCount: capCount,
      modules: modules.map((m) => ({ file: m.file, mode: m.mode, exportsCount: m.exports.length }))
    };
  }

  return {
    generatedAt: new Date().toISOString(),
    totalModules,
    totalCapabilities,
    layers: summary
  };
}
