export function extractModuleImports(sourceText = '') {
  const src = String(sourceText);
  const specifiers = new Set();

  for (const spec of extractStaticImports(src)) {
    specifiers.add(spec);
  }

  const dynamicImportRe = /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
  const requireRe = /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g;

  for (const re of [dynamicImportRe, requireRe]) {
    let match;
    while ((match = re.exec(src)) !== null) {
      specifiers.add(match[1]);
    }
  }

  return [...specifiers];
}

function readQuotedSpecifier(src, quoteIdx) {
  const quote = src[quoteIdx];
  const endIdx = src.indexOf(quote, quoteIdx + 1);
  if (endIdx === -1) return null;
  const value = src.slice(quoteIdx + 1, endIdx);
  return value.length > 0 ? value : null;
}

function extractStaticImports(src) {
  const results = [];
  const importKwRe = /\bimport\b/g;
  let match;
  while ((match = importKwRe.exec(src)) !== null) {
    if (match.index > 0 && src[match.index - 1] === '.') continue;
    let i = match.index + match[0].length;
    while (i < src.length && /\s/.test(src[i])) i += 1;
    if (i >= src.length) break;

    const first = src[i];
    if (first === '"' || first === "'") {
      const value = readQuotedSpecifier(src, i);
      if (value) results.push(value);
      continue;
    }
    if (first === '(' || first === '.') continue;

    let j = i;
    while (j < src.length && src[j] !== ';' && src[j] !== '"' && src[j] !== "'") {
      j += 1;
    }
    if (j >= src.length || src[j] === ';') continue;

    const prefix = src.slice(i, j).trimEnd();
    if (!prefix.endsWith('from')) continue;
    const beforeFrom = prefix.length > 4 ? prefix[prefix.length - 5] : '';
    if (/[A-Za-z0-9_$]/.test(beforeFrom)) continue;

    const value = readQuotedSpecifier(src, j);
    if (value) results.push(value);
  }
  return results;
}
