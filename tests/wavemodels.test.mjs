// 🎬🎨 Choosing another model: only what it can do, never anything explicit.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CLIP_MODELS, clipModel, fitClip, clipCost, PAINT_MODELS, paintSize, dressedPlan } from '../public/wavemodels.js';
import { animateJob, repaintJob, MODELS } from '../netlify/functions/animate.mjs';

test('clips: each model only gets lengths, quality, sound and endings it can do', () => {
  for (const [k, m] of Object.entries(CLIP_MODELS)) for (const duration of [3, 5, 8, 10, 15]) for (const resolution of ['480p', '720p', '1080p']) for (const sound of [true, false]) for (const loop of [true, false]) {
    const f = fitClip(k, { duration, resolution, sound, loop }); assert.ok(m.secs.includes(f.duration) && m.res.includes(f.resolution)); assert.ok(!f.loop || m.loop); assert.ok(clipCost(k, f) > 0);
    if (k === 'wan3') continue;
    const j = animateJob({ model: k, prompt: 'She turns.', duration, resolution, sound, loop }); assert.equal(j.model, m.path); assert.ok(m.secs.includes(j.body.duration) && m.res.includes(j.body.resolution)); assert.equal('generate_audio' in j.body, m.sound === true); assert.match(j.body.prompt, /fully clothed/); }
  assert.equal(clipCost('seed20', { duration: 5, resolution: '480p', sound: true }).toFixed(2), '0.60'); assert.equal(clipCost('seed20', { duration: 5, resolution: '480p', sound: false }).toFixed(2), '0.30'); assert.equal(clipCost('wan27', { duration: 10, resolution: '1080p' }).toFixed(2), '1.50');
  assert.equal(clipModel('nope'), 'wan3'); assert.equal(clipModel('constructor'), 'wan3'); assert.equal(animateJob({ prompt: 'x' }).model, MODELS.main); assert.equal(fitClip('wan3', {}).sound, true);
});
test('an explicit picture keeps its own path, whatever model is asked for', () => {
  for (const model of Object.keys(CLIP_MODELS)) assert.equal(animateJob({ racy: true, model, prompt: 'x' }).model, MODELS.spicy);
  const P = (dress, sex) => ({ people: [{ name: 'A' }, { name: 'B', dress }], ...(sex ? { sex } : {}) });
  assert.ok(dressedPlan(P('dressed')) && dressedPlan(P())); for (const d of ['partly', 'underwear', 'topless', 'nude', 'covered', 'towel']) assert.ok(!dressedPlan(P(d)), d); assert.ok(!dressedPlan(P('dressed', { act: 'x' })));
  assert.ok(!dressedPlan(null, { explicit: true }), 'unknown: not sent'); assert.ok(dressedPlan(null, { explicit: false }));
});
test('redrawing: the right endpoint, the same shape, dressed people', () => {
  assert.equal(repaintJob({ model: 'v5' }), null); assert.equal(repaintJob({ model: 'toString' }), null); assert.equal(repaintJob({}), null);
  const j = repaintJob({ model: 'sd45', width: 832, height: 1216, about: 'rainy pier, neon light' }); assert.equal(j.model, PAINT_MODELS.sd45.path); const [w, h] = j.body.size.split('*').map(Number); assert.ok(Math.abs(w / h - 832 / 1216) < 0.02 && w * h > 3_700_000); assert.match(j.body.prompt, /rainy pier/); assert.ok(!/\bnude\b/.test(repaintJob({ model: 'sd5', about: 'rainy pier, nude, neon light' }).body.prompt)); assert.match(j.body.prompt, /fully clothed/);
  assert.equal(repaintJob({ model: 'sd5', width: 1, height: 1 }).body.size, undefined); assert.equal(paintSize(0, 5, 9), ''); for (const k of ['sd5', 'sd45', 'qwen']) assert.ok(repaintJob({ model: k, about: 'x'.repeat(900), width: 9, height: 9 }).body.prompt.length <= 800, k);
});
