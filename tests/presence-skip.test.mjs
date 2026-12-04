import test from 'node:test';
import assert from 'node:assert/strict';
import { presenceNeeded } from '../netlify/lib/game.mjs';
const withMindy = [{ name: 'Mindy Vale', present: true }, { name: 'Jun', present: false }];
const alone = [{ name: 'Mindy Vale', present: false }, { name: 'Jun', present: false }];
test('anyone in the scene with you: the presence check always runs (people leave in ways no word list catches)', () => {
  assert.equal(presenceNeeded({ cast: withMindy, passage: 'Mindy laughs and pours more tea, eyes bright.', action: 'I smile back' }), true);
  assert.equal(presenceNeeded({ cast: withMindy, passage: 'Mindy excuses herself and slips into the crowd.' }), true);
});
test('alone: skipped unless someone could arrive (movement, an absent name, a new scene or cast marks)', () => {
  assert.equal(presenceNeeded({ cast: alone, passage: 'You read by the window as the rain falls.' }), false);
  assert.equal(presenceNeeded({ cast: alone, passage: 'Somewhere, Jun is probably still angry.' }), true);
  assert.equal(presenceNeeded({ cast: alone, passage: 'x', scene: { place: 'docks' } }), true);
  assert.equal(presenceNeeded({ cast: alone, passage: 'x', marks: { enter: ['Jun'], exit: [] } }), true);
  assert.equal(presenceNeeded({ cast: alone, passage: 'A knock at the door.' }), true);
});
test('short names do not match inside other words', () => {
  assert.equal(presenceNeeded({ cast: alone, passage: 'The June air is warm. You hum.' }), false);
});
