// 💞 Everyone at their own pace, relationships that move, consequences that last — adults only, and it all rewinds.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PACES, STAGES, naturalPace, paceWith, ceiling, settle, readyFor, burnBeat, applyVerdict, rewindRomance, dueEcho, stageOf, stageLabel, openEchoes } from '../public/romance.js';
import { rewindPerson, closeGap } from '../public/rewind.js';
import { romanceNote, contrastNote, verdictRequest, cleanVerdict } from '../netlify/lib/romance.mjs';
import { intimateDifficulty, momentEvent, momentInstruction, initiativeEvent } from '../netlify/lib/game.mjs';

test('pace: a flirt moves fast, a guarded person has to be won, and trust changes it', () => {
  assert.equal(naturalPace({ text: 'A bold, flirty bartender who teases everyone.', traits: { Flirtatiousness: 17, Confidence: 15 } }), 'fast');
  assert.equal(naturalPace({ text: 'A guarded widow, wary and private since she was betrayed.', traits: { Flirtatiousness: 5, Confidence: 9 } }), 'guarded');
  assert.equal(naturalPace({ text: 'A baker.' }), 'slow', 'nothing known: it builds'); assert.equal(naturalPace(), 'slow');
  assert.ok(PACES[naturalPace({ traits: { Charisma: 20, X: 'a' }, dominance: 10 })]);
  assert.equal(paceWith('guarded', { trust: 8 }), 'slow'); assert.equal(paceWith('slow', { trust: 9 }), 'easy'); assert.equal(paceWith('fast', { trust: 9 }), 'fast'); assert.equal(paceWith('easy', { trust: 1 }), 'slow');
  assert.equal(paceWith('guarded', { stage: 'together' }), 'easy'); assert.equal(paceWith('fast', { stage: 'over' }), 'easy'); assert.equal(paceWith('nonsense'), 'slow');
});

test('desire: earned before it peaks, cools when nothing feeds it, comes down after a moment', () => {
  assert.equal(settle({ tension: 10, trust: 5, pace: 'guarded' }), -5); assert.equal(settle({ tension: 10, trust: 5, pace: 'fast', moved: true }), 0); assert.equal(settle({ tension: 10, trust: 5, pace: 'guarded', stage: 'together' }), 0);
  assert.ok(ceiling('guarded', 2) < ceiling('guarded', 10) && ceiling('guarded', 5) < ceiling('slow', 5));
  assert.equal(settle({ tension: 9, pace: 'fast', n: 10, heatAt: 8 }), -1, 'away'); assert.equal(settle({ tension: 9, pace: 'fast', n: 10, heatAt: 8, present: true }), 0, 'still here'); assert.equal(settle({ tension: 9, pace: 'fast', n: 10, heatAt: 8, moved: true }), 0); assert.equal(settle({ tension: 4, pace: 'fast', n: 50, heatAt: 1 }), 0, 'never to nothing'); assert.equal(settle({ tension: 9, pace: 'fast', n: 10 }), 0, 'starts counting now');
  assert.equal(settle({ tension: 9, pace: 'fast', ended: true }), -6); assert.equal(settle({ tension: 2, pace: 'fast', ended: true }), 0); assert.equal(settle({ tension: 90, trust: 50, pace: 'fast', ended: true }), -60, 'old 0-100 stories'); assert.equal(settle(), 0);
  // left alone, nobody stays at "can't hold back"
  let t = 10, heatAt = 0; for (let n = 1; n < 40; n++) { const d = settle({ tension: t, pace: 'fast', n, heatAt }); if (d) { t += d; heatAt = n; } } assert.equal(t, 4);
  assert.ok(readyFor({ pace: 'fast', desire: 60, since: 5 }) && !readyFor({ pace: 'guarded', desire: 90, trust: 5 }) && readyFor({ pace: 'guarded', desire: 60, trust: 7 }) && !readyFor({ pace: 'fast', desire: 99, since: 2 }));
});

