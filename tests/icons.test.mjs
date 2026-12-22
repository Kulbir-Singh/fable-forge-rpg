import test from 'node:test';
import assert from 'node:assert/strict';
globalThis.document = { createElementNS: () => ({ setAttribute() {}, set innerHTML(v) { this.svg = v; } }) };
const { iconify, plainLabel, ICONS, EMOJI_ICON } = await import('../public/icons.js');
const shape = (t) => iconify(t).map((x) => (typeof x === 'string' ? x : '◆')).join('|');

test('icons: labels swap their emoji for a line icon; plain symbols and unknown emoji are handled quietly', () => {
  assert.equal(shape('📱 Phone'), '◆| Phone');
  assert.equal(shape('✏️ Edit'), '◆| Edit'); // the invisible emoji mark goes too
  assert.equal(shape('Turn her off in ⚙ Settings → ✦ Story & AI.'), 'Turn her off in |◆| Settings → |◆| Story & AI.');
  assert.equal(shape('×'), '◆'); assert.equal(shape('2 × 3'), '2 × 3'); assert.equal(shape('Story → Chapter'), 'Story → Chapter');
  assert.equal(shape('🥚 Easter eggs'), 'Easter eggs'); assert.equal(shape('Plain'), 'Plain'); assert.equal(shape('−'), '−');
  assert.equal(plainLabel('🎨 Anime'), 'Anime');
  for (const k of Object.values(EMOJI_ICON)) assert.ok(ICONS[k]?.startsWith('<'), k);
});
