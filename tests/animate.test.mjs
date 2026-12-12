import test from 'node:test';
import assert from 'node:assert/strict';
import { animateBody, readStart, readPoll, MODELS } from '../netlify/functions/animate.mjs';

test('animate: the adults-only model only when the picture is cleared; otherwise the regular one, kept clothed', () => {
  const img = 'data:image/jpeg;base64,AAAA';
  const safe = animateBody({ image: img, prompt: 'she smiles', racy: false, duration: 8, resolution: '720p' });
  assert.equal(safe.model, MODELS.safe); assert.equal(safe.duration, 5); assert.equal(safe.resolution, '720p');
  assert.match(safe.prompt, /fully clothed$/); assert.match(safe.negative_prompt, /nudity/);
  const racy = animateBody({ image: img, prompt: 'she smiles', racy: true, duration: 8 });
  assert.equal(racy.model, MODELS.spicy); assert.equal(racy.duration, 8); assert.equal(racy.resolution, '480p');
  assert.doesNotMatch(racy.negative_prompt, /nudity/); assert.doesNotMatch(racy.prompt, /clothed/);
  assert.equal(animateBody({ racy: 'yes' }).model, MODELS.safe); // only a real true counts
  assert.match(animateBody({}).prompt, /subtle natural motion/);
  assert.equal(animateBody({ resolution: '4k' }).resolution, '480p');
});

test('animate: reads Atlas answers in either shape', () => {
  assert.equal(readStart({ code: 200, data: { id: 'abc123', status: 'processing' } }), 'abc123');
  assert.equal(readStart({ id: 'xyz789' }), 'xyz789');
  assert.deepEqual(readPoll({ data: { status: 'processing', outputs: [] } }), { status: 'processing' });
  assert.deepEqual(readPoll({ data: { status: 'completed', outputs: ['https://cdn.atlascloud.ai/v.mp4'] } }), { status: 'completed', url: 'https://cdn.atlascloud.ai/v.mp4' });
  assert.deepEqual(readPoll({ status: 'succeeded', outputs: [{ url: 'https://x.r2.dev/v.mp4' }] }), { status: 'completed', url: 'https://x.r2.dev/v.mp4' });
  assert.equal(readPoll({ data: { status: 'completed', outputs: [] } }).status, 'processing'); // no link yet: keep waiting
  const f = readPoll({ data: { status: 'failed', error: 'content blocked' } });
  assert.equal(f.status, 'failed'); assert.equal(f.error, 'content blocked');
});
