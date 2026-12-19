import { getOmegaNativeTelemetry, createNightwatchOmegaWorkflow } from '../src/omega-native-engine.js';

const telemetry = getOmegaNativeTelemetry();
const workflow = createNightwatchOmegaWorkflow({ shiftId: 'verify-native' });
console.log(JSON.stringify({ telemetry, workflow }, null, 2));