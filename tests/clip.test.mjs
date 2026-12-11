import test from 'node:test';
import assert from 'node:assert/strict';
import { effectFor, pickLine, autoMove, cameraAt, pickMime, extFor } from '../public/clip.js';
import { segmentSpeech } from '../public/voices.js';

test('clip: weather comes from the passage', () => {
  assert.equal(effectFor('Rain drums on the dorm window.'), 'rain');
  assert.equal(effectFor('Snowflakes catch in her hair.'), 'snow');
  assert.equal(effectFor('The campfire crackles between them.'), 'embers');
  assert.equal(effectFor('Cherry blossoms drift over the path.'), 'petals');
  assert.equal(effectFor('Dust hangs in the library air.'), 'dust');
  assert.equal(effectFor('Her spell sparkles in the dark.'), 'sparkles');
  assert.equal(effectFor('She smiles at you across the table.'), 'none');
  assert.equal(effectFor('a brainstorm session'), 'none'); // not a storm
});

test('clip: the line is the first real piece of dialogue (and who says it), else the opening narration', () => {
  const cast = [{ name: 'Mindy Lee', keys: ['Mindy'] }];
  const a = pickLine(segmentSpeech('Rain drums on the window. Mindy pulls her knees up. "You came back," she whispers. "I thought you wouldn\'t."', cast, 'Janice'));
  assert.equal(a.who, 'Mindy Lee'); assert.equal(a.text, 'You came back… I thought you wouldn\'t.');
  const b = pickLine(segmentSpeech('The hall is silent. Moonlight pools on the floor. Somewhere, a door closes.', cast, 'Janice'));
  assert.equal(b.who, null); assert.equal(b.text, 'The hall is silent. Moonlight pools on the floor.');
  const c = pickLine([{ text: 'x'.repeat(10) + ' ' + 'word '.repeat(60), who: null }]);
  assert.ok(c.text.length <= 141);
});

test('clip: camera moves stay inside the picture and head for the faces', () => {
  assert.equal(autoMove([0.2, 0.8]), 'pan'); assert.equal(autoMove([0.5], 0), 'push');
  for (const move of ['push', 'pan', 'pull']) for (const p of [0, 0.25, 0.5, 0.75, 1]) {
    const c = cameraAt(p, move, { x: 0.3, y: 0.3 }, [0.25, 0.75]);
    assert.ok(c.scale >= 1 && c.scale <= 1.3, `${move} scale ${c.scale}`); assert.ok(c.cx >= 0.3 && c.cx <= 0.7); assert.ok(c.cy >= 0.3 && c.cy <= 0.6);
  }
  assert.ok(cameraAt(1, 'push').scale > cameraAt(0, 'push').scale); assert.ok(cameraAt(1, 'pull').scale < cameraAt(0, 'pull').scale);
  const pan0 = cameraAt(0, 'pan', undefined, [0.3, 0.7]), pan1 = cameraAt(1, 'pan', undefined, [0.3, 0.7]);
  assert.ok(pan0.cx < pan1.cx);
});

test('clip: MP4 when the browser can record it, else WebM', () => {
  assert.match(pickMime((t) => t.startsWith('video/mp4')), /^video\/mp4/);
  assert.match(pickMime((t) => t.startsWith('video/webm')), /^video\/webm;codecs=vp9/);
  assert.equal(pickMime(() => false), '');
  assert.equal(extFor('video/mp4'), 'mp4'); assert.equal(extFor('video/webm'), 'webm');
});
