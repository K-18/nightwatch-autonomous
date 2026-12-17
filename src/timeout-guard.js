export const DEFAULT_WALL_CLOCK_TIMEOUT_MS = 240_000; // 4 minutes

export async function runWithWallClockTimeout(
  taskFn,
  { timeoutMs = DEFAULT_WALL_CLOCK_TIMEOUT_MS, label = 'operation' } = {}
) {
  const controller = new AbortController();
  let timerId = null;

  const timeoutPromise = new Promise((_, reject) => {
    timerId = setTimeout(() => {
      const err = new Error(`${label} exceeded wall-clock timeout (${timeoutMs}ms)`);
      err.code = 'WALL_CLOCK_TIMEOUT';
      controller.abort(err);
      reject(err);
    }, Math.max(1, Number(timeoutMs) || DEFAULT_WALL_CLOCK_TIMEOUT_MS));
  });

  try {
    const value = await Promise.race([
      Promise.resolve().then(() => taskFn({ signal: controller.signal })),
      timeoutPromise
    ]);
    return { timedOut: false, value };
  } catch (err) {
    if (err?.code === 'WALL_CLOCK_TIMEOUT' || controller.signal.aborted) {
      return {
        timedOut: true,
        error: err.message,
        code: 'WALL_CLOCK_TIMEOUT'
      };
    }
    throw err;
  } finally {
    if (timerId) clearTimeout(timerId);
  }
}
