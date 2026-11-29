import test from 'node:test';
import assert from 'node:assert/strict';
import { segmentSpeech, speechPlan, pickSeed, guessSex, SEED_POOLS } from '../public/voices.js';

const cast = [{ name: 'Mindy Knowles' }, { name: 'Bianca Ruiz' }, { name: 'Grace Whitfield' }, { name: 'Delilah Moreau' }];

test('attributes dialogue in the user\'s real passage', () => {
  const p = `But the most important reaction belongs to Mindy. She blinks. "Single?" she repeats the word as if it's foreign. "No, silly. I'm yours."

Before she can spiral further, Grace finds her voice. "That's an illogical and irrelevant question." Bianca recovers, her eyes narrowing.`;
  const s = segmentSpeech(p, cast, 'Jake');
  const lines = s.filter((x) => x.who).map((x) => `${x.who}: ${x.text}`);
  assert.deepEqual(lines, [
    'Mindy Knowles: Single?',
    'Mindy Knowles: No, silly. I\'m yours.',
    'Grace Whitfield: That\'s an illogical and irrelevant question.',
  ]);
  assert.ok(s.some((x) => x.who === null && /Bianca recovers/.test(x.text)));
});

test('speaker after the quote, "you say", and curly quotes', () => {
  const s = segmentSpeech('“Move,” Bianca snaps. “Make me,” you say. Delilah smiles. “Interesting.”', cast, 'Jake');
  assert.deepEqual(s.filter((x) => x.who).map((x) => x.who), ['Bianca Ruiz', '__you__', 'Delilah Moreau']);
});

test('voices: distinct per character, stable, gendered pools', () => {
  assert.equal(guessSex('1girl, solo, adult woman'), 'f');
  assert.equal(guessSex('A gruff ferryman. He spits.'), 'm');
  assert.equal(guessSex('A mysterious figure.'), 'n');
  const a = pickSeed('Mindy Knowles', 'f', []);
  assert.ok(SEED_POOLS.f.includes(a)); assert.equal(pickSeed('Mindy Knowles', 'f', []), a);
  const b = pickSeed('Bianca Ruiz', 'f', [a]);
  assert.notEqual(a, b);
  const all = SEED_POOLS.f;
  assert.match(pickSeed('Extra', 'f', all), /^seedmix:/);
});

test('speech plan: chunks ≤ 900, neighbours with the same voice merged', () => {
  const segs = [{ text: 'A. '.repeat(500), who: null }, { text: 'Hi.', who: 'Mindy Knowles' }, { text: 'Bye.', who: 'Mindy Knowles' }];
  const plan = speechPlan(segs, (w) => (w ? 'Maria' : 'Aini'));
  assert.ok(plan.every((p) => p.text.length <= 900));
  assert.equal(plan.at(-1).voice, 'Maria'); assert.equal(plan.at(-1).text, 'Hi. Bye.');
});

test('natural voices: distinct per character, by gender, never the narrator’s', async () => {
  const { pickKokoro, KOKORO, kokoroLabel } = await import('../public/voices.js');
  const taken = ['af_heart'];
  const a = pickKokoro('Mindy Knowles', 'f', taken); taken.push(a);
  const b = pickKokoro('Bianca Ruiz', 'f', taken); taken.push(b);
  const c = pickKokoro('Ethan Cole', 'm', taken);
  assert.ok(KOKORO.f.includes(a) && KOKORO.f.includes(b) && KOKORO.m.includes(c));
  assert.notEqual(a, 'af_heart'); assert.notEqual(a, b);
  assert.equal(pickKokoro('Mindy Knowles', 'f', ['af_heart']), a, 'stable');
  assert.equal(kokoroLabel('bf_emma'), 'Emma (UK ♀)'); assert.equal(kokoroLabel('am_michael'), 'Michael (US ♂)');
});

test('wav16: a valid 16-bit PCM WAV', async () => {
  const { wav16 } = await import('../public/voices.js');
  const buf = wav16(new Float32Array([0, 0.5, -0.5, 1, -1]), 24000);
  const v = new DataView(buf);
  assert.equal(String.fromCharCode(...new Uint8Array(buf, 0, 4)), 'RIFF');
  assert.equal(v.getUint16(20, true), 1); assert.equal(v.getUint16(34, true), 16); assert.equal(v.getUint32(24, true), 24000);
  assert.equal(v.getUint32(40, true), 10); assert.equal(v.getInt16(44 + 6, true), 32767); assert.equal(v.getInt16(44 + 8, true), -32768);
});

test('your lines are read in your voice: "You shrug. “…”", "You nod, “…”", "You turn to Bianca. “…”"', () => {
  const cast = [{ name: 'Mindy Knowles', keys: ['Mindy'] }, { name: 'Bianca Ruiz', keys: ['Bianca'] }];
  const who = (t) => segmentSpeech(t, cast, 'Janice').filter((s) => s.who).map((s) => s.who);
  assert.deepEqual(who('Mindy grins. "You came!" You shrug. "I said I would." Mindy laughs. "Good."'), ['Mindy Knowles', '__you__', 'Mindy Knowles']);
  assert.deepEqual(who('Mindy frowns. "Are you?" You nod, "Yes."'), ['Mindy Knowles', '__you__']);
  assert.deepEqual(who('You turn to Bianca. "Hi."'), ['__you__']);
  assert.deepEqual(who('You hear a shout. "Wait!" Mindy runs up.'), []);
  assert.deepEqual(who('You wave. "Hey," Mindy says, grinning.'), ['Mindy Knowles']);
});
