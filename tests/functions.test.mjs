// End-to-end tests of the Netlify functions with NovelAI and Supabase mocked.
import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';

globalThis.Netlify = { env: { get: (k) => ({ SUPABASE_URL: 'https://x.supabase.co', SUPABASE_ANON_KEY: 'anon', NOVELAI_API_KEY: 'pst-test', ...(globalThis.extraEnv || {}) })[k] } };
let calls = [];
if (new Date().getHours() === 3) process.env.TZ = `Etc/GMT${new Date().getTimezoneOffset() > 0 ? '-3' : '+3'}`; // the 3 a.m. easter egg would add itself to these
let scripted = '';
const sse = (text) => {
  const enc = new TextEncoder();
  const parts = text.match(/[\s\S]{1,7}/g) || [];
  return new ReadableStream({ start(c) {
    for (const p of parts) c.enqueue(enc.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: p } }] })}\n\n`));
    if (globalThis.finishReason) c.enqueue(enc.encode(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: globalThis.finishReason }] })}\n\n`));
    c.enqueue(enc.encode('data: [DONE]\n\n')); c.close();
  } });
};
const asStream = async (res) => {
  if (!res.ok || !String(res.headers.get('content-type') || '').startsWith('text/plain')) return res;
  const t = await res.text(); let j; try { j = JSON.parse(t); } catch { return new Response(t, { status: res.status }); }
  const content = j.choices?.[0]?.message?.content ?? '';
  const enc = new TextEncoder(), parts = content.match(/[\s\S]{1,9}/g) || [];
  return new Response(new ReadableStream({ start(c) {
    for (const p of parts) c.enqueue(enc.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: p } }] })}\n\n`));
    c.enqueue(enc.encode('data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n')); c.close();
  } }), { headers: { 'content-type': 'text/event-stream' } });
};
const mockFetch = async (url, opts = {}) => {
  calls.push({ url: String(url), opts });
  if (String(url).includes('api.wavespeed.ai') && globalThis.waveMock) return globalThis.waveMock(String(url), opts);
  if (String(url).includes('/auth/v1/user')) return new Response(JSON.stringify({ id: 'u1', email: 'Me@Example.com' }), { status: opts.headers.authorization === 'Bearer good' ? 200 : 401 });
  if (String(url).includes('chat/completions')) {
    const body = JSON.parse(opts.body);
    const sys = body.messages[0].content;
    if (body.stream && (/^You are the narrator of an interactive|You help someone start an interactive story/.test(sys)))
      return new Response(sse(scripted), { headers: { 'content-type': 'text/event-stream' } });
    if (sys.includes("design the protagonist's traits")) {
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(globalThis.traitsReply || {}) } }] }));
    }
    if (sys.includes('crucial moment. Offer 3')) {
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(globalThis.optionsReply || {}) } }] }));
    }
    if (sys.includes('You create a new character for an interactive story')) {
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(globalThis.profileReply || {}) } }] }));
    }
    if (sys.includes('You write sample dialogue')) {
      globalThis.linesAsked = body.messages;
      return new Response(JSON.stringify({ choices: [{ message: { content: globalThis.linesReply || '' } }] }));
    }
    if (sys.includes('You check scene continuity')) {
      globalThis.presenceAsked = body.messages;
      if (globalThis.presenceFail) return new Response('busy', { status: 503 });
      if (globalThis.presenceDelay) await new Promise((res, rej) => { const t = setTimeout(res, globalThis.presenceDelay);
        opts.signal?.addEventListener?.('abort', () => { clearTimeout(t); rej(Object.assign(new Error('aborted'), { name: 'AbortError' })); }); });
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(globalThis.presenceReply || { characters: [] }) } }] }));
    }
    if (sys.includes('off-screen lives') || sys.includes('"Previously on')) {
      globalThis.worldAsked = body.messages;
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(globalThis.worldReply || {}) } }] }));
    }
    if (sys.startsWith('You are Iris')) {
      globalThis.irisAsked = body.messages;
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(globalThis.irisReply || { speak: false }) } }] }));
    }
    if (sys.includes('You plan the next chapter')) {
      globalThis.planAsked = body.messages;
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(globalThis.chapterPlanReply || {}) } }] }));
    }
    if (sys.includes('You keep the cast list')) {
      globalThis.ledgerAsked = body.messages;
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(globalThis.ledgerReply || { entered: [], left: [], new: [] }) } }] }));
    }
    if (sys.includes('You judge how one interaction')) {
      if (globalThis.judgeFail) return new Response('busy', { status: 503 });
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(globalThis.judgeReply || {}) } }] }));
    }
    if (sys.includes('You work out how one specific person types')) return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(globalThis.styleReply || {}) } }] }));
    if (sys.includes('You keep notes on a text chat')) { globalThis.notesAsked = body.messages; return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(globalThis.notesReply || {}) } }] })); }
    if (sys.includes('texting') && sys.includes('real text thread')) {
      if (typeof globalThis.textReply === 'string') { globalThis.textAsked = body.messages; return new Response(JSON.stringify({ choices: [{ message: { content: globalThis.textReply } }] })); }
      globalThis.textAsked = body.messages;
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(globalThis.textReply || { replies: [] }) } }] }));
    }
    if (sys.startsWith('You are a continuity editor')) {
      globalThis.continuityAsked = body.messages;
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(globalThis.continuityReply || { fixes: [] }) } }] }));
    }
    if (sys.includes('You edit the shot plan') && globalThis.reviseJson) { globalThis.reviseSeen = body.messages.map((m) => m.content).join('\n');
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(globalThis.reviseJson) } }] })); }
    if (sys.includes('You check whether people agreed')) {
      globalThis.consentAsked = body.messages;
      return globalThis.consentReply === 'down' ? new Response('busy', { status: 503 }) : new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(globalThis.consentReply || {}) } }] }));
    }
    if (sys.includes('storyboard artist') && globalThis.planJson)
      return new Response(JSON.stringify({ choices: [{ message: { content: 'Sure: ' + JSON.stringify(globalThis.planJson) } }] }));
    if (sys.includes('Convert a character description')) return new Response(JSON.stringify({ choices: [{ message: { content: 'girl, silver hair, scar over left eye, grey cloak' } }] }));
    return new Response(JSON.stringify({ choices: [{ message: { content: '1girl, knight, rain, ruined castle' } }] }));
  }
  if (String(url).includes('generate-image')) {
    if (globalThis.failRef && JSON.parse(opts.body).parameters.director_reference_images) return new Response('Insufficient Anlas', { status: 402 });
    if (globalThis.rejectModel && JSON.parse(opts.body).model === globalThis.rejectModel) return new Response('Unknown model', { status: 400 });
    const png = Buffer.from('PNGDATA');
    const data = zlib.deflateRawSync(png), name = Buffer.from('i.png');
    const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt32LE(data.length, 18); local.writeUInt16LE(name.length, 26);
    const cd = Buffer.alloc(46); cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(8, 10); cd.writeUInt32LE(data.length, 20); cd.writeUInt16LE(name.length, 28);
    const eocd = Buffer.alloc(22); eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt32LE(local.length + name.length + data.length, 16);
    return new Response(Buffer.concat([local, name, data, cd, name, eocd]));
  }
  if (String(url).includes('/user/subscription')) return new Response(JSON.stringify({ tier: 3, active: true, trainingStepsLeft: { fixedTrainingStepsLeft: 9800, purchasedTrainingSteps: 250 } }));
  if (String(url).includes('generate-voice')) {
    if (globalThis.voiceDown) return new Response(JSON.stringify({ statusCode: 402, message: 'Active subscription required' }), { status: 402, headers: { 'content-type': 'application/json' } });
    return new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'audio/mpeg' } });
  }
  throw new Error(`unexpected fetch ${url}`);
};
globalThis.fetch = async (url, opts = {}) => {
  if (globalThis.noXialong && String(url).includes('chat/completions') && JSON.parse(opts.body).model === 'xialong-v1') { calls.push({ url: String(url), opts }); return new Response('model not available on your plan', { status: 403 }); }
  const res = await mockFetch(url, opts);
  let streamed = false; try { streamed = String(url).includes('chat/completions') && JSON.parse(opts.body).stream; } catch {}
  return streamed ? asStream(res) : res;
};

const { default: turn } = await import('../netlify/functions/turn.mjs');
const { default: image } = await import('../netlify/functions/image.mjs');
const { default: tts } = await import('../netlify/functions/tts.mjs');
const { default: summarize } = await import('../netlify/functions/summarize.mjs');
const { default: anlas } = await import('../netlify/functions/anlas.mjs');
const req = (path, tok, body) => new Request(`http://x${path}`, { method: 'POST', headers: { authorization: `Bearer ${tok}` }, body: JSON.stringify(body) });
const traits = [{ name: 'Courage', value: 14, keywords: ['fight'] }, { name: 'Greed', value: 10, keywords: ['gold'] }];
async function readEvents(res) {
  const text = await res.text();
  return text.split('\n\n').filter((c) => c.startsWith('data: ')).map((c) => JSON.parse(c.slice(6)));
}

test('turn rejects unauthenticated users', async () => {
  assert.equal((await turn(req('/api/turn', 'bad', { mode: 'continue' }))).status, 401);
});

test('act streams text, hides markers, returns roll request + trait changes', async () => {
  scripted = 'The bridge groans.\n\nYou ready yourself.\n[[TRAITS: Courage +1]]\n[[ROLL: Courage | hard | Leap the gap]]';
  const res = await turn(req('/api/turn', 'good', { mode: 'act', input: '> You fight for the gold.', traits, surpriseChance: 0, history: [{ role: 'assistant', text: 'Earlier.' }] }));
  assert.equal(res.headers.get('content-type'), 'text/event-stream');
  const ev = await readEvents(res);
  assert.equal(ev[0].type, 'start'); assert.equal(ev[0].roll, null);
  assert.equal(ev.filter((e) => e.type === 'text').map((e) => e.t).join(''), scripted);
  const done = ev.at(-1);
  assert.equal(done.narrative, 'The bridge groans.\n\nYou ready yourself.');
  const { options, ...rr } = done.rollRequest;
  assert.deepEqual(rr, { trait: 'Courage', difficulty: 'hard', reason: 'Leap the gap' });
  assert.deepEqual(options, [{ text: 'Leap the gap', trait: 'Courage', difficulty: 'hard' }]); // no options from the model → the moment itself
  assert.deepEqual(done.traitChanges, { Courage: 1 }); // the narrator tagged a trait, so keywords don't stack on top
  const sent = JSON.parse(calls.find((c) => c.url.includes('chat/completions')).opts.body);
  assert.equal(sent.stream, true); assert.equal(sent.model, 'xialong-v1'); assert.equal(ev[0].writer, 'xialong-v1');
});

test('roll mode rolls server-side; retry with signed roll keeps the same dice; forged roll is ignored', async () => {
  scripted = 'You land hard but safe.';
  const ev = await readEvents(await turn(req('/api/turn', 'good', { mode: 'roll', traits, request: { trait: 'Courage', difficulty: 'hard', reason: 'Leap the gap' } })));
  const { roll, sig } = ev[0];
  assert.ok(roll.d20 >= 1 && roll.d20 <= 20); assert.equal(roll.modifier, 2); assert.ok(sig);
  calls = [];
  const ev2 = await readEvents(await turn(req('/api/turn', 'good', { mode: 'roll', traits, fixedRoll: { roll, sig } })));
  assert.deepEqual(ev2[0].roll, roll);
  const prompt = JSON.parse(calls.find((c) => c.url.includes('chat')).opts.body).messages.at(-1).content;
  assert.match(prompt, new RegExp(roll.outcome.toUpperCase()));
  const forged = { ...roll, d20: roll.d20 === 20 ? 19 : 20, total: roll.total + 1, outcome: 'critical success' };
  const ev3 = await readEvents(await turn(req('/api/turn', 'good', { mode: 'roll', traits, request: { trait: 'Courage' }, fixedRoll: { roll: forged, sig } })));
  assert.notDeepEqual(ev3[0].roll, forged); // the forged roll was rejected; a fresh one was made
});

test('image plan: storyboard JSON cleaned to allowed people, positions, roles', async () => {
  globalThis.planJson = { moment: 'Bianca grabs your wrist while Mindy gasps.', setting: 'campus quad, rain, evening', camera: 'cowboy shot, from side',
    lighting: 'dim light', mood: 'tense', natural: 'Bianca on the left grips Ash by the wrist; Mindy watches.',
    people: [{ name: 'Bianca', position: 'left', pose: 'leaning forward', expression: 'angry', action: { tag: "grabbing another's wrist", role: 'source', with: 'Ash' } },
      { name: 'Ash', position: 'right', pose: 'standing', expression: 'surprised', action: { tag: "grabbing another's wrist", role: 'target' } },
      { name: 'Mindy Knowles', position: 'center', pose: 'hands on own cheeks', expression: 'shocked' }, { name: 'Random Guard', position: 'left' }] };
  const r = await image(req('/api/image', 'good', { action: 'plan', moment: 'Bianca grabs your wrist', text: 'passage', character: { name: 'Ash' },
    cast: [{ name: 'Bianca Ruiz', imagePrompt: '1girl, black hair' }, { name: 'Mindy Knowles', imagePrompt: '1girl, blonde' }] }));
  const { plan } = await r.json();
  globalThis.planJson = null;
  assert.deepEqual(plan.people.map((p) => `${p.name}@${p.position}:${p.action ? p.action.role : '-'}`),
    ['Bianca Ruiz@left:source', 'Ash@right:target', 'Mindy Knowles@center:-']);
  assert.equal(plan.setting, 'campus quad, rain, evening');
});

