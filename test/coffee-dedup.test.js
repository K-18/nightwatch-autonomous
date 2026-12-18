import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { dedupeCoffeeItems } from '../src/coffee-dedup.js';

const MOJIBAKE = /\u00e2\u20ac|\u00c3|\u00ef\u00bb\u00bf|\ufffd/;

test('duplicate YELLOW items collapse with (xN) and no mojibake', () => {
  const y = { bucket: 'YELLOW', targetFile: 'src/strings.js', rule: 'javascript:S2871', reason: 'file_missing' };
  const raw = [y, { ...y }, { ...y }, { ...y, targetFile: 'src/other.js' }];
  const out = dedupeCoffeeItems(raw);
  assert.strictEqual(out.length, 2);
  assert.strictEqual(out[0].count, 3);
  assert.strictEqual(out[0].reason, 'file_missing (x3)');
  assert.strictEqual(out[1].reason, 'file_missing');
  assert.strictEqual(raw.length, 4);
  assert.strictEqual(raw[0].reason, 'file_missing', 'input must not be mutated');

  const line = `${out[0].targetFile} ${out[0].rule} \u2014 ${out[0].reason}`;
  const f = path.join(os.tmpdir(), 'nw-dedup.md');
  fs.writeFileSync(f, line, 'utf8');
  const back = fs.readFileSync(f, 'utf8'); fs.unlinkSync(f);
  assert.ok(back.includes('\u2014') && back.includes('(x3)'));
  assert.ok(!MOJIBAKE.test(back));
});

test('different buckets are never merged', () => {
  const a = { bucket: 'YELLOW', targetFile: 'a.js', rule: 'r', reason: 'x' };
  assert.strictEqual(dedupeCoffeeItems([a, { ...a, bucket: 'RED' }]).length, 2);
});