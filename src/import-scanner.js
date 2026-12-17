/**
 * Extracts static and dynamic ESM/CJS module specifiers from JavaScript source.
 */
export function extractModuleImports(sourceText = '') {
  const src = String(sourceText);
  const specifiers = new Set();

  const staticImportRe = /\bimport\s+(?:[^'"]+?\s+from\s+)?['"]([^'"]+)['"]/g;
  const dynamicImportRe = /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
  const requireRe = /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g;

  for (const re of [staticImportRe, dynamicImportRe, requireRe]) {
    let match;
    while ((match = re.exec(src)) !== null) {
      specifiers.add(match[1]);
    }
  }

  return [...specifiers];
}
