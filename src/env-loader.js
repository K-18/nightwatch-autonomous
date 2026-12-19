import fs from 'node:fs';
import path from 'node:path';

let loaded = false;

export function loadLocalEnv(cwd = process.cwd()) {
  if (loaded) return true;
  const envPath = path.join(cwd, '.env');
  if (!fs.existsSync(envPath)) return false;
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim();
    if (key && val && !process.env[key]) {
      process.env[key] = val;
    }
  }
  loaded = true;
  return true;
}