test('image plan: the planner is told who is who and who is around (a hint, not an order)', async () => {
  calls = [];
  await image(req('/api/image', 'good', { action: 'plan', text: 'passage', character: { name: 'Ash' }, present: ['Ash', 'Bianca Ruiz'], looks: { Ash: 'boy, short hair' },
    cast: [{ name: 'Bianca Ruiz', imagePrompt: '1girl, black hair' }] }));
  const sent = JSON.stringify(calls.map((c) => c.body || c));
  assert.match(sent, /Ash \(man, the protagonist/);
  assert.match(sent, /Bianca Ruiz \(woman\)/);
  assert.match(sent, /In the scene right now: Ash, Bianca Ruiz/);
  assert.doesNotMatch(sent, /MUST show exactly/);
});

test('image render from a plan: per-person captions with role#action, positions on, counts, no reference with several people', async () => {
  calls = [];
  const plan = { setting: 'campus quad, rain', camera: 'cowboy shot', natural: 'Bianca grips Ash by the wrist.',
    people: [{ name: 'Bianca Ruiz', position: 'left', pose: 'leaning forward', expression: 'angry', action: { tag: "grabbing another's wrist", role: 'source' } },
      { name: 'Ash', position: 'right', expression: 'surprised', action: { tag: "grabbing another's wrist", role: 'target' } }] };
  const res = await image(req('/api/image', 'good', { action: 'render', kind: 'scene', plan, reference: 'QUJD',
    character: { name: 'Ash' }, looks: { Ash: 'girl, silver hair, scar over left eye, grey cloak' },
    cast: [{ name: 'Bianca Ruiz', imagePrompt: '1girl, solo, adult woman, long black hair, leather jacket' }] }));
  const j = await res.json();
  assert.equal(res.status, 200, JSON.stringify(j));
  assert.deepEqual(j.who, ['Bianca Ruiz', 'Ash']); assert.equal(j.usedReference, false);
  const p = JSON.parse(calls.find((c) => c.url.includes('generate-image')).opts.body);
  assert.equal(p.model, 'nai-diffusion-4-5-full');
  assert.match(p.input, /^2girls, 1\.15::grabbing another's wrist::, campus quad, rain, cowboy shot\. The black-haired woman grips the silver-haired woman by the wrist\./);
  assert.deepEqual(p.parameters.v4_prompt.caption.char_captions.map((c) => [c.char_caption, c.centers[0].x]), [
    ["girl, adult woman, long black hair, leather jacket, 1.3::angry::, 1.15::leaning forward::, source#grabbing another's wrist", 0.3],
    ["girl, silver hair, scar over left eye, grey cloak, 1.3::surprised::, target#grabbing another's wrist", 0.7]]);
  assert.equal(p.parameters.v4_prompt.use_coords, true); assert.equal(p.parameters.use_coords, true);
  assert.equal(p.parameters.director_reference_images, undefined);
  assert.ok(!calls.some((c) => c.url.includes('chat'))); // a ready plan + saved looks → no extra AI calls
});

test('image render: protagonist alone keeps the reference; missing look is generated', async () => {
  calls = [];
  const j = await (await image(req('/api/image', 'good', { action: 'render', kind: 'scene', reference: 'QUJD',
    plan: { setting: 'library', people: [{ name: 'Ash', position: 'center', pose: 'reading' }] },
    character: { name: 'Ash', appearance: 'Silver hair, scar over left eye' } }))).json();
  assert.equal(j.usedReference, true);
  const p = JSON.parse(calls.find((c) => c.url.includes('generate-image')).opts.body);
  assert.deepEqual(p.parameters.director_reference_images, ['QUJD']);
  assert.equal(p.parameters.v4_prompt.caption.char_captions[0].char_caption, 'girl, silver hair, scar over left eye, grey cloak, 1.15::reading::');
});

test('image: V5 requested → falls back to V4.5 when NovelAI rejects it', async () => {
  globalThis.rejectModel = 'nai-diffusion-5-full'; calls = [];
  const j = await (await image(req('/api/image', 'good', { action: 'render', kind: 'scene', model: 'v5',
    plan: { setting: 'forest', people: [] }, character: { name: 'Ash' } }))).json();
  globalThis.rejectModel = null;
  const models = calls.filter((c) => c.url.includes('generate-image')).map((c) => JSON.parse(c.opts.body).model);
  assert.deepEqual(models, ['nai-diffusion-5-full', 'nai-diffusion-4-5-full']);
  assert.equal(j.model, 'nai-diffusion-4-5-full'); assert.match(j.modelNote, /V5 unavailable/);
});

test('image: reference refused (e.g. not enough Anlas) → drawn without it', async () => {
  globalThis.failRef = true; calls = [];
  const j = await (await image(req('/api/image', 'good', { action: 'render', kind: 'scene', reference: 'QUJD',
    plan: { setting: 'x', people: [{ name: 'Ash' }] }, character: { name: 'Ash' }, looks: { Ash: 'girl, red hair' } }))).json();
  globalThis.failRef = false;
  assert.equal(j.usedReference, false); assert.match(j.referenceNote, /402/); assert.ok(j.image);
});

test('portrait from a cast member\'s own prompt; protagonist portrait from saved look', async () => {
  calls = [];
  await image(req('/api/image', 'good', { kind: 'portrait', prompt: '1girl, solo, adult woman, auburn hair, freckles', character: { name: 'Delilah' } }));
  let p = JSON.parse(calls.find((c) => c.url.includes('generate-image')).opts.body);
  assert.match(p.input, /^1girl, solo, portrait, upper body, looking at viewer, adult woman, auburn hair, freckles/);
  assert.ok(!calls.some((c) => c.url.includes('chat')));
  calls = [];
  await image(req('/api/image', 'good', { kind: 'portrait', character: { name: 'Ash' }, looks: { Ash: 'boy, silver hair, eyepatch' } }));
  p = JSON.parse(calls.find((c) => c.url.includes('generate-image')).opts.body);
  assert.match(p.input, /^1boy, solo, portrait, upper body, looking at viewer, silver hair, eyepatch/);
});

test('a new main picture settles what the look leaves open, and nothing else', async () => {
  const { missingParts, settleLook, withoutFill, lookRequest } = await import('../public/look.js');
  assert.deepEqual(missingParts('girl, brown hair, tall'), ['hair length', 'hair style', 'fringe', 'eye colour', 'skin', 'mark']); assert.deepEqual(missingParts('boy, bald, blue eyes, dark skin, beard'), []);
  assert.deepEqual(missingParts('girl, long wavy auburn hair, blunt bangs, green eyes, tan, freckles'), ['hair style']); assert.deepEqual(missingParts(''), ['hair colour', 'hair length', 'hair style', 'fringe', 'eye colour', 'skin', 'mark']);
  const r = settleLook('girl, brown hair, tall', { 'hair colour': 'pink hair', 'hair length': 'Long hair.', 'eye colour': 'green eyes, nude', skin: 'young skin', mark: 'large breasts', fringe: 'red dress', 'hair style': '' });
  assert.deepEqual(r, { look: 'girl, brown hair, tall, long hair, green eyes', fill: 'long hair, green eyes' }); assert.ok(!/pink|nude|young|breasts|dress/.test(r.look), 'your words stay, and only face and hair are added');
  assert.equal(withoutFill(r.look, r.fill), 'girl, brown hair, tall', 'the next one can come out different'); assert.equal(withoutFill('girl, green eyes', ''), 'girl, green eyes'); assert.deepEqual(settleLook('girl', null), { look: 'girl', fill: '' });
  assert.match(lookRequest({ look: 'girl, brown hair', before: 'long hair' }).user, /Details needed: hair length, .*\n/); assert.match(lookRequest({ before: 'long hair' }).user, /last picture had: long hair/);
  // the endpoint; a look that says everything costs no call
  const real = globalThis.fetch; let asked = 0;
  try {
    globalThis.fetch = async (u, o = {}) => { if (!String(u).includes('chat/completions')) return real(u, o); asked++; return new Response(JSON.stringify({ choices: [{ message: { content: '{"hair length":"short hair","eye colour":"grey eyes","skin":"pale skin","mark":"freckles","fringe":"blunt bangs","hair style":"messy hair"}' } }] }), { headers: { 'content-type': 'application/json' } }); };
    const go = async (look) => (await image(req('/api/image', 'good', { action: 'look', look, character: { name: 'Mindy', genre: 'Modern', appearance: 'Brown hair.' } }))).json();
    const j = await go('girl, brown hair'); assert.equal(j.look, 'girl, brown hair, short hair, messy hair, blunt bangs, grey eyes, pale skin, freckles'); assert.equal(j.look, `girl, brown hair, ${j.fill}`); assert.equal(asked, 1);
    assert.deepEqual(await go(j.look), { look: j.look, fill: '' }); assert.equal(asked, 1);
  } finally { globalThis.fetch = real; }
});

test('appearance → tags endpoint', async () => {
  const j = await (await image(req('/api/image', 'good', { action: 'tags', character: { name: 'Ash', appearance: 'Silver hair, scar' } }))).json();
  assert.equal(j.tags, 'girl, silver hair, scar over left eye, grey cloak');
});

test('tts proxies audio', async () => {
  const res = await tts(req('/api/tts', 'good', { text: 'Hello there.', voice: 'Aini' }));
  assert.equal(res.status, 200); assert.equal(res.headers.get('content-type'), 'audio/mpeg');
  assert.equal(JSON.parse(calls.at(-1).opts.body).seed, 'Aini');
});

test('surprise rolls on Do/Talk: chance honoured, talk difficulty from hostility, retry keeps dice, noSurprise respected', async () => {
  scripted = 'Bianca snorts.';
  const lore = [{ name: 'Bianca Ruiz (character)', npc: 'Bianca Ruiz', text: 'x', stats: { hostility: 8 } }];
  const tr = [{ name: 'Charisma', value: 14, keywords: [] }, { name: 'Courage', value: 10, keywords: ['fight'] }];
  // always roll
  calls = [];
  const ev = await readEvents(await turn(req('/api/turn', 'good', { mode: 'act', input: '> You say to Bianca Ruiz, "Relax."', talkTo: 'Bianca Ruiz', traits: tr, lore, surpriseChance: 60 })));
  let rolled = 0, n = 0, last;
  for (let i = 0; i < 300; i++) {
    const e = await readEvents(await turn(req('/api/turn', 'good', { mode: 'act', input: '> You say to Bianca Ruiz, "Relax."', talkTo: 'Bianca Ruiz', traits: tr, lore, surpriseChance: 60 })));
    n++; if (e[0].roll) { rolled++; last = e[0]; }
  }
  assert.ok(rolled > 140 && rolled < 220, `rolled ${rolled}/300 at 60%`);
  assert.equal(last.roll.trait, 'Charisma'); assert.equal(last.roll.modifier, 2); assert.equal(last.roll.difficulty, 'hard');
  assert.equal(last.roll.surprise, true); assert.ok(last.roll.dc >= 15 && last.roll.dc <= 18);
  calls = [];
  const r2 = await readEvents(await turn(req('/api/turn', 'good', { mode: 'act', input: 'x', talkTo: 'Bianca Ruiz', traits: tr, lore, fixedRoll: { roll: last.roll, sig: last.sig } })));
  assert.deepEqual(r2[0].roll, last.roll);
  assert.match(JSON.parse(calls.find((c) => c.url.includes('chat')).opts.body).messages.at(-1).content, /Do not request another roll/);
  for (let i = 0; i < 40; i++) {
    const e = await readEvents(await turn(req('/api/turn', 'good', { mode: 'act', input: '> You fight.', traits: tr, surpriseChance: 60, noSurprise: true })));
    assert.equal(e[0].roll, null);
  }
  for (let i = 0; i < 40; i++) {
    const e = await readEvents(await turn(req('/api/turn', 'good', { mode: 'act', input: '> You fight.', traits: tr, surpriseChance: 0 })));
    assert.equal(e[0].roll, null);
  }
});

test('introducing characters + characters on stage reach the narrator', async () => {
  scripted = 'Mindy bounds over, waving a pen.';
  calls = [];
  const lore = [{ name: 'Mindy Knowles (character)', npc: 'Mindy Knowles', present: true, text: 'Bubbly.', stats: { hostility: 1 } }];
  await readEvents(await turn(req('/api/turn', 'good', { mode: 'continue', traits: [], lore, introduce: ['Mindy Knowles'] })));
  const msgs = JSON.parse(calls.find((c) => c.url.includes('chat')).opts.body).messages;
  assert.match(msgs[0].content, /Characters currently in the scene with the protagonist: Mindy Knowles/);
  assert.match(msgs[0].content, /\[Mindy Knowles \(character\)\] — present in the current scene/);
  assert.match(msgs.at(-1).content, /bring Mindy Knowles into the scene naturally/);
  calls = [];
  await readEvents(await turn(req('/api/turn', 'good', { mode: 'begin', traits: [], lore, introduce: ['Mindy Knowles', 'Bianca Ruiz'] })));
  assert.match(JSON.parse(calls.find((c) => c.url.includes('chat')).opts.body).messages.at(-1).content, /opening scene that introduces Mindy Knowles, Bianca Ruiz/);
});

test('summarize: sends memory + newest story within budget, returns draft', async () => {
  calls = [];
  const story = Array.from({ length: 400 }, (_, i) => `Passage ${i} `.repeat(80));
  const res = await summarize(req('/api/summarize', 'good', { memory: 'Ash owes Vale.', story, protagonist: 'Ash', cast: ['Vale'] }));
  const j = await res.json();
  assert.equal(res.status, 200); assert.ok(j.memory);
  assert.ok(j.covered < j.total && j.covered > 10, `${j.covered}/${j.total}`);
  const body = JSON.parse(calls.find((c) => c.url.includes('chat')).opts.body);
  const u = body.messages.at(-1).content;
  assert.match(u, /Ash owes Vale/); assert.match(u, /Passage 399/); assert.doesNotMatch(u, /Passage 0 /);
  assert.equal((await summarize(req('/api/summarize', 'bad', {}))).status, 401);
});

test('anlas: balance = fixed + purchased, tier named', async () => {
  const r = await anlas(new Request('http://x/api/anlas', { headers: { authorization: 'Bearer good' } }));
  assert.deepEqual(await r.json(), { anlas: 10050, fixed: 9800, purchased: 250, tier: 'Opus', active: true });
});

test('every interaction changes the protagonist and each character involved', async () => {
  const tr = [{ name: 'Charisma', value: 12, keywords: [] }, { name: 'Compassion', value: 10, keywords: [] }];
  const lore = [
    { name: 'Bianca Ruiz (character)', npc: 'Bianca Ruiz', text: 'x', stats: { hostility: 8, loyalty: 10 } },
    { name: 'Mindy Knowles (character)', npc: 'Mindy Knowles', text: 'y', stats: { charm: 10, obsession_with_user: 9 } },
  ];
  const act = (input, extra = {}) => turn(req('/api/turn', 'good', { mode: 'act', input, traits: tr, lore, surpriseChance: 0, trackCast: false, ...extra }));
  const judgeCalls = () => calls.filter((c) => c.url.includes('chat') && c.opts.body.includes('You judge how one interaction')).length;

  // 1. narrator tags everything → no extra call
  scripted = 'Bianca nods.\n[[TRAITS: Charisma +1]]\n[[NPC: Bianca Ruiz hostility -1]]';
  calls = [];
  let done = (await readEvents(await act('> You say to Bianca Ruiz, "Truce?"', { talkTo: 'Bianca Ruiz' }))).at(-1);
  assert.deepEqual(done.involved, ['Bianca Ruiz']); assert.equal(done.source, 'narrator'); assert.equal(judgeCalls(), 0);
  assert.deepEqual(done.traitChanges, { Charisma: 1 }); assert.deepEqual(done.npcChanges, { 'Bianca Ruiz': { hostility: -1 } });
  const prompt = JSON.parse(calls.find((c) => c.url.includes('chat')).opts.body).messages.at(-1).content;
  assert.match(prompt, /This interaction involves Bianca Ruiz/);

  // 2. narrator forgets Mindy and the trait → judge fills only the gaps
  scripted = 'You hug Mindy; Bianca relaxes.\n[[NPC: Bianca Ruiz hostility -1]]';
  globalThis.judgeReply = { traits: { Compassion: 1 }, npc: { 'Mindy Knowles': { obsession_with_user: 1 }, 'Bianca Ruiz': { loyalty: 2 } } };
  calls = [];
  const ev = await readEvents(await act('> You hug Mindy while Bianca watches.'));
  done = ev.at(-1);
  assert.ok(ev.some((e) => e.type === 'judging'));
  assert.equal(done.source, 'judge'); assert.equal(judgeCalls(), 1);
  assert.deepEqual(done.traitChanges, { Compassion: 1 });
  assert.deepEqual(done.npcChanges, { 'Bianca Ruiz': { hostility: -1 }, 'Mindy Knowles': { obsession_with_user: 1 } });

  // 3. judge unavailable → rule-based minimum, never nothing
  scripted = 'Mindy giggles.';
  globalThis.judgeFail = true;
  done = (await readEvents(await act('> You say to Mindy Knowles, "Hi!"', { talkTo: 'Mindy Knowles' }))).at(-1);
  globalThis.judgeFail = false;
  assert.equal(done.source, 'rule');
  assert.equal(Object.keys(done.traitChanges).length, 1);
  assert.deepEqual(done.npcChanges, { 'Mindy Knowles': { obsession_with_user: 1 } });

  // 4. no character involved → no forced changes; a passage that stops for a roll waits for the roll
  scripted = 'The wind howls.';
  done = (await readEvents(await act('> You look at the sky.'))).at(-1);
  assert.deepEqual(done.involved, []); assert.deepEqual(done.npcChanges, {});
  scripted = 'Bianca raises a fist. [[ROLL: Charisma | hard | Talk Bianca down]]';
  calls = [];
  done = (await readEvents(await act('> You say to Bianca Ruiz, "Wait!"', { talkTo: 'Bianca Ruiz' }))).at(-1);
  assert.ok(done.rollRequest); assert.equal(judgeCalls(), 0);
  // ...and the roll that resolves it counts as the interaction
  scripted = 'She lowers her fist.';
  globalThis.judgeReply = { traits: { Charisma: 1 }, npc: { 'Bianca Ruiz': { hostility: -2 } } };
  done = (await readEvents(await turn(req('/api/turn', 'good', { mode: 'roll', traits: tr, lore, trackCast: false, request: done.rollRequest })))).at(-1);
  assert.deepEqual(done.involved, ['Bianca Ruiz']); assert.deepEqual(done.npcChanges, { 'Bianca Ruiz': { hostility: -2 } });
});

test('cast tracking: entrances, exits and new characters with profiles — in the same call as missing changes', async () => {
  const tr = [{ name: 'Charisma', value: 12, keywords: [] }];
  const lore = [{ name: 'Bianca Ruiz (character)', npc: 'Bianca Ruiz', text: 'x', stats: { hostility: 8, trust: 3 }, present: true }];
  const cast = [{ name: 'Bianca Ruiz', present: true }, { name: 'Mindy Knowles', present: false }, { name: 'Captain Vale', present: false }];
  scripted = 'Mindy bursts in with a stranger, Jonah, while Bianca storms out.';
  globalThis.ledgerReply = {
    entered: ['Mindy'], left: ['Bianca Ruiz'],
    new: [{ name: 'Jonah Reyes', summary: 'Mindy\'s barista friend. Easygoing.', image_prompt: '1boy, curly hair, apron', stats: { trust: 6, warmth: 8 }, keys: ['Jonah'] }, { name: 'Janice' }],
    traits: { Charisma: 1 }, npc: { 'Bianca Ruiz': { hostility: 1 } },
  };
  calls = [];
  const ev = await readEvents(await turn(req('/api/turn', 'good', { mode: 'act', input: '> You say to Bianca Ruiz, "Go away."', talkTo: 'Bianca Ruiz',
    traits: tr, lore, cast, surpriseChance: 0, character: { name: 'Janice' } })));
  const done = ev.at(-1);
  globalThis.ledgerReply = null;
  const chatCalls = calls.filter((c) => c.url.includes('chat') && !/^You are the narrator/.test(JSON.parse(c.opts.body).messages[0].content) && !JSON.parse(c.opts.body).messages[0].content.includes('scene continuity') && !JSON.parse(c.opts.body).messages[0].content.startsWith('You are a continuity editor'));
  assert.equal(chatCalls.length, 1, 'one bookkeeping call does both jobs');
  assert.match(globalThis.ledgerAsked[0].content, /Also include "traits"/);
  assert.match(globalThis.ledgerAsked[1].content, /- Bianca Ruiz \(in the scene\)\n- Mindy Knowles\n- Captain Vale/);
  assert.deepEqual(done.cast.entered, ['Mindy Knowles']);
  assert.deepEqual(done.cast.left, ['Bianca Ruiz']);
  assert.equal(done.cast.fresh.length, 1);
  assert.equal(done.cast.fresh[0].name, 'Jonah Reyes');
  assert.deepEqual(done.cast.fresh[0].stats, { trust: 6, warmth: 8, hostility: 2 });
  assert.deepEqual(done.traitChanges, { Charisma: 1 });
  assert.deepEqual(done.npcChanges, { 'Bianca Ruiz': { hostility: 1 } });
  // continue passages are tracked too; turning it off skips the call
  calls = [];
  await readEvents(await turn(req('/api/turn', 'good', { mode: 'continue', traits: tr, lore, cast, trackCast: false })));
  assert.equal(calls.filter((c) => c.url.includes('chat') && !JSON.parse(c.opts.body).stream).length, 0);
});

test('everyone in the scene who reacts is affected, not just the person addressed', async () => {
  const tr = [{ name: 'Cunning', value: 10, keywords: [] }];
  const lore = [
    { name: 'Mindy Knowles (character)', npc: 'Mindy Knowles', text: 'm', stats: { obsession_with_user: 9, hostility: 1 }, present: true },
    { name: 'Bianca Ruiz (character)', npc: 'Bianca Ruiz', text: 'b', stats: { hostility: 8, loyalty: 10 }, present: true },
    { name: 'Delilah Moreau (character)', npc: 'Delilah Moreau', text: 'd', stats: { obsession_with_user: 7, hostility: 3 }, present: true },
    { name: 'Grace Whitfield (character)', npc: 'Grace Whitfield', text: 'g', stats: { dominance: 8, hostility: 4 }, present: true },
    { name: 'Captain Vale (character)', npc: 'Captain Vale', text: 'v', stats: { trust: 5 }, present: false },
  ];
  // the narrator only tagged Mindy (like in the real passage)
  scripted = "Bianca's smirk evaporates. Delilah leans forward. Grace looks up from her tablet. Vale would have laughed. \"No, silly. I'm yours,\" Mindy says.\n[[TRAITS: Cunning +1]]\n[[NPC: Mindy Knowles obsession_with_user +1]]";
  globalThis.ledgerReply = { entered: [], left: [], new: [], npc: { 'Bianca Ruiz': { hostility: 2 }, 'Delilah Moreau': { obsession_with_user: 1 }, 'Grace Whitfield': { dominance: 1 } } };
  const done = (await readEvents(await turn(req('/api/turn', 'good', { mode: 'act', input: '> You say to Mindy Knowles, "Are you single?"', talkTo: 'Mindy Knowles',
    traits: tr, lore, surpriseChance: 0, character: { name: 'Jake' }, cast: lore.map((l) => ({ name: l.npc, present: l.present })) })))).at(-1);
  globalThis.ledgerReply = null;
  assert.deepEqual(done.involved.sort(), ['Bianca Ruiz', 'Delilah Moreau', 'Grace Whitfield', 'Mindy Knowles']); // not Vale: not in the scene
  assert.deepEqual(done.npcChanges, {
    'Mindy Knowles': { obsession_with_user: 1 }, 'Bianca Ruiz': { hostility: 2 }, 'Delilah Moreau': { obsession_with_user: 1 }, 'Grace Whitfield': { dominance: 1 } });
  assert.deepEqual(done.traitChanges, { Cunning: 1 });
});

test('crucial moments come with choices: from the narrator, or asked for separately', async () => {
  const tr = [{ name: 'Courage', value: 12, keywords: [] }, { name: 'Charisma', value: 14, keywords: [] }, { name: 'Cunning', value: 8, keywords: [] }];
  scripted = 'Bandits block the road.\n[[ROLL: Courage | hard | Get past the bandits]]\n[[OPTIONS: Charge the leader (Courage, hard) | Talk them down (Charisma, normal) | Slip around the rocks (Cunning, normal)]]';
  let done = (await readEvents(await turn(req('/api/turn', 'good', { mode: 'continue', traits: tr, trackCast: false })))).at(-1);
  assert.equal(done.narrative, 'Bandits block the road.');
  assert.deepEqual(done.rollRequest.options.map((o) => `${o.text}/${o.trait}/${o.difficulty}`),
    ['Charge the leader/Courage/hard', 'Talk them down/Charisma/normal', 'Slip around the rocks/Cunning/normal']);
  scripted = 'A wolf lunges.\n[[ROLL: Courage | hard | Survive the wolf]]';
  globalThis.optionsReply = { options: [{ text: 'Stand and fight', trait: 'courage', difficulty: 'hard' }, { text: 'Calm it with a low voice', trait: 'Charisma', difficulty: 'extreme' }] };
  done = (await readEvents(await turn(req('/api/turn', 'good', { mode: 'continue', traits: tr, trackCast: false })))).at(-1);
  globalThis.optionsReply = null;
  assert.deepEqual(done.rollRequest.options.map((o) => `${o.text}/${o.trait}/${o.difficulty}`),
    ['Stand and fight/Courage/hard', 'Calm it with a low voice/Charisma/extreme']);
  // rolling a chosen approach: it becomes the roll's reason and the narrator is told
  calls = [];
  const ev = await readEvents(await turn(req('/api/turn', 'good', { mode: 'roll', traits: tr, trackCast: false,
    request: { trait: 'Charisma', difficulty: 'extreme', reason: 'Calm it with a low voice' } })));
  assert.equal(ev[0].roll.trait, 'Charisma'); assert.equal(ev[0].roll.reason, 'Calm it with a low voice'); assert.equal(ev[0].roll.modifier, 2);
  assert.match(JSON.parse(calls.find((c) => c.url.includes('chat')).opts.body).messages.at(-1).content, /Calm it with a low voice/);
});

test('traits fitted to the story: cleaned, mapped to old traits, sensible values', async () => {
  const { default: traitsFn } = await import('../netlify/functions/traits.mjs');
  globalThis.traitsReply = { traits: [
    { name: 'Confidence', description: 'High: bold. Low: timid.', keywords: ['flirt', 'insist', 'step up', 'a b c d'], value: 12, from: 'courage' },
    { name: 'Charm', description: 'Winning people over.', keywords: 'compliment, joke, smile', value: 25, from: 'Charisma' },
    { name: 'Honesty', description: 'Truth vs deception.', keywords: ['admit', 'confess'], value: 9, from: null },
    { name: 'Composure', description: 'Staying calm.', keywords: ['breathe', 'stay calm'], value: 10, from: 'Courage' },
    { name: 'Charm', description: 'dup' },
    { name: '🔥Assertiveness!!', description: 'Standing your ground.', keywords: ['refuse', 'no'], value: 1 },
  ] };
  calls = [];
  const res = await traitsFn(req('/api/traits', 'good', { genre: 'Campus romance', name: 'Jake', backstory: 'Transfer student',
    current: [{ name: 'Courage', value: 13 }, { name: 'Charisma', value: 11 }, { name: 'Wisdom', value: 10 }],
    cast: [{ name: 'Mindy Knowles', summary: 'Bubbly' }], recent: ['Mindy asks you out.'],
    opening: ['The quad is loud on the first day.'], actions: ['(to Bianca Ruiz) I lie about where I was', 'I sneak into the dorm'],
    asked: [{ trait: 'Deception', count: 3, reason: 'Keep the lie straight' }], decisions: ['Covered for Mindy'], focus: 'more about lying' }));
  const j = await res.json();
  globalThis.traitsReply = null;
  const fitSent = JSON.parse(calls.find((c) => c.url.includes('chat')).opts.body).messages;
  assert.match(fitSent[0].content, /situations/);
  assert.doesNotMatch(fitSent[0].content, /campus romance needs/);
  for (const bit of [/How the story began:\n.*quad/, /I lie about where I was/, /Deception ×3 \(e\.g\. Keep the lie straight\)/, /Covered for Mindy/, /Player's guidance: more about lying/])
    assert.match(fitSent[1].content, bit);
  assert.equal(res.status, 200, JSON.stringify(j));
  assert.deepEqual(j.traits.map((t) => `${t.name}<${t.from}>${t.value}`),
    ['Confidence<Courage>12', 'Charm<Charisma>16', 'Honesty<null>9', 'Composure<null>10', 'Assertiveness<null>4']);
  assert.deepEqual(j.traits[0].keywords, ['flirt', 'insist', 'step up']);
  assert.deepEqual(j.traits[1].keywords, ['compliment', 'joke', 'smile']);
  const sent = JSON.parse(calls.find((c) => c.url.includes('chat')).opts.body).messages[1].content;
  assert.match(sent, /Campus romance/); assert.match(sent, /Courage 13, Charisma 11, Wisdom 10/); assert.match(sent, /Mindy asks you out/);
});

test('add mode: exactly the chosen trait names, in order, filled in from the story', async () => {
  const { default: traitsFn } = await import('../netlify/functions/traits.mjs');
  globalThis.traitsReply = { traits: [
    { name: 'Charm', description: 'Winning people over.', keywords: ['smile', 'compliment'], value: 13, covers: 'talking Mindy round' },
    { name: 'Jealousy', description: 'Envy of rivals.', keywords: ['envy'], value: 8 },
    { name: 'Wisdom', description: 'not asked for', value: 12 },
  ] };
  calls = [];
  const res = await traitsFn(req('/api/traits', 'good', { name: 'Jake', current: [{ name: 'Loyalty', value: 14 }],
    names: ['charm', 'confidence', 'flirtatiousness', 'dominance', 'loyalty', 'jealousy', 'hostility'], actions: ['I wink at Mindy'] }));
  const j = await res.json();
  globalThis.traitsReply = null;
  assert.equal(res.status, 200, JSON.stringify(j));
  assert.deepEqual(j.traits.map((t) => t.name), ['Charm', 'Confidence', 'Flirtatiousness', 'Dominance', 'Loyalty', 'Jealousy', 'Hostility']);
  assert.equal(j.traits[0].value, 13); assert.equal(j.traits[0].covers, 'talking Mindy round');
  assert.equal(j.traits[4].from, 'Loyalty'); assert.equal(j.traits[1].value, 10);
  const sent = JSON.parse(calls.find((c) => c.url.includes('chat')).opts.body).messages;
  assert.match(sent[1].content, /ADD MODE.*Charm, Confidence, Flirtatiousness, Dominance, Loyalty, Jealousy, Hostility/);
});

test('new scene: title from the narrator, cast replaced by exactly who is in the new scene', async () => {
  const cast = [{ name: 'Bianca Ruiz', present: true }, { name: 'Mindy Knowles', present: true }, { name: 'Grace Whitfield', present: false }];
  const base = { mode: 'continue', traits: [{ name: 'Charm', value: 10 }], lore: [], cast, surpriseChance: 0, character: { name: 'Janice' } };
  // 1) the narrator marks the scene and names who's there
  scripted = '[[SCENE: The Library After Midnight | Grace Whitfield]]\nThe stacks are dark. Grace looks up from her book.';
  globalThis.ledgerReply = { entered: [], left: [], new: [] };
  let done = (await readEvents(await turn(req('/api/turn', 'good', base)))).at(-1);
  assert.equal(done.scene.title, 'The Library After Midnight');
  assert.deepEqual(done.cast.entered, ['Grace Whitfield']);
  assert.deepEqual(done.cast.left.sort(), ['Bianca Ruiz', 'Mindy Knowles']);
  assert.ok(!done.narrative.includes('[['));
  // 2) the narrator forgot the marker; the bookkeeper spots the time jump and names a newcomer too
  scripted = 'The next morning, you wake to Mindy knocking. A boy named Theo waits behind her.';
  globalThis.ledgerReply = { scene: { new: true, title: 'Morning Knock', present: ['Mindy', 'Theo Vance'] }, entered: [], left: [],
    new: [{ name: 'Theo Vance', summary: 'Quiet.', stats: { trust: 5 } }] };
  done = (await readEvents(await turn(req('/api/turn', 'good', base)))).at(-1);
  assert.equal(done.scene.title, 'Morning Knock');
  assert.deepEqual(done.cast.entered, []); assert.deepEqual(done.cast.left, ['Bianca Ruiz']);
  assert.deepEqual(done.cast.fresh.map((f) => f.name), ['Theo Vance']);
  // 3) a mid-conversation false alarm (no names, no place/time jump) is ignored
  scripted = 'Bianca keeps talking while Mindy rolls her eyes.';
  globalThis.ledgerReply = { scene: { new: true, title: 'Oops', present: [] }, entered: [], left: [], new: [] };
  done = (await readEvents(await turn(req('/api/turn', 'good', base)))).at(-1);
  globalThis.ledgerReply = null;
  assert.equal(done.scene, null); assert.deepEqual(done.cast.left, []);
});

test('within a scene: exits caught from the text even when the bookkeeper misses them', async () => {
  const cast = [{ name: 'Bianca Ruiz', present: true }, { name: 'Mindy Knowles', present: true }, { name: 'Grace Whitfield', present: true }, { name: 'Delilah Moreau', present: false }];
  const base = { mode: 'continue', traits: [{ name: 'Charm', value: 10 }], lore: [], cast, surpriseChance: 0, character: { name: 'Janice' } };
  scripted = 'Bianca glares at you, grabs her bag and storms out. Mindy watches her go, then sighs.';
  globalThis.ledgerReply = { entered: [], left: [], new: [] }; // missed it
  let done = (await readEvents(await turn(req('/api/turn', 'good', base)))).at(-1);
  assert.deepEqual(done.cast.left, ['Bianca Ruiz']); assert.deepEqual(done.cast.entered, []);
  assert.equal(done.scene, null);
  // narrator's own line
  scripted = 'Delilah slides into the booth beside Grace.\n[[CAST: +Delilah Moreau, -Mindy Knowles]]';
  done = (await readEvents(await turn(req('/api/turn', 'good', base)))).at(-1);
  globalThis.ledgerReply = null;
  assert.deepEqual(done.cast.entered, ['Delilah Moreau']); assert.deepEqual(done.cast.left, ['Mindy Knowles']);
  assert.ok(!done.narrative.includes('[['));
});

test('presence check every passage: per-character verdicts, only changes backed by a real quote count', async () => {
  const cast = [{ name: 'Bianca Ruiz', present: true }, { name: 'Mindy Knowles', present: true }, { name: 'Grace Whitfield', present: false }, { name: 'Delilah Moreau', present: true }];
  const base = { mode: 'act', input: '> You wave goodbye to Mindy.', traits: [{ name: 'Charm', value: 10 }], lore: [], cast, surpriseChance: 0, character: { name: 'Janice' },
    history: [{ role: 'narrator', text: 'Earlier, Grace said she would meet you at the café.' }] };
  scripted = 'Mindy gives you a little wave from the doorway and is swallowed by the crowd outside. Grace is already at the counter, ordering two lattes.';
  globalThis.ledgerReply = { entered: [], left: [], new: [] };
  globalThis.presenceReply = { characters: [
    { name: 'Mindy Knowles', status: 'gone', evidence: 'is swallowed by the crowd outside' },
    { name: 'Grace Whitfield', status: 'here', evidence: 'Grace is already at the counter' },
    { name: 'Bianca Ruiz', status: 'gone', evidence: 'Bianca slams the door' },            // not in the text → ignored
    { name: 'Delilah Moreau', status: 'here', evidence: '' } ] };
  const done = (await readEvents(await turn(req('/api/turn', 'good', base)))).at(-1);
  globalThis.ledgerReply = null; globalThis.presenceReply = null;
  assert.deepEqual(done.cast.left, ['Mindy Knowles']);
  assert.deepEqual(done.cast.entered, ['Grace Whitfield']);
  const asked = globalThis.presenceAsked[1].content;
  assert.match(asked, /Bianca Ruiz — currently marked: HERE/); assert.match(asked, /Grace Whitfield — currently marked: away/);
  assert.match(asked, /Earlier passages[\s\S]*meet you at the café/); assert.match(asked, /Protagonist's action: > You wave goodbye/);
});

test('narrator is told who is NOT in the scene', async () => {
  const { buildSystem } = await import('../netlify/lib/game.mjs');
  const sys = buildSystem({ character: { name: 'Janice' }, traits: [], lore: [{ npc: 'Bianca Ruiz', present: true, name: 'Bianca Ruiz' }, { npc: 'Grace Whitfield', present: false, name: 'Grace Whitfield' }] });
  assert.match(sys, /currently in the scene with the protagonist: Bianca Ruiz/);
  assert.match(sys, /NOT in the scene right now: Grace Whitfield/);
});

test('real passage: new scene opens alone, Mindy walks in halfway — she ends up in the scene, Delilah is gone', async () => {
  const { readFileSync } = await import('node:fs');
  const passage = readFileSync(new URL('./fixtures/carrel.txt', import.meta.url), 'utf8');
  const names = ['Mindy Knowles', 'Delilah Moreau', 'Bianca Ruiz', 'Grace Whitfield'];
  const run = async (presentBefore, narrated, presenceReply = null) => {
    const cast = names.map((n) => ({ name: n, present: presentBefore.includes(n) }));
    scripted = narrated;
    globalThis.ledgerReply = { entered: [], left: [], new: [] };   // the bookkeeper misses everything
    globalThis.presenceReply = presenceReply;                       // and the presence check may or may not help
    const done = (await readEvents(await turn(req('/api/turn', 'good', { mode: 'act', input: '> You head to the west wing study carrel.',
      traits: [{ name: 'Charm', value: 10 }], lore: [], cast, surpriseChance: 0, character: { name: 'Janice' } })))).at(-1);
    globalThis.ledgerReply = null; globalThis.presenceReply = null;
    return done;
  };
  // 1) narrator opens the scene alone; no help from the AI checks — the text itself shows Mindy arriving
  let d = await run(['Delilah Moreau'], `[[SCENE: The West Wing Carrel | ]]\n${passage}`);
  assert.equal(d.scene.title, 'The West Wing Carrel');
  assert.deepEqual(d.cast.entered, ['Mindy Knowles']); assert.deepEqual(d.cast.left, ['Delilah Moreau']);
  assert.deepEqual(d.scene.present, ['Mindy Knowles']);
  // 2) Mindy was already marked present in the previous scene — she must stay, Delilah must go
  d = await run(['Delilah Moreau', 'Mindy Knowles'], `[[SCENE: The West Wing Carrel | ]]\n${passage}`);
  assert.deepEqual(d.cast.entered, []); assert.deepEqual(d.cast.left, ['Delilah Moreau']);
  // 3) no scene line at all; presence check quotes slightly wrong but recognisably
  d = await run(['Delilah Moreau'], passage, { characters: [
    { name: 'Mindy Knowles', status: 'here', evidence: 'the door swings open and there she is: Mindy Knowles framed in the doorway' },
    { name: 'Delilah Moreau', status: 'gone', evidence: 'a tactical retreat to regroup after your battle of wills with Delilah' }] });
  assert.deepEqual(d.cast.entered, ['Mindy Knowles']); assert.deepEqual(d.cast.left, ['Delilah Moreau']);
});


// ---- the whole cast pipeline when the AI checks misbehave ----
const castTurn = async (here, narrated, { presence = null, ledger = { entered: [], left: [], new: [] }, input = '> You sip your coffee.' } = {}) => {
  const names = ['Mindy Knowles', 'Delilah Moreau', 'Bianca Ruiz', 'Grace Whitfield'];
  const cast = names.map((n) => ({ name: n, present: here.includes(n.split(' ')[0]), sex: 'f' }));
  scripted = narrated; globalThis.ledgerReply = ledger; globalThis.presenceReply = presence;
  const done = (await readEvents(await turn(req('/api/turn', 'good', { mode: 'act', input, traits: [{ name: 'Charm', value: 10 }], lore: [],
    cast, surpriseChance: 0, character: { name: 'Janice' } })))).at(-1);
  globalThis.ledgerReply = null; globalThis.presenceReply = null;
  return { type: done.type, in: (done.cast?.entered || []).map((n) => n.split(' ')[0]).sort(), out: (done.cast?.left || []).map((n) => n.split(' ')[0]).sort() };
};
const echo = (here) => ({ characters: ['Mindy Knowles', 'Delilah Moreau', 'Bianca Ruiz', 'Grace Whitfield'].map((n) => ({ name: n, status: here.includes(n.split(' ')[0]) ? 'here' : 'gone', evidence: '' })) });

test('cast pipeline: an AI check that just copies the current marks cannot hide a clear exit', async () => {
  const r = await castTurn(['Bianca', 'Mindy'], 'Bianca glares at you. She grabs her bag and storms out. Mindy sighs into her latte.', { presence: echo(['Bianca', 'Mindy']) });
  assert.deepEqual(r, { type: 'done', in: [], out: ['Bianca'] });
});
test('cast pipeline: the bookkeeper cannot bring in someone who only texted', async () => {
  globalThis.presenceFail = true;
  const r = await castTurn(['Mindy'], 'Mindy stirs her coffee. Your phone buzzes. Grace texts you a selfie from the library.',
    { ledger: { entered: ['Grace Whitfield'], left: [], here: ['Mindy Knowles', 'Grace Whitfield'], new: [] } });
  globalThis.presenceFail = false;
  assert.deepEqual(r, { type: 'done', in: [], out: [] });
});
test('cast pipeline: the bookkeeper cannot remove someone the passage never mentions', async () => {
  const r = await castTurn(['Mindy', 'Grace'], 'Mindy laughs at your joke, nearly spilling her drink.', { ledger: { entered: [], left: ['Grace Whitfield'], new: [] } });
  assert.deepEqual(r, { type: 'done', in: [], out: [] });
});
test('cast pipeline: the AI check catches an exit the rules cannot see (with a real quote)', async () => {
  const { readFileSync } = await import('node:fs');
  const passage = readFileSync(new URL('./fixtures/carrel.txt', import.meta.url), 'utf8');
  const r = await castTurn(['Delilah'], passage, { presence: { characters: [
    { name: 'Delilah Moreau', status: 'gone', evidence: 'a tactical retreat to regroup after your battle of wills with Delilah' },
    { name: 'Mindy Knowles', status: 'here', evidence: 'there she is. Mindy Knowles, framed in the doorway' }] } });
  assert.deepEqual(r, { type: 'done', in: ['Mindy'], out: ['Delilah'] });
});
test('cast pipeline: when the AI check quotes an earlier moment, what happened last wins', async () => {
  const r = await castTurn(['Mindy'], 'Mindy walks out without a word. You stare at the door for a long time. Then it opens again, and Mindy comes back with two coffees.',
    { presence: { characters: [{ name: 'Mindy Knowles', status: 'gone', evidence: 'Mindy walks out without a word' }] } });
  assert.deepEqual(r, { type: 'done', in: [], out: [] });
});
test('cast pipeline: a slow AI check runs out of time, the passage still finishes and the text decides', async () => {
  globalThis.presenceDelay = 15000; globalThis.extraEnv = { TURN_BUDGET_MS: '1' };
  const t = Date.now();
  const r = await castTurn(['Bianca'], 'Bianca storms out.', { presence: echo(['Bianca']) });
  globalThis.presenceDelay = 0; globalThis.extraEnv = null;
  assert.deepEqual(r, { type: 'done', in: [], out: ['Bianca'] });
  assert.ok(Date.now() - t < 9000, `took ${Date.now() - t} ms`);
});


test('tts: NovelAI’s new voice address (the old one was switched off in November 2026), and says why when it refuses', async () => {
  calls = [];
  const res = await tts(req('/api/tts', 'good', { text: 'Hello   there.', voice: 'Maria' }));
  assert.equal(res.status, 200); assert.equal(res.headers.get('content-type'), 'audio/mpeg');
  const post = calls.find((c) => c.url.includes('generate-voice'));
  assert.equal(post.opts.method, 'POST'); assert.equal(post.url, 'https://text.novelai.net/ai/generate-voice');
  assert.deepEqual(JSON.parse(post.opts.body), { text: 'Hello there.', seed: 'Maria', voice: -1, opus: false, version: 'v2' });
  globalThis.voiceDown = true;
  const no = await tts(req('/api/tts', 'good', { text: 'Hi' })); globalThis.voiceDown = false;
  assert.equal(no.status, 502); assert.match((await no.json()).error, /didn’t come through \(402\): Active subscription required/);
});

test('lines: sample dialogue in a character’s voice, cleaned', async () => {
  const { default: lines } = await import('../netlify/functions/lines.mjs');
  globalThis.linesReply = 'Here you go:\n1. "Oh my gosh, you came!"\nMindy: I saved you a seat. And a cookie.\n- “Don’t you dare leave without me.”';
  const res = await lines(req('/api/lines', 'good', { name: 'Mindy Knowles', summary: 'Bubbly and clingy.', stats: { affection: 8 }, protagonist: 'Janice', genre: 'Campus drama' }));
  const j = await res.json();
  assert.equal(res.status, 200, JSON.stringify(j));
  assert.deepEqual(j.lines.split('\n'), ['“Oh my gosh, you came!”', '“I saved you a seat. And a cookie.”', '“Don’t you dare leave without me.”']);
  assert.match(globalThis.linesAsked[1].content, /Bubbly and clingy[\s\S]*affection 8[\s\S]*Janice/);
});

test('narrator is told how a character talks', async () => {
  const { buildSystem } = await import('../netlify/lib/game.mjs');
  const sys = buildSystem({ character: { name: 'Janice' }, traits: [], lore: [{ npc: 'Mindy Knowles', name: 'Mindy Knowles', text: 'Bubbly.', speech: '“Oh my gosh, hi!”' }] });
  assert.match(sys, /How Mindy Knowles talks — write their dialogue in this voice[\s\S]*Oh my gosh, hi!/);
});

// ---- romance & heat ----
test('heat: adults-only list, heat level, consent, desire profile only for adults', async () => {
  const { buildSystem } = await import('../netlify/lib/game.mjs');
  const lore = [
    { npc: 'Mindy Knowles', name: 'Mindy Knowles', text: 'Bubbly.', age: 19, turnOns: 'being teased', limits: 'public stuff', secret: true, outfit: 'pink t-shirt' },
    { npc: 'Lily Park', name: 'Lily Park', text: 'Neighbour kid.', age: 12, turnOns: 'should never appear' },
    { npc: 'Grace Whitfield', name: 'Grace Whitfield', text: 'Quiet.' }];
  const sys = buildSystem({ character: { name: 'Janice' }, traits: [], lore, spice: { heat: 'explicit' } });
  assert.match(sys, /ROMANCE & HEAT \(explicit\)/);
  assert.match(sys, /Only these characters are confirmed adults[^\n]*: Mindy Knowles\./);
  assert.match(sys, /Into \/ turn-ons: being teased/); assert.match(sys, /Hard limits \(never cross\): public stuff/); assert.match(sys, /Secret affair/);
  assert.match(sys, /Currently wearing: pink t-shirt/);
  assert.ok(!sys.includes('should never appear'), 'no desire profile for a minor');
  assert.match(sys, /\[Lily Park\][\s\S]*not confirmed as an adult — never part of romantic or sexual content/);
  assert.match(sys, /\[Grace Whitfield\][\s\S]*not confirmed as an adult/);
  assert.match(sys, /they can say no/);
  assert.ok(!buildSystem({ character: { name: 'Janice' }, traits: [], lore }).includes('ROMANCE & HEAT'), 'off unless the story sets it');
  assert.match(buildSystem({ character: { name: 'J' }, traits: [], lore, spice: { heat: 'fade' } }), /fade to black/);
});

test('outfits from the narrator are parsed and hidden', async () => {
  const { parseSegment } = await import('../netlify/lib/game.mjs');
  const seg = parseSegment('Mindy changes into a sundress.\n[[OUTFIT: Mindy Knowles | yellow sundress, sandals]]', [], [{ npc: 'Mindy Knowles' }]);
  assert.deepEqual(seg.outfits, { 'Mindy Knowles': 'yellow sundress, sandals' });
  assert.ok(!seg.narrative.includes('[['));
});

test('initiative: only adults ever make a move', async () => {
  const { initiativeEvent } = await import('../netlify/lib/game.mjs');
  assert.equal(initiativeEvent([{ name: 'Lily Park', age: 12 }, { name: 'Grace', age: null }]), null);
  const ev = initiativeEvent([{ name: 'Mindy Knowles', age: 19, present: false }, { name: 'Lily Park', age: 12 }], () => 1);
  assert.match(ev, /^Mindy Knowles takes the initiative: Mindy texts the protagonist late at night/);
});

test('dream turn: a dream that changes nothing', async () => {
  scripted = 'You are on a rooftop with Mindy, the city melting into stars...\n[[NPC: Mindy Knowles affection +2]]';
  calls = [];
  const events = await readEvents(await turn(req('/api/turn', 'good', { mode: 'dream', dreamOf: 'Mindy Knowles', traits: [{ name: 'Charm', value: 10 }],
    lore: [{ npc: 'Mindy Knowles', name: 'Mindy Knowles', text: 'Bubbly.', age: 19 }], cast: [{ name: 'Mindy Knowles', present: false }], character: { name: 'Janice' }, spice: { heat: 'suggestive' } })));
  const done = events.at(-1);
  assert.equal(done.dream, true); assert.deepEqual(done.npcChanges, {}); assert.deepEqual(done.cast, { entered: [], left: [], fresh: [] });
  const sent = JSON.parse(calls.find((c) => c.url.includes('chat') && JSON.parse(c.opts.body).stream).opts.body).messages;
  assert.match(sent.at(-1).content, /dream the protagonist has tonight, centred on Mindy Knowles/);
  assert.equal(calls.filter((c) => c.url.includes('chat')).length, 1, 'no bookkeeping for dreams');
});

test('pace: Slow down / Linger / Skip / Fade steer the next passage', async () => {
  scripted = 'The moment stretches.'; calls = [];
  await readEvents(await turn(req('/api/turn', 'good', { mode: 'continue', pace: 'linger', traits: [], lore: [], character: { name: 'Janice' }, spice: { heat: 'suggestive' }, event: null })));
  const sent = JSON.parse(calls.find((c) => c.url.includes('chat') && JSON.parse(c.opts.body).stream).opts.body).messages;
  assert.match(sent.at(-1).content, /Linger on this moment/);
});

test('initiative reaches the narrator as an event (adults only)', async () => {
  let found = null;
  for (let i = 0; i < 40 && !found; i++) {
    scripted = 'Night falls.'; calls = [];
    const ev = await readEvents(await turn(req('/api/turn', 'good', { mode: 'continue', traits: [], character: { name: 'Janice' }, spice: { heat: 'explicit' },
      lore: [{ npc: 'Mindy Knowles', name: 'Mindy Knowles', text: 'Bubbly.', age: 19 }, { npc: 'Lily Park', name: 'Lily Park', text: 'Kid.', age: 12 }],
      initiativeChance: 50, initiative: [{ name: 'Mindy Knowles', present: true }, { name: 'Lily Park', present: true, age: 30 }] })));
    if (/takes the initiative/.test(ev[0].event || '')) found = ev[0].event;
  }
  assert.ok(found, 'an initiative event happened'); assert.match(found, /^Mindy Knowles takes the initiative/);
});

test('pictures: explicit only when asked for and everyone shown is an adult', async () => {
  const neg = (c) => JSON.parse(c.opts.body).parameters.negative_prompt;
  const plan = { moment: 'x', setting: 'bedroom', camera: 'upper body', people: [{ name: 'Mindy Knowles', position: 'center' }] };
  const go = async (body) => { calls = []; const r = await image(req('/api/image', 'good', { action: 'render', kind: 'scene', plan, character: { name: 'Janice' }, protagonist: 'Janice',
    cast: [{ name: 'Mindy Knowles', imagePrompt: '1girl, blonde' }], ...body })); const j = await r.json(); return { j, n: neg(calls.find((c) => c.url.includes('generate-image'))) }; };
  let { j, n } = await go({ nsfw: true, ages: { 'Mindy Knowles': 19 } });
  assert.equal(j.nsfw, true); assert.ok(!n.startsWith('nsfw') && n.includes('loli') && n.includes('bad proportions'));
  assert.ok(j.prompt.startsWith('nsfw, 1girl') && j.prompt.endsWith('very aesthetic, masterpiece, no text'), j.prompt);
  assert.match(j.characters[0].caption, /^girl, adult, blonde/);
  ({ j, n } = await go({ nsfw: true, ages: {} })); // age not set → safe
  assert.equal(j.nsfw, false); assert.ok(n.startsWith('nsfw, nude'));
  ({ j, n } = await go({ ages: { 'Mindy Knowles': 19 } })); // not asked for → safe
  assert.equal(j.nsfw, false); assert.ok(n.startsWith('nsfw'));
});


test('pictures: child-like or non-consensual tags never survive a plan; undressing only for adults', async () => {
  const { cleanPlan } = await import('../netlify/lib/art.mjs');
  const p = cleanPlan({ setting: 'bedroom, school uniform, night', people: [{ name: 'Mindy Knowles', pose: 'lying on bed, forced, embrace', clothing: 'lingerie, loli', expression: 'blush, crying' }] }, ['Mindy Knowles']);
  assert.equal(p.setting, 'bedroom, night'); assert.equal(p.people[0].pose, 'lying on bed, embrace'); assert.equal(p.people[0].clothing, 'lingerie'); assert.equal(p.people[0].expression, 'blush');
  // explicit asked for, but Bianca's age isn't set → no undressing for anyone in that picture
  calls = [];
  const plan = { setting: 'bedroom', people: [{ name: 'Mindy Knowles', clothing: 'nude', pose: 'straddling, embrace' }, { name: 'Bianca Ruiz', clothing: 'lingerie', pose: 'sitting' }] };
  const r = await image(req('/api/image', 'good', { action: 'render', kind: 'scene', plan, nsfw: true, ages: { 'Mindy Knowles': 19 }, character: { name: 'Janice' }, protagonist: 'Janice',
    cast: [{ name: 'Mindy Knowles', imagePrompt: '1girl, blonde' }, { name: 'Bianca Ruiz', imagePrompt: '1girl, dark curls' }] }));
  const j = await r.json();
  assert.equal(j.nsfw, false);
  assert.ok(!/nude|lingerie|straddl/.test(j.characters.map((c) => c.caption).join(' ')), JSON.stringify(j.characters));
  // the planner is told who may be shown undressed
  calls = []; globalThis.planJson = { people: [] };
  await image(req('/api/image', 'good', { action: 'plan', nsfw: true, ages: { 'Mindy Knowles': 19 }, character: { name: 'Janice' }, protagonist: 'Janice', text: 'x',
    cast: [{ name: 'Mindy Knowles' }, { name: 'Bianca Ruiz' }] }));
  globalThis.planJson = null;
  const sys = JSON.parse(calls.find((c) => c.url.includes('chat')).opts.body).messages;
  assert.match(sys[1].content, /Only these people may be shown undressed or intimate: Janice, Mindy Knowles \(all adults\)/);
});

test('profile: a new character filled in from a name and an idea', async () => {
  const { default: profile, cleanProfile } = await import('../netlify/functions/profile.mjs');
  globalThis.profileReply = { summary: 'Theo is a sardonic TA.', image_prompt: '1boy, glasses, messy brown hair, cardigan', stats: { trust: 6, 'Hostility': 1, attraction: 4 }, speech: ['"Office hours are a privilege."', 'Nice try.'], age: null };
  calls = [];
  const res = await profile(req('/api/profile', 'good', { name: 'Theo Vance', idea: 'the TA everyone fears', genre: 'Campus drama', protagonist: 'Janice' }));
  const j = await res.json();
  globalThis.profileReply = null;
  assert.equal(res.status, 200, JSON.stringify(j));
  assert.equal(j.summary, 'Theo is a sardonic TA.'); assert.equal(j.imagePrompt, '1boy, glasses, messy brown hair, cardigan');
  assert.deepEqual(j.stats, { trust: 6, hostility: 1, attraction: 4, affection: 4 });
  assert.equal(j.speech, '“Office hours are a privilege.”\n“Nice try.”'); assert.equal(j.age, undefined, 'no invented age');
  assert.equal(cleanProfile({ age: 24 }).age, 24);
});

test('pictures: a character described only in prose is turned into tags before drawing (outfit kept)', async () => {
  calls = [];
  const plan = { moment: 'x', setting: 'quad', people: [{ name: 'Mindy Knowles', position: 'left' }, { name: 'Bianca Ruiz', position: 'right' }] };
  const r = await image(req('/api/image', 'good', { action: 'render', kind: 'scene', plan, character: { name: 'Janice' },
    cast: [{ name: 'Mindy Knowles', imagePrompt: 'wearing red raincoat', text: 'Mindy is a bubbly blonde with freckles.' },
      { name: 'Bianca Ruiz', imagePrompt: '1girl, dark curls' }, { name: 'Grace Whitfield', text: 'Not in the picture.' }] }));
  const j = await r.json();
  const chats = calls.filter((c) => c.url.includes('chat')).map((c) => JSON.parse(c.opts.body).messages[1].content);
  assert.equal(chats.filter((m) => /Appearance:/.test(m)).length, 1, 'only Mindy needed converting');
  assert.match(chats.find((m) => /Appearance:/.test(m)), /bubbly blonde/);
  const mindy = j.characters.find((c) => /raincoat/.test(c.caption));
  assert.ok(mindy, JSON.stringify(j.characters));
  assert.ok(!/Mindy is a bubbly/.test(j.prompt + JSON.stringify(j.characters)), 'prose never reaches the picture');
});

test('brainstorm: a few sentences → storyline and a cleaned-up cast, streamed with progress', async () => {
  const { default: brainstorm, cleanBrainstorm } = await import('../netlify/functions/brainstorm.mjs');
  const bad = await brainstorm(req('/api/brainstorm', 'good', { idea: 'hi' }));
  assert.equal(bad.status, 400);
  scripted = '<think>hmm</think>```json\n' + JSON.stringify({
    title: 'Office Hours', genre: 'Campus drama', premise: 'You are a new TA.', storyline: ['1. Meet the class', '- A secret surfaces', 'A choice'],
    opening: 'First day, rainy quad.', protagonist: { name: 'Janice', appearance: 'tall', backstory: 'Grad student.' }, authors_note: 'slow-burn',
    characters: [
      { name: 'Mindy Knowles', age: '19', role: 'student', summary: 'Bubbly.', image_prompt: '1girl, blonde, loli', stats: { trust: 12, curiosity: 7 }, speech: ['Hi!', '"Obviously."'] },
      { name: 'mindy knowles', summary: 'duplicate' }, { name: 'Janice', summary: 'the protagonist again' },
      { name: 'Theo Park', role: 'rival TA', summary: 'Sardonic.' }],
  }) + ',\n```';
  calls = [];
  const res = await brainstorm(req('/api/brainstorm', 'good', { idea: 'I am a new TA at a college with a secret.', count: 4, protagonist: 'Janice' }));
  const ev = await readEvents(res);
  assert.ok(ev.some((e) => e.type === 'progress' && e.characters >= 1));
  const r = ev.find((e) => e.type === 'done').result;
  assert.equal(r.title, 'Office Hours'); assert.deepEqual(r.storyline, ['Meet the class', 'A secret surfaces', 'A choice']);
  assert.deepEqual(r.characters.map((c) => c.name), ['Mindy Knowles', 'Theo Park']);
  const m = r.characters[0];
  assert.equal(m.age, 19); assert.equal(m.stats.trust, 10); assert.equal(m.stats.hostility, 2); assert.ok(!/loli/.test(m.imagePrompt));
  assert.match(m.speech, /“Hi!”\n“Obviously\.”/);
  const sent = JSON.parse(calls.find((c) => c.url.includes('chat')).opts.body);
  assert.match(sent.messages[0].content, /exactly 4 characters/); assert.match(sent.messages[1].content, /protagonist's name: Janice/);
  assert.equal(cleanBrainstorm({}).characters.length, 0);
});

test('brainstorm: a cut-off answer still gives the storyline and every complete character', async () => {
  const { salvage } = await import('../netlify/functions/brainstorm.mjs');
  const full = JSON.stringify({ title: 'T', premise: 'P', storyline: ['a'], characters: [{ name: 'Ava', summary: 'x' }, { name: 'Theo', summary: 'y' }] });
  assert.deepEqual(salvage(full.slice(0, -20)).characters.map((c) => c.name), ['Ava']);
  assert.equal(salvage(full.slice(0, full.indexOf('"characters"') + 15)).title, 'T');
  assert.equal(salvage('nonsense'), null);
});

test('appearance: profiles always describe looks, and the narrator is told how characters look', async () => {
  const { cleanProfile } = await import('../netlify/functions/profile.mjs');
  assert.equal(cleanProfile({ summary: 's', appearance: ' Tall, freckled, red curls. ' }).appearance, 'Tall, freckled, red curls.');
  const { buildSystem } = await import('../netlify/lib/game.mjs');
  const sys = buildSystem({ character: { name: 'Janice' }, lore: [{ name: 'Mindy Knowles', npc: 'Mindy Knowles', text: 'Bubbly.', appearance: 'Short, blonde ponytail, pink hoodie.' }] });
  assert.match(sys, /\[Mindy Knowles\][\s\S]*Appearance: Short, blonde ponytail, pink hoodie\./);
});

test('NovelAI busy (one generation at a time): wait and retry instead of failing', async () => {
  const { naiChat } = await import('../netlify/lib/common.mjs');
  const real = globalThis.fetch; let n = 0;
  globalThis.fetch = async () => (++n < 3 ? new Response('Concurrent generation is locked', { status: 429 }) : new Response('{"ok":1}'));
  const quiet = console.error; console.error = () => {};
  try {
    const r = await naiChat({ method: 'POST' }, { waitMs: 10000 });
    assert.equal(r.status, 200); assert.equal(n, 3);
    n = -100; const r2 = await naiChat({ method: 'POST' }, { waitMs: 500 }); // gives up when the wait would run too long
    assert.equal(r2.status, 429);
    globalThis.fetch = async () => { n++; return new Response('bad key', { status: 401 }); }; n = 0;
    assert.equal((await naiChat({ method: 'POST' })).status, 401); assert.equal(n, 1); // real errors aren't retried
  } finally { globalThis.fetch = real; console.error = quiet; }
});

test('empty "thinking-only" replies: recover the JSON from the thinking, or retry once with more room', async () => {
  const { replyText } = await import('../netlify/lib/common.mjs');
  const reply = (content, extra = {}) => ({ choices: [{ message: { content, ...extra }, finish_reason: 'length' }] });
  assert.equal(replyText(reply('<think>plan</think>\n{"a":1}')), '{"a":1}');
  assert.equal(replyText(reply('<think>Draft: {"summary":"x"}</think>\n')), 'Draft: {"summary":"x"}');
  assert.equal(replyText(reply('\n', { reasoning_content: 'hmm {"b":2}' })), 'hmm {"b":2}');
  const { default: profile } = await import('../netlify/functions/profile.mjs');
  const real = globalThis.fetch; const sent = [];
  globalThis.fetch = async (url, opts = {}) => {
    if (String(url).includes('/auth/v1/user')) return new Response(JSON.stringify({ id: 'u1' }));
    sent.push(JSON.parse(opts.body));
    return new Response(JSON.stringify(sent.length === 1 ? reply('<think>long musing with no json</think>\n')
      : reply(JSON.stringify({ summary: 'Sardonic TA.', appearance: 'Lanky, ink-stained fingers.', image_prompt: '1boy, glasses' }))), { headers: { 'content-type': 'application/json' } });
  };
  const quiet = console.error; console.error = () => {};
  try {
    const j = await (await profile(req('/api/profile', 'good', { name: 'Theo Park', idea: 'rival TA' }))).json();
    assert.equal(j.appearance, 'Lanky, ink-stained fingers.'); assert.equal(sent.length, 2);
    assert.ok(sent[1].max_tokens >= 1600 && /Output the JSON object immediately/.test(sent[1].messages[0].content));
  } finally { globalThis.fetch = real; console.error = quiet; }
});

test('in the moment: the narrator marks intimate scenes (adults only) and follows the steering', async () => {
  const { parseSegment, momentInstruction, buildSystem } = await import('../netlify/lib/game.mjs');
  const lore = [{ npc: 'Mindy Knowles', age: 21 }, { npc: 'Theo Park', age: 16 }];
  assert.deepEqual(parseSegment('She pulls you close.\n[[MOMENT: Mindy | heated]]', [], lore).moment, { with: ['Mindy Knowles'], stage: 'heated' });
  assert.equal(parseSegment('x [[MOMENT: Theo Park | heated]]', [], lore).moment, null, 'never a minor');
  assert.deepEqual(parseSegment('x [[MOMENT: end]]', [], lore).moment, { end: true });
  assert.ok(!/MOMENT/.test(parseSegment('Text.\n[[MOMENT: Mindy | peak]]', [], lore).narrative));
  const ins = momentInstruction({ with: ['Mindy Knowles', 'Theo Park'], focus: 'touch', mood: 'tender', thoughts: true, step: 'checkin', into: 'slow kisses' }, lore);
  assert.match(ins, /between the protagonist and Mindy Knowles \(adults\)/); assert.ok(!/Theo/.test(ins));
  assert.match(ins, /touch — skin/); assert.match(ins, /tender/); assert.match(ins, /Mindy Knowles's inner thoughts/); assert.match(ins, /slow kisses/); assert.match(ins, /checks in/);
  assert.equal(momentInstruction({ with: ['Theo Park'] }, lore), '');
  assert.match(buildSystem({ character: { name: 'J' }, lore: [{ name: 'M', npc: 'Mindy Knowles', age: 21, text: 'x' }], spice: { heat: 'explicit' } }), /\[\[MOMENT: Full Name\(s\) \| stage\]\]/);
  assert.ok(!/\[\[MOMENT/.test(buildSystem({ character: { name: 'J' }, lore: [], spice: { heat: 'fade' } })));
  // the turn: steering reaches the narrator only when romance is on, and the marker comes back
  scripted = 'Her breath catches.\n[[MOMENT: Mindy Knowles | building]]';
  calls = [];
  const turnLore = [{ name: 'Mindy Knowles (character)', npc: 'Mindy Knowles', age: 21, text: 'x', present: true }];
  const ev = await readEvents(await turn(req('/api/turn', 'good', { mode: 'continue', character: { name: 'Janice' }, lore: turnLore, surpriseChance: 0, event: null,
    spice: { heat: 'explicit' }, moment: { with: ['Mindy Knowles'], focus: 'sound', step: 'build' } })));
  assert.deepEqual(ev.at(-1).moment, { with: ['Mindy Knowles'], stage: 'building' });
  const sent = JSON.parse(calls.find((c) => c.url.includes('chat')).opts.body).messages.map((m) => m.content).join('\n');
  assert.match(sent, /Focus especially on sound/); assert.match(sent, /Build slowly/);
  calls = [];
  const ev2 = await readEvents(await turn(req('/api/turn', 'good', { mode: 'continue', character: { name: 'Janice' }, lore: turnLore, surpriseChance: 0, event: null,
    spice: { heat: 'fade' }, moment: { with: ['Mindy Knowles'], focus: 'sound' } })));
  assert.equal(ev2.at(-1).moment, undefined);
  assert.ok(!/Focus especially/.test(JSON.parse(calls.find((c) => c.url.includes('chat')).opts.body).messages.map((m) => m.content).join('\n')));
});

test('surprise events grow out of the story: its characters, feelings and storyline — no random strangers', async () => {
  const { storyEvent } = await import('../netlify/lib/game.mjs');
  const cast = [{ name: 'Mindy Knowles', present: true }, { name: 'Bianca Ruiz', present: true }, { name: 'Grace Whitfield', present: false }];
  const lore = [{ npc: 'Bianca Ruiz', stats: { hostility: 8 } }, { npc: 'Mindy Knowles', stats: {}, secret: true },
    { name: 'Storyline — Office Hours', text: 'You are a new TA.\n\nWhere the story could go:\n- The dean suspects cheating\n- An old photo surfaces' }];
  const seen = new Map();
  let i = 0; const rng = (n) => 1 + ((i++ * 7919) % n); // deterministic sweep
  for (let k = 0; k < 400; k++) { const e = storyEvent({ cast, lore }, rng); seen.set(e.label, e.detail); }
  const labels = [...seen.keys()];
  for (const want of ['Grace turns up unexpectedly', 'A message from Grace', 'Mindy lets something slip', 'Bianca snaps', 'Someone almost catches you', 'Something from earlier comes back'])
    assert.ok(labels.includes(want), `${want} in ${labels.join(' | ')}`);
  assert.match(seen.get('The plot thickens'), /Move the main storyline forward with this development: (The dean suspects cheating|An old photo surfaces)/);
  assert.ok(!labels.some((l) => /stranger/i.test(l)));
  assert.match(seen.get('Grace turns up unexpectedly'), /Grace Whitfield unexpectedly turns up/);
  assert.match(seen.get('A message from Grace'), /does not appear in person/);
  // the turn: the player sees the short label, the narrator gets the full detail
  const { buildSystem } = await import('../netlify/lib/game.mjs'); void buildSystem;
  scripted = 'Grace walks in.'; calls = [];
  const ev = await readEvents(await turn(req('/api/turn', 'good', { mode: 'continue', character: { name: 'Janice' }, lore, cast, surpriseChance: 0,
    event: 'Grace turns up unexpectedly', eventDetail: 'Grace Whitfield unexpectedly turns up here. Give them a real reason.' })));
  assert.equal(ev[0].event, 'Grace turns up unexpectedly');
  const sent = JSON.parse(calls.find((c) => c.url.includes('chat')).opts.body).messages.map((m) => m.content).join('\n');
  assert.match(sent, /A surprise for this passage: .*Grace Whitfield unexpectedly turns up here/); assert.match(sent, /Fit it to this exact moment/);
});

test('ages are read from descriptions when none was entered, so adults are recognised (and minors never are)', async () => {
  const { inferAge } = await import('../netlify/lib/game.mjs');
  assert.equal(inferAge('22-year-old psychology major'), 22);
  assert.equal(inferAge('1girl, adult woman, mature female, 21 years old'), 21);
  assert.equal(inferAge('a 16-year-old runaway'), 16);
  assert.equal(inferAge('1girl, adult woman'), 18);
  assert.equal(inferAge('a quiet teenager'), null);
  assert.equal(inferAge('no details'), null);
  scripted = 'She leans in.\n[[MOMENT: Mindy | building]]'; calls = [];
  const lore = [{ name: 'Mindy Knowles (character)', npc: 'Mindy Knowles', text: '21-year-old art student.', present: true }];
  const ev = await readEvents(await turn(req('/api/turn', 'good', { mode: 'continue', character: { name: 'Janice' }, lore, surpriseChance: 0, event: null, spice: { heat: 'explicit' } })));
  assert.deepEqual(ev.at(-1).moment, { with: ['Mindy Knowles'], stage: 'building' });
  const sys = JSON.parse(calls.find((c) => c.url.includes('chat')).opts.body).messages[0].content;
  assert.match(sys, /confirmed adults[^\n]*Mindy Knowles/); assert.match(sys, /Age: 21 \(adult\)/); assert.match(sys, /do not fade to black/);
});

test('protagonist age: told to the narrator; under 18 turns romance off; used for pictures', async () => {
  scripted = 'You smile.'; calls = [];
  const lore = [{ name: 'Mindy Knowles (character)', npc: 'Mindy Knowles', age: 21, text: 'x', present: true }];
  await readEvents(await turn(req('/api/turn', 'good', { mode: 'continue', character: { name: 'Janice', age: 24 }, lore, surpriseChance: 0, event: null, spice: { heat: 'explicit' } })));
  let sys = JSON.parse(calls.find((c) => c.url.includes('chat')).opts.body).messages[0].content;
  assert.match(sys, /The protagonist is Janice, 24 years old/); assert.match(sys, /the protagonist is an adult \(24\)/);
  calls = [];
  await readEvents(await turn(req('/api/turn', 'good', { mode: 'continue', character: { name: 'Janice', age: 16 }, lore, surpriseChance: 0, event: null, spice: { heat: 'explicit' } })));
  sys = JSON.parse(calls.find((c) => c.url.includes('chat')).opts.body).messages[0].content;
  assert.ok(!/ROMANCE & HEAT/.test(sys), 'no romance at all for a minor protagonist');
});

test('in the moment: suggested actions, intimate dice rolls and moment surprises', async () => {
  const { parseSegment, intimateDifficulty, momentEvent, pickTrait, momentInstruction } = await import('../netlify/lib/game.mjs');
  const lore = [{ npc: 'Mindy Knowles', age: 21, stats: { attraction: 9 }, turnOns: 'slow kisses, being told what to do', limits: 'choking' }];
  const seg = parseSegment('She sighs.\n[[MOMENT: Mindy | heated]]\n[[ACTIONS: Kiss down her neck | Whisper what you want | Pull her onto the bed | Ask her to lead]]', [], lore);
  assert.deepEqual(seg.actions, ['Kiss down her neck', 'Whisper what you want', 'Pull her onto the bed', 'Ask her to lead']);
  assert.ok(!/ACTIONS/.test(seg.narrative));
  assert.equal(intimateDifficulty(lore[0], 'You kiss her'), 'easy');
  assert.equal(intimateDifficulty({ stats: { attraction: 3 } }, 'You kiss her'), 'hard');
  assert.equal(intimateDifficulty(lore[0], 'You try choking her'), 'extreme', 'a hard limit is never easy');
  const traits = [{ name: 'Charm', keywords: [] }, { name: 'Dominance', keywords: [] }, { name: 'Flirtatiousness', keywords: [] }];
  assert.equal(pickTrait('You pin her wrists above her head', traits, { intimate: true }).name, 'Dominance');
  assert.equal(pickTrait('You trace her cheek softly', traits, { intimate: true }).name, 'Flirtatiousness');
  let i = 0; const labels = new Set();
  for (let k = 0; k < 200; k++) labels.add(momentEvent({ partners: lore, cast: [{ name: 'Mindy Knowles', present: true }, { name: 'Bianca Ruiz', present: false }] }, (n) => 1 + ((i++ * 31) % n))?.label);
  for (const want of ['Mindy takes the lead', 'Mindy asks for something', 'A change of place', 'Someone might hear', 'A message from Bianca']) assert.ok(labels.has(want), [...labels].join(' | '));
  assert.match(momentInstruction({ with: ['Mindy Knowles'], roll: 'failure' }, lore), /doesn't land/);
  assert.match(momentInstruction({ with: ['Mindy Knowles'] }, lore), /\[\[ACTIONS:/);
  // the turn: a Do inside the moment gets a roll against the partner, and the actions come back
  scripted = 'Her breath hitches.\n[[MOMENT: Mindy Knowles | heated]]\n[[ACTIONS: Kiss her again | Slow down]]';
  process.env.MOMENT_ROLL_CHANCE = '100'; // dice: always roll
  try {
    calls = [];
    const turnLore = [{ name: 'Mindy Knowles (character)', npc: 'Mindy Knowles', age: 21, text: 'x', present: true, stats: { attraction: 9 } }];
    const ev = await readEvents(await turn(req('/api/turn', 'good', { mode: 'act', input: 'You kiss Mindy.', character: { name: 'Janice' }, lore: turnLore,
      traits, surpriseChance: 0, spice: { heat: 'explicit' }, moment: { with: ['Mindy Knowles'], stage: 'heated', dice: true, surprise: 0 } })));
    assert.ok(ev[0].roll?.intimate, JSON.stringify(ev[0]));
    assert.equal(ev[0].roll.difficulty, 'easy');
    assert.deepEqual(ev.at(-1).actions, ['Kiss her again', 'Slow down']);
    const sent = JSON.parse(calls.find((c) => c.url.includes('chat')).opts.body).messages.map((m) => m.content).join('\n');
    assert.match(sent, /The dice: (critical |partial )?(success|failure)/);
  } finally { delete process.env.MOMENT_ROLL_CHANCE; }
});

test('pictures follow what people are (not) wearing: undressed adults lose their clothes in the picture; minors never do', async () => {
  const { undress, dressTags, planToPrompt, cleanPlan } = await import('../netlify/lib/art.mjs');
  const look = '1girl, long blonde hair, blue eyes, freckles, pink hoodie, denim shorts, sneakers, silver necklace, glasses';
  assert.equal(undress(look, 'nude'), '1girl, long blonde hair, blue eyes, freckles, silver necklace, glasses');
  assert.equal(undress(look, 'topless'), '1girl, long blonde hair, blue eyes, freckles, denim shorts, sneakers, silver necklace, glasses');
  assert.equal(undress(look, 'dressed'), look);
  assert.equal(dressTags('nude', { explicit: true }), 'completely nude, nude');
  assert.match(dressTags('nude'), /under covers/);
  const plan = cleanPlan({ people: [{ name: 'Mindy', dress: 'nude', clothing: '', pose: 'lying on bed' }] }, ['Mindy Knowles']);
  assert.equal(plan.people[0].dress, 'nude');
  const out = planToPrompt(plan, { 'Mindy Knowles': look }, { nsfw: true });
  assert.ok(!/hoodie|shorts|sneakers/.test(out.chars[0].caption), out.chars[0].caption);
  assert.match(out.chars[0].caption, /completely nude/);
  // through the image function: an adult in an explicit picture, a minor in the same request
  calls = [];
  globalThis.planJson = { moment: 'x', setting: 'bedroom', people: [{ name: 'Mindy Knowles', dress: 'nude', position: 'left' }, { name: 'Theo Park', dress: 'nude', position: 'right' }] };
  const r = await image(req('/api/image', 'good', { action: 'render', kind: 'scene', character: { name: 'Janice' }, nsfw: true, spicy: true,
    ages: { 'Mindy Knowles': 21, 'Theo Park': 16 }, protagonist: 'Janice', text: 'She slips out of her hoodie and shorts.',
    cast: [{ name: 'Mindy Knowles', imagePrompt: look, outfit: 'nude' }, { name: 'Theo Park', imagePrompt: '1boy, school uniform' }] }));
  const j = await r.json(); globalThis.planJson = null;
  const theo = j.characters.find((c) => /school uniform/.test(c.caption)), mindy = j.characters.find((c) => /blonde/.test(c.caption));
  assert.ok(theo && !/nude|covers/.test(theo.caption), 'a minor stays fully dressed');
  assert.ok(mindy && !/hoodie/.test(mindy.caption) && /under covers/.test(mindy.caption), 'not every person is an adult → modest version, but still not in her hoodie');
  assert.equal(j.nsfw, false);
  const planSent = calls.filter((c) => c.url.includes('chat')).map((c) => JSON.parse(c.opts.body).messages.map((m) => m.content).join('\n')).find((m) => /storyboard/.test(m));
  assert.ok(!planSent || /State of dress/.test(planSent));
});

test('long passages: a length setting, and a passage that runs out of room ends on a full sentence and is continued', async () => {
  const { trimToSentence } = await import('../netlify/functions/turn.mjs');
  assert.equal(trimToSentence('She smiles. "Come here," she says. You step clo'), 'She smiles. "Come here," she says.');
  assert.equal(trimToSentence('All done.\n[[MOMENT: Mindy | hea'), 'All done.');
  scripted = 'Rain hammers the glass. Mindy turns to you, her voice low. "Stay," she whispers, and you'; globalThis.finishReason = 'length'; calls = [];
  try {
    const ev = await readEvents(await turn(req('/api/turn', 'good', { mode: 'continue', character: { name: 'Janice' }, lore: [], surpriseChance: 0, event: null, length: 'long' })));
    const done = ev.at(-1);
    assert.equal(done.cut, true);
    assert.equal(done.narrative, 'Rain hammers the glass. Mindy turns to you, her voice low.');
    assert.ok(/[.!?…"”]$/.test(done.narrative), done.narrative);
    const body = JSON.parse(calls.find((c) => c.url.includes('chat')).opts.body);
    assert.equal(body.max_tokens, 2200); assert.match(body.messages.at(-1).content, /5-7 paragraphs/);
  } finally { globalThis.finishReason = null; }
  scripted = 'You step closer. She laughs.'; calls = [];
  const ev2 = await readEvents(await turn(req('/api/turn', 'good', { mode: 'continue', character: { name: 'Janice' }, lore: [], surpriseChance: 0, event: null, resume: 'Rain hammers the glass. "Stay," she whispers.' })));
  assert.ok(!ev2.at(-1).cut);
  assert.match(JSON.parse(calls.find((c) => c.url.includes('chat')).opts.body).messages.at(-1).content, /ran out of room and stopped here: "….*Stay," she whispers\."/);
});

test('short paragraphs: same length in words, light-novel paragraph breaks asked for', async () => {
  scripted = 'She smiles.'; calls = [];
  await readEvents(await turn(req('/api/turn', 'good', { mode: 'continue', character: { name: 'Janice' }, lore: [], surpriseChance: 0, event: null, length: 'medium', paragraphs: 'short' })));
  const last = JSON.parse(calls.find((c) => c.url.includes('chat')).opts.body).messages.at(-1).content;
  assert.match(last, /Length: about 300 words\. Paragraphs: short/);
  assert.match(last, /new paragraph every time a different person speaks/);
  assert.doesNotMatch(last, /3-4 paragraphs/);
});

test('bonuses & easter eggs: lucky charms (+2 on the next roll), trait and friendship boosts, hidden phrases, special days', async () => {
  const { bonusEvent, easterEgg, resolveRoll } = await import('../netlify/lib/game.mjs');
  const traits = [{ name: 'Charm', value: 10 }], cast = [{ name: 'Mindy Knowles', present: true }];
  let i = 0; const kinds = new Set();
  for (let k = 0; k < 600; k++) { const b = bonusEvent({ traits, cast }, (n) => 1 + Math.floor(Math.random() * n)); kinds.add(b.label); } void i;
  for (const want of ['🍀 A lucky charm', '🎁 A small find', '✨ Charm +1', '💌 Mindy warms to you', '🌟 Perfect timing']) assert.ok(kinds.has(want), [...kinds].join(' | '));
  assert.equal(easterEgg('You whisper "xyzzy" into the dark.').label, '🪄 xyzzy');
  assert.equal(easterEgg('You pet the cat.').label, '🐾 A friendly animal');
  assert.equal(easterEgg('You open the door.', new Date('2026-06-01T12:00:00')), null);
  assert.equal(easterEgg('You open the door.', new Date('2026-10-31T12:00:00'), () => 1).label, '🎃 Halloween');
  const r = resolveRoll({ request: { trait: 'Charm', difficulty: 'normal' }, traits, luck: 2, rng: (n) => (n === 20 ? 10 : 1) });
  assert.equal(r.modifier, 2); assert.equal(r.total, 12); assert.equal(r.luck, 2);
  // through a turn: an easter egg reaches the narrator; a bonus pays out
  scripted = 'A hollow voice answers.'; calls = [];
  let ev = await readEvents(await turn(req('/api/turn', 'good', { mode: 'act', input: '> You say "xyzzy".', character: { name: 'Janice' }, lore: [], traits, surpriseChance: 0 })));
  assert.equal(ev[0].event, '🪄 xyzzy');
  assert.match(JSON.parse(calls.find((c) => c.url.includes('chat')).opts.body).messages.at(-1).content, /ancient word "xyzzy"/);
  globalThis.extraEnv = { BONUS_CHANCE: '100', EVENT_CHANCE: '0' };
  try {
    ev = await readEvents(await turn(req('/api/turn', 'good', { mode: 'continue', character: { name: 'Janice' }, lore: [], traits, cast, surpriseChance: 0 })));
    assert.match(ev[0].event, /^(🍀|🎁|✨|💌|🌟)/);
    const done = ev.at(-1);
    if (done.reward?.trait) assert.equal(done.traitChanges.Charm, 1);
    if (done.reward?.npc) assert.equal(Object.values(done.npcChanges['Mindy Knowles'])[0], 1);
  } finally { globalThis.extraEnv = null; }
});

test('no running on: a passage that is already long enough is not continued, and a continuation is never continued again', async () => {
  globalThis.finishReason = 'length'; calls = [];
  try {
    scripted = Array.from({ length: 30 }, (_, i) => `Sentence number ${i} carries the scene a little further along.`).join(' ') + ' And then';
    let ev = await readEvents(await turn(req('/api/turn', 'good', { mode: 'continue', character: { name: 'J' }, lore: [], surpriseChance: 0, event: null, length: 'short' })));
    assert.ok(!ev.at(-1).cut, 'already past the short length'); assert.match(ev.at(-1).narrative, /further along\.$/);
    scripted = 'She turns. "Wait," she';
    ev = await readEvents(await turn(req('/api/turn', 'good', { mode: 'continue', character: { name: 'J' }, lore: [], surpriseChance: 0, event: null, resume: 'Earlier text.' })));
    assert.ok(!ev.at(-1).cut, 'a continuation is not continued again');
    assert.match(calls.filter((c) => c.url.includes('chat')).map((c) => JSON.parse(c.opts.body).messages.at(-1).content).join('\n'), /at most 1-2 short paragraphs/);
  } finally { globalThis.finishReason = null; }
});

test('explicit pictures: sex acts in the scene become NovelAI tags — only known tags, only adults, only with explicit pictures on', async () => {
  const { cleanSex, cleanPlan, planToPrompt, pairingTag } = await import('../netlify/lib/art.mjs');
  assert.deepEqual(cleanSex({ act: 'Sex, vaginal, made-up tag', position: 'cowgirl position', details: 'sweat, schoolgirl' }), { act: 'sex, vaginal', position: 'cowgirl position', details: 'sweat' });
  assert.equal(cleanSex({ act: 'rape' }), null);
  assert.equal(pairingTag(['girl', 'boy']), 'hetero'); assert.equal(pairingTag(['girl', 'girl']), 'yuri');
  const plan = cleanPlan({ people: [{ name: 'Mindy', dress: 'nude', action: { tag: 'sex', role: 'target', with: 'Theo' } }, { name: 'Theo', dress: 'nude', action: { tag: 'sex', role: 'source', with: 'Mindy' } }],
    sex: { act: 'sex, vaginal', position: 'missionary', details: 'sweat, on bed' } }, ['Mindy Knowles', 'Theo Park']);
  const looks = { 'Mindy Knowles': '1girl, blonde hair, pink hoodie', 'Theo Park': '1boy, black hair, hoodie' };
  const out = planToPrompt(plan, looks, { nsfw: true });
  assert.match(out.base, /^1girl, 1boy, hetero, sex, vaginal, missionary, sweat, on bed/);
  assert.ok(out.chars.every((c) => /completely nude/.test(c.caption) && !/hoodie/.test(c.caption)));
  assert.ok(out.chars.some((c) => /source#sex/.test(c.caption)) && out.chars.some((c) => /target#sex/.test(c.caption)));
  assert.ok(!/vaginal|missionary/.test(planToPrompt(plan, looks, { nsfw: false }).base), 'no sex tags without explicit pictures');
  // the image function drops them when anyone shown isn't a confirmed adult
  calls = [];
  globalThis.planJson = { moment: 'x', people: [{ name: 'Mindy Knowles', dress: 'nude' }, { name: 'Theo Park', dress: 'nude' }], sex: { act: 'sex', position: 'missionary' } };
  const r = await image(req('/api/image', 'good', { action: 'render', kind: 'scene', character: { name: 'Janice' }, nsfw: true, spicy: true, ages: { 'Mindy Knowles': 21, 'Theo Park': 16 },
    protagonist: 'Janice', cast: [{ name: 'Mindy Knowles', imagePrompt: looks['Mindy Knowles'] }, { name: 'Theo Park', imagePrompt: looks['Theo Park'] }] }));
  await r.json(); globalThis.planJson = null;
  const sent = calls.find((c) => /image\.novelai\.net/.test(c.url));
  assert.ok(sent, 'an image was requested');
  const input = JSON.parse(sent.opts.body).input;
  assert.match(input, /1girl, 1boy/); assert.ok(!/missionary|\bsex\b|nsfw/.test(input), input);
  calls = [];
  globalThis.planJson = { moment: 'x', people: [{ name: 'Mindy Knowles', dress: 'nude' }, { name: 'Theo Park', dress: 'nude' }], sex: { act: 'sex, vaginal', position: 'missionary' } };
  await (await image(req('/api/image', 'good', { action: 'render', kind: 'scene', character: { name: 'Janice' }, nsfw: true, spicy: true, ages: { 'Mindy Knowles': 21, 'Theo Park': 24 },
    protagonist: 'Janice', cast: [{ name: 'Mindy Knowles', imagePrompt: looks['Mindy Knowles'] }, { name: 'Theo Park', imagePrompt: looks['Theo Park'] }] }))).json();
  globalThis.planJson = null;
  const adultInput = JSON.parse(calls.find((c) => /image\.novelai\.net/.test(c.url)).opts.body).input;
  assert.match(adultInput, /^nsfw, 1girl, 1boy, nude, hetero, sex, vaginal, missionary/);
});

test('picture prompts: chosen 🔞 tags and extra tags are used; the full prompt can be edited — still adults-only', async () => {
  const { cleanPromptText } = await import('../netlify/lib/art.mjs');
  assert.equal(cleanPromptText('nsfw, nude, rain, schoolgirl, on bed', { explicit: true }), 'nsfw, nude, rain, on bed');
  assert.equal(cleanPromptText('nsfw, nude, rain, on bed', { explicit: false }), 'rain, on bed');
  const looks = { 'Mindy Knowles': '1girl, blonde hair', 'Theo Park': '1boy, black hair' };
  const cast = [{ name: 'Mindy Knowles', imagePrompt: looks['Mindy Knowles'] }, { name: 'Theo Park', imagePrompt: looks['Theo Park'] }];
  const plan = { moment: 'x', people: [{ name: 'Mindy Knowles', dress: 'nude' }, { name: 'Theo Park', dress: 'nude' }], sex: { act: 'sex', position: 'cowgirl position' }, extra: 'candlelight, from below' };
  const base = { action: 'build', kind: 'scene', character: { name: 'Janice' }, nsfw: true, spicy: true, protagonist: 'Janice', cast, plan };
  // build: returns the prompt without painting
  calls = [];
  let j = await (await image(req('/api/image', 'good', { ...base, ages: { 'Mindy Knowles': 21, 'Theo Park': 24 } }))).json();
  assert.match(j.prompt, /^nsfw, 1girl, 1boy, nude, hetero, sex, cowgirl position, uncensored, penis, pussy, motion lines, candlelight, from below/);
  assert.ok(!calls.some((c) => /image\.novelai\.net/.test(c.url)), 'build does not paint');
  // with a minor in the shot: no explicit tags, even typed ones
  j = await (await image(req('/api/image', 'good', { ...base, ages: { 'Mindy Knowles': 21, 'Theo Park': 16 }, plan: { ...plan, extra: 'nude, candlelight' } }))).json();
  assert.ok(!/nsfw|\bsex\b|cowgirl|nude/.test(j.prompt + JSON.stringify(j.characters)), j.prompt);
  assert.match(j.prompt, /candlelight/);
  // render with a hand-edited prompt
  calls = [];
  await (await image(req('/api/image', 'good', { ...base, action: 'render', ages: { 'Mindy Knowles': 21, 'Theo Park': 24 },
    edited: { base: 'nsfw, 1girl, 1boy, hetero, sex, spooning, moonlight, masterpiece', characters: [{ name: 'Mindy Knowles', caption: 'girl, blonde hair, nude, smiling' }] } }))).json();
  const body = JSON.parse(calls.find((c) => /image\.novelai\.net/.test(c.url)).opts.body);
  assert.equal(body.input, 'nsfw, 1girl, 1boy, hetero, sex, spooning, moonlight, masterpiece');
  assert.ok(body.parameters?.characterPrompts?.some?.((c) => c.prompt === 'girl, blonde hair, nude, smiling') || JSON.stringify(body).includes('girl, blonde hair, nude, smiling'));
  // the same edit with a minor in the shot gets cleaned
  calls = [];
  await (await image(req('/api/image', 'good', { ...base, action: 'render', ages: { 'Mindy Knowles': 21, 'Theo Park': 16 },
    edited: { base: 'nsfw, 1girl, 1boy, sex, moonlight', characters: [{ name: 'Theo Park', caption: 'boy, nude' }] } }))).json();
  const safe = JSON.parse(calls.find((c) => /image\.novelai\.net/.test(c.url)).opts.body);
  assert.equal(safe.input, '1girl, 1boy, moonlight'); assert.ok(!JSON.stringify(safe).includes('boy, nude'));
});

test('guide tags: the presets and camera tags from the guides are accepted and land in the prompt', async () => {
  const { SEX_PRESETS, cleanSex, cleanPlan, planToPrompt } = await import('../netlify/lib/art.mjs');
  for (const [name, pr] of Object.entries(SEX_PRESETS)) {
    const c = cleanSex(pr);
    for (const k of ['act', 'position', 'details']) assert.equal(c[k].split(', ').filter(Boolean).length, pr[k].split(', ').filter(Boolean).length, `${name}.${k} keeps every tag`);
  }
  const plan = cleanPlan({ people: [{ name: 'A', dress: 'nude' }, { name: 'B', dress: 'nude' }], sex: { ...SEX_PRESETS.Cowgirl, camera: 'from below, dynamic angle' } }, ['A', 'B']);
  const out = planToPrompt(plan, { A: '1girl, red hair', B: '1boy, black hair' }, { nsfw: true });
  assert.match(out.base, /^1girl, 1boy, hetero, sex, penis in vagina, cowgirl position, girl on top, straddling, sweating, excited, from below, dynamic angle/);
});

test('explicit pictures in an intimate moment: the planner is pushed to draw it, with a fallback if it plays safe; missing ages are named', async () => {
  const looks = { 'Mindy Knowles': '1girl, blonde hair, pink hoodie', 'Theo Park': '1boy, black hair' };
  const cast = [{ name: 'Mindy Knowles', imagePrompt: looks['Mindy Knowles'] }, { name: 'Theo Park', imagePrompt: looks['Theo Park'] }];
  globalThis.planJson = { moment: 'x', people: [{ name: 'Mindy Knowles', dress: 'dressed' }, { name: 'Theo Park', dress: 'dressed' }] }; // a "safe" plan
  calls = [];
  const j = await (await image(req('/api/image', 'good', { action: 'build', kind: 'scene', character: { name: 'Janice' }, nsfw: true, spicy: true, intimate: true, stage: 'heated',
    ages: { 'Mindy Knowles': 21, 'Theo Park': 24 }, protagonist: 'Janice', cast, text: 'They fall into bed together.' }))).json();
  assert.match(j.prompt, /^nsfw, 1girl, 1boy, nude, hetero, sex/);
  assert.ok(j.characters.every((c) => /completely nude/.test(c.caption) && !/hoodie/.test(c.caption)), JSON.stringify(j.characters));
  const planCall = calls.filter((c) => c.url.includes('chat')).map((c) => JSON.parse(c.opts.body).messages.map((m) => m.content).join('\n')).find((m) => /storyboard/.test(m));
  assert.match(planCall, /do not tone them down/); assert.match(planCall, /draw it explicitly/);
  const r = await (await image(req('/api/image', 'good', { action: 'render', kind: 'scene', character: { name: 'Janice' }, nsfw: true, spicy: true, intimate: true, stage: 'heated',
    ages: { 'Mindy Knowles': 21 }, protagonist: 'Janice', cast }))).json();
  globalThis.planJson = null;
  assert.deepEqual(r.notAdult, ['Theo Park']); assert.equal(r.nsfw, false);
});

test('story quality: chapters for the Chronicle, key moments on the timeline, narrator styles', async () => {
  const { default: chapter, cleanChapter } = await import('../netlify/functions/chapter.mjs');
  assert.deepEqual(cleanChapter({ title: 'Rain', summary: 'S.', moments: [{ name: 'mindy', moment: 'First kiss in the rain.' }, { name: 'Nobody', moment: 'x y z w' }] }, ['Mindy Knowles']),
    { title: 'Rain', summary: 'S.', moments: [{ name: 'Mindy Knowles', text: 'First kiss in the rain.' }] });
  globalThis.profileReply = null;
  const real = globalThis.fetch; const sent = [];
  globalThis.fetch = async (url, opts = {}) => {
    if (String(url).includes('/auth/v1/user')) return new Response(JSON.stringify({ id: 'u1' }));
    sent.push(JSON.parse(opts.body));
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ title: 'Office Hours', summary: 'You met the class.', moments: [{ name: 'Mindy Knowles', moment: 'She trusted you with her secret.' }] }) } }] }), { headers: { 'content-type': 'application/json' } });
  };
  try {
    const j = await (await chapter(req('/api/chapter', 'good', { passages: ['A.', '> Janice: hi', 'B.'], number: 3, protagonist: 'Janice', cast: ['Mindy Knowles'] }))).json();
    assert.equal(j.title, 'Office Hours'); assert.equal(j.moments[0].name, 'Mindy Knowles');
    assert.match(sent[0].messages[1].content, /Chapter 3:\nA\.\n\n> Janice: hi\n\nB\./);
  } finally { globalThis.fetch = real; }
  const { buildSystem, STYLES } = await import('../netlify/lib/game.mjs');
  const sys = buildSystem({ character: { name: 'J' }, lore: [{ name: 'Mindy', npc: 'Mindy Knowles', text: 'x', moments: ['First kiss in the rain.'] }] });
  assert.match(sys, /Key moments with the protagonist so far: First kiss in the rain\./);
  scripted = 'Rain.'; calls = [];
  await readEvents(await turn(req('/api/turn', 'good', { mode: 'continue', character: { name: 'J' }, lore: [], surpriseChance: 0, event: null, style: 'noir' })));
  assert.match(JSON.parse(calls.find((c) => c.url.includes('chat')).opts.body).messages.at(-1).content, new RegExp(STYLES.noir.slice(0, 20)));
});

test('scene painting: the artist summarises the frame first, gaze is kept, and pictures are anime-styled (style is selectable)', async () => {
  const { cleanPlan, planToPrompt } = await import('../netlify/lib/art.mjs');
  const plan = cleanPlan({ summary: 'A rainy quad at dusk. Mindy grips your wrist.', people: [{ name: 'Mindy', gaze: 'looking at another', pose: 'leaning forward' }] }, ['Mindy Knowles']);
  assert.equal(plan.summary, 'A rainy quad at dusk. Mindy grips your wrist.');
  assert.match(planToPrompt(plan, { 'Mindy Knowles': '1girl, blonde hair' }).chars[0].caption, /looking at another, 1.15::leaning forward::/);
  globalThis.planJson = { summary: 'x', moment: 'x', setting: 'quad, rain', people: [{ name: 'Mindy Knowles', position: 'left' }] };
  calls = [];
  await (await image(req('/api/image', 'good', { action: 'render', kind: 'scene', character: { name: 'Janice' }, cast: [{ name: 'Mindy Knowles', imagePrompt: '1girl, blonde hair' }], text: 'Rain.' }))).json();
  let body = JSON.parse(calls.find((c) => /image\.novelai\.net/.test(c.url)).opts.body);
  assert.match(body.input, /anime coloring, cel shading, official art/); assert.match(body.parameters.negative_prompt, /photorealistic/);
  calls = [];
  await (await image(req('/api/image', 'good', { action: 'render', kind: 'scene', artStyle: 'manga', character: { name: 'Janice' }, cast: [{ name: 'Mindy Knowles', imagePrompt: '1girl, blonde hair' }], text: 'Rain.' }))).json();
  globalThis.planJson = null;
  body = JSON.parse(calls.find((c) => /image\.novelai\.net/.test(c.url)).opts.body);
  assert.match(body.input, /manga, monochrome/);
});

test('traits: judged after every action, even alone; the judge beats keywords; the fallback never bumps a random trait', async () => {
  const traits = [{ name: 'Courage', value: 10, keywords: ['fight'] }, { name: 'Charm', value: 10, keywords: [] }, { name: 'Confidence', value: 10, keywords: [] }];
  globalThis.ledgerReply = { here: [], entered: [], left: [], new: [], traits: { Confidence: 1 } };
  scripted = 'You stride across the empty hall and push the doors open.'; calls = [];
  let ev = await readEvents(await turn(req('/api/turn', 'good', { mode: 'act', input: '> You stride in like you own the place.', character: { name: 'J' }, lore: [], traits, cast: [], surpriseChance: 0, event: null })));
  assert.deepEqual(ev.at(-1).traitChanges, { Confidence: 1 }, 'a solo action is judged');
  const sys = calls.filter((c) => c.url.includes('chat')).map((c) => JSON.parse(c.opts.body).messages[0].content).find((m) => /cast list/.test(m));
  assert.match(sys, /"traits": \{"TraitName": delta\}/); assert.ok(!/"npc": \{"Name"/.test(sys), 'no character part when nobody else is involved');
  // keyword says Courage, judge says Confidence: the judge wins
  calls = [];
  ev = await readEvents(await turn(req('/api/turn', 'good', { mode: 'act', input: '> You fight the urge to run and walk in.', character: { name: 'J' }, lore: [], traits, cast: [], surpriseChance: 0, event: null })));
  assert.deepEqual(ev.at(-1).traitChanges, { Confidence: 1 });
  globalThis.ledgerReply = null;
  const { fallbackChanges } = await import('../netlify/lib/game.mjs');
  assert.deepEqual(fallbackChanges({ input: 'You look around.', traits, needTrait: true }).traitChanges, {}, 'no random first-trait bump');
  assert.deepEqual(fallbackChanges({ input: 'You fight back.', traits, needTrait: true }).traitChanges, { Courage: 1 });
});

test('other characters: judged when you only say "her", and on Continue passages (only when their feelings shift)', async () => {
  const traits = [{ name: 'Charm', value: 10, keywords: [] }];
  const lore = [{ name: 'Mindy Knowles (character)', npc: 'Mindy Knowles', text: 'x', present: true, stats: { trust: 5, affection: 5 } }];
  const cast = [{ name: 'Mindy Knowles', present: true }];
  globalThis.ledgerReply = { here: ['Mindy Knowles'], entered: [], left: [], new: [], traits: { Charm: 1 }, npc: { 'Mindy Knowles': { affection: 1 } } };
  try {
    scripted = 'She melts against you, smiling.'; calls = [];
    let ev = await readEvents(await turn(req('/api/turn', 'good', { mode: 'act', input: '> You kiss her softly.', character: { name: 'J' }, lore, traits, cast, surpriseChance: 0, event: null })));
    assert.deepEqual(ev.at(-1).npcChanges, { 'Mindy Knowles': { affection: 1 } }, '"her" with one person here means her');
    scripted = 'Mindy laughs and squeezes your hand.'; calls = [];
    ev = await readEvents(await turn(req('/api/turn', 'good', { mode: 'continue', character: { name: 'J' }, lore, traits, cast, surpriseChance: 0, event: null })));
    assert.deepEqual(ev.at(-1).npcChanges, { 'Mindy Knowles': { affection: 1 } }, 'Continue passages count too');
    assert.deepEqual(ev.at(-1).traitChanges, {}, 'your traits only move on your own actions');
    const sys = calls.filter((c) => c.url.includes('chat')).map((c) => JSON.parse(c.opts.body).messages[0].content).find((m) => /cast list/.test(m));
    assert.match(sys, /only for those of these characters whose feelings clearly shift/);
    // judge says nothing on a Continue → no made-up change
    globalThis.ledgerReply = { here: ['Mindy Knowles'], entered: [], left: [], new: [] }; calls = [];
    ev = await readEvents(await turn(req('/api/turn', 'good', { mode: 'continue', character: { name: 'J' }, lore, traits, cast, surpriseChance: 0, event: null })));
    assert.deepEqual(ev.at(-1).npcChanges, {});
  } finally { globalThis.ledgerReply = null; }
});

test('naked stays naked: an undressed outfit note overrides a planner that forgot (adults only)', async () => {
  const { dressFromOutfit } = await import('../netlify/functions/image.mjs');
  assert.equal(dressFromOutfit('nude'), 'nude'); assert.equal(dressFromOutfit('towel'), 'towel'); assert.equal(dressFromOutfit('under the sheets'), 'covered'); assert.equal(dressFromOutfit('lingerie'), 'underwear'); assert.equal(dressFromOutfit('red dress'), null);
  globalThis.planJson = { moment: 'x', people: [{ name: 'Mindy Knowles', dress: 'dressed', clothing: 'pink hoodie' }, { name: 'Theo Park', dress: 'dressed' }] };
  try {
    const cast = [{ name: 'Mindy Knowles', imagePrompt: '1girl, blonde hair, pink hoodie', outfit: 'nude' }, { name: 'Theo Park', imagePrompt: '1boy, school uniform', outfit: 'nude' }];
    const j = await (await image(req('/api/image', 'good', { action: 'build', kind: 'scene', character: { name: 'Janice' }, nsfw: true, spicy: true, protagonist: 'Janice',
      ages: { 'Mindy Knowles': 21, 'Theo Park': 16 }, cast }))).json();
    const mindy = j.characters.find((c) => /blonde/.test(c.caption)), theo = j.characters.find((c) => /1boy|boy,/.test(c.caption));
    assert.ok(!/hoodie/.test(mindy.caption), mindy.caption);
    assert.ok(/school uniform/.test(theo.caption) && !/nude/.test(theo.caption), 'a minor is never undressed');
  } finally { globalThis.planJson = null; }
});

test('explicit pictures are uncensored and anatomical (adults with explicit on only); motion for sex; never otherwise', async () => {
  const { dressTags, cleanPlan, planToPrompt } = await import('../netlify/lib/art.mjs');
  assert.equal(dressTags('nude', { explicit: true, sex: 'girl' }), 'completely nude, nude, nipples, pussy');
  assert.equal(dressTags('nude', { explicit: true, sex: 'boy' }), 'completely nude, nude, penis');
  assert.equal(dressTags('topless', { explicit: true, sex: 'girl' }), 'topless, nipples');
  assert.ok(!/nipples|pussy|penis/.test(dressTags('nude', { explicit: false, sex: 'girl' })));
  const plan = cleanPlan({ people: [{ name: 'A', dress: 'nude' }, { name: 'B', dress: 'nude' }], sex: { act: 'sex, vaginal', position: 'missionary', details: 'bouncing breasts, motion blur' } }, ['A', 'B']);
  const out = planToPrompt(plan, { A: '1girl, red hair', B: '1boy, black hair' }, { nsfw: true });
  assert.match(out.base, /uncensored, penis, pussy, motion lines/); assert.match(out.base, /bouncing breasts, motion blur/);
  assert.ok(!/uncensored|penis|pussy/.test(planToPrompt(plan, { A: '1girl, red hair', B: '1boy, black hair' }, { nsfw: false }).base + JSON.stringify(planToPrompt(plan, { A: '1girl', B: '1boy' }, { nsfw: false }).chars)));
});

test('wardrobe: the cast check reports outfits; a known outfit replaces the usual clothes in pictures (never both)', async () => {
  const { sanitizeLedger } = await import('../netlify/lib/game.mjs');
  const cast = [{ name: 'Mindy Knowles', present: true }, { name: 'Bianca Ruiz', present: true }];
  const l = sanitizeLedger({ here: ['Mindy Knowles'], wearing: { you: 'grey hoodie, jeans', Mindy: 'red sundress, sandals', Bianca: 'unchanged', Nobody: 'hat' } }, { cast, protagonist: 'Janice' });
  assert.deepEqual(l.wearing, { __you__: 'grey hoodie, jeans', 'Mindy Knowles': 'red sundress, sandals' });
  const { wearOutfit } = await import('../netlify/functions/image.mjs');
  assert.equal(wearOutfit('1girl, blonde hair, blue eyes, pink hoodie, denim shorts, sneakers, glasses', 'red sundress, sandals'), '1girl, blonde hair, blue eyes, glasses, red sundress, sandals');
  assert.equal(wearOutfit('1girl, pink hoodie', 'nude'), '1girl, pink hoodie', 'nude is handled by the state of dress');
  globalThis.planJson = { moment: 'x', people: [{ name: 'Mindy Knowles', dress: 'dressed', clothing: 'school uniform' }, { name: 'Janice', dress: 'dressed' }] };
  try {
    const j = await (await image(req('/api/image', 'good', { action: 'build', kind: 'scene', character: { name: 'Janice', outfit: 'black leather jacket, ripped jeans' },
      looks: { Janice: '1girl, short black hair, white t-shirt, skirt' }, cast: [{ name: 'Mindy Knowles', imagePrompt: '1girl, blonde hair, pink hoodie, denim shorts', outfit: 'red sundress, sandals' }] }))).json();
    const all = JSON.stringify(j.characters);
    assert.ok(!/pink hoodie|denim shorts|school uniform|white t-shirt|skirt\b/.test(all), all);
    assert.match(all, /red sundress, sandals/); assert.match(all, /black leather jacket, ripped jeans/);
  } finally { globalThis.planJson = null; }
});

test('place: same place keeps its scenery tags and seed; a move or no memory starts fresh; a kept place always wins', async () => {
  const { keepPlace } = await import('../netlify/functions/image.mjs');
  assert.equal(keepPlace({ setting: 'bedroom, night, rain' }, { setting: 'bedroom, fairy lights, white sheets' }).setting, 'bedroom, fairy lights, white sheets, night, rain');
  assert.equal(keepPlace({ setting: 'beach, sunset', moved: true }, { setting: 'bedroom, fairy lights' }).setting, 'beach, sunset');
  assert.equal(keepPlace({ setting: 'beach, sunset', moved: true }, { setting: 'bedroom, fairy lights', locked: true }).setting, 'bedroom, fairy lights');
  calls.length = 0;
  const plan = { moment: 'x', setting: 'kitchen', people: [{ name: 'Ash', dress: 'dressed' }] };
  const res = await image(req('/api/image', 'good', { action: 'render', kind: 'scene', plan, character: { name: 'Ash' }, looks: { Ash: 'girl, silver hair' },
    scene: { setting: 'cozy kitchen, wooden table, morning light', seed: 12345 } }));
  assert.equal(res.status, 200);
  const p = JSON.parse(calls.find((c) => c.url.includes('generate-image')).opts.body);
  assert.equal(p.parameters.seed, 12345);
  assert.match(p.input, /cozy kitchen, wooden table, morning light, kitchen/);
});

test('bubbles: the picture plan names who said each line, only people in the picture, last two lines', async () => {
  const { cleanPlan } = await import('../netlify/lib/art.mjs');
  const p = cleanPlan({ people: [{ name: 'Mindy' }, { name: 'Janice' }], lines: [
    { who: 'mindy', text: '"Stay with me."', how: 'whisper' }, { who: 'Bob', text: 'hi' }, { who: 'Janice', text: 'Okay.', how: 'odd' }, { who: 'Janice', text: 'GET OUT!', how: 'shout' } ] }, ['Mindy Knowles', 'Janice']);
  assert.deepEqual(p.lines, [{ who: 'Janice', text: 'Okay.', how: 'talk' }, { who: 'Janice', text: 'GET OUT!', how: 'shout' }]);
});

test('faces: expressions lead each caption (weighted), saved looks lose baked-in smiles, tears allowed only outside sexual scenes', async () => {
  const { cleanPlan, planToPrompt } = await import('../netlify/lib/art.mjs');
  const sad = cleanPlan({ people: [{ name: 'Mindy', expression: 'teary eyes, tears, frown, trembling lips', pose: 'hand on own chest, looking down' }], motion: 'wind, floating hair' }, ['Mindy Knowles']);
  assert.equal(sad.people[0].expression, 'teary eyes, tears, frown, trembling lips');
  const pr = planToPrompt(sad, { 'Mindy Knowles': '1girl, blonde hair, smile, blush, blue eyes' });
  assert.equal(pr.chars[0].caption, 'girl, blonde hair, blue eyes, 1.3::teary eyes, tears, frown, trembling lips::, 1.15::hand on own chest, looking down::');
  assert.match(pr.base, /wind, floating hair/);
  const intimate = cleanPlan({ people: [{ name: 'Mindy', dress: 'nude', expression: 'blush, tears, crying, parted lips' }] }, ['Mindy Knowles']);
  assert.equal(intimate.people[0].expression, 'blush, parted lips');
});

test('wardrobe: the cast check sees who is on record as undressed and is told to put them back in clothes when the story moves on', async () => {
  const { ledgerMessages } = await import('../netlify/lib/game.mjs');
  const m = ledgerMessages({ protagonist: 'Janice', heroOutfit: 'towel', cast: [{ name: 'Mindy Knowles', present: true, outfit: 'nude' }], passage: 'The next morning, at school…' });
  assert.match(m[1].content, /Mindy Knowles \(in the scene\) — wearing on record: nude/);
  assert.match(m[1].content, /protagonist's clothes on record: towel/);
  assert.match(m[0].content, /new day/); assert.match(m[0].content, /naked blade/);
});

test('edge: malformed traits/history never crash a turn; an empty narrator reply is a retryable error, not a blank passage', async () => {
  scripted = 'Something happens.';
  for (const body of [{ mode: 'act', input: '> I wave.', traits: 'Courage' }, { mode: 'act', input: '> I wave.', traits: [null, { name: 5 }, { name: 'Wit', value: 'x' }], history: [null, 5, { role: 'x' }, { role: 'user', text: 7 }] }]) {
    const r = await turn(req('/api/turn', 'good', body));
    assert.equal(r.status, 200);
    assert.equal((await readEvents(r)).at(-1).type, 'done');
  }
  for (const text of ['', '[[TRAITS: Courage +1]]']) {
    scripted = text;
    const ev = await readEvents(await turn(req('/api/turn', 'good', { mode: 'act', input: '> I knock.', traits })));
    assert.equal(ev.at(-1).type, 'error'); assert.match(ev.at(-1).error, /Retry/);
  }
});

test('edge: a vague outfit note never strips clothes; an unreadable picture plan still draws the protagonist', async () => {
  const { wearOutfit } = await import('../netlify/functions/image.mjs');
  assert.equal(wearOutfit('1girl, blonde hair, pink hoodie', 'same as before'), '1girl, blonde hair, pink hoodie');
  assert.equal(wearOutfit('1girl, blonde hair, pink hoodie', 'her usual'), '1girl, blonde hair, pink hoodie');
  const { sanitizeLedger } = await import('../netlify/lib/game.mjs');
  assert.equal(sanitizeLedger({ wearing: { Mindy: 'same as before', you: 'her usual clothes' } }, { cast: [{ name: 'Mindy Knowles' }], protagonist: 'Janice' }).wearing, undefined);
  globalThis.planJson = null; // the mock planner answers with plain tags, not JSON
  const j = await (await image(req('/api/image', 'good', { action: 'build', kind: 'scene', text: 'x', character: { name: 'Janice' }, looks: { Janice: '1girl, red hair' } }))).json();
  assert.deepEqual(j.characters.map((c) => c.name), ['Janice']);
});

test('edge: the story jumps the NovelAI queue ahead of picture planning', async () => {
  const { naiChat } = await import('../netlify/lib/common.mjs');
  const order = [];
  const saved = globalThis.fetch;
  globalThis.fetch = async (url, opts) => { const t = JSON.parse(opts.body).tag; await new Promise((r) => setTimeout(r, 20)); order.push(t); return new Response('{"choices":[{"message":{"content":"x"}}]}', { headers: { 'content-type': 'application/json' } }); };
  try {
    const call = (tag, priority) => naiChat({ method: 'POST', body: JSON.stringify({ tag, stream: true }) }, { priority });
    await Promise.all([call('first', 1), call('picture', 0), call('picture2', 0), call('story', 3), call('ledger', 2)]);
  } finally { globalThis.fetch = saved; }
  assert.deepEqual(order, ['first', 'story', 'ledger', 'picture', 'picture2']);
});

test('edge: a picture you asked for goes right behind the story; an automatic one waits for texts but not for background jobs', async () => {
  const { naiChat } = await import('../netlify/lib/common.mjs');
  const { default: profile } = await import('../netlify/functions/profile.mjs');
  const order = [], saved = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    if (!/chat\/completions/.test(String(url))) return saved(url, opts);
    const b = JSON.parse(opts.body), said = JSON.stringify(b.messages || '');
    await new Promise((r) => setTimeout(r, b.tag === 'first' ? 250 : 10));
    order.push(b.tag || (said.match(/PIC-\w+/) || [])[0] || 'personality');
    return new Response('{"choices":[{"message":{"content":"{}"}}]}', { headers: { 'content-type': 'application/json' } });
  };
  try {
    const call = (tag, priority) => naiChat({ method: 'POST', body: JSON.stringify({ tag, stream: true }) }, { priority });
    const pic = (name, when) => image(req('/api/image', 'good', { action: 'tags', when, character: { name } }));
    await Promise.all([call('first', 1),
      profile(req('/api/profile', 'good', { action: 'rate', later: true, traits: [{ name: 'Wit' }], characters: [{ name: 'Mindy', summary: 'x' }] })),
      pic('PIC-old'), pic('PIC-auto', 'auto'), pic('PIC-asked', 'asked'), call('text', 2), call('check'), call('story', 3)]);
  } finally { globalThis.fetch = saved; }
  assert.deepEqual(order.slice(0, 6), ['first', 'story', 'PIC-asked', 'text', 'check', 'PIC-auto']);
  assert.ok(order.indexOf('personality') > 5 && order.indexOf('PIC-old') > 5);
});

test('pictures: quick planning says things once and still fills in the caption and sentence; detailed is asked for as before; 18+ rules are in both', async () => {
  const { fullPlan, shortPlan } = await import('../netlify/functions/image.mjs');
  const { cleanPlan } = await import('../netlify/lib/art.mjs');
  const p = fullPlan(cleanPlan({ summary: 'Mindy leans over the desk and grabs your wrist. The office is dark, lit by one lamp.', people: [{ name: 'Mindy' }] }, ['Mindy']));
  assert.equal(p.moment, 'Mindy leans over the desk and grabs your wrist.'); assert.equal(p.natural, 'Mindy leans over the desk and grabs your wrist. The office is dark, lit by one lamp.');
  const short = shortPlan(p); assert.ok(!('moment' in short) && !('natural' in short)); assert.deepEqual(fullPlan(short), p);
  const long = { summary: 'A. B.', moment: 'its own words', natural: 'more words' }; assert.deepEqual(shortPlan(long), long); assert.deepEqual(fullPlan(long), long);
  // something taken out of the summary doesn't come back through the filled-in fields
  const out = fullPlan(cleanPlan({ summary: 'A child stands here, loli.', people: [{ name: 'Mindy' }] }, ['Mindy'])); assert.ok(!/loli/.test(JSON.stringify(out)));
  const saved = globalThis.fetch, asked = [];
  globalThis.fetch = async (u, o) => { if (!/chat\/completions/.test(String(u))) return saved(u, o); asked.push(JSON.parse(o.body).messages.map((m) => m.content).join('\n'));
    return new Response(JSON.stringify({ choices: [{ message: { content: '{"summary":"She waves. It rains.","people":[{"name":"Mindy","dress":"dressed"}]}' } }] }), { headers: { 'content-type': 'application/json' } }); };
  let quick, pov;
  try {
    const body = { action: 'plan', nsfw: true, character: { name: 'Janice' }, protagonist: 'Janice', protagonistAge: 30, ages: { Mindy: 30, Tim: 15 }, cast: [{ name: 'Mindy' }, { name: 'Tim' }], text: 'x' };
    await image(req('/api/image', 'good', body));
    quick = await (await image(req('/api/image', 'good', { ...body, quick: true }))).json();
    await image(req('/api/image', 'good', { ...body, pov: true, quick: true })); pov = asked.at(-1);
  } finally { globalThis.fetch = saved; }
  assert.match(asked[0], /"natural": "one plain sentence/); assert.match(asked[0], /3-5 concrete, visual sentences/);
  assert.doesNotMatch(asked[1], /"natural"/); assert.match(asked[1], /under 45 words/);
  for (const x of asked.slice(0, 2)) { assert.match(x, /Only these people may be shown undressed or intimate: Janice, Mindy/); assert.match(x, /everyone else stays fully clothed and non-sexual/); assert.match(x, /State of dress/); }
  assert.match(pov, /"natural": "one plain sentence/); // photos through your eyes: always the full plan
  assert.equal(quick.plan.moment, 'She waves.'); assert.equal(quick.plan.natural, 'She waves. It rains.');
});

test('pictures: the app is told when a shot is waiting, when NovelAI is busy, and when it is being planned', async () => {
  const { naiChat } = await import('../netlify/lib/common.mjs');
  const saved = globalThis.fetch; let first = true, tries = 0;
  globalThis.fetch = async (u, o) => { if (!/chat\/completions/.test(String(u))) return saved(u, o);
    if (first) { first = false; await new Promise((r) => setTimeout(r, 200)); return new Response('{"choices":[{"message":{"content":"x"}}]}', { headers: { 'content-type': 'application/json' } }); }
    if (!tries++) return new Response('Concurrent generation is locked', { status: 429 });
    return new Response(JSON.stringify({ choices: [{ message: { content: '{"summary":"She waves.","people":[{"name":"Janice"}]}' } }] }), { headers: { 'content-type': 'application/json' } }); };
  const ask = (token) => { const r = req('/api/image', token, { action: 'plan', when: 'asked', character: { name: 'Janice' }, text: 'x' }); r.headers.set('accept', 'text/event-stream'); return image(r); };
  const read = async (r) => (await r.text()).split('\n\n').filter(Boolean).map((l) => JSON.parse(l.slice(6)));
  let got;
  try { const other = naiChat({ method: 'POST', body: '{"stream":true}' }, {}); got = await read(await ask('good')); await other; } finally { globalThis.fetch = saved; }
  assert.deepEqual(got.map((x) => x.step || 'done'), ['sent', 'wait', 'plan', 'busy', 'plan', 'done']);
  assert.equal(got.at(-1).status, 200); assert.equal(got.at(-1).body.plan.people[0].name, 'Janice');
  const no = await read(await ask('bad')); assert.equal(no.at(-1).status, 401); assert.ok(!no.at(-1).body.plan);
});

test('chapters: a planned mini-arc (goal, events that build, an open climax), guided in secret, ticked off as it happens', async () => {
  const { default: chapter, cleanPlan } = await import('../netlify/functions/chapter.mjs');
  globalThis.chapterPlanReply = { arc: 'Find out who framed your father.', title: 'Cold Ledger', goal: 'Get into the bank archive tonight', stakes: 'The evidence is shredded at dawn',
    beats: [{ kind: 'setup', text: 'Mindy offers a key card — if you cover her shift.' }, { kind: 'complication', text: 'A guard who knows your face starts the night shift early.' }, { kind: 'turn', text: 'The archive file has already been pulled — by Mindy\'s mother.' }, 'x'],
    climax: 'Cornered in the archive with the file in reach and footsteps coming.' };
  const r = await chapter(req('/api/chapter', 'good', { action: 'plan', number: 3, protagonist: 'Janice', genre: 'noir', chapters: [{ n: 1, title: 'A', summary: 'a' }, { n: 2, title: 'B', summary: 'b' }], lastOutcome: 'You lost the ledger.', cast: [{ name: 'Mindy Knowles', summary: 'a clerk' }] }));
  const { plan } = await r.json();
  assert.equal(plan.n, 3); assert.equal(plan.beats.length, 3); assert.ok(plan.beats.every((b) => b.done === false)); assert.equal(plan.arc, 'Find out who framed your father.');
  const asked = globalThis.planAsked.map((m) => m.content).join('\n');
  assert.match(asked, /BECAUSE OF what came before/); assert.match(asked, /Tension comes in WAVES/); assert.doesNotMatch(asked, /a little bigger/); assert.match(asked, /never the protagonist's choices/); assert.match(asked, /How the last chapter ended: You lost the ledger/);
  assert.equal(cleanPlan({ beats: [] }), null);
  // the narrator gets it privately, with the next event marked
  const { chapterGuide } = await import('../netlify/lib/game.mjs');
  const g = chapterGuide({ ...plan, beats: plan.beats.map((b, i) => ({ ...b, done: i === 0 })) });
  assert.match(g, /PRIVATE/); assert.match(g, /✓ happened: Mindy offers/); assert.match(g, /→ NEXT: A guard/); assert.match(g, /never by taking control of the protagonist/);
  assert.match(chapterGuide({ ...plan, beats: plan.beats.map((b) => ({ ...b, done: true })) }), /bring the chapter to its mini-climax now/);
  // a turn sends the guide to the narrator and asks the bookkeeper which events happened
  scripted = 'The guard looks up.'; calls = [];
  globalThis.ledgerReply = { here: [], beats: [1, 9, 'x'], climax: false };
  const ev = await readEvents(await turn(req('/api/turn', 'good', { mode: 'act', input: '> I walk in.', traits, cast: [{ name: 'Mindy Knowles', present: true }], chapterPlan: { ...plan, beats: plan.beats.map((b, i) => ({ ...b, done: i === 0 })) } })));
  globalThis.ledgerReply = null;
  const narr = JSON.parse(calls.find((c) => c.url.includes('chat/completions') && JSON.parse(c.opts.body).stream).opts.body).messages;
  assert.ok(narr.some((m) => m.role === 'system' && /Chapter plan — PRIVATE/.test(m.content)));
  assert.match(globalThis.ledgerAsked[1].content, /Planned events still to happen:\n1\. A guard/);
  assert.deepEqual(ev.at(-1).cast.beatsDone, [1]);
});

test('surprises: fitted to the scene, tied to the chapter goal, no cheerful bonus at the climax, and the label says what really happened', async (t) => {
  const { storyEvent, ledgerMessages, sanitizeLedger } = await import('../netlify/lib/game.mjs');
  const plan = { goal: 'Get into the archive before dawn', beats: [{ text: 'a', done: true }] };
  const lore = [{ name: 'Storyline', text: '- A later twist that must not come early\n- Another later twist' }];
  const labels = new Set();
  for (let i = 1; i <= 40; i++) { const ev = storyEvent({ cast: [], lore, plan }, (n) => ((i * 7) % n) + 1); labels.add(ev.label); assert.ok(!/later twist/.test(ev.detail)); }
  assert.ok(labels.has('Things get harder'));
  const m = ledgerMessages({ protagonist: 'Janice', cast: [], passage: 'x', surprise: 'Grace turns up unexpectedly' });
  assert.match(m[0].content, /what the planned surprise "Grace turns up unexpectedly" actually turned into/);
  assert.equal(sanitizeLedger({ surprise: '"Grace texts a warning"' }, { cast: [] }).surprise, 'Grace texts a warning');
  // at the chapter's climax no lucky charms pop up
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 5, 10, 12) }); // an ordinary day: holidays have their own little surprise (easterEgg)
  globalThis.extraEnv = { BONUS_CHANCE: '100', EVENT_CHANCE: '0' }; scripted = 'Footsteps.';
  try {
    const ev = await readEvents(await turn(req('/api/turn', 'good', { mode: 'act', input: '> I wait.', traits, chapterPlan: { goal: 'x', beats: [{ text: 'a b c d e f g', done: true }], climax: 'c' } })));
    assert.equal(ev[0].event, null);
  } finally { globalThis.extraEnv = null; }
});

test('story characters have the protagonist\'s traits: rated from who they are, changed by what they do, seen by the narrator', async () => {
  const { cleanRatings } = await import('../netlify/functions/profile.mjs');
  assert.deepEqual(cleanRatings({ characters: { mindy: { courage: 14, cunning: '6', Honor: 99 }, Nobody: { Courage: 3 } } }, ['Mindy Knowles'], ['Courage', 'Cunning', 'Honor', 'Wisdom']),
    { 'Mindy Knowles': { Courage: 14, Cunning: 6, Honor: 20, Wisdom: 10 } });
  const { sanitizeJudgement, buildSystem } = await import('../netlify/lib/game.mjs');
  const lore = [{ npc: 'Mindy Knowles', stats: { trust: 5 }, traits: { Courage: 12 } }];
  const jd = sanitizeJudgement({ traits: { Courage: 1 }, npc: { 'Mindy Knowles': { trust: 1 } }, npcTraits: { Mindy: { Greed: 2 }, 'Mindy Knowles': { greed: 1, Flying: 2 }, Ghost: { Courage: 1 } } }, traits, lore, ['Mindy Knowles']);
  assert.deepEqual(jd.npcTraitChanges, { 'Mindy Knowles': { Greed: 1 } });
  const sys = buildSystem({ character: { name: 'Janice' }, traits, lore: [{ name: 'Mindy Knowles', npc: 'Mindy Knowles', text: 'A clerk.', traits: { Courage: 12, Cunning: 6 } }] });
  assert.match(sys, /Their traits \(0-20, 10 = ordinary; write them true to these\): Courage 12, Cunning 6/);
});

test('author\'s note: the automatic character direction rides along with your own note', async () => {
  scripted = 'She smiles.'; calls = [];
  await readEvents(await turn(req('/api/turn', 'good', { mode: 'act', input: '> I wave.', traits, authorsNote: 'Dark and tense.', castNote: '- Mindy Knowles: A clerk. Traits that should show: strong Cunning (16).' })));
  const msgs = JSON.parse(calls.find((c) => c.url.includes('chat/completions') && JSON.parse(c.opts.body).stream).opts.body).messages;
  const note = msgs.find((m) => m.role === 'system' && m.content.startsWith("[Author's note"));
  assert.match(note.content, /Dark and tense\.\n\n- Mindy Knowles: A clerk\. Traits that should show: strong Cunning \(16\)\./);
});

test('author\'s note: the story note is tone only; each character gets their own note from their traits, profile and voice', async () => {
  const { default: profile } = await import('../netlify/functions/profile.mjs');
  await profile(req('/api/profile', 'good', { action: 'note', genre: 'campus drama', protagonist: 'Janice', characters: [{ name: 'Bianca Ruiz', about: 'Blunt.' }] }));
  assert.match(JSON.stringify(calls.at(-1).opts.body), /do NOT describe individual characters here/);
  await profile(req('/api/profile', 'good', { action: 'note', genre: 'campus drama', protagonist: 'Janice',
    character: { name: 'Bianca Ruiz', about: 'Blunt and protective.', traits: { Honesty: 16, Composure: 6 }, feelings: 'trust 2, hostility 7', speech: 'Touch her and you die.' } }));
  const asked = JSON.stringify(calls.at(-1).opts.body);
  assert.match(asked, /author's note for ONE character/); assert.match(asked, /Character: Bianca Ruiz/);
  assert.doesNotMatch(asked, /Honesty 16|Their traits/); assert.match(asked, /never mention traits, scores, numbers or stats/); assert.match(asked, /How they talk \(sample lines\): Touch her and you die\./);
  assert.doesNotMatch(asked, /Mindy/);
});

test('pictures, tuned for V4.5: official quality and negative presets, names become looks, no shoes in close shots, no repeats, tall for close shots, dressed people stay dressed', async () => {
  const looks = { Janice: '1girl, long wavy red hair, green eyes, black leather jacket, ankle boots', 'Mindy Knowles': '1girl, blonde hair, pink hoodie, white sneakers' };
  globalThis.planJson = { moment: 'Mindy hugs you in the rain', setting: 'street, rain, night', camera: 'cowboy shot', motion: 'rain', people: [{ name: 'Mindy', position: 'left', expression: 'happy, smile' }, { name: 'Janice', position: 'right' }] };
  calls = [];
  try {
    const r = await image(req('/api/image', 'good', { action: 'render', kind: 'scene', text: 'x', character: { name: 'Janice' }, looks, cast: [{ name: 'Mindy Knowles', imagePrompt: looks['Mindy Knowles'] }] }));
    assert.equal(r.status, 200);
    const p = JSON.parse(calls.find((c) => c.url.includes('generate-image')).opts.body);
    assert.match(p.input, /\. The blonde-haired woman hugs the red-haired woman in the rain, /);
    assert.equal((p.input.match(/\brain\b/g) || []).length, 2, 'setting "rain" once + the sentence');
    assert.match(p.input, /location, very aesthetic, masterpiece, no text$/);
    assert.match(p.parameters.negative_prompt, /very displeasing, .*multiple views, .*mismatched pupils, glowing eyes, bad anatomy/);
    assert.doesNotMatch(p.parameters.negative_prompt, /normal quality/);
    assert.deepEqual([p.parameters.width, p.parameters.height], [832, 1216], 'close two-shot is tall');
    const caps = p.parameters.v4_prompt.caption.char_captions.map((c) => c.char_caption).join(' | ');
    assert.doesNotMatch(caps, /sneakers|boots/);
  } finally { globalThis.planJson = null; }
  // explicit: the dressed one gets their own negative prompt
  globalThis.planJson = { moment: 'x', setting: 'bedroom', camera: 'full body', people: [{ name: 'Mindy', dress: 'nude' }, { name: 'Janice', dress: 'dressed' }, { name: 'Janice', dress: 'dressed' }] };
  calls = [];
  try {
    await image(req('/api/image', 'good', { action: 'render', kind: 'scene', text: 'x', nsfw: true, ages: { 'Mindy Knowles': 25 }, protagonist: 'Janice', protagonistAge: 30, character: { name: 'Janice' }, looks, cast: [{ name: 'Mindy Knowles', imagePrompt: looks['Mindy Knowles'] }] }));
    const p = JSON.parse(calls.find((c) => c.url.includes('generate-image')).opts.body);
    const ucs = p.parameters.characterPrompts.map((c) => c.uc);
    assert.match(ucs[0], /^clothes, clothing, shirt/); assert.match(ucs[1], /^nude, naked, topless/); // undressed: clothes kept off; dressed: stays dressed
    assert.equal(p.parameters.v4_negative_prompt.caption.char_captions[1].char_caption, ucs[1]);
    assert.deepEqual([p.parameters.width, p.parameters.height], [1216, 832], 'wide shot is wide');
  } finally { globalThis.planJson = null; }
  // manga keeps its screentones; very long prompts are trimmed to fit
  const { fitBudget } = await import('../netlify/functions/image.mjs');
  const chars = [{ caption: 'girl, ' + Array.from({ length: 300 }, (_, i) => `tag${i}`).join(', ') + ', 1.3::smile::' }];
  fitBudget('1girl, room. A long sentence here, style', chars);
  assert.ok(chars[0].caption.length / 3.2 < 480 && chars[0].caption.endsWith('1.3::smile::'));
});

test('scene record: the bookkeeper updates it from the current one, the narrator continues from it, pictures draw it', async () => {
  const { cleanState, sceneGuide } = await import('../netlify/lib/game.mjs');
  const cast = [{ name: 'Mindy Knowles', present: true, outfit: 'red sundress' }, { name: 'Bianca Ruiz', present: false }];
  assert.deepEqual(cleanState({ place: 'Mindy\'s dorm room', time: 'late night', mood: '', doing: { you: 'sitting on the bed', mindy: 'pouring wine, holding the bottle', Ghost: 'x' }, threads: ['the missing key', '', 'who called at midnight'] }, { cast, protagonist: 'Janice' }),
    { place: "Mindy's dorm room", time: 'late night', doing: { __you__: 'sitting on the bed', 'Mindy Knowles': 'pouring wine, holding the bottle' }, threads: ['the missing key', 'who called at midnight'] });
  const g = sceneGuide({ place: 'dorm room', time: 'late night', doing: { __you__: 'on the bed', 'Mindy Knowles': 'holding the bottle' }, threads: ['the missing key'] }, { cast, protagonist: 'Janice', heroOutfit: 'grey hoodie' });
  assert.match(g, /Place: dorm room · Time: late night/); assert.match(g, /- Janice \(the protagonist\) — wearing grey hoodie; on the bed/);
  assert.match(g, /- Mindy Knowles — wearing red sundress; holding the bottle/); assert.doesNotMatch(g, /Bianca/); assert.match(g, /Still unresolved:\n- the missing key/);
  // a turn: narrator reads it, bookkeeper is given it and returns the updated one
  scripted = 'You follow Mindy into the hall.'; calls = [];
  globalThis.ledgerReply = { here: ['Mindy Knowles'], state: { place: 'dorm hallway', time: 'late night', doing: { you: 'walking', Mindy: 'leading the way' }, threads: ['the missing key'] } };
  try {
    const ev = await readEvents(await turn(req('/api/turn', 'good', { mode: 'act', input: '> I follow her.', traits, character: { name: 'Janice', outfit: 'grey hoodie' }, cast, sceneState: { place: 'dorm room', time: 'late night', threads: ['the missing key'] } })));
    const narr = JSON.parse(calls.find((c) => c.url.includes('chat/completions') && JSON.parse(c.opts.body).stream).opts.body).messages;
    assert.ok(narr.some((m) => m.role === 'system' && /Where things stand right now/.test(m.content) && /Place: dorm room/.test(m.content)));
    assert.match(globalThis.ledgerAsked[1].content, /Current scene record \(before this passage\): place: dorm room\. time: late night/);
    assert.deepEqual(ev.at(-1).cast.state, { place: 'dorm hallway', time: 'late night', doing: { __you__: 'walking', 'Mindy Knowles': 'leading the way' }, threads: ['the missing key'] });
  } finally { globalThis.ledgerReply = null; }
  // the picture planner is told the record
  globalThis.planJson = { moment: 'x', people: [{ name: 'Janice' }] }; calls = [];
  try {
    await image(req('/api/image', 'good', { action: 'build', kind: 'scene', text: 'x', character: { name: 'Janice' }, looks: { Janice: '1girl, red hair' }, sceneState: { place: 'dorm hallway', doing: { __you__: 'holding a candle' } } }));
    assert.match(JSON.stringify(calls.at(-1).opts.body), /The scene record .*place: dorm hallway\. doing — you: holding a candle/);
  } finally { globalThis.planJson = null; }
});

test('flirty mood: the scene guide lets attracted adults get provocative; other moods don\'t', async () => {
  const { sceneGuide } = await import('../netlify/lib/game.mjs');
  assert.match(sceneGuide({ place: 'bar', mood: 'flirty, warm' }, { protagonist: 'Janice' }), /The mood is flirty: adult characters who are drawn to the protagonist/);
  assert.doesNotMatch(sceneGuide({ place: 'bar', mood: 'tense' }, { protagonist: 'Janice' }), /flirty/);
});

test('character traits only change for people who were in the scene, never for someone merely mentioned', async () => {
  scripted = 'Mindy lies to the guard. You think of how Bianca would have punched him.';
  globalThis.ledgerReply = { here: ['Mindy Knowles'], npcTraits: { 'Mindy Knowles': { Greed: 1 }, 'Bianca Ruiz': { Courage: 2 } } };
  try {
    const lore = [{ name: 'Mindy Knowles', npc: 'Mindy Knowles', stats: { trust: 5 } }, { name: 'Bianca Ruiz', npc: 'Bianca Ruiz', stats: { trust: 5 } }];
    const ev = await readEvents(await turn(req('/api/turn', 'good', { mode: 'act', input: '> I watch Mindy.', traits, lore,
      cast: [{ name: 'Mindy Knowles', present: true }, { name: 'Bianca Ruiz', present: false }] })));
    const done = ev.at(-1);

    assert.ok(!done.npcTraitChanges?.['Bianca Ruiz'], JSON.stringify({ t: done.npcTraitChanges, cast: done.cast }));
  } finally { globalThis.ledgerReply = null; }
});

test('the world moves: absent characters take a step toward their goals, one may reach out; the narrator knows; recap on return', async () => {
  const { default: chapter, cleanOffscreen } = await import('../netlify/functions/chapter.mjs');
  globalThis.worldReply = { characters: [{ name: 'Bianca', did: 'Followed the guard home and learned his name.', goal: 'Make him regret touching Mindy' }, { name: 'Nobody', did: 'x' }],
    contact: { from: 'Bianca Ruiz', kind: 'text', message: 'got his name. you in?' } };
  let r = await chapter(req('/api/chapter', 'good', { action: 'offscreen', protagonist: 'Janice', chapterGoal: 'Get into the archive', where: 'library, night',
    characters: [{ name: 'Bianca Ruiz', about: 'Blunt and protective.', agenda: 'Protect Mindy', feelings: 'high hostility', lately: ['Argued with her coach.'] }] }));
  let j = await r.json();
  assert.deepEqual(j, { people: [{ name: 'Bianca Ruiz', did: 'Followed the guard home and learned his name.', agenda: 'Make him regret touching Mindy' }], contact: { from: 'Bianca Ruiz', kind: 'text', text: 'got his name. you in?' } });
  const asked = globalThis.worldAsked.map((m) => m.content).join('\n');
  assert.match(asked, /Bianca Ruiz: Blunt and protective\. \| wants: Protect Mindy \| toward Janice: high hostility \| lately: Argued with her coach\./);
  assert.match(asked, /not waiting around for the protagonist/);
  r = await chapter(req('/api/chapter', 'good', { action: 'offscreen', noContact: true, characters: [{ name: 'Bianca Ruiz' }] }));
  assert.equal((await r.json()).contact, undefined, 'no contact when it\'s too soon');
  assert.equal(cleanOffscreen({ contact: { from: 'Bianca', kind: 'email', message: 'x' } }, ['Bianca Ruiz']).contact, undefined);
  // the narrator is told what happened elsewhere (secret) and what reached you (known)
  const { sceneGuide } = await import('../netlify/lib/game.mjs');
  const g = sceneGuide({ place: 'library', meanwhile: ['Bianca Ruiz: Followed the guard home.'], inbox: ['a text from Bianca Ruiz: "got his name. you in?"'] }, { protagonist: 'Janice' });
  assert.match(g, /Meanwhile, elsewhere \(the protagonist does NOT know this/); assert.match(g, /- Bianca Ruiz: Followed the guard home\./);
  assert.match(g, /What reached the protagonist recently \(they know this\):\n- a text from Bianca Ruiz/);
  // recap
  globalThis.worldReply = { previously: 'You promised Mindy you would find the key.', now: 'You are in the library at night, alone.', hanging: ['Bianca has a name', '', 'The archive closes at dawn', 'x4'] };
  r = await chapter(req('/api/chapter', 'good', { action: 'recap', protagonist: 'Janice', chapters: '1. The Key: you met Mindy.', recent: 'You open the door.' }));
  j = await r.json();
  assert.equal(j.previously, 'You promised Mindy you would find the key.'); assert.deepEqual(j.hanging, ['Bianca has a name', 'The archive closes at dawn', 'x4']);
  assert.match(globalThis.worldAsked.map((m) => m.content).join('\n'), /Never invent events/);
  globalThis.worldReply = null;
});

test('only the emails on ALLOWED_EMAILS can use the storyteller (it spends your NovelAI subscription)', async () => {
  scripted = 'Hello.';
  globalThis.extraEnv = { ALLOWED_EMAILS: 'someone@else.com' };
  try {
    const r = await turn(req('/api/turn', 'good', { mode: 'act', input: '> I wave.', traits }));
    assert.equal(r.status, 403); assert.match((await r.json()).error, /isn’t allowed/);
    const r2 = await image(req('/api/image', 'good', { action: 'render', kind: 'portrait', character: { name: 'A' } }));
    assert.equal(r2.status, 403);
    globalThis.extraEnv = { ALLOWED_EMAILS: ' someone@else.com , me@example.com ' };
    const r3 = await turn(req('/api/turn', 'good', { mode: 'act', input: '> I wave.', traits }));
    assert.equal(r3.status, 200); await readEvents(r3);
  } finally { globalThis.extraEnv = null; }
});

test('quick edit: the plan is changed as asked and cleaned; an empty request is refused', async () => {
  globalThis.reviseJson = { moment: 'Night now.', setting: 'campus quad, night, rain', lighting: 'moonlight', people: [{ name: 'Ash', position: 'center', pose: 'Smiling softly', expression: 'blushing', dress: 'dressed' }] };
  const plan = { moment: 'Day.', setting: 'campus quad, rain', people: [{ name: 'Ash', position: 'center', pose: '', expression: 'smile' }] };
  const res = await image(req('/api/image', 'good', { action: 'revise', plan, instruction: 'make it night', character: { name: 'Ash' }, cast: [] }));
  const j = await res.json();
  assert.ok(j.plan, JSON.stringify(j));
  assert.equal(j.plan.setting, 'campus quad, night, rain');
  assert.equal(j.plan.people[0].expression, 'blush');
  assert.match(globalThis.reviseSeen, /Change: make it night/);
  assert.match(globalThis.reviseSeen, /campus quad, rain/);
  const bad = await image(req('/api/image', 'good', { action: 'revise', plan, instruction: '  ', character: { name: 'Ash' }, cast: [] }));
  assert.equal(bad.status, 400);
  globalThis.reviseJson = null;
});

test('brainstorm 🔞: adults-only spicy prompt, missing ages become adult, anyone under 18 stops it', async () => {
  const { default: brainstorm } = await import('../netlify/functions/brainstorm.mjs');
  const base = { title: 'After Hours', genre: 'Office romance', premise: 'p', storyline: ['a'], opening: 'o', protagonist: { name: 'Jake', appearance: 'tall', backstory: 'b' } };
  scripted = JSON.stringify({ ...base, characters: [{ name: 'Vera Lin', age: 29, summary: 'Boss.' }, { name: 'Nina Cho', summary: 'Coworker.' }] });
  calls = [];
  let ev = await readEvents(await brainstorm(req('/api/brainstorm', 'good', { idea: 'A steamy office story with my boss.', nsfw: true, count: 2 })));
  const r = ev.find((e) => e.type === 'done').result;
  assert.equal(r.characters.find((c) => c.name === 'Nina Cho').age, 21);
  assert.equal(r.protagonist.age, 21);
  assert.match(JSON.parse(calls.find((c) => c.url.includes('chat')).opts.body).messages[0].content, /ADULTS-ONLY, SPICY STORY/);
  scripted = JSON.stringify({ ...base, characters: [{ name: 'Kid Sister', age: 15, summary: 'x' }] });
  ev = await readEvents(await brainstorm(req('/api/brainstorm', 'good', { idea: 'A steamy office story with my boss.', nsfw: true, count: 1 })));
  assert.ok(!ev.some((e) => e.type === 'done'));
  assert.match(ev.find((e) => e.type === 'error').error, /only include adults/);
});

test('continuity: a clear contradiction is fixed sentence by sentence; facts reach the narrator; surprises wait for a break', async () => {
  const { applyFixes, continuityMessages, buildSystem } = await import('../netlify/lib/game.mjs');
  const p = 'Mindy laughs. Bianca leans in and whispers, "Told you." The rain keeps falling.';
  const r = applyFixes(p, { fixes: [{ find: 'Bianca leans in and whispers, "Told you."', replace: 'Mindy leans in and whispers, "Told you."', why: 'Bianca left earlier' },
    { find: 'not in the passage', replace: 'x', why: 'ignored' }, { find: 'The rain keeps falling.', replace: 'The rain keeps falling.', why: 'no change' }] });
  assert.equal(r.text, 'Mindy laughs. Mindy leans in and whispers, "Told you." The rain keeps falling.');
  assert.deepEqual(r.fixed, ['Bianca left earlier']);
  const m = continuityMessages({ passage: p, facts: ['Bianca went home at 9pm'], here: ['Mindy'], away: ['Bianca'], protagonist: 'Jake' });
  assert.match(m[1].content, /Not here: Bianca/); assert.match(m[1].content, /Bianca went home/);
  assert.match(buildSystem({ character: { name: 'Jake' }, facts: ['It is Friday night'] }), /FACTS — canon[\s\S]*It is Friday night/);
});

test('continuity in a turn: the fix lands in the saved passage and is reported', async () => {
  scripted = 'Mindy laughs. Bianca leans in and whispers, "Told you." The rain keeps falling.'; calls = [];
  globalThis.continuityReply = { fixes: [{ find: 'Bianca leans in and whispers, "Told you."', replace: 'Mindy leans in and whispers, "Told you."', why: 'Bianca already left' }] };
  try {
    const ev = await readEvents(await turn(req('/api/turn', 'good', { mode: 'continue', character: { name: 'Jake' }, surpriseChance: 0, event: null, facts: ['Bianca went home'],
      lore: [{ npc: 'Mindy Lee', name: 'Mindy Lee', keys: ['Mindy'], present: true, text: 'x' }, { npc: 'Bianca Ruiz', name: 'Bianca Ruiz', keys: ['Bianca'], present: false, text: 'y' }] })));
    const done = ev.at(-1);
    assert.equal(done.narrative, 'Mindy laughs. Mindy leans in and whispers, "Told you." The rain keeps falling.');
    assert.deepEqual(done.continuity, ['Bianca already left']);
    assert.match(globalThis.continuityAsked[1].content, /Bianca went home/);
  } finally { globalThis.continuityReply = null; }
});

test('nude is respected: synonyms, the wardrobe beats a half-dressed plan, the base says it, outfit-role tags go, and a held-back picture says why', async () => {
  const { dressFromOutfit } = await import('../netlify/functions/image.mjs');
  assert.equal(dressFromOutfit('off-shoulder dress, bare shoulders'), null);
  assert.equal(dressFromOutfit('nothing but a towel'), 'towel');
  assert.equal(dressFromOutfit('wearing nothing but lingerie'), 'underwear');
  assert.equal(dressFromOutfit('shirtless, jeans'), 'topless');
  assert.equal(dressFromOutfit('jeans and a bra'), null);
  assert.equal(dressFromOutfit('nothing'), 'nude');
  const cast = [{ name: 'Mindy Knowles', imagePrompt: 'girl, maid, maid headdress, pink hair, black dress, white apron' }];
  const base = { action: 'render', kind: 'scene', character: { name: 'Jake' }, protagonist: 'Jake', looks: { Jake: 'boy, short black hair, white t-shirt, jeans' }, spicy: true, ages: { 'Mindy Knowles': 22 } };
  const people = (dress) => [{ name: 'Mindy Knowles', position: 'left', dress, clothing: 'black dress', pose: 'kneeling on bed', expression: 'blush' }, { name: 'Jake', position: 'right', dress: 'dressed', pose: 'standing' }];
  for (const [dress, outfit] of [['partly', 'nude'], ['naked', '']]) {
    calls = [];
    const j = await (await image(req('/api/image', 'good', { ...base, nsfw: true, cast: [{ ...cast[0], ...(outfit ? { outfit } : {}) }], plan: { setting: 'bedroom', people: people(dress) } }))).json();
    const p = JSON.parse(calls.find((c) => c.url.includes('generate-image')).opts.body);
    assert.match(p.input, /^nsfw, 1girl, 1boy, nude, bedroom/, dress);
    assert.doesNotMatch(p.input, /official art/);
    const mindy = p.parameters.characterPrompts[0];
    assert.match(mindy.prompt, /completely nude/); assert.doesNotMatch(mindy.prompt, /maid|apron|black dress/);
    assert.match(mindy.uc, /^clothes, clothing/);
    assert.equal(j.plan.people[0].dress, 'nude');
  }
  calls = [];
  const off = await (await image(req('/api/image', 'good', { ...base, nsfw: false, cast, plan: { setting: 'bedroom', people: people('nude') } }))).json();
  assert.equal(off.heldBack, 'pictures-off');
  assert.match(off.prompt, /official art/);
  assert.doesNotMatch(JSON.parse(calls.find((c) => c.url.includes('generate-image')).opts.body).parameters.characterPrompts[0].prompt, /nude|nipples/);
});

test('comings and goings: talking to someone away doesn\'t conjure them; "see you later" isn\'t a new scene; a caller isn\'t here; a forgotten name isn\'t an exit', async () => {
  const lore = [{ npc: 'Mindy Lee', name: 'Mindy Lee', keys: ['Mindy'], present: true, text: 'x' }, { npc: 'Bianca Ruiz', name: 'Bianca Ruiz', keys: ['Bianca'], present: false, text: 'y' }];
  const cast = [{ name: 'Mindy Lee', present: true }, { name: 'Bianca Ruiz', present: false }];
  const go = async (body, { story, ledger = null, presence = null } = {}) => {
    scripted = story; calls = []; globalThis.ledgerReply = ledger; globalThis.presenceReply = presence;
    try { return (await readEvents(await turn(req('/api/turn', 'good', { character: { name: 'Jake' }, surpriseChance: 0, event: null, lore, cast, ...body })))).at(-1); }
    finally { globalThis.ledgerReply = null; globalThis.presenceReply = null; }
  };
  // 1. talking to Bianca, who left earlier: the narrator is told she isn't here
  await go({ mode: 'act', input: '> I say to Bianca, "Where are you?"', talkTo: 'Bianca Ruiz' }, { story: 'You call out, but only Mindy looks up.' });
  const narr = JSON.parse(calls.find((c) => c.url.includes('chat')).opts.body).messages.at(-1).content;
  assert.match(narr, /Bianca Ruiz is NOT in the scene right now/);
  // 2. "see you later" in dialogue + a bookkeeper that wrongly flags a new scene in the same place: nobody is swept out
  const d2 = await go({ mode: 'continue', sceneState: { place: 'Mindy\'s dorm room' } }, { story: '"Text me later," Mindy says, curling up on the bed.',
    ledger: { scene: { new: true, title: 'Later', present: [] }, here: ['Mindy Lee'], entered: [], left: [], new: [], state: { place: 'Mindy\'s dorm room, on the bed' } },
    presence: { characters: [{ name: 'Mindy Lee', status: 'here', evidence: '' }, { name: 'Bianca Ruiz', status: 'gone', evidence: '' }] } });
  assert.equal(d2.scene, null); assert.deepEqual(d2.cast.left, []);
  // 3. a new name only on the phone is added, but not as present
  const d3 = await go({ mode: 'continue' }, { story: 'Your phone buzzes. "Hey, it\'s Kyle," a voice says through the speaker.',
    ledger: { here: ['Mindy Lee'], entered: [], left: [], new: [{ name: 'Kyle Brooks', here: false, summary: 'An old friend.' }] },
    presence: { characters: [{ name: 'Mindy Lee', status: 'here' }, { name: 'Bianca Ruiz', status: 'gone' }] } });
  assert.equal(d3.cast.fresh[0].name, 'Kyle Brooks'); assert.equal(d3.cast.fresh[0].present, false);
  // 4. the bookkeeper forgets Mindy, who is plainly still here: she stays
  const d4 = await go({ mode: 'continue' }, { story: 'Mindy steals a fry off your plate and grins.',
    ledger: { here: [], entered: [], left: [], new: [] }, presence: { characters: [{ name: 'Mindy Lee', status: 'here' }, { name: 'Bianca Ruiz', status: 'gone' }] } });
  assert.deepEqual(d4.cast.left, []);
});

test('📱 texting: in-character replies from where they are; never speaks for you; adults-only flirting', async () => {
  const { default: chapter } = await import('../netlify/functions/chapter.mjs');
  globalThis.textReply = { replies: ['Mindy: omw 😏', 'Jake: ok', 'save me a seat'] };
  const j = await (await chapter(req('/api/chapter', 'good', { action: 'text', protagonist: 'Jake', message: 'where are you?', present: false, adult: false,
    character: { name: 'Mindy Lee', about: 'Bubbly barista.', where: 'closing up the café' }, thread: [{ from: 'them', text: 'hey stranger' }] }))).json();
  assert.deepEqual(j.replies, ['omw 😏', 'save me a seat']);
  const sys = globalThis.textAsked[0].content, user = globalThis.textAsked[1].content;
  assert.match(sys, /Mindy Lee is NOT with Jake/); assert.match(sys, /Keep it non-romantic and non-sexual/);
  assert.match(user, /closing up the café/); assert.match(user, /Mindy Lee: hey stranger/); assert.match(user, /Jake: where are you\?/);
  const bad = await chapter(req('/api/chapter', 'good', { action: 'text', protagonist: 'Jake', message: '  ', character: { name: 'Mindy Lee' } }));
  assert.equal(bad.status, 400);
  globalThis.textReply = { replies: [], photo: 'Mindy in the café mirror, apron on, peace sign', voice: 'heyyy' };
  const m = await (await chapter(req('/api/chapter', 'good', { action: 'text', protagonist: 'Jake', message: 'send me a pic?', character: { name: 'Mindy Lee' }, racy: false }))).json();
  assert.deepEqual(m, { replies: [], photo: 'Mindy in the café mirror, apron on, peace sign' }); // one or the other: the photo
  assert.match(globalThis.textAsked[0].content, /stay tasteful — nothing sexual or revealing/);
  globalThis.textReply = null;
});

test('📱 texts written in the story come back from the bookkeeper for the phone thread', async () => {
  scripted = 'You thumb out a quick text to Mindy: "where are u?" Her reply buzzes in a second later: "omw 😏".'; calls = [];
  globalThis.ledgerReply = { here: [], entered: [], left: [], new: [], texts: [{ from: 'you', to: 'Mindy', text: 'where are u?' }, { from: 'Mindy', to: 'you', text: 'omw 😏' }] };
  try {
    const done = (await readEvents(await turn(req('/api/turn', 'good', { mode: 'act', input: '> I text Mindy, "where are u?"', character: { name: 'Jake' }, surpriseChance: 0, event: null,
      lore: [{ npc: 'Mindy Lee', name: 'Mindy Lee', keys: ['Mindy'], present: false, text: 'x' }], cast: [{ name: 'Mindy Lee', present: false }] })))).at(-1);
    assert.deepEqual(done.cast.texts, [{ with: 'Mindy Lee', from: 'you', text: 'where are u?' }, { with: 'Mindy Lee', from: 'them', text: 'omw 😏' }]);
    assert.match(globalThis.ledgerAsked[0].content, /"texts"/);
  } finally { globalThis.ledgerReply = null; }
});

test('🚫 no "God": the narrator is told, and anything that slips through is rewritten before saving (texts too)', async () => {
  scripted = '"Oh my God," Mindy laughs. "Thank God you came." The god of thunder rumbles outside.'; calls = [];
  const done = (await readEvents(await turn(req('/api/turn', 'good', { mode: 'continue', character: { name: 'Jake' }, surpriseChance: 0, event: null, avoid: { god: true, words: ['moist'] } })))).at(-1);
  assert.equal(done.narrative, '"Oh my gosh," Mindy laughs. "Thank goodness you came." The god of thunder rumbles outside.');
  assert.match(JSON.parse(calls.find((c) => c.url.includes('chat')).opts.body).messages[0].content, /Words never to use[\s\S]*God[\s\S]*"moist"/);
  const { default: chapter } = await import('../netlify/functions/chapter.mjs');
  globalThis.textReply = { replies: ['god i miss u', 'for God\'s sake text back'] };
  const j = await (await chapter(req('/api/chapter', 'good', { action: 'text', protagonist: 'Jake', message: 'hey', character: { name: 'Mindy Lee' } }))).json();
  assert.deepEqual(j.replies, ['gosh i miss u', 'for crying out loud text back']);
  globalThis.textReply = null;
});

test('chapter wishes: the player says what they want and the plan is written around it (kept on the plan; off-page unless spicy)', async () => {
  const { default: chapter } = await import('../netlify/functions/chapter.mjs');
  globalThis.chapterPlanReply = { title: 'Storm at the Inn', goal: 'Get Mira to tell the truth', stakes: 'She leaves at dawn',
    beats: [{ kind: 'setup', text: 'A storm closes the mountain pass and traps everyone at the inn.' }, { kind: 'turn', text: 'Mira\'s letter falls out of her coat.' }], climax: 'Alone by the fire, the question finally asked.' };
  const r = await chapter(req('/api/chapter', 'good', { action: 'plan', number: 2, protagonist: 'Janice', genre: 'fantasy', wish: '  Mira admits she lied, a storm traps us at the inn  ' }));
  const { plan } = await r.json();
  assert.equal(plan.wish, 'Mira admits she lied, a storm traps us at the inn');
  const asked = globalThis.planAsked.map((m) => m.content).join('\n');
  assert.match(asked, /What the player wants from this chapter: Mira admits she lied/); assert.match(asked, /it comes FIRST/); assert.match(asked, /never decide the protagonist's choices/);
  assert.match(asked, /stays off-page/);
  await chapter(req('/api/chapter', 'good', { action: 'plan', number: 2, protagonist: 'Janice', genre: 'fantasy', wish: 'turn up the heat', racy: true }));
  assert.doesNotMatch(globalThis.planAsked.map((m) => m.content).join('\n'), /off-page/);
  // no wish: nothing extra in the prompt, nothing on the plan
  const r3 = await chapter(req('/api/chapter', 'good', { action: 'plan', number: 2, protagonist: 'Janice', genre: 'fantasy' }));
  assert.equal((await r3.json()).plan.wish, undefined);
  assert.doesNotMatch(globalThis.planAsked.map((m) => m.content).join('\n'), /What the player wants/);
});

test('phone: you can send a photo (with or without a caption); they react to what is in it; revealing photos only go to adults with spice on', async () => {
  const { default: chapter } = await import('../netlify/functions/chapter.mjs');
  globalThis.textReply = { replies: ['wait is that the red dress?? 😳'] };
  const r = await chapter(req('/api/chapter', 'good', { action: 'text', protagonist: 'Jake', message: '', photo: 'a mirror selfie in a red dress, wink', adult: true, character: { name: 'Mindy Lee' } }));
  assert.equal(r.status, 200);
  assert.deepEqual((await r.json()).replies, ['wait is that the red dress?? 😳']);
  const sys = globalThis.textAsked[0].content, user = globalThis.textAsked[1].content;
  assert.match(sys, /Jake just sent a photo/); assert.match(user, /Jake: \[sends a photo: a mirror selfie in a red dress, wink\]/);
  assert.doesNotMatch(user, /Jake: \n/); // no empty message line
  // with a caption
  await chapter(req('/api/chapter', 'good', { action: 'text', protagonist: 'Jake', message: 'thoughts?', photo: 'me at the beach', character: { name: 'Mindy Lee' } }));
  assert.match(globalThis.textAsked[1].content, /\[sends a photo: me at the beach\]\nJake: thoughts\?/);
  assert.match(globalThis.textAsked[0].content, /keep it friendly and non-romantic/);
  // revealing photo to someone who isn't cleared for it: refused
  const no = await chapter(req('/api/chapter', 'good', { action: 'text', protagonist: 'Jake', message: '', photo: 'a topless mirror selfie', adult: false, character: { name: 'Mindy Lee' } }));
  assert.equal(no.status, 400); assert.match((await no.json()).error, /fully clothed/);
  const ok = await chapter(req('/api/chapter', 'good', { action: 'text', protagonist: 'Jake', message: '', photo: 'a topless mirror selfie', adult: true, character: { name: 'Mindy Lee' } }));
  assert.equal(ok.status, 200);
  const { revealing } = await import('../public/wordfilter.js');
  assert.ok(revealing('me in lingerie')); assert.ok(!revealing('me at the beach at sunset')); assert.ok(!revealing('my new class schedule'));
});

test('phone: the character remembers (moments, facts, chapters, traits, feelings, limits) and texting leaves a moment + a small feelings nudge', async () => {
  const { default: chapter, cleanTextMemory } = await import('../netlify/functions/chapter.mjs');
  globalThis.textReply = { replies: ['…you actually sent it 😳'], moment: 'Jake sent Mindy a selfie in the red dress; she got flustered and saved it.', shift: { attraction: 2, trust: 1, bogus: 1 } };
  const r = await chapter(req('/api/chapter', 'good', { action: 'text', protagonist: 'Jake', message: '', photo: 'a mirror selfie in a red dress', adult: true,
    facts: ['Mindy is afraid of storms'], chapters: ['1. The Library — they met over a lost book.'],
    character: { name: 'Mindy Lee', stats: { trust: 4, attraction: 6 }, traits: { Charm: 6, Courage: 4 }, turnOns: 'confidence', turnOffs: 'being rushed', limits: 'nothing public',
      moments: ['Jake promised to walk Mindy home after the party'] } }));
  const j = await r.json();
  assert.equal(j.moment, 'Jake sent Mindy a selfie in the red dress; she got flustered and saved it.');
  assert.deepEqual(j.shift, { attraction: 2, trust: 1 }); // clamped to ±2, unknown stats dropped
  const sys = globalThis.textAsked[0].content, user = globalThis.textAsked[1].content;
  assert.match(sys, /Photos follow who Mindy Lee is/); assert.match(sys, /shy or reserved gets flustered/); assert.match(sys, /can refuse, bargain, tease/);
  assert.match(sys, /turn-offs or limits/); assert.match(sys, /remembers/);
  assert.match(user, /right now \(0-10\): trust 4, attraction 6/); assert.match(user, /Their traits .*Charm 6, Courage 4/);
  assert.match(user, /Turn-offs: being rushed/); assert.match(user, /Hard limits: nothing public/);
  assert.match(user, /Key moments between you so far: Jake promised to walk Mindy home/);
  assert.match(user, /The story so far: 1\. The Library/); assert.match(user, /Established facts: Mindy is afraid of storms/);
  // not cleared for spice: limits/turn-ons stay out
  await chapter(req('/api/chapter', 'good', { action: 'text', protagonist: 'Jake', message: 'hey', adult: false, character: { name: 'Mindy Lee', turnOns: 'confidence' } }));
  assert.doesNotMatch(globalThis.textAsked[1].content, /Into: confidence/);
  assert.deepEqual(cleanTextMemory({ moment: 'null', shift: { trust: 0 } }, { stats: { trust: 5 } }), {});
});

test('animate: needs your WaveSpeed key; uploads the picture, starts the clip with the right model, polls it', async () => {
  const { default: animate } = await import('../netlify/functions/animate.mjs');
  const img = 'data:image/jpeg;base64,/9j/AAAA';
  const none = await animate(req('/api/animate', 'good', { action: 'start', image: img }));
  assert.equal(none.status, 501); assert.equal((await none.json()).setup, true);
  globalThis.extraEnv = { WAVESPEED_API_KEY: 'ws-test' };
  const sent = [];
  globalThis.waveMock = async (url, opts) => {
    sent.push({ url, opts });
    if (url.endsWith('/media/upload/binary')) return new Response(JSON.stringify({ code: 200, data: { download_url: 'https://cdn.wavespeed.ai/uploads/scene.jpg' } }));
    if (url.endsWith('/wavespeed-ai/wan-2.2-spicy/image-to-video')) return new Response(JSON.stringify({ code: 200, data: { id: 'pred_1', status: 'created' } }));
    if (url.endsWith('/balance')) return new Response(JSON.stringify({ code: 200, data: { balance: 4.5, currency: 'USD' } }));
    if (url.endsWith('/predictions/pred_1/result')) return new Response(JSON.stringify({ code: 200, data: { status: 'completed', outputs: ['https://cdn.wavespeed.ai/out.mp4'] } }));
    return new Response('{}', { status: 404 });
  };
  try {
    const r = await animate(req('/api/animate', 'good', { action: 'start', image: img, prompt: 'she laughs', racy: true, duration: 8 }));
    assert.deepEqual(await r.json(), { id: 'pred_1', model: 'wavespeed-ai/wan-2.2-spicy/image-to-video' });
    assert.equal(sent[0].opts.headers.authorization, 'Bearer ws-test'); assert.ok(sent[0].opts.body instanceof FormData);
    const body = JSON.parse(sent[1].opts.body);
    assert.equal(body.image, 'https://cdn.wavespeed.ai/uploads/scene.jpg'); assert.equal(body.duration, 8); assert.match(body.prompt, /^she laughs\. Same anime art style/);
    const p = await animate(req('/api/animate', 'good', { action: 'poll', id: 'pred_1' }));
    assert.deepEqual(await p.json(), { status: 'completed', url: 'https://cdn.wavespeed.ai/out.mp4' });
    const chk = await animate(req('/api/animate', 'good', { action: 'check' }));
    assert.deepEqual(await chk.json(), { ok: true, balance: 4.5 });
    { const was = globalThis.waveMock, seen = []; globalThis.waveMock = async (url, opts) => { seen.push({ url, body: typeof opts?.body === 'string' ? JSON.parse(opts.body) : null }); return new Response(JSON.stringify({ code: 200, data: /upload/.test(url) ? { download_url: 'https://cdn.wavespeed.ai/uploads/s.jpg' } : { id: 'pred_9' } })); };
      const go = async (x) => { seen.length = 0; const r = await animate(req('/api/animate', 'good', { image: img, ...x })); return { status: r.status, ...(await r.json()) }; };
      let r = await go({ action: 'repaint', model: 'qwen', width: 832, height: 1216, dressed: true }); assert.deepEqual(r, { status: 200, id: 'pred_9', model: 'wavespeed-ai/qwen-image-2.0/edit' }); assert.deepEqual(seen[1].body.images, ['https://cdn.wavespeed.ai/uploads/s.jpg']);
      for (const x of [{ action: 'repaint', model: 'qwen' }, { action: 'repaint', model: 'nope', dressed: true }, { action: 'start', model: 'wan27', prompt: 'x' }]) { r = await go(x); assert.equal(r.status, 400); assert.equal(seen.length, 0, 'nothing was sent'); }
      r = await go({ action: 'start', model: 'seed20', prompt: 'x', dressed: true, loop: true, sound: false, duration: 8, resolution: '720p' }); assert.equal(r.model, 'bytedance/seedance-2.0/image-to-video-spicy'); assert.equal(seen[1].body.last_image, seen[1].body.image); assert.equal(seen[1].body.generate_audio, false);
      globalThis.waveMock = was; }
    const mock = globalThis.waveMock; let gone = null; globalThis.waveMock = async (url, opts) => { gone = { url, ids: JSON.parse(opts.body).ids }; return new Response(JSON.stringify({ code: 200, data: { deleted_count: 1, deleted_ids: ['pred_1'] } })); };
    assert.deepEqual(await (await animate(req('/api/animate', 'good', { action: 'forget', ids: ['pred_1', '../x', 7] }))).json(), { ok: true, deleted: 1 }); assert.match(gone.url, /\/predictions\/delete$/); assert.deepEqual(gone.ids, ['pred_1']);
    gone = null; assert.equal((await (await animate(req('/api/animate', 'good', { action: 'forget' }))).json()).deleted, 0); assert.equal(gone, null); assert.equal((await animate(req('/api/animate', 'bad', { action: 'forget', ids: ['pred_1'] }))).status, 401); globalThis.waveMock = mock;
    const bad = await animate(req('/api/animate', 'good', { action: 'fetch', url: 'https://evil.example.com/x.mp4' }));
    assert.equal(bad.status, 400);
    const out = await animate(req('/api/animate', 'bad', { action: 'poll', id: 'pred_1' }));
    assert.equal(out.status, 401);
  } finally { delete globalThis.extraEnv; delete globalThis.waveMock; }
});

test('✦ Iris: judges your choices from the story so far — praise or guilt, scores, a grade at chapter end; quiet when nothing happened', async () => {
  const { default: chapter, cleanCompanion } = await import('../netlify/functions/chapter.mjs');
  const story = { protagonist: 'Jake', recent: [{ who: 'you', text: 'I skip the party and go to Bianca\'s room instead.' }, { who: 'story', text: 'Mindy waits alone on the steps.' }],
    decisions: ['I promise Mindy I will walk her home', 'I skip the party and go to Bianca\'s room instead.'], moments: ['Mindy Lee: Jake promised to walk her home after the party'],
    people: [{ name: 'Mindy Lee', present: false, stats: { trust: 6, affection: 7 } }], chapters: ['1. The Party — Jake met Mindy and Bianca.'], texts: ['Mindy Lee → Jake: where are you??'],
    history: [{ mood: 'worried', line: 'Don\'t you dare forget that promise.' }], scores: { kindness: 55, honesty: 60, loyalty: 50, courage: 48 } };
  globalThis.irisReply = { speak: true, mood: 'disappointed', line: 'You told Mindy you\'d walk her home. She\'s still on those steps, Jake. 😞', about: 'broke his promise to Mindy', scores: { loyalty: -25, honesty: -6, kindness: 0, charm: 4 } };
  let r = await chapter(req('/api/chapter', 'good', { action: 'companion', kind: 'turn', ...story }));
  let j = await r.json();
  assert.equal(j.speak, true); assert.equal(j.mood, 'disappointed'); assert.match(j.line, /walk her home/);
  assert.deepEqual(j.scores, { loyalty: -10, honesty: -6 }); // clamped, zero and unknown dropped
  const sys = globalThis.irisAsked[0].content, user = globalThis.irisAsked[1].content;
  assert.match(sys, /You are Iris/); assert.match(sys, /guilt-trip/); assert.match(sys, /never moralize about sex itself/); assert.match(sys, /never invent events/);
  assert.match(user, /Jake \(the player's move\): I skip the party/); assert.match(user, /Key moments with people:\n- Mindy Lee: Jake promised/);
  assert.match(user, /Mindy Lee — toward Jake: trust 6, affection 7/); assert.match(user, /you \(worried\): Don't you dare forget/);
  assert.match(user, /scores right now: kindness 55, honesty 60, loyalty 50, courage 48/); assert.match(user, /stay quiet/);
  // nothing worth saying: she stays quiet
  globalThis.irisReply = { speak: false };
  j = await (await chapter(req('/api/chapter', 'good', { action: 'companion', kind: 'turn', ...story }))).json();
  assert.deepEqual(j, { speak: false });
  // Judgement Day
  globalThis.irisReply = { speak: true, mood: 'hurt', line: 'C-. You were brave, but you broke her heart.', grade: 'c-', verdict: 'You stood up to the guard. Then you left Mindy waiting. Watch your promises next chapter.', scores: { courage: 30, loyalty: -12 } };
  j = await (await chapter(req('/api/chapter', 'good', { action: 'companion', kind: 'chapter', chapter: 2, ...story }))).json();
  assert.equal(j.grade, 'C-'); assert.match(j.verdict, /Watch your promises/); assert.deepEqual(j.scores, { courage: 15, loyalty: -12 });
  assert.match(globalThis.irisAsked[1].content, /Chapter 2 just ended: it's Judgement Day/);
  // talking back
  globalThis.irisReply = { speak: true, mood: 'amused', line: 'Nice try. Apologize to her, then we\'ll talk.', scores: { honesty: 9 } };
  j = await (await chapter(req('/api/chapter', 'good', { action: 'companion', kind: 'reply', said: 'it wasn\'t my fault', ...story }))).json();
  assert.deepEqual(j.scores, { honesty: 3 }); assert.match(globalThis.irisAsked[1].content, /talking back to you: "it wasn't my fault"/);
  assert.equal((await chapter(req('/api/chapter', 'good', { action: 'companion', kind: 'reply', said: '  ', ...story }))).status, 400);
  // asked directly but she garbles: an error, not silence
  globalThis.irisReply = { speak: false };
  assert.equal((await chapter(req('/api/chapter', 'good', { action: 'companion', kind: 'ask', ...story }))).status, 502);
  globalThis.irisReply = null;
  assert.equal(cleanCompanion({ mood: 'furious', line: 'Hm.' }, { kind: 'ask' }).mood, 'neutral');
  assert.equal(cleanCompanion({ grade: 'Z', line: 'x' }, { kind: 'chapter' }).grade, undefined);
});

test('chapters stay on the main arc: the planner reflects on what really happened vs the old plan, carries open threads, needs conflict + a twist; mid-chapter re-plans', async () => {
  const { default: chapter } = await import('../netlify/functions/chapter.mjs');
  globalThis.chapterPlanReply = { reflection: 'Jake ditched the heist to chase Mindy, so the crew now thinks he sold them out.', title: 'Bad Blood', goal: 'Win back the crew before the vault job',
    stakes: 'The crew goes in without him — and gets caught', link: 'Without the crew there is no way into the vault (the main goal).', conflict: 'Rook blames Jake and wants him out',
    twist: 'Mindy was the one who tipped off the guards', beats: [{ kind: 'setup', text: 'Rook calls a crew meeting and pointedly leaves Jake off the list.' }, { kind: 'turn', text: 'A guard rota turns up in Mindy\'s handwriting.' }],
    climax: 'The vote on whether Jake stays.', threads: ['Who tipped off the guards?', 'Jake owes Rook a favour', ''], arc: 'Pull off the vault job — and find the traitor' };
  const r = await chapter(req('/api/chapter', 'good', { action: 'plan', number: 3, protagonist: 'Jake', genre: 'heist', arc: 'Pull off the vault job',
    previous: { title: 'The Setup', goal: 'Case the bank', beats: [{ text: 'Scout the bank lobby', done: true }, { text: 'Steal the guard rota', done: false }], climax: 'Escape the bank', climaxed: false },
    threads: ['Jake owes Rook a favour'], chapters: [{ n: 2, title: 'The Setup', summary: 'Jake ran after Mindy instead of stealing the rota.' }] }));
  const { plan } = await r.json();
  assert.equal(plan.reflection, 'Jake ditched the heist to chase Mindy, so the crew now thinks he sold them out.');
  assert.equal(plan.link, 'Without the crew there is no way into the vault (the main goal).');
  assert.equal(plan.conflict, 'Rook blames Jake and wants him out'); assert.equal(plan.twist, 'Mindy was the one who tipped off the guards');
  assert.deepEqual(plan.threads, ['Who tipped off the guards?', 'Jake owes Rook a favour']); assert.equal(plan.arc, 'Pull off the vault job — and find the traitor');
  const sys = globalThis.planAsked[0].content, user = globalThis.planAsked[1].content;
  assert.match(sys, /FIRST REFLECT on what actually happened/); assert.match(sys, /never snap back to the old plan/); assert.match(sys, /a real CONFLICT between people/);
  assert.match(sys, /a TWIST the player won't see coming/); assert.match(sys, /must be fair/); assert.match(sys, /No filler chapters/);
  assert.match(user, /✓ happened: Scout the bank lobby/); assert.match(user, /✗ did NOT happen: Steal the guard rota/); assert.match(user, /Escape the bank \(not reached\)/);
  assert.match(user, /Open threads:\n- Jake owes Rook a favour/); assert.match(user, /Plan chapter 3\./);
  // mid-chapter re-plan when the story drifted
  await chapter(req('/api/chapter', 'good', { action: 'plan', number: 3, protagonist: 'Jake', previous: { mid: true, title: 'Bad Blood', goal: 'x', beats: [{ text: 'Rook calls a meeting', done: true }] } }));
  assert.match(globalThis.planAsked[0].content, /RE-PLAN in the middle of a chapter/); assert.match(globalThis.planAsked[1].content, /Re-plan the rest of chapter 3\./);
  assert.match(globalThis.planAsked[1].content, /The plan for THIS chapter so far/);
});

test('chapter plans stay fresh: kinds in waves, nothing used twice, and the main goal is settled in the end', async () => {
  const { default: chapter } = await import('../netlify/functions/chapter.mjs');
  const beats = [{ kind: 'setup', text: 'Rook calls a crew meeting.' }];
  const go = async (o = {}, reply = {}) => { globalThis.chapterPlanReply = { title: 'T', goal: 'G', climax: 'C', beats, ...reply };
    const { plan } = await (await chapter(req('/api/chapter', 'good', { action: 'plan', number: 9, protagonist: 'Jake', arc: 'Pull off the vault job', goalAge: 3, ...o }))).json();
    return { plan, sys: globalThis.planAsked[0].content, user: globalThis.planAsked[1].content }; };
  const used = [{ n: 7, shape: 'heist', place: 'the docks', conflict: 'Rook wants Jake out', twist: 'Mindy tipped off the guards', landed: true }, { n: 8, twist: 'The vault is empty', landed: false }, { n: 6 }, 'x'];
  let r = await go({ used, kinds: ['heist', 'race'] }, { shape: 'bond' });
  assert.match(r.sys, /NOTHING TWICE/); assert.match(r.user, /- 7 \(heist\), ended at the docks: conflict: Rook wants Jake out \| twist: Mindy tipped off the guards\n- 8: twist: The vault is empty \(never came out\)/);
  assert.match(r.sys, /calmer chapter after bigger ones/); assert.equal(r.plan.shape, 'bond'); assert.ok(!r.plan.finale);
  r = await go({ kinds: ['heist', 'bond'] }, { shape: 'nonsense' }); assert.match(r.sys, /one of the bigger chapters/); assert.equal(r.plan.shape, undefined); assert.doesNotMatch(r.sys, /NOTHING TWICE/);
  // the main goal: within reach, then settled, then a new one
  r = await go({ goalAge: 5 }); assert.match(r.sys, /bring it within reach/); assert.ok(!r.plan.finale);
  r = await go({ goalAge: 7, kinds: ['heist', 'race'] }); assert.match(r.sys, /THE MAIN GOAL IS SETTLED NOW/); assert.doesNotMatch(r.sys, /KIND OF CHAPTER|calmer chapter/); assert.equal(r.plan.finale, true);
  r = await go({ goalAge: 7, wish: 'keep the main goal going' }, { settles: false }); assert.ok(!r.plan.finale, 'you can hold it off');
  r = await go({ arc: '', goalAge: 0, settled: 'Pull off the vault job' }, { arc: 'Give the money back' }); assert.match(r.sys, /has just been settled: "Pull off the vault job"/); assert.match(r.sys, /NEW main goal/); assert.match(r.sys, /calmer chapter/); assert.equal(r.plan.arc, 'Give the money back');
  // re-plotting halfway keeps the kind, and a finale stays a finale
  r = await go({ goalAge: 7, previous: { mid: true, shape: 'race', finale: true, title: 'x', beats } }); assert.match(r.sys, /This chapter is "race"/); assert.match(r.sys, /THE MAIN GOAL IS SETTLED NOW/);
  r = await go({ goalAge: 5, previous: { mid: true, shape: 'race', title: 'x', beats } }); assert.doesNotMatch(r.sys, /KIND OF CHAPTER/);
  // quiet chapter, but you asked for a fight: your wish wins
  r = await go({ kinds: ['heist', 'race'], wish: 'a fight' }); assert.match(r.sys, /unless the player's wish asks for them/); assert.match(r.sys, /their wish wins/); assert.match(r.sys, /it comes FIRST/);
});

test('the narrator: characters get real voices; the chapter plan carries the main goal, the conflict and the twist', async () => {
  const { buildSystem, chapterGuide, sanitizeLedger } = await import('../netlify/lib/game.mjs');
  const sys = buildSystem({ character: { name: 'Jake', genre: 'heist' } });
  assert.match(sys, /CHARACTERS ARE PEOPLE, NOT POLITE NPCs/); assert.match(sys, /You could tell who's talking with the names covered/); assert.match(sys, /never by announcing them/);
  const g = chapterGuide({ n: 3, title: 'Bad Blood', goal: 'Win back the crew', arc: 'Pull off the vault job', link: 'No crew, no vault', conflict: 'Rook wants Jake out', twist: 'Mindy tipped off the guards',
    beats: [{ text: 'Rook calls a meeting', done: true }, { text: 'A guard rota in Mindy\'s handwriting', done: false }], climax: 'The vote' });
  assert.match(g, /The story's main goal: Pull off the vault job\. This chapter's part in it: No crew, no vault/);
  assert.match(g, /The conflict at its heart: Rook wants Jake out/); assert.match(g, /The twist \(never hint at it early/); assert.match(g, /follow them — the story is what they do/);
  const led = sanitizeLedger({ new: [{ name: 'Rook', here: true, summary: 'The crew boss.', voice: 'Clipped, dry, calls everyone "kid".', stats: { trust: 3, hostility: 4 } }] }, { cast: [], protagonist: 'Jake' });
  assert.equal(led.fresh[0].voice, 'Clipped, dry, calls everyone "kid".');
});

test('🌡️ desire: at its peak an adult character makes a move; 👑 a partner can take the lead; 🌙 characters can text first (bolder with desire)', async () => {
  const { default: turn } = await import('../netlify/functions/turn.mjs');
  const { default: chapter } = await import('../netlify/functions/chapter.mjs');
  const lore = [{ name: 'Mindy Knowles (character)', npc: 'Mindy Knowles', age: 21, text: 'x', present: true }, { name: 'Kid (character)', npc: 'Kid', age: 15, text: 'x', present: true }];
  const sentOf = () => JSON.parse(calls.find((c) => c.url.includes('chat')).opts.body).messages.map((m) => m.content).join('\n');
  scripted = 'She steps closer.'; calls = [];
  await readEvents(await turn(req('/api/turn', 'good', { mode: 'continue', character: { name: 'Janice' }, lore, surpriseChance: 0, event: null, spice: { heat: 'explicit' }, makeMove: 'Mindy Knowles' })));
  assert.match(sentOf(), /Mindy Knowles's desire for the protagonist has hit its peak/); assert.match(sentOf(), /a "no" is respected/);
  // never for a minor, never with spice off
  calls = [];
  await readEvents(await turn(req('/api/turn', 'good', { mode: 'continue', character: { name: 'Janice' }, lore, surpriseChance: 0, event: null, spice: { heat: 'explicit' }, makeMove: 'Kid' })));
  assert.doesNotMatch(sentOf(), /hit its peak/);
  calls = [];
  await readEvents(await turn(req('/api/turn', 'good', { mode: 'continue', character: { name: 'Janice' }, lore, surpriseChance: 0, event: null, spice: { heat: 'off' }, makeMove: 'Mindy Knowles' })));
  assert.doesNotMatch(sentOf(), /hit its peak/);
  // the lead, inside a moment
  calls = [];
  await readEvents(await turn(req('/api/turn', 'good', { mode: 'continue', character: { name: 'Janice' }, lore, surpriseChance: 0, event: null, spice: { heat: 'explicit' },
    moment: { with: ['Mindy Knowles'], stage: 'heated', surprise: 0, lead: 'Mindy Knowles' } })));
  assert.match(sentOf(), /Mindy Knowles takes the lead now: THEY decide what happens next/);
  // late-night: she texts first
  globalThis.textReply = { replies: ['u up? 👀', 'cant stop thinking about earlier'] };
  const r = await chapter(req('/api/chapter', 'good', { action: 'text', initiate: true, when: '11:42 PM at night', desire: 82, adult: true, protagonist: 'Janice', character: { name: 'Mindy Knowles' } }));
  assert.equal(r.status, 200); assert.deepEqual((await r.json()).replies, ['u up? 👀', 'cant stop thinking about earlier']);
  assert.match(globalThis.textAsked[0].content, /texts Janice FIRST, unprompted — it's 11:42 PM at night/); assert.match(globalThis.textAsked[0].content, /desire for Janice \(82\/100\)/);
  assert.match(globalThis.textAsked[1].content, /\(Mindy Knowles texts first now\.\)/);
  await chapter(req('/api/chapter', 'good', { action: 'text', initiate: true, desire: 82, adult: false, protagonist: 'Janice', character: { name: 'Mindy Knowles' } }));
  assert.doesNotMatch(globalThis.textAsked[0].content, /desire for Janice/); assert.match(globalThis.textAsked[0].content, /Keep it friendly and non-romantic/);
  // no message and not initiating: still refused
  assert.equal((await chapter(req('/api/chapter', 'good', { action: 'text', protagonist: 'Janice', character: { name: 'Mindy Knowles' } }))).status, 400);
});

test('the narrator gets the variety notes and repetition penalties (and still works if NovelAI refuses the penalties)', async () => {
  const { default: turn } = await import('../netlify/functions/turn.mjs');
  scripted = 'You step into the rain.'; calls = [];
  const history = [{ role: 'assistant', text: 'Mindy leans against the doorframe. Her breath hitches.' }, { role: 'user', text: 'I wave.' }, { role: 'assistant', text: 'Mindy leans against the doorframe and her breath hitches again.' }];
  await readEvents(await turn(req('/api/turn', 'good', { mode: 'continue', character: { name: 'Janice' }, lore: [], surpriseChance: 0, event: null, history })));
  const body = JSON.parse(calls.find((c) => c.url.includes('chat')).opts.body);
  const sent = body.messages.map((m) => m.content).join('\n');
  assert.match(sent, /FRESH WRITING/); assert.match(sent, /mindy leans against the doorframe/i); assert.match(sent, /You've slipped into/);
  assert.equal(body.frequency_penalty, 0.12); assert.equal(body.presence_penalty, 0.15); assert.equal(body.temperature, 0.8);
});

test('📱 real texting: quick bubbles in their own style (kept once decided), how soon they answer, left on read, and effects on both of you', async () => {
  const { default: chapter, cleanTexts, cleanTextMemory } = await import('../netlify/functions/chapter.mjs');
  globalThis.textReply = { replies: ['wait', 'WAIT\nyou actually came??', 'ok ok im coming down 🏃‍♀️'], wait: 'instant', style: 'All caps when excited, lots of emoji, double-texts constantly.',
    shift: { affection: 3, trust: 1, tension: 1, attraction: 1 }, you: { Charm: 2, Courage: 1, Luck: 1 } };
  const r = await chapter(req('/api/chapter', 'good', { action: 'text', message: 'outside ur place', protagonist: 'Jake', adult: true,
    yourTraits: [{ name: 'Charm', value: 11 }, { name: 'Courage', value: 9 }], character: { name: 'Mindy Lee', stats: { affection: 5, trust: 5, tension: 2, attraction: 4 } } }));
  const j = await r.json();
  assert.ok(j.replies.length <= 4, 'never a flood'); assert.match(j.replies.join(' '), /^wait,? WAIT,? you actually came\?\? ok ok im coming down 🏃‍♀️$/); // what's over the limit is joined up
  assert.equal(j.wait, 'instant'); assert.equal(j.style, 'All caps when excited, lots of emoji, double-texts constantly.');
  assert.deepEqual(j.shift, { affection: 2, trust: 1, tension: 1 }); // at most 3, ±2
  assert.deepEqual(j.you, { Charm: 1, Courage: 1 }); // only your real traits, ±1, at most 2
  const sys = globalThis.textAsked[0].content, user = globalThis.textAsked[1].content;
  assert.match(sys, /One bubble per line/); assert.match(sys, /not a chatbot/); assert.doesNotMatch(sys, /JSON/);
  assert.match(user, /Jake's traits \(0-20\): Charm 11, Courage 9/);
  // once decided, the style is kept
  await chapter(req('/api/chapter', 'good', { action: 'text', message: 'hey', protagonist: 'Jake', character: { name: 'Mindy Lee', textStyle: 'dry, lowercase, never uses emoji' } }));
  assert.match(globalThis.textAsked[0].content, /keep to it exactly[^\n]*:\ndry, lowercase, never uses emoji/);
  // left on read
  globalThis.textReply = { replies: [], wait: 'ignore' };
  const read = await chapter(req('/api/chapter', 'good', { action: 'text', message: 'u mad?', protagonist: 'Jake', character: { name: 'Mindy Lee' } }));
  assert.equal(read.status, 200); assert.deepEqual(await read.json(), { replies: [], wait: 'ignore' });
  assert.equal(cleanTexts({ replies: Array(9).fill('ok') }).length, 6);
  assert.deepEqual(cleanTextMemory({ wait: 'whenever' }), {});
  globalThis.textReply = null;
});

test('📱 texting first for a reason, small human touches, and 📌 plans made in a chat', async () => {
  const { default: chapter, cleanTextMemory } = await import('../netlify/functions/chapter.mjs');
  globalThis.textReply = { replies: ['so', 'u and Grace huh'], react: null, unsent: 'i thought we had something', hesitate: true, plan: { what: 'Jake meets Mindy at the pier', when: '9 tonight' } };
  const r = await chapter(req('/api/chapter', 'good', { action: 'text', initiate: true, reason: 'Mindy has a feeling Jake has been spending a lot of time with Grace lately', when: 'evening', protagonist: 'Jake', adult: true, desire: 60,
    thread: [{ from: 'you', text: 'hey', react: '❤️' }, { from: 'them', unsent: 'miss u' }], character: { name: 'Mindy Lee', stats: { trust: 5 } } }));
  const j = await r.json();
  assert.deepEqual(j.replies, ['so', 'u and Grace huh']);
  assert.equal(j.unsent, 'i thought we had something'); assert.equal(j.hesitate, true); assert.equal(j.react, undefined);
  assert.deepEqual(j.plan, { what: 'Jake meets Mindy at the pier', when: '9 tonight' });
  const sys = globalThis.textAsked[0].content, user = globalThis.textAsked[1].content;
  assert.match(sys, /texts Jake FIRST, unprompted \(evening\), because: Mindy has a feeling Jake has been spending a lot of time with Grace/);
  assert.match(sys, /if they're hurt, jealous or annoyed, that comes first/); assert.doesNotMatch(sys, /it's evening and Jake is on their mind/);
  assert.match(sys, /\[unsent: the words\]/); assert.match(sys, /\[react ❤️\]/);
  assert.match(user, /Jake: hey \[Mindy Lee reacted ❤️\]/); assert.match(user, /\(Mindy Lee typed "miss u" and unsent it — Jake never saw the words/);
  // cleaning
  assert.deepEqual(cleanTextMemory({ react: '😂 lol', unsent: 'null', hesitate: 'false', plan: { what: 'none' } }), { react: '😂' });
  assert.deepEqual(cleanTextMemory({ react: '🤡', plan: 'Jake brings the keys tomorrow' }), { react: '🤡', plan: { what: 'Jake brings the keys tomorrow' } });
  assert.deepEqual(cleanTextMemory({ plan: { what: 'ok' } }), {}); // too thin to be a plan
  globalThis.textReply = null;
});

test('📌 promises made by text: the narrator is told, the bookkeeper says which were kept or broken', async () => {
  const { promiseList, sceneGuide, ledgerMessages, sanitizeLedger } = await import('../netlify/lib/game.mjs');
  const state = { place: 'campus', promises: [{ i: 1, who: 'Mindy Lee', what: 'Jake meets Mindy at the pier', when: '9 tonight', ago: 2 }, { i: 2, who: 'Grace', what: 'Jake keeps her secret', ago: 0 }] };
  assert.deepEqual(promiseList(state).map((p) => p.line), ['Mindy Lee: Jake meets Mindy at the pier (when: 9 tonight) — agreed 2 passages ago', 'Grace: Jake keeps her secret — agreed just now']);
  const g = sceneGuide(state, { cast: [], protagonist: 'Jake' });
  assert.match(g, /Promises made by text/); assert.match(g, /they are stood up, and it lands/);
  assert.doesNotMatch(sceneGuide({ place: 'x' }, { cast: [] }), /Promises made by text/);
  const msgs = ledgerMessages({ protagonist: 'Jake', cast: [{ name: 'Mindy Lee' }], passage: 'Jake goes home and sleeps.', state });
  assert.match(msgs[0].content, /"promises": \{"<number>": "kept" or "broken"\}/); assert.match(msgs[1].content, /1\. Mindy Lee: Jake meets Mindy at the pier/);
  assert.doesNotMatch(ledgerMessages({ protagonist: 'Jake', cast: [], passage: 'x', state: { place: 'y' } })[0].content, /"promises"/);
  const out = sanitizeLedger({ promises: { 1: 'broken', 2: 'KEPT', 3: 'maybe', 9: 'kept' } }, { cast: [{ name: 'Mindy Lee' }], protagonist: 'Jake' });
  assert.deepEqual(out.promisesDone, [{ i: 1, status: 'broken' }, { i: 2, status: 'kept' }]);
  assert.equal(sanitizeLedger({}, { cast: [] }).promisesDone, undefined);
});

test('two models: Xialong writes the story and texts, GLM keeps the books; refused → GLM writes, with a note', async () => {
  const { default: chapter } = await import('../netlify/functions/chapter.mjs');
  const { restWriter } = await import('../netlify/lib/common.mjs');
  const models = () => calls.filter((c) => c.url.includes('chat/completions')).map((c) => JSON.parse(c.opts.body).model);
  scripted = 'You wait by the gate.';
  calls = []; await readEvents(await turn(req('/api/turn', 'good', { mode: 'continue', traits, trackCast: true, cast: [{ name: 'Mindy Lee', present: true }], lore: [] })));
  assert.equal(models()[0], 'xialong-v1'); assert.ok(models().length > 1 && models().slice(1).every((m) => m === 'glm-4-6'), models().join());
  calls = []; await readEvents(await turn(req('/api/turn', 'good', { mode: 'continue', writer: 'glm', traits })));
  assert.equal(models()[0], 'glm-4-6');
  globalThis.textReply = { replies: ['hey'] };
  calls = []; await chapter(req('/api/chapter', 'good', { action: 'text', message: 'hi', protagonist: 'Jake', character: { name: 'Mindy Lee', textStyle: 'Loose typist.' } }));
  assert.equal(models()[0], 'xialong-v1');
  globalThis.noXialong = true;
  calls = []; const r = await chapter(req('/api/chapter', 'good', { action: 'text', message: 'hi', protagonist: 'Jake', character: { name: 'Mindy Lee', textStyle: 'Loose typist.' } }));
  assert.deepEqual((await r.json()).replies, ['hey']); assert.deepEqual(models().slice(0, 2), ['xialong-v1', 'glm-4-6']);
  restWriter(0);
  calls = []; const ev = await readEvents(await turn(req('/api/turn', 'good', { mode: 'continue', traits })));
  assert.match(ev[0].writerNote, /needs an Opus plan/); assert.equal(ev.at(-1).narrative, 'You wait by the gate.');
  calls = []; await readEvents(await turn(req('/api/turn', 'good', { mode: 'continue', traits }))); assert.equal(models()[0], 'glm-4-6'); // doesn't keep knocking
  restWriter(0); globalThis.noXialong = false; globalThis.textReply = null;
});

const V5PLAN = { summary: 'Rain falls on the quad at dusk. Mindy stands on the left holding an umbrella over Jake. "Get under here," she says. Jake laughs, soaked.', setting: 'campus quad, rain, dusk', camera: 'cowboy shot',
  people: [{ name: 'Mindy Lee', position: 'left', expression: 'grin', does: 'She holds the umbrella over Jake and grins.' }, { name: 'Jake', position: 'right', expression: 'laughing', does: 'You laugh, dripping wet.' }] };
const v5req = (over = {}) => image(req('/api/image', 'good', { action: 'render', kind: 'scene', model: 'v5', plan: V5PLAN, character: { name: 'Jake' }, looks: { Jake: 'boy, brown hair, hoodie' },
  cast: [{ name: 'Mindy Lee', imagePrompt: '1girl, blonde hair, yellow raincoat' }], ages: { 'Mindy Lee': 21, Jake: 22 }, ...over }));
const pics = () => calls.filter((c) => c.url.includes('generate-image')).map((c) => JSON.parse(c.opts.body));

test('V5 pictures: plain sentences without names or quotes, its own request shape, V4.5 gets the tag prompt if it steps in', async () => {
  calls = []; let j = await (await v5req()).json();
  let p = pics()[0];
  assert.equal(j.model, 'nai-diffusion-5-full'); assert.equal(p.parameters.params_version, 4); assert.equal(p.parameters.ucPreset, undefined);
  assert.match(p.input, /^1girl, 1boy, campus quad, rain, dusk, cowboy shot, .*very aesthetic, masterpiece, no text\. Rain falls on the quad at dusk\. The blonde-haired woman stands on the left holding an umbrella over the brown-haired man\. The brown-haired man laughs, soaked\.$/);
  assert.doesNotMatch(p.input, /Get under here|Mindy|Jake/);
  assert.match(p.parameters.v4_prompt.caption.char_captions[0].char_caption, /yellow raincoat, .*\. She holds the umbrella over the brown-haired man and grins\.$/);
  globalThis.rejectModel = 'nai-diffusion-5-full'; calls = []; j = await (await v5req()).json(); globalThis.rejectModel = null;
  p = pics()[1]; assert.equal(p.model, 'nai-diffusion-4-5-full'); assert.equal(p.parameters.params_version, 3);
  assert.match(p.input, /location, very aesthetic/); assert.doesNotMatch(p.parameters.v4_prompt.caption.char_captions[0].char_caption, /She holds/);
});

test('portrait references: one person by default, two on V5 when asked, same outfit or not, never when anyone is undressed', async () => {
  const refs = [{ name: 'Mindy Lee', image: 'data:image/png;base64,TUlORFk=' }, { name: 'Jake', image: 'SkFLRQ==' }];
  const solo = { ...V5PLAN, people: [V5PLAN.people[0]] };
  const kinds = () => (pics()[0].parameters.director_reference_descriptions || []).map((d) => d.caption.base_caption);
  calls = []; let j = await (await v5req({ plan: solo, references: refs })).json();
  assert.equal(j.usedReference, true); assert.deepEqual(pics()[0].parameters.director_reference_images, ['TUlORFk=']); assert.deepEqual(kinds(), ['character_mainoutfit']);
  assert.deepEqual(pics()[0].parameters.director_reference_secondary_strength_values, [0]);
  calls = []; await v5req({ plan: solo, references: refs, cast: [{ name: 'Mindy Lee', imagePrompt: '1girl, blonde hair, yellow raincoat', outfit: 'black dress' }] }); assert.deepEqual(kinds(), ['character']); // changed clothes
  calls = []; await v5req({ references: refs }); assert.deepEqual(kinds(), []);
  calls = []; await v5req({ references: refs, refEveryone: true }); assert.equal(kinds().length, 2);
  calls = []; await v5req({ references: refs, refEveryone: true, model: 'v45' }); assert.deepEqual(kinds(), []); // V4.5 blends them
  for (const plan of [{ ...solo, people: [{ ...solo.people[0], dress: 'nude' }] }, { ...solo, people: [{ ...solo.people[0], dress: 'towel' }] }]) {
    calls = []; await v5req({ plan, references: refs, nsfw: true, spicy: true }); assert.deepEqual(kinds(), []);
  }
});

test('V5 sentences keep the same limits as the tags: adults only, nothing unwilling, clothed unless allowed', async () => {
  const { safeProse } = await import('../netlify/lib/art.mjs');
  const t = 'They are in the kitchen. She is naked on the counter. He kisses her neck. She is crying. She smiles.';
  assert.equal(safeProse(t), 'They are in the kitchen. He kisses her neck. She is crying. She smiles.');
  assert.equal(safeProse(t, { allAdult: false }), 'They are in the kitchen. She is crying. She smiles.');
  assert.doesNotMatch(safeProse(t, { explicit: true, tender: true }), /crying/);
  assert.equal(safeProse('A schoolgirl waits. The lamp is on.', { explicit: true }), 'The lamp is on.');
  assert.equal(safeProse('She unbuttons her blouse. The lamp is on.', { explicit: true, bare: true }), 'The lamp is on.');
  // someone without a confirmed age: no kissing in tags or sentences, even with explicit pictures on
  calls = []; await v5req({ nsfw: true, spicy: true, ages: { Jake: 22 }, plan: { summary: 'They stand by the gate. She kisses him.', setting: 'gate', people: [{ name: 'Mindy Lee', does: 'She kisses him.', action: { tag: 'kiss', role: 'source' } }, { name: 'Jake', action: { tag: 'kiss', role: 'target' } }] } });
  assert.doesNotMatch(JSON.stringify(pics()[0]).replace(/"(?:uc|negative_prompt|base_caption)":"lowres[^"]*"/g, ''), /kiss/i);
});

test('📱 the writer just types: plain lines become bubbles, tags become touches, the other side is never written', async () => {
  const { parseChat, humanize, pickTextShape, overused, chatLog, cleanStyle, carefulTypist } = await import('../netlify/lib/texting.mjs');
  const p = parseChat('[react 😂]\nMindy: wait\nthat was YOU??\n[typing]\n(she laughs)\n— later —\n[photo: Mindy holding a wet umbrella by the café door]\nJake: yeah\nomg', { name: 'Mindy Lee', you: 'Jake' });
  assert.deepEqual(p, { replies: ['wait', 'that was YOU??'], react: '😂', hesitate: true, photo: 'Mindy holding a wet umbrella by the café door' });
  assert.deepEqual(parseChat('[left on read]', {}), { replies: [], wait: 'ignore' });
  assert.deepEqual(parseChat('[busy]\nsorry, shift was hell', {}), { replies: ['sorry, shift was hell'], wait: 'busy' });
  // nobody types like this
  assert.deepEqual(humanize(['Well — that is interesting; tell me more.', 'You came, Jake!', '*smirks* ok Jake', 'No.', 'No.'], { you: 'Jake Moss' }), ['Well that is interesting, tell me more', 'You came!', 'ok Jake', 'No.']);
  assert.deepEqual(humanize(['I will be there at six. Please bring the documents.'], { style: 'Careful typist. caps: proper' }), ['I will be there at six. Please bring the documents.']);
  const long = humanize(['i dont even know where to start. she came in at like two in the morning and woke everyone up. then she cried about the car for an hour. im so tired i could sleep standing up.'], {});
  assert.ok(long.length >= 2 && long.every((x) => x.length <= 100), JSON.stringify(long));
  // length varies with what you wrote
  const spread = (o) => { const n = {}; for (let i = 0; i < 100; i++) { const k = pickTextShape({ ...o, rand: () => i / 100 }); n[k] = (n[k] || 0) + 1; } return n; };
  assert.ok(spread({ said: 'can we talk about last night' }).real >= 60); assert.ok(!spread({ said: 'k' }).real); assert.ok(Object.keys(spread({ said: 'what are you doing this weekend' })).length >= 5);
  assert.deepEqual(overused(['lol no 😂', 'lol what 😂?', 'when?? 😂']), ["don't end on a question this time", 'no emoji this time', 'don\'t start a bubble with "lol"']);
  assert.equal(chatLog([{ from: 'you', text: 'hey' }, { from: 'them', text: 'hi', later: true }], { name: 'Mindy', you: 'Jake' }), 'Jake: hey\n— later —\nMindy: hi');
  const st = cleanStyle({ typist: 'careful', caps: 'proper', punctuation: 'full stops always', emoji: 'none', samples: ['Running ten minutes late.', 'Noted.'] });
  assert.equal(st, 'Careful typist. caps: proper; punctuation: full stops always; emoji: none. Sounds like: “Running ten minutes late.” “Noted.”'); assert.ok(carefulTypist(st));
  assert.equal(cleanStyle({}), '');
});

test('💞 romance on the server: adults only, every time', async () => {
  const { default: profile } = await import('../netlify/functions/profile.mjs'), real = globalThis.fetch;
  try {
    let asked = 0; globalThis.fetch = async (url, opts = {}) => { if (!String(url).includes('chat/completions')) return real(url, opts); asked++; return new Response(JSON.stringify({ choices: [{ message: { content: '{"stage":"together","why":"she said yes"}' } }] }), { headers: { 'content-type': 'application/json' } }); };
    const go = async (o) => { const r = await profile(req('/api/profile', 'good', { action: 'romance', protagonist: 'Jake', character: { name: 'Mindy', age: 25 }, passages: ['She said yes.'], ...o })); return [r.status, await r.json()]; };
    let [st, j] = await go({}); assert.equal(st, 200); assert.equal(j.stage, 'together');
    asked = 0; for (const o of [{ character: { name: 'Mindy', age: 17 } }, { character: { name: 'Mindy' } }, { character: { name: 'Mindy', age: 'x' } }, { protagonistAge: 16 }]) assert.equal((await go(o))[0], 403, JSON.stringify(o)); assert.equal(asked, 0, 'never even asked');
    assert.equal((await go({ passages: [] }))[0], 400);
  } finally { globalThis.fetch = real; }
  const lore = [{ name: 'Mindy Knowles (character)', npc: 'Mindy Knowles', text: 'x', age: 25, present: true }, { name: 'Lily Park (character)', npc: 'Lily Park', text: 'x', age: 16, present: true }, { name: 'Sam Roe (character)', npc: 'Sam Roe', text: 'x', present: true }];
  const romance = ['Mindy Knowles', 'Lily Park', 'Sam Roe'].map((name) => ({ name, pace: 'fast', stage: 'flirting' }));
  const sys = async (o) => { scripted = 'The door opens.'; calls = []; await readEvents(await turn(req('/api/turn', 'good', { mode: 'continue', character: { name: 'Jake' }, surpriseChance: 0, event: null, lore, romance, pastScenes: [{ name: 'Lily Park', mood: 'shy' }], ...o }))); return calls.filter((c) => c.url.includes('chat')).map((c) => c.opts.body).join(''); };
  let t = await sys({ spice: { heat: 'suggestive' } }); assert.match(t, /- Mindy Knowles: They know what they want/); assert.doesNotMatch(t, /- (?:Lily Park|Sam Roe): They know/);
  for (const o of [{ spice: { heat: 'fade' } }, {}, { spice: { heat: 'explicit' }, character: { name: 'Jake', age: 16 } }]) assert.doesNotMatch(await sys(o), /PERSON BY PERSON/, JSON.stringify(o));
});

test('🧠 personalities: worked out on the server, and used by the narrator, texts, plans and off-screen lives', async () => {
  const { default: profile } = await import('../netlify/functions/profile.mjs'), { default: chapter } = await import('../netlify/functions/chapter.mjs'), { PERSONA_KEYS } = await import('../public/persona.js'), real = globalThis.fetch;
  const P = Object.fromEntries(PERSONA_KEYS.map((k) => [k, `The ${k} sentence goes here`]));
  try {
    let replies = [], asked = [];
    globalThis.fetch = async (url, opts = {}) => { if (!String(url).includes('chat/completions')) return real(url, opts); asked.push(JSON.parse(opts.body)); return new Response(JSON.stringify({ choices: [{ message: { content: replies.shift() ?? '' } }] }), { headers: { 'content-type': 'application/json' } }); };
    const go = async (fn, path, body, ...r) => { replies = r; asked = []; const res = await fn(req(path, 'good', body)); return [res.status, await res.json()]; };
    let [st, j] = await go(profile, '/api/profile', { action: 'depth', character: { name: 'Mindy Lee' } }, 'hmm', JSON.stringify(P)); assert.equal(st, 200); assert.deepEqual(j.persona, P); assert.equal(asked.length, 2, 'asked again when garbled');
    [st] = await go(profile, '/api/profile', { action: 'depth', character: {} }); assert.equal(st, 400);
    [st, j] = await go(profile, '/api/profile', { action: 'depth', character: { name: 'M' } }, 'x', 'x'); assert.equal(st, 502); assert.match(j.error, /garbled/);
    [st, j] = await go(profile, '/api/profile', { action: 'grow', character: { name: 'M' }, persona: P, chapter: 'He left.' }, '{"changed":true,"field":"fear","now":"Being left behind again","why":"He left"}'); assert.equal(j.field, 'fear');
    [st] = await go(profile, '/api/profile', { action: 'grow', character: { name: 'M' }, persona: P }); assert.equal(st, 400);
    await go(chapter, '/api/chapter', { action: 'text', message: 'hey', protagonist: 'Jake', character: { name: 'Mindy', textStyle: 'Loose typist.', depth: 'Afraid of deep water.' } }, 'hey u'); assert.match(asked[0].messages[1].content, /Who they are underneath[^\n]*: Afraid of deep water/);
    await go(chapter, '/api/chapter', { action: 'offscreen', protagonist: 'Jake', characters: [{ name: 'Mindy', depth: 'Afraid of deep water.' }] }, '{"characters":[]}'); assert.match(asked[0].messages[1].content, /who they are underneath: Afraid of deep water/);
    await go(chapter, '/api/chapter', { action: 'plan', protagonist: 'Jake', cast: [{ name: 'Mindy', summary: 'a clerk', depth: 'Hides: a debt.' }, 'Rook'] }, '{}', '{}'); assert.match(asked[0].messages[1].content, /Mindy — a clerk \(Hides: a debt\.\)/); assert.match(asked[0].messages[0].content, /conflicts come from two people wanting things/);
    await go(chapter, '/api/chapter', { action: 'plan', protagonist: 'Jake', cast: ['Rook'] }, '{}', '{}'); assert.doesNotMatch(asked[0].messages[0].content, /want, fear and hide/);
  } finally { globalThis.fetch = real; }
  // a full scene's worth of character notes reaches the narrator whole, down to the last line
  scripted = 'The door opens.'; calls = [];
  await readEvents(await turn(req('/api/turn', 'good', { mode: 'continue', character: { name: 'Jake' }, surpriseChance: 0, event: null, castNote: `${'x'.repeat(7000)} THE LAST LINE` })));
  assert.match(calls.filter((c) => c.url.includes('chat')).map((c) => c.opts.body).join(''), /THE LAST LINE/);
});

test('📱 lifelike: a feeling behind every reply, no floods, no polite filler, and no two people sound the same', async () => {
  const { parseChat, humanize, robotic, pickTextShape, mostBubbles, writerRules, stylePrompt, cleanStyle } = await import('../netlify/lib/texting.mjs');
  // the feeling is read, kept, and never shown
  assert.deepEqual(parseChat('[mood: stung he forgot, pretending not to be]\noh cool. cool cool cool', {}), { mood: 'stung he forgot, pretending not to be', replies: ['oh cool. cool cool cool'] });
  assert.deepEqual(parseChat('Mood: giddy\nno way', {}).replies, ['no way']); assert.deepEqual(parseChat('[mood: fed up] whatever', {}).replies, ['whatever']); assert.deepEqual(parseChat('[mood: fed up', {}), { mood: 'fed up', replies: [] });
  assert.deepEqual(parseChat('im in such a mood today', {}).replies, ['im in such a mood today']);
  // floods are joined up, long ones still end
  assert.deepEqual(humanize(['nooo', 'ok', 'who do i need to fight'], { max: 2 }), ['nooo, ok', 'who do i need to fight']);
  assert.deepEqual(humanize(['No', 'I am at work'], { style: 'Careful typist.', max: 1 }), ['No. I am at work']);
  for (let max = 1; max <= 3; max++) for (const len of [3, 60, 140, 400]) { const o = humanize(Array.from({ length: 6 }, (_, i) => `${i} ${'word '.repeat(len / 5)}`), { max }); assert.ok(o.length <= max && o.length, `${max} ${len}`); }
  assert.equal(humanize(['x'.repeat(40) + '. ' + 'y'.repeat(140) + '.'], { max: 1 }).length, 1);
  assert.deepEqual(['one', 'two', 'burst', 'side', 'flat', 'long', 'bye', 'real'].map(mostBubbles), [3, 3, 4, 3, 1, 2, 1, 3]);
  const shapes = (o) => new Set(Array.from({ length: 100 }, (_, i) => pickTextShape({ ...o, rand: () => i / 100 })));
  assert.ok(!shapes({ said: 'k' }).has('flat') && !shapes({ said: 'what are you up to later' }).has('flat')); assert.ok(shapes({ said: 'k', cold: true }).has('flat')); assert.ok(shapes({ said: 'i had such a bad day' }).has('real'));
  // polite filler
  for (const r of [["well i guess it's good you think so", "i'm glad you're okay"], ["That's good to hear."], ['i understand', 'ok'], ['so your boss yelled again today']]) assert.ok(robotic(r, 'my boss yelled again today'), r[0]);
  for (const r of [['ok good bc i rewrote that text like nine times'], ['nooo', 'who do i need to fight'], ['No.'], ['k'], ["i'm glad you're okay", 'now explain why there is a goat in my kitchen'], ['sounds good'], ['😂']]) assert.ok(!robotic(r, 'you didnt bother me'), r[0]);
  // everyone different from the rest of the cast, and what the player tuned is kept
  const sp = stylePrompt({ name: 'Maya', others: [{ name: 'Chloe', style: 'Loose typist. caps: none' }, { name: 'x' }], was: 'never says sorry' });
  assert.match(sp.system, /NOBODY SOUNDS THE SAME/); assert.match(sp.user, /- Chloe: Loose typist/); assert.match(sp.user, /never says sorry/); assert.doesNotMatch(stylePrompt({ name: 'Maya' }).system, /NOBODY SOUNDS/);
  assert.match(cleanStyle({ caps: 'none', funny: 'deadpan', 'shows care': 'insults', 'when nervous': 'too many commas' }), /funny: deadpan; shows care: insults; when nervous: too many commas/);
  const w = writerRules({ name: 'Maya Reyes', you: 'Alex', shape: 'burst', mood: 'jealous' }); assert.match(w, /Never more than 4/); assert.match(w, /Last time they texted they were: jealous/); assert.match(w, /nothing romantic/); assert.match(w, /When something makes them curious they ask/);
  assert.doesNotMatch(writerRules({ name: 'Maya', you: 'Alex', adult: true }), /nothing romantic/);
  // the whole way through: filler is asked for once more, with the reason; the feeling comes back with the reply
  const { default: chapter } = await import('../netlify/functions/chapter.mjs'), real = globalThis.fetch;
  try {
    let replies = [], asked = [];
    globalThis.fetch = async (url, opts = {}) => { if (!String(url).includes('chat/completions')) return real(url, opts); if (/You check whether a text message/.test(opts.body)) return new Response(JSON.stringify({ choices: [{ message: { content: '{"answers": true}' } }] }), { headers: { 'content-type': 'application/json' } }); asked.push(JSON.parse(opts.body)); return new Response(JSON.stringify({ choices: [{ message: { content: replies.shift() ?? '' } }] }), { headers: { 'content-type': 'application/json' } }); };
    const go = async (r, o = {}) => { replies = r; asked = []; return (await chapter(req('/api/chapter', 'good', { action: 'text', message: 'you didnt bother me', protagonist: 'Jake', ...o, character: { name: 'Chloe Park', textStyle: 'Loose typist.', mood: 'mortified', ...o.character } }))).json(); };
    let j = await go(["[mood: relieved]\ni'm glad you're okay", '[mood: relieved, still mortified]\nok good bc i typed that out like a hundred times']);
    assert.deepEqual(j, { replies: ['ok good bc i typed that out like a hundred times'], mood: 'relieved, still mortified' }); assert.equal(asked.length, 2); assert.match(asked[0].messages[0].content, /they were: mortified/); assert.match(asked[1].messages[0].content, /polite filler anyone could have sent/);
    j = await go(["i'm glad you're okay", 'thats good to hear']); assert.deepEqual(j.replies, ["i'm glad you're okay"]); assert.equal(asked.length, 2, 'only once');
    j = await go(['[mood: smug]\na\nb\nc\nd\ne']); assert.ok(j.replies.length <= 4); assert.equal(asked.length, 1);
    j = await go(['[mood: imagining him naked]\nhey']); assert.equal(j.mood, undefined, 'not without the 18+ checks'); 
    // no style yet: made with the others in mind; if that fails, the old one still works
    j = await go(['{"typist":"loose","caps":"none","emoji":"none","funny":"deadpan"}', 'what'], { others: [{ name: 'Maya', style: 'Careful typist.' }], character: { textStyle: '', textStyleWas: 'shouts' } });
    assert.match(asked[0].messages[1].content, /- Maya: Careful typist/); assert.match(j.style, /funny: deadpan/);
    j = await go(['no', 'no', 'what'], { character: { textStyle: '', textStyleWas: 'shouts a lot' } }); assert.equal(j.style, undefined); assert.match(asked.at(-1).messages[0].content, /keep to it exactly[^\n]*:\nshouts a lot/);
  } finally { globalThis.fetch = real; }
});

test('📱 a conversation, not a speech: replies match yours in length, stop at a question, and voice messages are rare and short', async () => {
  const { oneTurn, textBudget, humanize, voiceAllowed, wantsVoice, spokenNote, chatLog, writerRules } = await import('../netlify/lib/texting.mjs');
  // like the real one that prompted this: two paragraphs, a question, and an answer to her own question
  const wall = ["i have good eyes and even better imagination, and when something that interesting is happening outside my window... let's just say I made sure to pay attention 😏", 'so tell me more about how the match felt. don\'t hold back on my account ;)I love hearing about it'];
  for (const shape of ['one', 'two', 'burst', 'side', 'long', 'real']) for (const said of ['you saw us?', 'x'.repeat(200)]) {
    const budget = textBudget({ shape, said }), o = oneTurn(humanize(wall, { max: 3 }), budget); assert.ok(o.length && o.join('').length <= budget * 1.6, `${shape} ${o.join('|')}`); assert.ok(!/\b(?:and|but|when|so),?$/.test(o.at(-1)), o.at(-1)); }
  assert.ok(textBudget({ said: 'ok cool' }) <= 125 && textBudget({ said: 'tell me what happened' }) >= 340 && textBudget({ shape: 'bye' }) <= 90 && textBudget({ shape: 'real', said: 'x'.repeat(300), initiate: true }) <= 200);
  // once they ask, they don't stack extra filler or answer it themselves
  assert.deepEqual(oneTurn(['wait which boss?', 'the tall one or the loud one']), ['wait which boss?', 'the tall one or the loud one'].slice(0, 2)); assert.deepEqual(oneTurn(['wait what?? who told you that? i swear if it was rook', 'hello']), ['wait what?? who told you that? i swear if it was rook']);
  assert.deepEqual(oneTurn(['which part was best? the start or the end? dont answer that']), ['which part was best?']); assert.deepEqual(oneTurn(['no way 😭', 'you actually came??', 'ok im coming down']), ['no way 😭', 'you actually came??', 'ok im coming down']);
  assert.deepEqual(oneTurn(['was it the red dress we saw? 😳']), ['was it the red dress we saw? 😳']); assert.deepEqual(oneTurn(['hmm... ok. so. no.']), ['hmm... ok. so. no.']); assert.deepEqual(oneTurn([]), []);
  // smileys survive
  assert.deepEqual(humanize(['not my problem ;)I warned you', 'ok ;) see u; later'], {}), ['not my problem ;) I warned you', 'ok ;) see u, later']);
  // voice
  const v = [{ from: 'them', text: '[voice message] hi' }]; assert.ok(voiceAllowed({ thread: [] }) && !voiceAllowed({ thread: v }) && voiceAllowed({ thread: v, said: 'Send me a voice message?' }) && !voiceAllowed({ thread: [], initiate: true })); assert.ok(!wantsVoice('whats up'));
  const s = spokenNote("Alex, okay so I was thinking about it all day. Did you mean it, what you said on the roof? You know what, don't answer that 😉 I will figure it out.", 'Alex Stone'); assert.ok(s.length <= 160 && /roof\?$/.test(s) && !/😉/.test(s), s);
  // how they used to go on isn't taught back; yours is read in full
  const log = chatLog([{ from: 'them', text: 'a'.repeat(300) }, { from: 'you', text: 'b'.repeat(300) }], { name: 'M', you: 'J', brief: true }); assert.ok(/b{300}/.test(log) && !/a{200}/.test(log)); assert.match(chatLog([{ from: 'them', text: 'a'.repeat(300) }], { name: 'M', you: 'J' }), /a{300}/);
  assert.match(writerRules({ name: 'M', you: 'J' }), /IT IS A CONVERSATION/); assert.doesNotMatch(writerRules({ name: 'M', you: 'J', voice: false }), /\[voice:/);
  // through the server
  const { default: chapter } = await import('../netlify/functions/chapter.mjs');
  const go = async (textReply, o = {}) => { globalThis.textReply = textReply; return (await chapter(req('/api/chapter', 'good', { action: 'text', message: 'you saw us?', protagonist: 'Alex', character: { name: 'Chloe Park', textStyle: 'Loose typist.' }, ...o }))).json(); };
  const speech = `${wall.join('\n')}\n[voice: Alex, wow. Listening to this is almost as good as being there. Did you win? Okay one last question, which moment would you pick? Never mind, I will work it out myself later.]`;
  let j = await go(speech, { thread: v }); assert.equal(j.voice, undefined); assert.ok(j.replies.length <= 4 && j.replies.join(' ').length <= 320);
  j = await go(speech, { message: 'send me a voice message?', thread: v }); assert.ok(j.voice.length <= 160 && j.replies.length <= 1);
  j = await go('[voice: only talking here]', { thread: v }); assert.deepEqual(j.replies, ['only talking here']);
  globalThis.textReply = null;
});

test('📱 how they feel stays behind the scenes: a note about the character is never one of their texts', async () => {
  const { innerNote, dropNotes, cleanThread } = await import('../public/textline.js'), { parseChat } = await import('../netlify/lib/texting.mjs'), N = 'Chloe Vance';
  for (const x of ['Chloe Vance is shutting down, pulling away emotionally', 'Chloe Vance is shutting down, pulling away emotionally.', 'Chloe is hurt and getting defensive', 'Chloe feels betrayed', 'Chloe seems guarded now.', 'She is hurt and pulling away.', 'Shutting down, pulling away emotionally', 'hurt, guarded, closing off', '(Chloe Vance is putting up walls)', 'Chloe Vance is trying to stay calm', "Chloe's pulling away"]) { assert.ok(innerNote(x, N), x); assert.equal(dropNotes(x, N), '', x); }
  for (const x of ['but friends dont lie to each other first', 'chloe needs coffee', 'Chloe Vance has entered the chat', 'Chloe Vance is officially a senior!!', 'Chloe is not amused lol', 'im shutting down', 'I am hurt and honestly pulling away', "she's pissed at me", 'my mom is upset', 'he hurt me', 'the bar is shutting down', "Rook's angry again", 'Dana is upset, call her', 'hurt?', 'pulling away from the station now', 'you hurt my feelings', 'cold', 'shes being so cold to everyone', 'youre so cold and distant lately', 'stay distant then', 'hurt people hurt people', 'Fine.', 'ok']) { assert.ok(!innerNote(x, N), x); assert.equal(dropNotes(x, N), x); }
  assert.equal(dropNotes('friends dont lie first. Chloe Vance is shutting down, pulling away emotionally', N), 'friends dont lie first.');
  const say = (t) => parseChat(t, { name: N, you: 'Jake' });
  assert.deepEqual(say('but friends dont lie to each other first\nChloe Vance is shutting down, pulling away emotionally'), { replies: ['but friends dont lie to each other first'], mood: 'Chloe Vance is shutting down, pulling away emotionally' });
  assert.deepEqual(say('[mood: stung]\nok\nChloe Vance is shutting down').mood, 'stung');
  assert.deepEqual(say('[mood: stung that he lied,\nChloe Vance is shutting down, pulling away emotionally]\nok').replies, ['ok']); assert.deepEqual(say('[mood: hurt (he lied). Chloe is pulling away]\nok').replies, ['ok']); assert.deepEqual(say('[mood: smug] told you').replies, ['told you']); assert.deepEqual(say('ok\n[react 😂]'), { replies: ['ok'], react: '😂' });
  assert.deepEqual(cleanThread([{ from: 'them', text: 'but friends dont lie to each other first', n: 1 }, { from: 'them', text: 'Chloe Vance is shutting down, pulling away emotionally', n: 1 }, { from: 'you', text: 'Chloe Vance is shutting down', n: 1 }], N).map((m) => m.text), ['but friends dont lie to each other first', 'Chloe Vance is shutting down'], 'gone from saved chats too; yours are never touched');
  // the whole way through, in both shapes a reply can come in; only a note → asked again
  const { default: chapter } = await import('../netlify/functions/chapter.mjs'), real = globalThis.fetch;
  try {
    let replies = [], asked = 0; const out = (content) => new Response(JSON.stringify({ choices: [{ message: { content } }] }), { headers: { 'content-type': 'application/json' } });
    globalThis.fetch = async (url, opts = {}) => { if (!String(url).includes('chat/completions')) return real(url, opts); if (/You check whether a text message/.test(opts.body)) return out('{"answers":true}'); asked++; return out(replies.shift() ?? ''); };
    const go = async (...r) => { replies = r; asked = 0; return (await chapter(req('/api/chapter', 'good', { action: 'text', message: 'i thought we were friends', protagonist: 'Jake', character: { name: N, textStyle: 'Loose typist.' } }))).json(); };
    let j = await go('but friends dont lie to each other first\nChloe Vance is shutting down, pulling away emotionally'); assert.deepEqual(j.replies, ['but friends dont lie to each other first']); assert.equal(asked, 1);
    j = await go('{"replies":["friends dont lie","Chloe Vance is shutting down, pulling away emotionally"]}'); assert.deepEqual(j.replies, ['friends dont lie']);
    j = await go('Chloe Vance is shutting down, pulling away emotionally', 'whatever jake'); assert.deepEqual(j.replies, ['whatever jake']); assert.equal(asked, 2);
  } finally { globalThis.fetch = real; }
});

test('a passage with a nameless “demanded” is saved with the name in; when it is unclear, the bookkeeping model is asked', async () => {
  const lore = [{ name: 'Chloe Vance', npc: 'Chloe Vance', kind: 'character', text: 'A friend.', present: true, stats: { trust: 5 } }, { name: 'Rook Hale', npc: 'Rook Hale', kind: 'character', text: 'A rival.', present: true, stats: { trust: 5 } }];
  const go = async (text) => { scripted = text; calls = []; const ev = await readEvents(await turn(req('/api/turn', 'good', { mode: 'act', input: '> I walk in.', character: { name: 'Jake' }, surpriseChance: 0, lore, cast: lore.map((l) => ({ name: l.name, present: true })) }))); return ev.find((e) => e.type === 'done').narrative; };
  assert.match(await go('Chloe folds her arms. “Where were you?” demanded.'), /“Where were you\?” Chloe demanded\./); assert.ok(!calls.some((c) => /say who speaks certain lines/.test(c.opts?.body || '')));
  assert.match(await go('Rook and Chloe turn. “Where were you?” demanded.'), /“Where were you\?” (?:\p{Lu}\p{L}+ )?demanded\./u); assert.ok(calls.some((c) => /say who speaks certain lines/.test(c.opts?.body || '')));
  const told = calls.filter((c) => c.url.includes('chat')).map((c) => JSON.parse(c.opts.body)).find((b) => b.stream); assert.ok(told.frequency_penalty <= 0.15, 'names are repeated words too'); assert.match(told.messages[0].content, /The reader always knows who is talking/);
});

test('🧭 turning points on the server: suggested, planned toward, and noticed when they happen', async () => {
  const { default: chapter } = await import('../netlify/functions/chapter.mjs'), real = globalThis.fetch; let reply = '', asked = [];
  try {
    globalThis.fetch = async (url, opts = {}) => { if (!String(url).includes('chat/completions')) return real(url, opts); asked.push(JSON.parse(opts.body)); return new Response(JSON.stringify({ choices: [{ message: { content: reply } }] }), { headers: { 'content-type': 'application/json' } }); };
    const go = async (r, body) => { reply = JSON.stringify(r); asked = []; const x = await chapter(req('/api/chapter', 'good', { protagonist: 'Jake', ...body })); return { status: x.status, ...(await x.json()) }; };
    let j = await go({ points: ['Mira’s brother comes back alive', 'The harbour closes for good'] }, { action: 'points', arc: 'Clear your name', want: 2 }); assert.deepEqual(j.points, ['Mira’s brother comes back alive', 'The harbour closes for good']); assert.equal((await go({}, { action: 'points' })).status, 400); assert.equal((await go({ points: [] }, { action: 'points', arc: 'x' })).status, 502);
    const points = [{ id: 'p1', text: 'Mira learns who sold the ledger' }, { id: 'p2', text: 'The lighthouse burns down', mine: true }], plan = { title: 'T', goal: 'G', climax: 'C', beats: [{ kind: 'setup', text: 'Something happens here' }], point: 'A', reach: true, swap: { point: 'B', text: 'Another thing happens instead' } };
    j = await go(plan, { action: 'plan', number: 5, arc: 'Clear your name', goalAge: 5, sincePoint: 3, points }); assert.equal(j.plan.point, 'p1'); assert.equal(j.plan.reach, true); assert.equal(j.plan.swap, undefined); let sys = asked[0].messages[0].content, usr = asked[0].messages[1].content; assert.match(sys, /TURNING POINTS/); assert.match(usr, /A\. Mira learns/);
    j = await go(plan, { action: 'plan', number: 1, points }); assert.ok(!/TURNING POINTS/.test(asked[0].messages[0].content)); assert.equal(j.plan.point, undefined, 'no main goal yet'); await go(plan, { action: 'plan', number: 5, arc: 'x', goalAge: 7, points }); assert.match(asked[0].messages[0].content, /This is the finale: use one only/);
    await go(plan, { action: 'plan', number: 5, arc: 'x', goalAge: 3 }); assert.ok(!/TURNING POINTS|"swap"/.test(asked[0].messages[0].content), 'without any, planning is as it was');
    await go(plan, { action: 'plan', number: 5, arc: 'x', goalAge: 3, points, previous: { mid: true, title: 'T', point: 'p2' } }); assert.match(asked[0].messages[0].content, /heading for B/);
    j = await go({ title: 'T', summary: 'S', moments: [], reached: [{ point: 'A', how: 'She read it aloud.' }] }, { passages: ['x'], points }); assert.deepEqual(j.reached, [{ id: 'p1', how: 'She read it aloud.' }]); j = await go({ title: 'T', summary: 'S', reached: [{ point: 'A' }] }, { passages: ['x'] }); assert.equal(j.reached, undefined);
  } finally { globalThis.fetch = real; }
});

test('📱 they answer what you wrote: off-topic replies are caught, unfinished answers are finished, a heart is not an answer to a question', async () => {
  const { copiedExample, oneTurn } = await import('../netlify/lib/texting.mjs');
  assert.ok(copiedExample(['was it the parallel parking'], 'how was work') && !copiedExample(['was it the parallel parking'], 'failed my driving test') && !copiedExample(['ok cool'], ''));
  assert.deepEqual(oneTurn(['what do you think lol?', 'yeah ill be there at 8'], 240, { owes: true }), ['what do you think lol?', 'yeah ill be there at 8'], 'the answer to your question is not cut off'); assert.deepEqual(oneTurn(['yeah ill be there', 'are you bringing the car?', 'dont answer that'], 240, { owes: true }).length, 2);
  const { default: chapter } = await import('../netlify/functions/chapter.mjs'), real = globalThis.fetch;
  try {
    let replies = [], looks = [], asked = [], checks = [];
    const out = (content) => new Response(JSON.stringify({ choices: [{ message: { content } }] }), { headers: { 'content-type': 'application/json' } });
    globalThis.fetch = async (url, opts = {}) => { if (!String(url).includes('chat/completions')) return real(url, opts); const b = JSON.parse(opts.body); if (/You check whether a text message/.test(opts.body)) { checks.push(b); return out(looks.shift() ?? '{"answers":true}'); } asked.push(b); return out(replies.shift() ?? ''); };
    const go = async (r, l = [], o = {}) => { replies = r; looks = l; asked = []; checks = []; return (await chapter(req('/api/chapter', 'good', { action: 'text', message: 'did you talk to rook about the money?', protagonist: 'Jake', character: { name: 'Chloe Park', textStyle: 'Loose typist.' }, ...o }))).json(); };
    let j = await go(['the moon looks huge tonight', 'yeah he says friday'], ['{"answers":false,"missed":"the money"}']); assert.deepEqual(j.replies, ['yeah he says friday']); assert.equal(asked.length, 2); assert.match(asked[1].messages[0].content, /didn't answer what Jake wrote \(the money\)/); assert.match(asked[1].model, /glm/);
    const user = asked[0].messages[1].content; assert.match(user, /has just read this from Jake and is answering it, nothing else:\n"did you talk to rook about the money\?"\n\nWhat Chloe Park types/); assert.match(checks[0].messages[1].content, /Chloe Park replied:\nthe moon looks huge/);
    j = await go(['yeah he says friday']); assert.equal(asked.length, 1); j = await go(['yeah he says friday'], ['hmm']); assert.deepEqual(j.replies, ['yeah he says friday'], 'no verdict: it stands'); assert.equal(checks.length, 1);
    j = await go(['ok but was it the parallel parking', 'friday, he promised']); assert.deepEqual(j.replies, ['friday, he promised']); assert.equal(checks.length, 0);
    j = await go(['[read]', 'friday']); assert.deepEqual(j.replies, ['friday'], 'a question is not left on read'); j = await go(['[react ❤️]', 'friday']); assert.deepEqual(j.replies, ['friday']);
    j = await go(['[read]'], [], { message: 'night', ending: true }); assert.deepEqual(j.replies, []);
    await go(['ok both then'], [], { owed: 'can you come at 8?' }); assert.match(asked[0].messages[1].content, /hasn't been answered yet: "can you come at 8\?"/); assert.match(checks[0].messages[1].content, /can you come at 8/);
  } finally { globalThis.fetch = real; }
});

test('your words reach the narrator last and whole, above plans, moods and surprises', async () => {
  const { playersMove } = await import('../netlify/lib/game.mjs');
  assert.match(playersMove({ mode: 'act', input: '> I say to Mindy, "where were you?"', talkTo: 'Mindy' }), /JUST SAID[^\n]*\nI say to Mindy, "where were you\?"\n[\s\S]*Mindy responds to what was actually said/); assert.match(playersMove({ mode: 'act', input: '> I open the door.' }), /JUST DID/); assert.equal(playersMove({ mode: 'continue' }), ''); assert.equal(playersMove({ mode: 'act', input: '> ' }), '');
  scripted = 'The door opens.'; calls = [];
  await readEvents(await turn(req('/api/turn', 'good', { mode: 'act', input: '> I open the red door.', character: { name: 'Jake' }, surpriseChance: 0, event: 'A storm breaks.', chapterPlan: { title: 'T', goal: 'G', climax: 'C', beats: [{ text: 'Rook arrives' }] } })));
  const m = calls.filter((c) => c.url.includes('chat')).map((c) => JSON.parse(c.opts.body)).find((b) => b.stream).messages.at(-1).content;
  assert.ok(m.lastIndexOf('I open the red door') > m.indexOf('A storm breaks') && m.lastIndexOf('I open the red door') > m.indexOf('Length:'), 'nothing comes after it'); assert.match(m, /waits for another passage\. \/nothink$/);
});

test('📱 end to end: a texting profile is made once and sent back; Xialong types; revealing photos are dropped when not allowed; notes come after', async () => {
  const { default: chapter } = await import('../netlify/functions/chapter.mjs');
  globalThis.styleReply = { typist: 'loose', caps: 'none', punctuation: 'almost none', emoji: 'only 💀', length: 'tiny, two or three in a row', samples: ['be there in 5', 'who took my charger'] };
  globalThis.textReply = 'who even let u in\n[photo: Mindy topless in the mirror]';
  calls = [];
  const j = await (await chapter(req('/api/chapter', 'good', { action: 'text', protagonist: 'Jake', message: 'hey\nu there', later: true, thread: [{ from: 'them', text: 'night' }], character: { name: 'Mindy Lee' } }))).json();
  assert.deepEqual(j.replies, ['who even let u in']); assert.equal(j.photo, undefined); assert.match(j.style, /^Loose typist\. caps: none; .*who took my charger/);
  assert.deepEqual(calls.filter((c) => c.url.includes('chat/completions')).filter((c) => !/You check whether a text message/.test(c.opts.body)).map((c) => JSON.parse(c.opts.body).model), ['glm-4-6', 'xialong-v1']);
  assert.match(globalThis.textAsked[0].content, /only 💀/); assert.match(globalThis.textAsked[1].content, /Mindy Lee: night\n— later —\nJake: hey\nJake: u there\n/);
  calls = []; await chapter(req('/api/chapter', 'good', { action: 'text', protagonist: 'Jake', message: 'hey', character: { name: 'Mindy Lee', textStyle: j.style } }));
  assert.equal(calls.filter((c) => c.url.includes('chat/completions') && !/You check whether a text message/.test(c.opts.body)).length, 1); // the profile isn't made again
  globalThis.notesReply = { moment: 'Jake promised Mindy to meet at the pier.', shift: { trust: 2, bogus: 1 }, you: { Charm: 1 }, plan: { what: 'Jake meets Mindy at the pier', when: '9 tonight' } };
  const n = await (await chapter(req('/api/chapter', 'good', { action: 'textnotes', protagonist: 'Jake', fresh: 2, yourTraits: [{ name: 'Charm', value: 9 }], character: { name: 'Mindy Lee', stats: { trust: 5 } },
    thread: [{ from: 'you', text: 'old' }, { from: 'you', text: 'pier at 9? promise' }, { from: 'them', text: 'k' }] }))).json();
  assert.deepEqual(n, { moment: 'Jake promised Mindy to meet at the pier.', shift: { trust: 2 }, you: { Charm: 1 }, plan: { what: 'Jake meets Mindy at the pier', when: '9 tonight' } });
  assert.match(globalThis.notesAsked[1].content, /Jake: old\n-----\nJake: pier at 9\? promise\nMindy Lee: k/);
  globalThis.styleReply = globalThis.textReply = globalThis.notesReply = null;
});

test('📱 a text is a text: no story narration, no leftover thinking marks; the plain model is asked again when it slips', async () => {
  const { default: chapter } = await import('../netlify/functions/chapter.mjs');
  const { noThink, isNarration, cleanThread } = await import('../public/textline.js');
  const { replyText } = await import('../netlify/lib/common.mjs');
  assert.equal(noThink('See you in court.</think>'), 'See you in court.'); assert.equal(noThink('hmm, she is cold</think>no'), 'no'); assert.equal(noThink('<think>x</think>hey<|user|>'), 'hey');
  assert.equal(replyText({ choices: [{ message: { content: '', reasoning_content: 'I should write' } }] }, { thoughts: false }), '');
  const scene = ["You can't read her expression, but you don't need to see it to feel the desperation coming off her in waves.", 'This is a turning point. This is where you tell a frightened girl to go home and lock her door, or you invite her into the mess that your life has become.',
    'Maya waits, chewing on her lower lip.', "I'm sorry.", "And then as she turns to go, the first sound of yelling erupts from behind your house. Izzy's voice, sharp and furious.", "Maya flinches at the sound, her eyes darting past you towards the light spilling out of Serena's windows."];
  assert.deepEqual(scene.map((x) => isNarration(x, 'Maya Reyes')), [true, true, true, false, true, true]);
  for (const x of ['omg her face when i told her', 'You should have seen her face when he walked in, it was priceless.', "You left your jacket at Serena's. She says come get it before Friday.", 'did you see his hair', 'When she calls you, pick up. She worries.', 'See you in court.', 'My mom is mad and her voice carries, you can hear her from the street.', 'maya needs coffee']) assert.ok(!isNarration(x, 'Maya Reyes'), x);
  const thread = cleanThread([{ from: 'you', text: 'hey', n: 1 }, ...scene.map((text) => ({ from: 'them', text, n: 1 })), { from: 'sys', text: 'Maya · trust +1' }, { from: 'them', text: 'See you in court.</think>', n: 2 }], 'Maya Reyes');
  assert.deepEqual(thread.map((m) => m.text), ['hey', "I'm sorry.", 'Maya · trust +1', 'See you in court.']);
  // the server: a scene comes back → asked again with the other model
  const models = () => calls.filter((c) => c.url.includes('chat/completions')).filter((c) => !/You check whether a text message/.test(c.opts.body)).map((c) => JSON.parse(c.opts.body).model);
  const go = async () => (await chapter(req('/api/chapter', 'good', { action: 'text', message: 'are you ok', protagonist: 'Jake', character: { name: 'Maya Reyes', textStyle: 'Loose typist.' } }))).json();
  globalThis.textReply = `${scene.slice(0, 3).join('\n')}\n“I can't go home,” she says.`; calls = [];
  assert.deepEqual((await go()).replies, ["I can't go home"]); assert.deepEqual(models(), ['xialong-v1', 'glm-4-6']); // both slipped: only what was said is kept
  assert.match(globalThis.textAsked[0].content, /not a scene/);
  globalThis.textReply = 'no\ncan i come over</think>'; calls = [];
  assert.deepEqual((await go()).replies, ['no', 'can i come over']); assert.equal(models().length, 1);
  globalThis.textReply = null;
});

test('📱 chats end: goodbyes and "ok" are not answered for ever, questions always are; nobody is glued to their phone', async () => {
  const { closing, replyPlan, replyDelay } = await import('../public/textline.js');
  for (const [t, want] of [['ok', 'ack'], ['lol', 'ack'], ['👍', 'ack'], ['thanks!', 'ack'], ['goodnight 😘', 'bye'], ['ok see you at 9', 'bye'], ['leave me alone', 'bye'], ['I got the job', ''], ['ok but why?', ''], ['no way', '']]) assert.equal(closing(t), want, t);
  const all = (o) => new Set(Array.from({ length: 50 }, (_, i) => replyPlan({ ...o, rand: () => i / 50 })));
  assert.deepEqual([...all({ said: 'are you there?', theirs: 'bye' })], ['answer']); assert.deepEqual([...all({ said: '', photo: true })], ['answer']);
  assert.deepEqual([...all({ said: 'i lied to you', theirs: 'k' })], ['answer']); assert.deepEqual([...all({ said: 'ok', theirs: 'pier at 9?' })], ['answer']);
  assert.ok(!all({ said: 'night', theirs: 'night' }).has('answer') && !all({ said: 'night', theirs: 'night' }).has('bye')); assert.ok(all({ said: 'goodnight', theirs: 'im so tired' }).has('bye'));
  for (const said of ['yes', 'no', 'ok', 'right', 'k', 'lol']) for (const hostile of [false, true]) assert.deepEqual([...all({ said, theirs: 'come over tonight', hostile })], ['answer'], said); // it means something
  assert.ok(all({ said: 'ok', theirs: 'ok cool' }).has('react')); for (const said of ['night', 'ok', 'no', 'im here now', 'leave me alone', '👍', 'x']) for (const theirs of ['', 'night', 'so what', 'ok']) for (const hostile of [false, true]) assert.ok(!all({ said, theirs, hostile }).has('none'), 'nothing you send is just ignored');
  assert.deepEqual([...all({ said: 'i got the job today, starting monday\nlol' , theirs: 'hey' })], ['answer']);
  for (const said of ['it was my boss again', 'my mom called', 'work was hell', 'i made pasta']) assert.deepEqual([...all({ said, theirs: 'who do i need to fight' })], ['answer'], said);
  assert.ok(!all({ said: 'im home', theirs: 'cool' }).has('none')); 
  assert.ok(replyDelay({ pace: 'quick', live: true, rand: () => 1 }) <= 1500); assert.ok(replyDelay({ pace: 'natural', live: true, rand: () => 0.5 }) <= 4000); assert.ok(replyDelay({ pace: 'slow', rand: () => 0 }) >= 60000);
});

test('image fidelity: props, vertical placement, mixed-dress scene prose, and bad-JSON guards', async () => {
  const { cleanPlan, planToPrompt } = await import('../netlify/lib/art.mjs');
  const plan = cleanPlan({
    summary: 'In the dim diner booth, Mindy leans over the table holding a folded letter while Jake sits slumped on the bench wearing his leather jacket.',
    props: 'folded letter, steaming coffee mug, rain-streaked window',
    setting: 'diner booth, night, rain',
    camera: 'from side, medium shot',
    people: [
      { name: 'Mindy Lee', position: 'left', vertical: 'top', pose: 'leaning forward', expression: 'serious', dress: 'nude', does: 'She leans over the table holding the folded letter.' },
      { name: 'Jake', position: 'right', vertical: 'bottom', pose: 'sitting', expression: 'surprised', dress: 'dressed', clothing: 'leather jacket', does: 'He sits in the booth in his leather jacket.' },
    ],
  }, ['Mindy Lee', 'Jake']);
  assert.equal(plan.props, 'folded letter, steaming coffee mug, rain-streaked window');
  assert.equal(plan.people[0].vertical, 'top'); assert.equal(plan.people[1].vertical, 'bottom');
  const built = planToPrompt(plan, { 'Mindy Lee': '1girl, blonde hair', Jake: '1boy, brown hair, leather jacket' }, { nsfw: true, protagonist: 'Jake', v5: true, allAdult: true });
  assert.match(built.base, /folded letter, steaming coffee mug, rain-streaked window/);
  assert.equal(built.chars[0].y, 0.3); assert.equal(built.chars[1].y, 0.7);
  // mixed dress: scene prose mentioning the dressed character's jacket is preserved instead of wiped out
  assert.match(built.prose, /leather jacket/);
  // malformed JSON returns 400 cleanly instead of throwing 500
  const { default: summarize } = await import('../netlify/functions/summarize.mjs');
  const { default: traitsFn } = await import('../netlify/functions/traits.mjs');
  for (const [fn, path] of [[image, '/api/image'], [summarize, '/api/summarize'], [traitsFn, '/api/traits']]) {
    const r = await fn(new Request(`https://x.test${path}`, { method: 'POST', headers: { authorization: 'Bearer good', 'content-type': 'application/json' }, body: '{bad' }));
    assert.equal(r.status, 400, path);
  }
});

test('😊 emoji: never cut in half, broken ones never shown or sent, tags with emoji understood, not read aloud', async () => {
  const { mend, cut, tidyEmoji, tapback, onlyEmoji, noEmoji } = await import('../public/emoji.js');
  const { parseChat, humanize } = await import('../netlify/lib/texting.mjs');
  const { speechPlan } = await import('../public/voices.js');
  assert.equal(mend('see u \u{1F30A}\uFFFD\uFFFD'), 'see u 🌊'); assert.equal(mend('ok \uD83D'), 'ok '); assert.equal(mend('🏃\u200D'), '🏃'); assert.equal(mend('क्\u200Dष 1️⃣ 👍🏽 🏃‍♀️ 🇺🇸 ❤️‍🔥'), 'क्\u200Dष 1️⃣ 👍🏽 🏃‍♀️ 🇺🇸 ❤️‍🔥');
  for (let n = 1; n < 24; n++) { const c = cut('hi 🏃‍♀️ 👍🏽 🇺🇸 ❤️ yo 😭', n); assert.equal(c, mend(c), String(n)); assert.ok('hi 🏃‍♀️ 👍🏽 🇺🇸 ❤️ yo 😭'.startsWith(c)); assert.ok(!/\u200D$/.test(c)); }
  assert.equal(tidyEmoji('love u ❤ :sob: at 9:30:15'), 'love u ❤️ 😭 at 9:30:15'); assert.equal(tapback('❤'), '❤️'); assert.equal(tapback('heart'), '❤️'); assert.equal(tapback('👩‍❤️‍👨 aw'), '👩‍❤️‍👨'); assert.ok(onlyEmoji('🇺🇸 👍🏽')); assert.ok(!onlyEmoji('9'));
  const p = parseChat('[react ❤️] aww stop\n(😭)\nlol [typing]\n🔥 [photo: me at the beach]', { name: 'Mindy' });
  assert.deepEqual(p, { replies: ['aww stop', '😭', 'lol', '🔥'], react: '❤️', hesitate: true, photo: 'me at the beach' });
  assert.deepEqual(humanize(['*😂*', '*laughs* no']), ['😂', 'no']);
  assert.deepEqual(speechPlan([{ text: '😂😂', who: 'Mindy' }, { text: 'Miss you ❤️ loser.', who: 'Mindy' }], () => 'v').map((x) => x.text), ['Miss you loser.']); assert.equal(noEmoji('a 😂 b'), 'a b');
  // half an emoji never reaches NovelAI, and a reaction on its own is an answer
  const { default: chapter } = await import('../netlify/functions/chapter.mjs');
  globalThis.textReply = '[react 🥺]'; calls = [];
  const j = await (await chapter(req('/api/chapter', 'good', { action: 'text', message: 'miss you \uD83D', protagonist: 'Jake', character: { name: 'Mindy Lee', textStyle: 'Loose typist.' } }))).json();
  assert.deepEqual(j, { replies: [], react: '🥺', wait: 'ignore' }); assert.ok(calls.filter((c) => c.url.includes('chat/completions')).every((c) => !/\\ud8/i.test(c.opts.body)));
  globalThis.textReply = null;
});

test('narrator notes without their brackets are still notes: used, and never shown — while writing, when saved, or in old passages', async () => {
  const { parseSegment } = await import('../netlify/lib/game.mjs');
  const { boxTags, dropTags, cleanPassage } = await import('../public/tags.js');
  const lore = [{ npc: 'Serena Vance', name: 'Serena Vance', age: 27 }];
  const acts = ["Follow Serena's lead", 'Pull her down beside you', 'Ask again who the girl is'];
  const story = 'Serena smiles.\n\n“Stay,” she says.';
  for (const tail of [`MOMENT: Serena Vance | heated\nACTIONS: ${acts.join(' | ')}`, `[MOMENT: Serena Vance | heated]\n[ACTIONS: ${acts.join(' | ')}]`, `**MOMENT:** Serena Vance | heated\n**ACTIONS:** ${acts.join(' | ')}`,
    `MOMENT: Serena Vance | heated ACTIONS: ${acts.join(' | ')}`, `[[MOMENT: Serena Vance | heated]]\n[[ACTIONS: ${acts.join(' | ')}]]`, `[[MOMENT: Serena Vance | heated\n[[ACTIONS: ${acts.join(' | ')}`, `MOMENT: Serena Vance | heated\nACTIONS:\n- ${acts.join('\n- ')}`]) {
    const seg = parseSegment(`${story}\n\n${tail}`, [], lore);
    assert.equal(seg.narrative, story, tail); assert.deepEqual(seg.moment, { with: ['Serena Vance'], stage: 'heated' }, tail); assert.deepEqual(seg.actions, acts, tail);
    assert.equal(cleanPassage(`${story}\n\n${tail}`), story, tail);
  }
  const seg = parseSegment('He nods.\nTRAITS: Charm +1\nROLL: Charm | hard | Talk him round', [{ name: 'Charm', value: 10 }], []);
  assert.equal(seg.narrative, 'He nods.'); assert.deepEqual(seg.traitChanges, { Charm: 1 }); assert.equal(seg.rollRequest.difficulty, 'hard');
  // while it's being written, no piece of a note flashes up
  const full = `${story}\n\nMOMENT: Serena Vance | heated\nACTIONS: Follow her | Stay`;
  for (let i = story.length; i <= full.length; i++) { const t = dropTags(full.slice(0, i), { live: true }).trim(); assert.ok(t === story, JSON.stringify(t.slice(-30))); }
  // capitals that are story stay
  for (const t of ['The sign reads:\nSCENE: a locked room\nYou step back.', 'STOP: no entry.\nYou wait.', 'It was a moment: brief, bright.', 'The file says\nOPTIONS: none\nand nothing else.']) { assert.equal(parseSegment(t, [], []).narrative, t.replace(/\n/g, '\n\n')); assert.equal(cleanPassage(t), t); }
});

test('📱 labels the model writes for itself never become texts', async () => {
  const { unlabel, cleanThread } = await import('../public/textline.js');
  const { parseChat, humanize } = await import('../netlify/lib/texting.mjs');
  for (const t of ['Emotion: confused', 'emotion: confused, a little hurt', '**Tone:** cold', '(Mood: playful)', '[Expression: smirk]', 'Inner thoughts: does he know?', 'Trust: 6/10', 'Hostility: +2', 'Body language: arms crossed', 'Typing style: lowercase']) assert.equal(unlabel(t), '', t);
  assert.equal(unlabel('Reply: on my way'), 'on my way'); assert.equal(unlabel('**Message:** hey'), 'hey');
  assert.equal(unlabel('I thought you said Isabel is back? Emotion: confused'), 'I thought you said Isabel is back?');
  for (const t of ['time: 9pm', 'room: 204', 'note: bring cash', 'ok so: no', 'two options: yes or yes', 'omg the tone he used', 'he said and i quote: get out', 'https://a.b/c', 'Isabel: 1 me: 0', 'code: 4417', 'what a mood', 'she has 3 emotions: hungry, angry and bored']) assert.equal(unlabel(t), t, t);
  assert.deepEqual(parseChat('I thought you said Isabel is back? Alex?\nEmotion: confused\nMaya: hello??', { name: 'Maya Reyes', you: 'Alex Stone' }).replies, ['I thought you said Isabel is back? Alex?', 'hello??']);
  assert.deepEqual(humanize(['I thought you said Isabel is back? Alex?'], { you: 'Alex Stone' }), ['I thought you said Isabel is back?']);
  assert.deepEqual(cleanThread([{ from: 'them', text: 'huh?', n: 1 }, { from: 'them', text: 'Emotion: confused', n: 1 }, { from: 'you', text: 'Emotion: confused', n: 1 }], 'Maya').map((m) => m.text), ['huh?', 'Emotion: confused']); // yours are never touched
});

test('👀 a photo through your eyes: you are never in it, others stay dressed, nobody at all is fine', async () => {
  const { povPlan } = await import('../netlify/functions/image.mjs');
  const plan = povPlan({ summary: 'Alex looks at Maya on the couch. You see her wave at you.', camera: 'selfie, upper body', people: [{ name: 'Alex Stone', does: 'x' }, { name: 'Maya Reyes', dress: 'nude', does: 'Maya waves at Alex.' }], sex: { act: 'x' }, lines: [{}] }, 'Alex Stone');
  assert.deepEqual(plan.people, [{ name: 'Maya Reyes', dress: 'dressed', does: 'Maya waves at the viewer.' }]); assert.equal(plan.camera, 'pov, upper body'); assert.equal(plan.sex, undefined);
  assert.equal(plan.summary, 'the viewer looks at Maya on the couch. the viewer see her wave at the viewer.');
  for (const people of [[{ name: 'Alex Stone' }, { name: 'Maya Reyes', position: 'center', dress: 'nude', clothing: 'nude' }], [{ name: 'Alex Stone' }]]) {
    calls = [];
    const r = await image(req('/api/image', 'good', { action: 'render', kind: 'scene', pov: true, nsfw: true, spicy: true, model: 'v5', character: { name: 'Alex Stone' }, protagonist: 'Alex Stone', looks: { 'Alex Stone': 'boy, black hair' }, ages: { 'Maya Reyes': 22 },
      cast: [{ name: 'Maya Reyes', imagePrompt: 'girl, red hair, green sweater', outfit: 'nude' }], plan: { setting: 'rooftop, night', camera: 'close-up', people, moment: 'Alex photographs the skyline' } }));
    assert.equal(r.status, 200);
    const body = JSON.parse(calls.find((c) => c.url.includes('generate-image')).opts.body), sent = JSON.stringify([body.input, body.parameters.v4_prompt]);
    assert.match(sent, /pov/); assert.doesNotMatch(sent, /black hair|Alex|\bnude\b|nsfw/); assert.equal(/red hair/.test(sent), people.length > 1); if (people.length === 1) assert.match(sent, /no humans/);
  }
});

test('👀 what I see: undressed only when everyone is an adult, spicy is on, and they agreed in the story', async () => {
  const { whoAgreed } = await import('../netlify/lib/consent.mjs');
  const story = [{ from: 'you', text: 'I say Maya is fine with a photo for Kit.' }, { from: 'story', text: 'Maya stretches out on the bed. “Go on, take the picture. Send it to Kit, I don’t mind.”' }];
  const yes = { name: 'Maya Reyes', photo: true, photo_quote: 'Go on, take the picture.', share: true, share_quote: "Send it to Kit, I don't mind", able: true }, names = ['Maya Reyes'];
  const agrees = (x, o = {}) => whoAgreed({ people: [{ ...yes, ...x }] }, { names, story, ...o }).length === 1;
  assert.ok(agrees({}));
  for (const no of [{ photo: false }, { share: false }, { able: false }, { photo: 'true' }, { photo_quote: '' }, { share_quote: 'Send it to everyone you know' }, { photo_quote: 'Go on' }, { photo_quote: 'Maya is fine with a photo for Kit' }, { name: 'Bianca Ruiz' }]) assert.ok(!agrees(no), JSON.stringify(no));
  assert.ok(agrees({ photo_quote: 'yes you can take it', share_quote: 'yes you can take it' }, { texts: { 'Maya Reyes': [{ from: 'them', text: 'Yes, you can take it!' }] } }));
  assert.ok(!agrees({ photo_quote: 'yes you can take it', share_quote: 'yes you can take it' }, { texts: { 'Maya Reyes': [{ from: 'you', text: 'Yes, you can take it!' }] } }), 'your own words are not theirs');
  assert.deepEqual(whoAgreed(null, { names, story }), []);

  const cast = [{ name: 'Maya Reyes', imagePrompt: 'girl, red hair, green sweater', outfit: 'nude' }], bed = { setting: 'bedroom, night', camera: 'upper body', summary: 'Maya lies naked on the bed.', moment: 'Maya lies on the bed', people: [{ name: 'Maya Reyes', position: 'center', dress: 'nude', does: 'Maya lies on the bed.' }] };
  const base = { pov: true, nsfw: true, spicy: true, character: { name: 'Alex Stone' }, protagonist: 'Alex Stone', recipient: 'Kit Lund', ages: { 'Maya Reyes': 22, 'Kit Lund': 25 }, cast, only: names, present: names, text: story[1].text, consent: { story } };
  const plan = async (o = {}, reply = { people: [yes] }) => { calls = []; globalThis.planJson = structuredClone(bed); globalThis.consentReply = reply; const j = await (await image(req('/api/image', 'good', { action: 'plan', ...base, ...o }))).json(); globalThis.planJson = globalThis.consentReply = null; return j; };
  const askedConsent = () => calls.some((c) => String(c.opts.body).includes('You check whether people agreed'));
  let j = await plan();
  assert.deepEqual(j.agreed, names); assert.equal(j.plan.people[0].dress, 'nude'); assert.ok(!j.held);
  // no yes, or no answer at all: clothed, and it says who
  for (const r of [{ people: [{ ...yes, share: false }] }, {}, 'down']) { j = await plan({}, r); assert.deepEqual(j.held, names); assert.ok(!j.agreed); assert.equal(j.plan.people[0].dress, 'dressed'); }
  j = await plan({ wish: 'Maya naked on the bed' }, {}); assert.equal(j.plan, null); assert.deepEqual(j.held, names);
  // one missing condition is enough, and then nobody is even asked
  for (const o of [{ spicy: false }, { ages: { 'Maya Reyes': 17, 'Kit Lund': 25 } }, { ages: { 'Kit Lund': 25 } }, { ages: { 'Maya Reyes': 22, 'Kit Lund': 17 } }, { ages: { 'Maya Reyes': 22 } }, { recipient: '' }, { protagonistAge: 16 }, { only: [...names, 'Theo Finch'] }]) {
    j = await plan(o); assert.ok(!j.agreed && !askedConsent(), JSON.stringify(o)); assert.equal(j.plan.people[0].dress, 'dressed'); }

  // drawing checks everything again, whatever the app says
  const draw = async (o = {}) => { calls = []; const r = await image(req('/api/image', 'good', { action: 'render', kind: 'scene', model: 'v5', ...base, plan: bed, agreed: names, ...o })); assert.equal(r.status, 200); const b = JSON.parse(calls.find((c) => c.url.includes('generate-image')).opts.body); return JSON.stringify([b.input, b.parameters.v4_prompt]); };
  const shot = await draw(); assert.match(shot, /\bnude\b/); assert.doesNotMatch(shot, /Alex/);
  for (const o of [{ agreed: undefined }, { agreed: ['Bianca Ruiz'] }, { spicy: false }, { recipient: '' }, { ages: { 'Maya Reyes': 17, 'Kit Lund': 25 } }, { ages: { 'Maya Reyes': 22, 'Kit Lund': 17 } }, { ages: { 'Kit Lund': 25 } }, { protagonistAge: 16 }])
    assert.doesNotMatch(await draw(o), /\bnude\b|nsfw/, JSON.stringify(o));
  // never a sex scene, and explicit pictures still need their own setting
  assert.doesNotMatch(await draw({ plan: { ...bed, sex: { act: 'sex' } }, intimate: true, stage: 'heated' }), /\bsex\b/);
  assert.doesNotMatch(await draw({ nsfw: false }), /nsfw|\bnude\b/);
});

test('💡 ideas: four ways to move the chapter, without giving its secrets away', async () => {
  const { movesRequest, cleanMoves } = await import('../netlify/lib/moves.mjs');
  const { default: chapter } = await import('../netlify/functions/chapter.mjs');
  const b = { protagonist: 'Alex', goal: 'Get the ledger back', arc: 'Clear your name', done: ['Kit admits the ledger is gone.'], threads: ['Who paid Kit?'], recent: 'Kit looks at the door.',
    beats: [{ text: 'SECRET NEXT EVENT' }], twist: 'SECRET TWIST', climax: 'SECRET CLIMAX',
    cast: [{ name: 'Kit Lund', present: true, age: 25 }, { name: 'Maya Reyes', present: false, age: 24 }, { name: 'Theo Finch', present: true, age: 16 }, { name: 'Sam Oak', present: true }] };
  const r = movesRequest(b), all = r.system + r.user;
  for (const x of ['Get the ledger back', 'Clear your name', 'Kit admits', 'Who paid Kit?', 'Not here: Maya Reyes']) assert.ok(all.includes(x), x);
  assert.doesNotMatch(all, /SECRET/); assert.match(all, /Nothing romantic or sexual/);
  assert.match(movesRequest({ ...b, spicy: true }).system, /only with: Kit Lund, Maya Reyes\. Nothing explicit/);
  assert.match(movesRequest({ ...b, spicy: true, protagonistAge: 17 }).system, /Nothing romantic or sexual/);
  const mv = (text, o = {}, extra = {}) => cleanMoves({ moves: [{ kind: 'goal', mode: 'do', text, ...o }] }, { ...b, ...extra });
  assert.deepEqual(mv('“Who paid you?”', { kind: 'people', mode: 'say', with: 'kit' }), [{ kind: 'people', mode: 'say', with: 'Kit Lund', text: 'Who paid you?' }]);
  assert.equal(mv('Where are you?', { mode: 'say', with: 'Maya Reyes' }).length, 0, 'she is not here');
  assert.equal(mv('I search the desk.', {}, { not: ['i search the desk'] }).length, 0); assert.equal(mv('I search the desk.', { kind: 'odd' })[0].kind, 'side');
  // romance: only adults, only with spicy on; nothing explicit for anyone
  assert.equal(mv('I kiss Kit.').length, 0); assert.equal(mv('I kiss Kit.', {}, { spicy: true }).length, 1); assert.equal(mv('I kiss Kit.', {}, { spicy: true, protagonistAge: 17 }).length, 0);
  for (const x of ['I kiss Theo.', 'I flirt with Sam.', 'I flirt with Kit while Theo watches.', 'I kiss them.', 'I ask Kit to get naked.']) assert.equal(mv(x, {}, { spicy: true }).length, 0, x);
  assert.deepEqual(cleanMoves(null, b), []); assert.equal(cleanMoves({ moves: Array.from({ length: 9 }, (_, i) => ({ text: `I try door number ${i}.` })) }, b).length, 4);
  assert.equal((await chapter(req('/api/chapter', 'good', { action: 'moves', recent: '' }))).status, 400);
});

test('🔀 choices: a cut-off, bare or differently labelled answer still gives choices, and a bad one is asked for again', async () => {
  const { readMoves, cleanMoves } = await import('../netlify/lib/moves.mjs');
  const b = { protagonist: 'Alex', cast: [{ name: 'Kit Lund', present: true, age: 25 }, { name: 'Maya Reyes', present: false, age: 24 }] };
  const n = (t, x = b) => cleanMoves(readMoves(t), x), one = '{"kind":"goal","mode":"do","with":"","text":"I open the drawer."}', two = '{"kind":"people","mode":"say","with":"Kit Lund","text":"Where is it?"}';
  assert.equal(n(`{"moves":[${one},${two}]}`).length, 2);
  assert.equal(n(`{"moves": [${one},${two},{"kind":"risk","mode":"do","text":"I sl`).length, 2, 'cut off');
  assert.equal(n(`[${one},${two}]`).length, 2, 'a bare list'); assert.equal(n(`\`\`\`json\n[${one}]\n\`\`\``).length, 1);
  assert.equal(n('{"options":[{"kind":"Goal","mode":"do","action":"I open the drawer."}]}')[0].kind, 'goal');
  assert.equal(n('{"moves":[{"kind":"people","mode":"Say","with":"","text":"Where is it?"}]}')[0].with, 'Kit Lund', 'only one person is there');
  assert.equal(n('{"moves":[{"kind":"people","mode":"say","with":"","text":"Where is it?"}]}', { cast: [] }).length, 0);
  assert.equal(n('{"moves":[{"kind":"people","mode":"say","with":"Maya","text":"Where is it?"}]}').length, 0, 'she is not here');
  for (const x of ['', 'no', '{}', '[1,2]', '{"moves":"x"}', '{"kind":"goal|people|risk|side","text":""}']) assert.deepEqual(n(x), [], x);
  // the whole way through: a useless first answer is asked for again; two useless ones say so
  const { default: chapter } = await import('../netlify/functions/chapter.mjs'), real = globalThis.fetch, quiet = console.error; console.error = () => {};
  try {
    let replies = [], asked = [];
    globalThis.fetch = async (url, opts = {}) => {
      if (!String(url).includes('chat/completions')) return real(url, opts);
      asked.push(JSON.parse(opts.body)); return new Response(JSON.stringify({ choices: [{ message: { content: replies.shift() ?? '' } }] }), { headers: { 'content-type': 'application/json' } });
    };
    const go = async (...r) => { replies = r; asked = []; const res = await chapter(req('/api/chapter', 'good', { action: 'moves', recent: 'Kit looks at the door.', ...b })); return [res.status, await res.json()]; };
    let [st, j] = await go('Let me think about this…', `{"moves":[${one},${two},{"kind":`); assert.equal(st, 200); assert.equal(j.moves.length, 2); assert.equal(asked.length, 2);
    [st, j] = await go(`[${one},${two}]`); assert.equal(j.moves.length, 2); assert.equal(asked.length, 1); assert.ok(asked[0].max_tokens >= 1500);
    [st, j] = await go(`[${one}]`, 'nope'); assert.equal(st, 200); assert.equal(j.moves.length, 1, 'one good choice is better than none');
    [st, j] = await go('nope', 'nope'); assert.equal(st, 502); assert.match(j.error, /couldn’t be used/);
  } finally { globalThis.fetch = real; console.error = quiet; }
  // the adults-only filters see every shape too
  assert.equal(n('[{"kind":"risk","mode":"do","action":"I kiss Kit."},{"kind":"risk","mode":"do","text":"I ask Kit to get naked."}]').length, 0);
});

test('story headers the model picked up in training are never part of the story: [Moment: ], [Style: prose], [Tags: ]', async () => {
  const { parseSegment } = await import('../netlify/lib/game.mjs');
  const { dropTags, cleanPassage, tidyProse } = await import('../public/tags.js');
  const n = (t) => parseSegment(t, [], []).narrative;
  assert.equal(n('[Moment: ]\nShe turns.[Style: prose]He nods.\n[Tags: ]\nRain falls.'), 'She turns.\n\nHe nods.\n\nRain falls.');
  assert.equal(n('[ Author: X; Title: Y; Tags: a, b; Genre: c ][ S: 4 ]\n***\nThe door opens.\n[Style: '), 'The door opens.');
  assert.equal(n('Style: prose\nShe smiles.'), 'She smiles.'); assert.equal(n('He leans [Tone: soft] closer.'), 'He leans closer.');
  assert.equal(cleanPassage('She turns.\n[Style: prose]\nHe nods.'), 'She turns.\n\nHe nods.');
  for (const t of ['The screen lights up.\n\n[Unknown number: where are you]', '[sighs] fine [1]', 'The note: bring cash. [REDACTED] file']) { assert.equal(n(t), t); assert.equal(cleanPassage(t), t); }
  const full = 'She turns.\n[Style: prose]\nHe nods.'; for (let i = 1; i <= full.length; i++) assert.doesNotMatch(dropTags(full.slice(0, i), { live: true }), /\[|Sty|prose/);
  // paragraphs keep a gap; sentences don't stick together
  assert.equal(tidyProse('One day.\nTwo of them ran.She fell.\n\n\n“Go,” he said.“Now.” 3.5 miles.'), 'One day.\n\nTwo of them ran. She fell.\n\n“Go,” he said. “Now.” 3.5 miles.');
});

test('a passage ends when it is done: stopped when it runs on, and whatever begins after a new header is dropped', async () => {
  const para = (k) => `Paragraph ${k} has the rain on the glass and her hand on the door, and nobody says a word for a while. She looks at you. You look away.`; // 29 words
  const go = async (text, extra = {}) => { scripted = text; const ev = await readEvents(await turn(req('/api/turn', 'good', { mode: 'continue', traits: [], lore: [], length: 'short', surpriseChance: 0, ...extra }))); return ev.at(-1).narrative; };
  const words = (t) => t.split(/\s+/).length;
  const long = await go(Array.from({ length: 30 }, (_, i) => para(i)).join('\n\n')); // asked for ~150 words, wrote ~870
  assert.ok(words(long) >= 200 && words(long) <= 290, String(words(long))); assert.match(long, /You look away\.$/);
  const wall = await go(Array.from({ length: 30 }, (_, i) => para(i)).join(' ')); assert.ok(words(wall) <= 330 && /\.$/.test(wall), String(words(wall)));
  const five = Array.from({ length: 5 }, (_, i) => para(i)).join('\n\n');
  assert.equal(await go(`${five}\n\n[ Title: Other; Tags: ; Genre: romance ]\n***\n${para(77)} ${para(78)} ${para(79)}`), five);
  assert.equal(await go(five), five); // a normal one is left alone
  assert.equal(await go(`[Style: prose]\n${five}`), five); // a header at the start doesn't end anything
  const body = JSON.parse(calls.filter((c) => c.url.includes('chat') && /You are the narrator/.test(c.opts.body)).at(-1).opts.body); assert.match(body.messages[0].content, /no \[Style: …\]/); assert.doesNotMatch(JSON.stringify(body.messages), /"Style: /);
});
