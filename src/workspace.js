import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';

export function parseTargetArg(argv = process.argv.slice(2), env = process.env) {
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--target' && argv[i + 1]) {
      return argv[i + 1];
    }
    if (arg.startsWith('--target=')) {
      return arg.slice('--target='.length);
    }
  }
  return env.NIGHTWATCH_TARGET_DIR || '';
}

export function ensureSampleWorkspace(sampleDir) {
  mkdirSync(join(sampleDir, 'src'), { recursive: true });
  mkdirSync(join(sampleDir, 'test'), { recursive: true });

  const pkgPath = join(sampleDir, 'package.json');
  if (!existsSync(pkgPath)) {
    writeFileSync(
      pkgPath,
      JSON.stringify({
        name: 'nightwatch-sample-workspace',
        version: '0.1.0',
        type: 'module',
        scripts: { test: 'node --test' }
      }, null, 2) + '\n',
      'utf8'
    );
  }

  const utilPath = join(sampleDir, 'src', 'strings.js');
  if (!existsSync(utilPath)) {
    writeFileSync(
      utilPath,
      [
        'export function normalizeLabel(input) {',
        '  if (typeof input !== "string") return "";',
        '  return input.trim().replace(/\\s+/g, " ");',
        '}',
        ''
      ].join('\n'),
      'utf8'
    );
  }

  const testPath = join(sampleDir, 'test', 'strings.test.js');
  if (!existsSync(testPath)) {
    writeFileSync(
      testPath,
      [
        'import { describe, it } from "node:test";',
        'import assert from "node:assert/strict";',
        'import { normalizeLabel } from "../src/strings.js";',
        '',
        'describe("normalizeLabel", () => {',
        '  it("trims and collapses whitespace", () => {',
        '    assert.equal(normalizeLabel("  hello   world  "), "hello world");',
        '  });',
        '});',
        ''
      ].join('\n'),
      'utf8'
    );
  }

  return sampleDir;
}

export function resolveTargetWorkspace(options = {}) {
  const hostRepoDir = options.hostRepoDir || process.cwd();
  const rawTarget = options.targetPath ?? parseTargetArg(options.argv, options.env);
  const sampleDir = options.sampleWorkspaceDir || join(hostRepoDir, 'sample-workspace');
  const hasExternalToken = Boolean(options.sonarToken ?? process.env.SONAR_TOKEN);

  if (rawTarget) {
    const resolved = isAbsolute(rawTarget) ? rawTarget : resolve(hostRepoDir, rawTarget);
    if (existsSync(resolved)) {
      return {
        workspaceDir: resolved,
        mode: 'external-target',
        usedFallback: false,
        reason: `Targeting external workspace: ${resolved}`
      };
    }
  }

  if (!hasExternalToken || !rawTarget) {
    ensureSampleWorkspace(sampleDir);
    return {
      workspaceDir: sampleDir,
      mode: 'sample-workspace',
      usedFallback: true,
      reason: 'Using zero-config ./sample-workspace fallback (external target or SONAR_TOKEN not set).'
    };
  }

  return {
    workspaceDir: hostRepoDir,
    mode: 'host-repo',
    usedFallback: true,
    reason: 'Fell back to host repository directory.'
  };
}

export function applyWindowsKeepAwake(enabled = true) {
  if (process.platform !== 'win32') {
    return { supported: false, active: false, reason: 'Non-Windows platform' };
  }
  // ES_CONTINUOUS (0x80000000) | ES_SYSTEM_REQUIRED (0x00000001)
  const flags = enabled ? 0x80000001 : 0x80000000;
  return {
    supported: true,
    active: Boolean(enabled),
    flags,
    api: 'SetThreadExecutionState'
  };
}
