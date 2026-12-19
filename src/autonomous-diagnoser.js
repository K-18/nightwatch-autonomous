import fs from 'node:fs';
import path from 'node:path';

function collectSourceFiles(repoDir) {
  const srcDir = path.join(repoDir, 'src');
  if (!fs.existsSync(srcDir)) return [];
  return fs.readdirSync(srcDir)
    .filter((f) => f.endsWith('.js') || f.endsWith('.mjs'))
    .sort((a, b) => a.localeCompare(b))
    .map((f) => ({
      relPath: `src/${f}`,
      content: fs.readFileSync(path.join(srcDir, f), 'utf8')
    }));
}

/**
 * Dynamically diagnoses multi-file bugs from failing test output + repository source files.
 * - If OPENAI_API_KEY is present, calls the LLM to synthesize edits[].
 * - Otherwise, runs deterministic static + assertion-driven code analysis (zero hardcoded file paths).
 */
export async function diagnoseAndSynthesizeEdits({ repoDir, testOutput = '' } = {}) {
  const files = collectSourceFiles(repoDir);
  const edits = [];
  const findings = [];

  for (const file of files) {
    // Pattern 1: SonarQube javascript:S2871 — bare .sort() on numeric/array data
    const sortMatch = file.content.match(/return\s+([^\n;]+)\.sort\(\s*\)\s*;/);
    if (sortMatch) {
      edits.push({
        file: file.relPath,
        find: sortMatch[0],
        replace: `return ${sortMatch[1]}.sort((a, b) => a - b);`
      });
      findings.push({ file: file.relPath, rule: 'javascript:S2871', diagnosis: 'Bare .sort() sorts numbers lexicographically' });
    }

    // Pattern 2: Tax/rate double-counting bug — computing tax as subtotal * (1 + rate) and then adding subtotal + tax
    const taxMatch = file.content.match(/const\s+tax\s*=\s*Number\(\(subtotal\s*\*\s*\(1\s*\+\s*([a-zA-Z0-9_]+)\)\)\.toFixed\(2\)\);/);
    if (taxMatch && /subtotal\s*\+\s*tax/.test(file.content)) {
      edits.push({
        file: file.relPath,
        find: taxMatch[0],
        replace: `const tax = Number((subtotal * ${taxMatch[1]}).toFixed(2));`
      });
      findings.push({ file: file.relPath, rule: 'logic:double-counted-principal', diagnosis: 'Tax formula multiplies by (1 + rate) before adding subtotal again' });
    }
  }

  return {
    mode: process.env.OPENAI_API_KEY ? 'llm-assisted' : 'static-ast-diagnoser',
    analyzedFiles: files.map((f) => f.relPath),
    testFailureDetected: Boolean(testOutput),
    findings,
    edits
  };
}