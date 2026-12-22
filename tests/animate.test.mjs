import test from 'node:test';
import assert from 'node:assert/strict';
import handler, { animateJob, readStart, readPoll, readUpload, modelGone, MODELS } from '../netlify/functions/animate.mjs';
import { motionRequest, motionPrompt, spokenLine } from '../netlify/lib/motion.mjs';

test('animate: Wan 3.0 for ordinary pictures, the adults-only model only when the picture is cleared', () => {
  const safe = animateJob({ prompt: 'She smiles. She takes off her underwear.', racy: false, adults: true, duration: 10, resolution: '1080p', sound: true, loop: true });
  assert.equal(safe.model, MODELS.main); assert.equal(safe.loop, true);
  assert.equal(safe.body.duration, 10); assert.equal(safe.body.resolution, '1080p'); assert.equal(safe.body.generate_audio, true); assert.ok(!('seed' in safe.body));
  assert.match(safe.body.prompt, /^She smiles\. Same anime art style/); assert.match(safe.body.prompt, /fully clothed\.$/); assert.doesNotMatch(safe.body.prompt, /underwear/);
  const racy = animateJob({ prompt: 'she smiles', racy: true, duration: 15, resolution: '1080p', sound: true, loop: true });
  assert.equal(racy.model, MODELS.spicy); assert.equal(racy.body.duration, 8); assert.equal(racy.body.resolution, '720p'); assert.ok(!racy.loop); assert.ok(!('generate_audio' in racy.body));
  assert.equal(animateJob({ racy: 'yes' }).model, MODELS.main); // only a real true counts
  assert.match(animateJob({}).body.prompt, /breathe, blink/); assert.equal(animateJob({}).body.duration, 5); assert.equal(animateJob({}).body.resolution, '480p');
  assert.equal(animateJob({ duration: 300 }).body.duration, 15);
  assert.doesNotMatch(animateJob({ prompt: 'They kiss. Rain falls.' }).body.prompt, /kiss/); // not everyone is a confirmed adult
  assert.match(animateJob({ prompt: 'They kiss. Rain falls.', adults: true }).body.prompt, /kiss/);
  assert.doesNotMatch(animateJob({ prompt: 'A schoolgirl dances. Rain falls.', racy: true }).body.prompt, /schoolgirl/);
  const old = animateJob({ prompt: 'x', duration: 10, resolution: '1080p' }, { old: true });
  assert.equal(old.model, MODELS.safe720); assert.equal(old.body.duration, 8); assert.match(old.body.negative_prompt, /nudity/);
});

test('animate: another model is tried only when the first one is plainly not there', async () => {
  assert.ok(modelGone(404, '')); assert.ok(modelGone(400, 'Model not found')); assert.ok(!modelGone(400, 'content blocked by safety system')); assert.ok(!modelGone(500, 'model not found?')); assert.ok(!modelGone(402, 'insufficient balance'));
  const real = globalThis.fetch, sent = []; let answer = [404, { message: 'model not found' }];
  Object.assign(process.env, { WAVESPEED_API_KEY: 'k', SUPABASE_URL: 'https://sb.test', SUPABASE_ANON_KEY: 'a', ALLOWED_EMAILS: '' });
  globalThis.fetch = async (url, o = {}) => {
    const r = (st, j) => new Response(JSON.stringify(j), { status: st, headers: { 'content-type': 'application/json' } });
    if (/auth\/v1\/user/.test(url)) return r(200, { id: 'u1', email: 'a@b.c' });
    if (/media\/upload/.test(url)) return r(200, { data: { download_url: 'https://cdn.wavespeed.ai/a.jpg' } });
    sent.push([String(url), JSON.parse(o.body)]); return sent.length === 1 ? r(...answer) : r(200, { data: { id: 'job12345' } });
  };
  const go = () => handler(new Request('http://x/api/animate', { method: 'POST', headers: { authorization: 'Bearer good' }, body: JSON.stringify({ action: 'start', image: 'data:image/jpeg;base64,AAAA', prompt: 'She waves.', loop: true }) }));
  try {
    const ok = await (await go()).json();
    assert.equal(ok.id, 'job12345'); assert.equal(ok.model, MODELS.safe480); assert.equal(sent[0][1].last_image, sent[0][1].image); assert.ok(!sent[1][1].last_image);
    sent.length = 0; answer = [502, { message: 'gateway' }]; // unclear: may have started, so no second try
    assert.equal((await go()).status, 502); assert.equal(sent.length, 1);
  } finally { globalThis.fetch = real; }
});

const plan = { people: [{ name: 'Mindy Knowles', position: 'left' }, { name: 'Janice', position: 'right' }], setting: 'dorm room, rain' };
const looks = { 'Mindy Knowles': 'girl, long pink hair, green eyes', Janice: 'girl, short black hair' };
const passage = 'Rain drums on the window. “You came back,” Mindy whispers from the bed.';
test('director: motion comes from the passage, without names, timed to the clip, one camera move', () => {
  const ask = motionRequest({ passage, plan, seconds: 8, sound: true, wish: 'she stands up' });
  assert.match(ask.system, /Exactly 3 beats/); assert.match(ask.user, /Rain drums/); assert.match(ask.user, /she stands up/); assert.match(ask.user, /Mindy Knowles: left/);
  const raw = { beats: ['Mindy lifts her head and turns toward the door.', 'You take half a step in.'], camera: 'Slow push-in, then pan left', place: 'Rain runs down the glass', sound: 'steady rain', line: { who: 'Mindy', text: 'You came back,' }, title: 'You came back' };
  const m = motionPrompt(raw, { passage, plan, looks, protagonist: 'Janice', seconds: 5, sound: true, adults: true });
  assert.match(m.prompt, /^\[0-2\.5s\] The pink-haired woman lifts her head/); assert.match(m.prompt, /\[2\.5-5s\] The black-haired woman takes half a step/);
  assert.doesNotMatch(m.prompt, /Mindy|Janice|pan left/); assert.match(m.prompt, /Camera: Slow push-in\./); assert.match(m.prompt, /says: "You came back\."/); assert.match(m.prompt, /Sound: Steady rain\./);
  assert.match(motionPrompt(raw, { passage, plan, looks, protagonist: 'Janice', camera: 'still' }).prompt, /Camera: Completely still.*Mouths stay closed/);
  assert.equal(motionPrompt({ beats: [] }, { plan }), null);
});
test('director: only words really spoken in the passage, by someone in the picture; safety rules hold', () => {
  assert.equal(spokenLine({ who: 'Mindy', text: 'I love you' }, { passage, plan }), null);
  assert.equal(spokenLine({ who: 'Bianca', text: 'You came back' }, { passage, plan }), null);
  assert.deepEqual(spokenLine({ who: 'Mindy', text: '“you came back”' }, { passage, plan }), { who: 'Mindy Knowles', text: 'you came back' });
  const raw = { beats: ['Mindy looks up.', 'They start kissing.', 'She is naked.'] };
  assert.doesNotMatch(motionPrompt(raw, { plan, looks, adults: false }).prompt, /kiss|naked/i);
  assert.match(motionPrompt(raw, { plan, looks, adults: true }).prompt, /kiss/i); assert.doesNotMatch(motionPrompt(raw, { plan, looks, adults: true }).prompt, /naked/i);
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