test('slow burn: near-misses for those who wait, first moves for those who don’t', () => {
  const at = (o) => Array.from({ length: 64 }, (_, n) => burnBeat({ name: 'Ann', attraction: 6, n, ...o }));
  assert.equal(at({ pace: 'slow' }).filter(Boolean).length, 16); assert.equal(new Set(at({ pace: 'guarded' }).filter(Boolean)).size, 8, 'a different one each time'); assert.ok(at({ pace: 'fast' }).filter(Boolean).length > 15);
  for (const o of [{ pace: 'slow', attraction: 2 }, { pace: 'slow', moment: true }, { pace: 'slow', stage: 'together' }, { pace: 'easy' }, { pace: 'guarded', stage: 'over' }]) assert.ok(!at(o).some(Boolean), JSON.stringify(o));
  const bold = { npc: 'A', stats: { attraction: 6 }, pace: 'fast' }, shut = { npc: 'B', stats: { attraction: 6, trust: 4 }, pace: 'guarded' };
  assert.equal(intimateDifficulty(bold), 'easy'); assert.equal(intimateDifficulty(shut), 'hard'); assert.equal(intimateDifficulty({ ...shut, stats: { attraction: 6, trust: 8 } }), 'normal'); assert.equal(intimateDifficulty({ stats: { attraction: 6 } }), 'normal'); assert.equal(intimateDifficulty({ ...bold, limits: 'biting' }, 'biting'), 'extreme', 'limits first');
  assert.match(initiativeEvent([{ name: 'Bo Lee', age: 30, present: true, pace: 'guarded' }], () => 1), /small and brave/); assert.equal(initiativeEvent([{ name: 'Kid', age: 15, pace: 'fast' }]), null);
});

test('verdicts: a stage, a secret, a consequence and a memory, once per passage, and undone with it', () => {
  const e = { id: 1, name: 'Mindy Lee', bond: undefined, stats: { tension: 5 } }, v = { stage: 'unspoken', secret: true, why: 'he stayed the night', echo: { kind: 'gossip', what: 'Rook saw him leave and told the crew.' }, scene: { began: 'a power cut', mood: 'shy', led: 'both', place: 'her kitchen' } };
  const a = applyVerdict(e, v, 10, { rand: () => 0 }); assert.equal(stageOf(a), 'unspoken'); assert.equal(stageLabel(a), 'Something unspoken, in secret'); assert.equal(a.echoes[0].due, 12); assert.equal(dueEcho(a, 11), null); assert.equal(dueEcho(a, 12).kind, 'gossip'); assert.equal(a.bondAt, 10);
  const twice = applyVerdict(a, { ...v, stage: 'over' }, 10); assert.equal(stageOf(twice), 'unspoken'); assert.equal(twice.echoes.length, 1); assert.equal(twice.scenes.length, 1);
  const b = { ...applyVerdict(a, { stage: 'together' }, 14), ebbs: [{ n: 9, d: -1 }, { n: 13, d: -2 }], heatAt: 13 }; b.echoes = [{ ...b.echoes[0], done: 13 }]; assert.equal(openEchoes(b).length, 0);
  let r = rewindPerson(b, 12); assert.equal(stageOf(r.entry), 'unspoken'); assert.equal(openEchoes(r.entry).length, 1, 'it hasn’t come out yet'); assert.deepEqual(r.changes, { 'Mindy Lee · tension': -2 }); assert.equal(r.entry.heatAt, 12); assert.equal(r.entry.secret, true);
  r = rewindPerson(b, 9); assert.equal(stageOf(r.entry), 'none'); assert.equal(r.entry.secret, undefined); assert.equal(r.entry.echoes.length + r.entry.scenes.length, 0); assert.equal(rewindPerson(r.entry, 9), null);
  assert.equal(stageOf(rewindPerson(b, 13, { retold: true }).entry), 'unspoken', 'telling the passage again takes its verdict back'); assert.equal(rewindRomance({ name: 'x' }, 3).give, 0);
  const g = closeGap(b, 5); assert.equal(g.bond.log[0].n, 9); assert.equal(g.echoes[0].due, 11); assert.equal(g.ebbs[1].n, 12); assert.equal(applyVerdict(e, null, 1), e); assert.equal(stageOf({ bond: { stage: 'x' } }), 'none');
});

