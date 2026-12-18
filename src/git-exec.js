import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';

const SAFE_WIN_PATHS = [
  'C:\\Program Files\\Git\\cmd\\git.exe',
  'C:\\Program Files\\Git\\mingw64\\bin\\git.exe',
  'C:\\Program Files (x86)\\Git\\cmd\\git.exe'
];

const SAFE_POSIX_PATHS = [
  '/usr/bin/git',
  '/usr/local/bin/git',
  '/bin/git'
];

export function resolveGitBin(existsFn = fs.existsSync, platform = process.platform) {
  const candidates = platform === 'win32' ? SAFE_WIN_PATHS : SAFE_POSIX_PATHS;
  for (const candidate of candidates) {
    try {
      if (existsFn(candidate)) return path.normalize(candidate);
    } catch {
      // Ignore probe errors and continue candidate scan
    }
  }
  return platform === 'win32' ? 'git.exe' : 'git';
}

export function buildRestrictedGitEnv(platform = process.platform, sourceEnv = process.env) {
  if (platform === 'win32') {
    const env = {
      PATH: 'C:\\Program Files\\Git\\cmd;C:\\Windows\\System32',
      GIT_TERMINAL_PROMPT: '0'
    };
    if (sourceEnv.SystemRoot) env.SystemRoot = sourceEnv.SystemRoot;
    if (sourceEnv.COMSPEC) env.COMSPEC = sourceEnv.COMSPEC;
    return env;
  }
  const env = {
    PATH: '/usr/local/bin:/usr/bin:/bin',
    GIT_TERMINAL_PROMPT: '0'
  };
  if (sourceEnv.HOME) env.HOME = sourceEnv.HOME;
  return env;
}

export function runGitExecFile(args, options = {}) {
  if (!Array.isArray(args) || args.some((a) => typeof a !== 'string')) {
    throw new TypeError('runGitExecFile requires a string[] args list');
  }
  const { env: _ignoredEnv, ...safeOptions } = options;
  return execFileSync(resolveGitBin(), args, {
    encoding: 'utf8',
    env: buildRestrictedGitEnv(),
    timeout: 15000,
    maxBuffer: 4 * 1024 * 1024,
    ...safeOptions
  });
}

export function runGitSpawn(args, options = {}) {
  if (!Array.isArray(args) || args.some((a) => typeof a !== 'string')) {
    throw new TypeError('runGitSpawn requires a string[] args list');
  }
  const { env: _ignoredEnv, ...safeOptions } = options;
  return spawnSync(resolveGitBin(), args, {
    encoding: 'utf8',
    env: buildRestrictedGitEnv(),
    timeout: 15000,
    maxBuffer: 4 * 1024 * 1024,
    ...safeOptions
  });
}
