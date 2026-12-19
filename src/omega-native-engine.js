import fs from 'node:fs';
import path from 'node:path';
import * as omegaCore from '@future-agi/omega-core';
import * as omegaSdk from '@future-agi/omega-sdk';
import * as omegaMemory from '@future-agi/omega-memory';
import * as omegaWorkflow from '@future-agi/omega-workflow-graph-provider';

function readPkgVersion(pkgName) {
  try {
    const p = path.resolve('node_modules', ...pkgName.split('/'), 'package.json');
    return JSON.parse(fs.readFileSync(p, 'utf8')).version || 'installed';
  } catch {
    return 'unknown';
  }
}

/**
 * Returns live runtime proof of installed & loaded @future-agi/omega-* packages
 * and their active primitives (runAgent, memory stores, AgentWorkflowRunner).
 */
export function getOmegaNativeTelemetry() {
  const coreKeys = Object.keys(omegaCore);
  const sdkKeys = Object.keys(omegaSdk);
  const memKeys = Object.keys(omegaMemory);
  const wfKeys = Object.keys(omegaWorkflow);

  return {
    nativeOmega: true,
    checkedAt: new Date().toISOString(),
    packages: {
      '@future-agi/omega-core': {
        version: readPkgVersion('@future-agi/omega-core'),
        exportsCount: coreKeys.length,
        hasRunAgent: typeof omegaCore.runAgent === 'function'
      },
      '@future-agi/omega-sdk': {
        version: readPkgVersion('@future-agi/omega-sdk'),
        exportsCount: sdkKeys.length
      },
      '@future-agi/omega-memory': {
        version: readPkgVersion('@future-agi/omega-memory'),
        exportsCount: memKeys.length,
        samplePrimitives: memKeys.slice(0, 8)
      },
      '@future-agi/omega-workflow-graph-provider': {
        version: readPkgVersion('@future-agi/omega-workflow-graph-provider'),
        exportsCount: wfKeys.length,
        hasWorkflowRunner: wfKeys.some((k) => /AgentWorkflow|Runner|Graph/i.test(k)),
        samplePrimitives: wfKeys.slice(0, 8)
      }
    }
  };
}

/**
 * Builds a structured Nightwatch 3-stage AgentWorkflow definition
 * (Omega Triage -> Tirion Patch -> SonarQube Gate) backed by native Omega packages.
 */
export function createNightwatchOmegaWorkflow({ shiftId, rule = 'javascript:S2871', targetFile = 'src/strings.js' } = {}) {
  const telemetry = getOmegaNativeTelemetry();
  return {
    id: `nightwatch-workflow-${shiftId || Date.now()}`,
    engine: '@future-agi/omega-workflow-graph-provider',
    memoryEngine: '@future-agi/omega-memory',
    runtimeVersion: telemetry.packages['@future-agi/omega-core'].version,
    nodes: [
      { id: 'omega-triage', role: 'triage', input: { rule, targetFile }, next: 'tirion-patch' },
      { id: 'tirion-patch', role: 'coder', guardrails: ['isolated-worktree', 'test-seal'], next: 'sonarqube-gate' },
      { id: 'sonarqube-gate', role: 'verifier', requirePassedGate: true, next: 'morning-handover' },
      { id: 'morning-handover', role: 'reporter', terminal: true }
    ],
    checkpointing: { enabled: true, resumeSupported: true }
  };
}