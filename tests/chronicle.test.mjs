import test from 'node:test';
import assert from 'node:assert/strict';
import { storySoFar, STORY_MAX, STORY_HEAD } from '../public/chronicle.js';
import { buildSystem, newestPart } from '../netlify/lib/game.mjs';

const chapters = (n, len) => Array.from({ length: n }, (_, i) => ({ n: i + 1, title: `Title ${i + 1}`, summary: `First thing in chapter ${i + 1} happens. ${'More happens. '.repeat(80).slice(0, len)}END${i + 1}.` }));
const has = (t, k) => new RegExp(`${k}(?!\\d)`).test(t);

test('the narrator always gets the newest chapters in full, however long the story is', () => {
  for (const len of [400, 600, 850]) for (const n of [1, 4, 8, 12, 30, 80]) {
    const text = storySoFar(chapters(n, len)), sys = buildSystem({ character: { name: 'A' }, lore: [{ name: 'Chronicle', story: true, text }] });
    assert.ok(text.length <= STORY_MAX && text.startsWith(STORY_HEAD));
    assert.ok(sys.includes(text), 'nothing is cut off on the way');
    for (let i = n; i > Math.max(0, n - 3); i--) assert.ok(has(sys, `END${i}`), `${n} chapters of ~${len}: chapter ${i} in full`);
    for (let i = 1; i <= n; i++) assert.ok(has(text, `Title ${i}`), `chapter ${i} is still mentioned`);
    // in order, and never a fuller old chapter than a newer one
    const lines = text.split('\n').slice(1); assert.deepEqual(lines.map((l) => parseInt(l, 10)), chapters(n, len).map((c) => c.n));
    const kind = lines.map((l, i) => (has(l, `END${i + 1}`) ? 2 : l.includes('First thing') ? 1 : 0)); assert.deepEqual(kind, [...kind].sort((a, b) => a - b));
  }
});

test('short stories are untouched; odd chapters and endless stories do no harm', () => {
  assert.equal(storySoFar([{ n: 1, title: 'Rain', summary: 'It rained.' }]), `${STORY_HEAD}\n1. Rain — It rained.`);
  assert.equal(storySoFar([]), STORY_HEAD); assert.equal(storySoFar(null), STORY_HEAD);
  assert.equal(storySoFar([null, { n: 2, title: 'Quiet' }]), `${STORY_HEAD}\n2. Quiet`);
  const huge = storySoFar(chapters(900, 500)); assert.ok(huge.length <= STORY_MAX && has(huge, 'Title 900'));
});

test('an entry edited by hand keeps its newest lines; other world entries keep their own limit', () => {
  const text = ['My notes', ...Array.from({ length: 20 }, (_, i) => `${i + 1}. ${'x'.repeat(600)} END${i + 1}`)].join('\n'), out = newestPart(text);
  assert.ok(out.length <= 7500 && out.startsWith('My notes\n') && out.endsWith('END20') && !has(out, 'END1'));
  assert.equal(newestPart('short'), 'short'); assert.equal(newestPart('y'.repeat(9000)).length, 7500);
  const sys = buildSystem({ character: { name: 'A' }, lore: [{ name: 'Harbour', text: `${'z'.repeat(3000)}TOOFAR` }] }); assert.ok(!sys.includes('TOOFAR'));
});