test('what the narrator reads: each at their own pace, one consequence, and no scene like the last', () => {
  const rows = [{ name: 'Mindy Lee', pace: 'fast', stage: 'casual', secret: true, why: 'they agreed to keep it light', echo: 'Rook knows.' }, { name: 'Ann Cho', pace: 'guarded', stage: 'none', beat: 'a door opens' }];
  const t = romanceNote(rows); assert.match(t, /Mindy Lee: They know what they want/); assert.match(t, /\(no strings, in secret\)/); assert.match(t, /STILL IN THE AIR[^\n]*Rook knows/); assert.match(t, /Ann Cho: They have to be won/); assert.match(t, /a real no, and it is respected/); assert.doesNotMatch(t, /SO FAR/); assert.equal(romanceNote(), '');
  const scenes = [{ name: 'Mindy Lee', began: 'a dare', mood: 'playful', led: 'them', place: 'the roof' }, { name: 'Ann Cho', mood: 'tender', led: 'them' }], c = romanceNote(rows, { moment: true, scenes });
  assert.match(c, /began with a dare; mood playful; Mindy led; the roof/); assert.match(c, /Moods not used lately: urgent/); assert.match(c, /change that/); assert.equal(contrastNote([]), ''); assert.doesNotThrow(() => contrastNote([null, {}]));
  const lore = [{ npc: 'Mindy Lee', age: 25 }]; assert.match(momentInstruction({ with: ['Mindy Lee'], tried: ['Kiss her', 'Dim the lights'] }, lore), /never offer these again: Kiss her; Dim the lights/);
  const used = []; for (let i = 0; i < 30; i++) { const ev = momentEvent({ partners: lore, used }, () => 1); if (!ev) break; assert.ok(!used.includes(ev.label)); used.push(ev.label); } assert.ok(used.length >= 4 && used.length < 30);
});

test('the verdict from the AI: only known answers, nothing graphic', () => {
  assert.deepEqual(cleanVerdict({ stage: 'Together', secret: null, why: 'She said yes.', echo: { kind: 'Closeness', what: 'She starts leaving her mug at his place.' }, scene: { began: 'x', mood: 'odd', led: 'them' } }), { stage: 'together', why: 'She said yes', echo: { kind: 'closeness', what: 'She starts leaving her mug at his place.' } });
  assert.deepEqual(cleanVerdict({ stage: 'same', echo: null, scene: { began: 'a dare', mood: 'Playful', led: 'you', place: 'the roof' } }, { moment: true }), { scene: { began: 'a dare', mood: 'playful', led: 'you', place: 'the roof' } });
  assert.deepEqual(cleanVerdict({ stage: 'same' }), {}); for (const x of [null, [], 'x', {}, { stage: 'married' }]) assert.equal(cleanVerdict(x), null);
  assert.equal(cleanVerdict({ stage: 'same', echo: { kind: 'gossip', what: 'Rook saw her naked on the balcony.' } }).echo, undefined);
  const q = verdictRequest({ character: { name: 'Mindy' }, protagonist: 'Jake', stage: 'flirting', moment: true, passages: ['p'] }); assert.match(q.system, /Nothing sexual or graphic/); assert.match(q.system, /One night together does not make a couple/); assert.match(q.system, /"scene"/); for (const k of Object.keys(STAGES)) assert.ok(q.system.includes(`"${k}"`)); assert.doesNotThrow(() => verdictRequest());
});
