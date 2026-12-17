/**
 * Property-based & invariant fuzzer for string/data normalizers and sorters.
 * Tests edge cases, boundary inputs, and algebraic laws (idempotency & non-mutation).
 */
export const DEFAULT_FUZZ_CORPUS = [
  '',
  '   ',
  'hello',
  '  hello world  ',
  '\t\n  padded \r\n',
  null,
  undefined,
  'naïve café',
  'a,b,c',
  '0',
  'x'.repeat(256)
];

export function fuzzNormalizeInvariant(fn, corpus = DEFAULT_FUZZ_CORPUS) {
  const failures = [];
  for (const input of corpus) {
    let first;
    let second;
    try {
      first = fn(input);
      second = fn(first);
    } catch (err) {
      failures.push({ input, law: 'no_throw', error: err?.message || String(err) });
      continue;
    }

    if (typeof first !== 'string') {
      failures.push({ input, law: 'returns_string', got: typeof first });
      continue;
    }

    if (first !== second) {
      failures.push({ input, law: 'idempotency', first, second });
    }

    if (first !== first.trim()) {
      failures.push({ input, law: 'trimmed_output', first });
    }
  }

  return {
    passed: failures.length === 0,
    casesTested: corpus.length,
    failureCount: failures.length,
    failures
  };
}

export function fuzzSortInvariant(sortFn, inputs = [['b', 'a', 'c'], [], ['z', 'a', 'm', 'a'], ['10', '2', '1']]) {
  const failures = [];
  for (const arr of inputs) {
    const snapshot = [...arr];
    let sorted;
    try {
      sorted = sortFn(arr);
    } catch (err) {
      failures.push({ input: snapshot, law: 'no_throw', error: err?.message || String(err) });
      continue;
    }

    if (!Array.isArray(sorted)) {
      failures.push({ input: snapshot, law: 'returns_array' });
      continue;
    }

    if (arr.length !== snapshot.length || arr.some((v, i) => v !== snapshot[i])) {
      failures.push({ input: snapshot, law: 'non_mutating' });
    }

    if (sorted.length !== snapshot.length) {
      failures.push({ input: snapshot, law: 'preserves_length' });
    }

    for (let i = 1; i < sorted.length; i += 1) {
      if (String(sorted[i - 1]).localeCompare(String(sorted[i])) > 0) {
        failures.push({ input: snapshot, law: 'monotonic_lex_order', pair: [sorted[i - 1], sorted[i]] });
        break;
      }
    }
  }

  return {
    passed: failures.length === 0,
    casesTested: inputs.length,
    failureCount: failures.length,
    failures
  };
}
