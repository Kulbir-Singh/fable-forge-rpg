// 🧹 Only what belongs to nothing is ever cleared.
import test from 'node:test';
import assert from 'node:assert/strict';
import { findLeftovers } from '../public/leftovers.js';
const pics = [{ id: 'p1', character_id: 'A' }, { id: 'p2', character_id: 'A' }, { id: 'p3', character_id: 'gone' }, { id: 'p4', character_id: 'gone' }];

test('pictures and clips of stories that no longer exist are found; everything else stays', () => {
  const r = findLeftovers({ pics, stories: ['A', 'B'], cached: ['p1', 'p3', 'old', 'theirs', 'undone', 'old'], others: ['theirs'], keep: ['undone'] });
  assert.deepEqual(r, { pics: ['p3', 'p4'], stories: ['gone'], clips: ['p3', 'old'] });
  assert.deepEqual(findLeftovers({ pics: pics.slice(0, 2), stories: ['A'], cached: ['p1', 'p2'] }), { pics: [], stories: [], clips: [] }); assert.deepEqual(findLeftovers(), { pics: [], stories: [], clips: [] });
  assert.deepEqual(findLeftovers({ pics: [{ id: 'x' }, null], stories: [] }).pics, [], 'a picture whose story is unknown is left alone');
});
