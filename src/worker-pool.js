import { Worker } from 'node:worker_threads';

export function runInWorkerThread(workerCodeOrUrl, { workerData = {}, timeoutMs = 15_000 } = {}) {
  return new Promise((resolve, reject) => {
    const isUrl = workerCodeOrUrl instanceof URL || String(workerCodeOrUrl).startsWith('file:');
    const worker = isUrl
      ? new Worker(workerCodeOrUrl, { workerData })
      : new Worker(String(workerCodeOrUrl), { eval: true, workerData });

    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      worker.terminate().finally(() => {
        const err = new Error(`Worker thread timed out after ${timeoutMs}ms`);
        err.code = 'WORKER_TIMEOUT';
        reject(err);
      });
    }, Math.max(10, Number(timeoutMs) || 15_000));

    worker.once('message', (msg) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      worker.terminate().finally(() => resolve(msg));
    });

    worker.once('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(err);
    });

    worker.once('exit', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (code !== 0) {
        reject(new Error(`Worker thread exited with code ${code}`));
      }
    });
  });
}
