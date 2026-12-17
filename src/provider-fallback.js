/**
 * Executes a patch task through an ordered fallback chain:
 * Primary LLM -> Secondary Provider / Local Model -> Deterministic Rule Engine.
 * Prevents 429 / RESOURCE_EXHAUSTED errors from halting an overnight shift.
 */
export async function executeWithProviderFallback(
  task,
  {
    primaryFn = null,
    secondaryFn = null,
    deterministicFn = null
  } = {}
) {
  const attempts = [];
  const chain = [
    { name: 'primary_llm', fn: primaryFn },
    { name: 'secondary_provider', fn: secondaryFn },
    { name: 'deterministic_engine', fn: deterministicFn }
  ].filter((step) => typeof step.fn === 'function');

  for (const step of chain) {
    const started = Date.now();
    try {
      const result = await step.fn(task);
      if (result && result.ok !== false) {
        attempts.push({ provider: step.name, status: 'OK', durationMs: Date.now() - started });
        return {
          ok: true,
          providerUsed: step.name,
          degraded: step.name !== 'primary_llm',
          result,
          attempts
        };
      }
      attempts.push({
        provider: step.name,
        status: 'DECLINED',
        durationMs: Date.now() - started,
        reason: result?.reason || 'provider returned ok: false'
      });
    } catch (err) {
      attempts.push({
        provider: step.name,
        status: 'ERROR',
        durationMs: Date.now() - started,
        reason: err?.message || String(err)
      });
    }
  }

  return {
    ok: false,
    providerUsed: null,
    degraded: true,
    result: null,
    attempts
  };
}
