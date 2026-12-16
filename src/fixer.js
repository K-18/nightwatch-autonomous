import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve, join } from 'node:path';

/**
 * Pluggable handler registry and deterministic rule handlers for fixing issues (e.g., SonarQube rules like javascript:S2871).
 */
const handlers = new Map();

/**
 * Register a rule handler.
 * @param {string} ruleId - e.g. 'javascript:S2871' or 'S2871' or generic rule
 * @param {Function} handlerFn - async or sync function(issue, worktreePath) => { fixed: boolean, message: string }
 */
export function registerHandler(ruleId, handlerFn) {
  handlers.set(ruleId, handlerFn);
}

// Register default handler for javascript:S2871 (Array.prototype.sort() requires a compare function)
registerHandler('javascript:S2871', async (issue, worktreePath) => {
  // Determine file path from issue component or message
  const filePath = issue.component || issue.file || 'sample-workspace/stringParser.js';
  const fullPath = resolve(worktreePath, filePath.replace(/^.*?:\/?/, ''));
  
  if (!existsSync(fullPath)) {
    return { fixed: false, message: `File not found: ${fullPath}` };
  }

  let content = readFileSync(fullPath, 'utf8');
  let modified = false;

  // Example heuristic / deterministic fix for sort() without compare function
  // e.g. .sort() -> .sort((a, b) => (a > b ? 1 : a < b ? -1 : 0))
  const sortRegex = /\.sort\(\s*\)/g;
  if (sortRegex.test(content)) {
    content = content.replace(sortRegex, '.sort((a, b) => (a > b ? 1 : a < b ? -1 : 0))');
    writeFileSync(fullPath, content, 'utf8');
    modified = true;
  }

  return {
    fixed: modified,
    message: modified ? `Applied S2871 fix (added compare function to sort()) in ${filePath}` : `No un-compared .sort() found in ${filePath}`
  };
});

/**
 * Apply a fix for a given issue using the pluggable handler registry.
 * @param {object} issue - issue object (e.g. { rule: 'javascript:S2871', component: '...', message: '...' })
 * @param {string} worktreePath - path to target worktree
 * @returns {Promise<{ fixed: boolean, rule: string, message: string }>}
 */
export async function applyFix(issue, worktreePath) {
  const rule = issue.rule || issue.ruleId || issue.key;
  // Fallback match or exact match
  let handler = handlers.get(rule);
  if (!handler) {
    // Try matching suffix e.g. S2871
    for (const [key, fn] of handlers.entries()) {
      if (rule && rule.includes(key)) {
        handler = fn;
        break;
      }
    }
  }

  if (!handler) {
    return {
      fixed: false,
      rule: rule || 'unknown',
      message: `No registered handler for rule: ${rule}`
    };
  }

  try {
    const result = await handler(issue, worktreePath);
    return {
      fixed: result.fixed,
      rule,
      message: result.message
    };
  } catch (err) {
    return {
      fixed: false,
      rule,
      message: `Error applying fix for ${rule}: ${err.message}`
    };
  }
}
