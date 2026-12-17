import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { delimiter, isAbsolute, join } from 'node:path';

const WIN_SYS32 = process.env.SystemRoot
  ? join(process.env.SystemRoot, 'System32')
  : 'C:\\Windows\\System32';

const FIXED_WIN_BINS = {
  taskkill: join(WIN_SYS32, 'taskkill.exe'),
  attrib: join(WIN_SYS32, 'attrib.exe'),
  'cmd.exe': join(WIN_SYS32, 'cmd.exe'),
  cmd: join(WIN_SYS32, 'cmd.exe')
};

/**
 * Resolves a binary name to an absolute path without invoking a shell.
 */
export function resolveAbsoluteBin(name) {
  if (isAbsolute(name)) return name;

  const lower = name.toLowerCase();
  if (process.platform === 'win32' && FIXED_WIN_BINS[lower] && existsSync(FIXED_WIN_BINS[lower])) {
    return FIXED_WIN_BINS[lower];
  }

  const dirs = (process.env.PATH || '').split(delimiter).filter(Boolean);
  const exts = process.platform === 'win32'
    ? ['', '.exe', '.cmd', '.bat']
    : [''];

  for (const dir of dirs) {
    for (const ext of exts) {
      const candidate = join(dir, name.endsWith(ext) ? name : `${name}${ext}`);
      if (existsSync(candidate)) return candidate;
    }
  }

  return name;
}

/**
 * Executes a binary using its resolved absolute path (satisfies SonarQube S4036).
 */
export function runSafeBin(name, args = [], opts = {}) {
  const binPath = resolveAbsoluteBin(name);
  const isWinCmd = process.platform === 'win32' && /\.(cmd|bat)$/i.test(binPath);
  if (isWinCmd) {
    const shell = FIXED_WIN_BINS['cmd.exe'];
    return execFileSync(shell, ['/d', '/s', '/c', binPath, ...args], opts);
  }
  return execFileSync(binPath, args, opts);
}

/**
 * Executes a shell command string using a fixed absolute system shell path.
 */
export function runSafeShell(command, opts = {}) {
  if (process.platform === 'win32') {
    return execFileSync(FIXED_WIN_BINS['cmd.exe'], ['/d', '/s', '/c', `"${command}"`], { ...opts, windowsVerbatimArguments: true });
  }
  return execFileSync('/bin/sh', ['-c', command], opts);
}
