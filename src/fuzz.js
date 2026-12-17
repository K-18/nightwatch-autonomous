function buildDeepObject(depth = 20) {
  let obj = { leaf: 'end' };
  for (let i = 0; i < depth; i += 1) {
    obj = { nested: obj };
  }
  return obj;
}

export function generateAdversarialInputs() {
  return [
    { label: 'null', value: null },
    { label: 'undefined', value: undefined },
    { label: 'NaN', value: Number.NaN },
    { label: 'Infinity', value: Number.POSITIVE_INFINITY },
    { label: 'negative-zero', value: -0 },
    { label: 'MAX_SAFE_INTEGER', value: Number.MAX_SAFE_INTEGER },
    { label: 'empty-string', value: '' },
    { label: 'oversized-string', value: 'A'.repeat(50000) },
    { label: 'deeply-nested-object', value: buildDeepObject(25) },
    { label: 'proto-pollution-payload', value: JSON.parse('{"__proto__":{"polluted":true}}') }
  ];
}

function isAllowedError(err, allowThrownTypes) {
  return allowThrownTypes.some((ErrType) => err instanceof ErrType);
}

export function runAdversarialBreaker(fn, options = {}) {
  const allowThrownTypes = options.allowThrownTypes || [TypeError, RangeError];
  const inputs = options.inputs || generateAdversarialInputs();
  const failures = [];
  let prototypePolluted = false;

  for (const probe of inputs) {
    try {
      fn(probe.value);
    } catch (err) {
      if (!isAllowedError(err, allowThrownTypes)) {
        failures.push({ label: probe.label, error: err?.message || String(err) });
      }
    }

    if (Object.prototype.polluted !== undefined) {
      prototypePolluted = true;
      delete Object.prototype.polluted;
      failures.push({ label: probe.label, error: 'Object.prototype pollution detected' });
    }
  }

  return {
    passed: failures.length === 0 && !prototypePolluted,
    total: inputs.length,
    failures,
    prototypePolluted
  };
}
