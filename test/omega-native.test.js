import test from 'node:test';
import assert from 'node:assert/strict';
import { getOmegaNativeTelemetry, createNightwatchOmegaWorkflow } from '../src/omega-native-engine.js';

test('Native @future-agi/omega-* packages load and construct Nightwatch workflow graph', () => {
  const t = getOmegaNativeTelemetry();
  assert.equal(t.nativeOmega, true);
  assert.ok(t.packages['@future-agi/omega-core'].exportsCount > 0);
  assert.ok(t.packages['@future-agi/omega-sdk'].exportsCount > 0);
  assert.ok(t.packages['@future-agi/omega-memory'].exportsCount > 0);
  assert.ok(t.packages['@future-agi/omega-workflow-graph-provider'].exportsCount > 0);

  const wf = createNightwatchOmegaWorkflow({ shiftId: 'test-1' });
  assert.equal(wf.nodes.length, 4);
  assert.equal(wf.checkpointing.resumeSupported, true);
});