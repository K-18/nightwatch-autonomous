import path from 'node:path';
import { verifyTelemetryChain } from '../src/omega-crew/state-authority.js';

const target = path.resolve(process.argv[2] || path.join('runs', 'shift-6h-proof', 'telemetry.jsonl'));
const result = verifyTelemetryChain(target);
console.log(JSON.stringify({ target, ...result }, null, 2));

if (!result.ok && result.status === 'TAMPERED') {
  process.exit(1);
}
