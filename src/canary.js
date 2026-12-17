import { isDeepStrictEqual } from 'node:util';

function safeClone(value) {
  if (typeof value === 'function' || typeof value === 'symbol') return value;
  try {
    return structuredClone(value);
  } catch {
    return value;
  }
}

function invokeCaptured(fn, args) {
  const clonedArgs = args.map(safeClone);
  const beforeArgs = args.map(safeClone);
  try {
    const value = fn(...clonedArgs);
    const mutated = !isDeepStrictEqual(beforeArgs, clonedArgs);
    return { threw: false, value, errorType: null, mutated };
  } catch (err) {
    const mutated = !isDeepStrictEqual(beforeArgs, clonedArgs);
    return { threw: true, value: undefined, errorType: err?.name || 'Error', mutated };
  }
}

function normalizeArgs(input) {
  return Array.isArray(input) ? input : [input];
}

export function captureBaseline(fn, inputs = []) {
  return inputs.map((input, index) => {
    const args = normalizeArgs(input);
    return { index, args, outcome: invokeCaptured(fn, args) };
  });
}

export function runShadowCanary(baselineFn, candidateFn, inputs = []) {
  const baseline = captureBaseline(baselineFn, inputs);
  const mismatches = [];
  let matched = 0;
  let mutationDetected = false;

  for (const entry of baseline) {
    const candidate = invokeCaptured(candidateFn, entry.args);
    if (candidate.mutated && !entry.outcome.mutated) {
      mutationDetected = true;
    }

    const sameThrowState = entry.outcome.threw === candidate.threw;
    const sameResult = entry.outcome.threw
      ? entry.outcome.errorType === candidate.errorType
      : isDeepStrictEqual(entry.outcome.value, candidate.value);

    if (sameThrowState && sameResult && !(candidate.mutated && !entry.outcome.mutated)) {
      matched += 1;
    } else {
      mismatches.push({
        index: entry.index,
        expected: entry.outcome,
        actual: candidate
      });
    }
  }

  const total = baseline.length;
  const passed = mismatches.length === 0 && !mutationDetected;
  return {
    passed,
    total,
    matched,
    mismatches,
    mutationDetected,
    summary: `${matched}/${total} boundary inputs matched${mutationDetected ? ' (input mutation drift detected)' : ''}`
  };
}
