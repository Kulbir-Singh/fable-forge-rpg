import test from 'node:test';
import assert from 'node:assert/strict';
import { presenceNeeded } from '../netlify/lib/game.mjs';
const cast = [{ name: 'Mira Vale', present: true }, { name: 'Jun', present: false }];
test('quiet passage with everyone in place skips the presence check', () => {
  assert.equal(presenceNeeded({ cast, passage: 'Mira laughs and pours more tea, eyes bright.', action: 'I smile back' }), false);
});
test('movement, an absent name, a new scene or cast marks all trigger it', () => {
  assert.equal(presenceNeeded({ cast, passage: 'Mira stands and leaves without a word.' }), true);
  assert.equal(presenceNeeded({ cast, passage: 'Somewhere, Jun is probably still angry.' }), true);
  assert.equal(presenceNeeded({ cast, passage: 'x', scene: { place: 'docks' } }), true);
  assert.equal(presenceNeeded({ cast, passage: 'x', marks: { enter: ['Jun'], exit: [] } }), true);
  assert.equal(presenceNeeded({ cast, passage: 'A knock at the door.' }), true);
});
test('short names do not match inside other words', () => {
  assert.equal(presenceNeeded({ cast, passage: 'The June air is warm. Mira hums.' }), false);
});
