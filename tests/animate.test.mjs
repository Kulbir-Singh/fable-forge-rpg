import test from 'node:test';
import assert from 'node:assert/strict';
import { animateJob, readStart, readPoll, readUpload, MODELS } from '../netlify/functions/animate.mjs';

test('animate: the adults-only model only when the picture is cleared; otherwise the regular one, kept clothed', () => {
  const safe = animateJob({ prompt: 'she smiles', racy: false, duration: 8, resolution: '720p' });
  assert.equal(safe.model, MODELS.safe720); assert.equal(safe.body.duration, 8);
  assert.match(safe.body.prompt, /fully clothed$/); assert.match(safe.body.negative_prompt, /nudity/);
  assert.equal(animateJob({ racy: false }).model, MODELS.safe480);
  const racy = animateJob({ prompt: 'she smiles', racy: true, duration: 8 });
  assert.equal(racy.model, MODELS.spicy); assert.deepEqual(racy.body, { prompt: 'she smiles', resolution: '480p', duration: 8, seed: -1 });
  assert.equal(animateJob({ racy: 'yes' }).model, MODELS.safe480); // only a real true counts
  assert.match(animateJob({}).body.prompt, /subtle natural motion/);
  assert.equal(animateJob({ duration: 30 }).body.duration, 5);
});

test('animate: reads WaveSpeed answers in either shape', () => {
  assert.equal(readStart({ code: 200, data: { id: 'abc123', status: 'created' } }), 'abc123');
  assert.equal(readStart({ id: 'xyz789' }), 'xyz789');
  assert.equal(readUpload({ code: 200, data: { download_url: 'https://cdn.wavespeed.ai/u/a.jpg' } }), 'https://cdn.wavespeed.ai/u/a.jpg');
  assert.equal(readUpload({ data: { url: 'https://cdn.wavespeed.ai/u/b.jpg' } }), 'https://cdn.wavespeed.ai/u/b.jpg');
  assert.deepEqual(readPoll({ data: { status: 'processing', outputs: [] } }), { status: 'processing' });
  assert.deepEqual(readPoll({ data: { status: 'completed', outputs: ['https://d1q70pf5vjeyhc.cloudfront.net/v.mp4'] } }), { status: 'completed', url: 'https://d1q70pf5vjeyhc.cloudfront.net/v.mp4' });
  assert.equal(readPoll({ data: { status: 'completed', outputs: [] } }).status, 'processing'); // no link yet: keep waiting
  const f = readPoll({ data: { status: 'failed', error: 'content blocked' } });
  assert.equal(f.status, 'failed'); assert.equal(f.error, 'content blocked');
  assert.equal(readPoll({ data: { status: 'timeout' } }).status, 'failed');
});
