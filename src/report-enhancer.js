function escapeHtml(text = '') {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function buildActionPack({ branchName = 'nightwatch/fix-1', baseSha = 'HEAD', targetFile = 'src/strings.js' } = {}) {
  return {
    approveMerge: `git checkout main && git merge --no-ff ${branchName}`,
    revertBranch: `git revert -m 1 ${baseSha}`,
    quarantineFile: `git diff ${baseSha}..${branchName} -- ${targetFile} > quarantine.patch && git checkout ${baseSha} -- ${targetFile}`
  };
}

export function renderEnhancedMorningSection({
  branchName = 'nightwatch/fix-1',
  baseSha = 'HEAD',
  targetFile = 'src/strings.js',
  beforeText = '',
  afterText = '',
  trigger = 'javascript:S2871',
  memoryLesson = 'Use explicit localeCompare comparator on string sorts',
  providerUsed = 'deterministic_engine',
  verdict = 'SAFE_READY'
} = {}) {
  const pack = buildActionPack({ branchName, baseSha, targetFile });
  const beforeLines = String(beforeText).split(/\r?\n/);
  const afterLines = String(afterText).split(/\r?\n/);
  const maxLen = Math.max(beforeLines.length, afterLines.length);

  const diffRows = [];
  for (let i = 0; i < maxLen; i += 1) {
    const b = beforeLines[i] ?? '';
    const a = afterLines[i] ?? '';
    const changed = b !== a;
    diffRows.push(
      `<tr>` +
        `<td class="${changed ? 'del' : ''}"><code>${escapeHtml(b)}</code></td>` +
        `<td class="${changed ? 'add' : ''}"><code>${escapeHtml(a)}</code></td>` +
      `</tr>`
    );
  }

  return `
<section class="card">
  <h2>Causal Graph &amp; Action Pack — <code>${escapeHtml(branchName)}</code></h2>
  <p>
    <strong>Causal Chain:</strong>
    <code>${escapeHtml(trigger)}</code> &rarr;
    <code>${escapeHtml(memoryLesson)}</code> &rarr;
    <code>${escapeHtml(providerUsed)}</code> &rarr;
    <code>${escapeHtml(verdict)}</code>
  </p>
  <h3>Side-by-Side Diff (<code>${escapeHtml(targetFile)}</code>)</h3>
  <table>
    <thead><tr><th>Before</th><th>After</th></tr></thead>
    <tbody>${diffRows.join('')}</tbody>
  </table>
  <h3>One-Click Reviewer Action Pack</h3>
  <ul>
    <li><strong>Approve &amp; Merge:</strong> <code>${escapeHtml(pack.approveMerge)}</code></li>
    <li><strong>Revert:</strong> <code>${escapeHtml(pack.revertBranch)}</code></li>
    <li><strong>Quarantine Patch:</strong> <code>${escapeHtml(pack.quarantineFile)}</code></li>
  </ul>
</section>`.trim();
}
