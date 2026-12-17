import { createNightWatchMemory } from '../src/memory.js';

const args = process.argv.slice(2);
const branchIdx = args.indexOf('--branch');
const decisionIdx = args.indexOf('--decision');
const noteIdx = args.indexOf('--note');

const branch = branchIdx !== -1 ? args[branchIdx + 1] : 'nightwatch/fix-sample';
const decision = decisionIdx !== -1 ? args[decisionIdx + 1] : 'merged';
const note = noteIdx !== -1 ? args[noteIdx + 1] : 'Synced via npm run sync-feedback';

const mem = createNightWatchMemory();
await mem.recordHumanFeedback({ branch, decision, note });
const thresholds = await mem.getRiskThresholds();
console.log(JSON.stringify({ synced: true, branch, decision, thresholds }, null, 2));
