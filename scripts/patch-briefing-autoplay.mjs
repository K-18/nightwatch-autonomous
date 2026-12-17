import { readFileSync, writeFileSync } from 'node:fs';

const filePath = 'src/briefing.js';
let src = readFileSync(filePath, 'utf8');

const rangeNeedle = '<input id="scrubRange" type="range" min="0" max="${Math.max(0, timelineItems.length - 1)}" value="0" />';
const rangeReplacement = `<div class="row" style="margin-bottom:8px;">${rangeNeedle}<button type="button" id="autoPlayBtn">Auto-Play Replay</button></div>`;

const hookNeedle = 'if (range && readout && timeline.length > 0) {';
const hookReplacement = `const autoPlayBtn = document.getElementById('autoPlayBtn');
let playTimer = null;
if (autoPlayBtn && range) {
  autoPlayBtn.addEventListener('click', () => {
    if (playTimer) {
      clearInterval(playTimer);
      playTimer = null;
      autoPlayBtn.textContent = 'Auto-Play Replay';
      return;
    }
    autoPlayBtn.textContent = 'Pause Replay';
    playTimer = setInterval(() => {
      const next = Number(range.value) + 1;
      if (next >= timeline.length) {
        clearInterval(playTimer);
        playTimer = null;
        autoPlayBtn.textContent = 'Auto-Play Replay';
        return;
      }
      range.value = String(next);
      range.dispatchEvent(new Event('input'));
    }, 700);
  });
}
${hookNeedle}`;

if (!src.includes('id="autoPlayBtn"')) {
  if (!src.includes(rangeNeedle) || !src.includes(hookNeedle)) {
    throw new Error('Expected anchor strings not found in src/briefing.js');
  }
  src = src.replace(rangeNeedle, rangeReplacement).replace(hookNeedle, hookReplacement);
  writeFileSync(filePath, src, 'utf8');
}
