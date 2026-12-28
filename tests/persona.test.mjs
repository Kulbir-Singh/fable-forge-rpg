// 🧠 Personalities: built from traits, played one side at a time, changed slowly by big moments, undone with the chapter.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PERSONA_FIELDS, PERSONA_KEYS, hasPersona, personaNote, personaNudge, growPersona, secretOut, shrinkPersona } from '../public/persona.js';
import { depthRequest, cleanPersona, growRequest, cleanGrowth } from '../netlify/lib/persona.mjs';

const P = Object.fromEntries(PERSONA_KEYS.map((k) => [k, `The ${k} sentence goes here`]));

test('personality: only real answers get in, nothing sexual for anyone, nothing romantic without a confirmed adult', () => {
  assert.deepEqual(cleanPersona(P), P); assert.deepEqual(cleanPersona({ persona: { ...P, junk: 'x', want: ' "The want sentence goes here" ' } }), P);
  for (const x of [null, 'x', {}, [], { core: 'A person of sorts' }, { ...Object.fromEntries(PERSONA_KEYS.map((k) => [k, 'none'])) }]) assert.equal(cleanPersona(x), null);
  const warm = { ...P, close: 'She flirts with him until he forgets the question', hides: 'She sends topless photos to strangers' };
  assert.equal(cleanPersona(warm).close, undefined); assert.equal(cleanPersona(warm).hides, undefined);
  assert.equal(cleanPersona(warm, { adult: true }).close, warm.close); assert.equal(cleanPersona(warm, { adult: true }).hides, undefined);
  assert.ok(cleanPersona({ ...P, core: 'word '.repeat(200) }).core.length <= 220);
});

test('personality: built from the traits, unlike the others, keeping what the player wrote', () => {
  const { system, user } = depthRequest({ protagonist: 'Jake', adult: false, keep: { fear: 'Deep water', junk: 'x' }, others: [{ name: 'Rook', core: 'A bully with a sick dog', clash: 'cruel but gentle' }, {}],
    character: { name: 'Mindy Lee', about: 'Bubbly barista.', traits: [{ name: 'Wit', value: 11 }, { name: 'Honesty', value: 4, description: 'tells the truth' }, { name: 'Courage', value: 17 }], moments: ['Jake walked her home'] } });
  assert.match(user, /- Courage 17 \(strong\)\n- Honesty 4 \(weak\): tells the truth\n- Wit 11 \(ordinary\)/, 'the telling ones first'); assert.match(user, /- fear: Deep water/); assert.doesNotMatch(user, /junk/); assert.match(user, /- Rook: A bully with a sick dog \| contradiction: cruel but gentle/); assert.match(user, /Jake walked her home/);
  assert.match(system, /BUILD IT FROM THE TRAITS/); assert.match(system, /NOT ONE NOTE/); assert.match(system, /No two people in the cast share a fear/); assert.match(system, /not a confirmed adult/);
  for (const k of PERSONA_KEYS) assert.ok(system.includes(`"${k}"`));
  assert.doesNotMatch(depthRequest({ adult: true, character: { name: 'M' } }).system, /not a confirmed adult|No two people/); assert.doesNotThrow(() => depthRequest()); assert.doesNotThrow(() => growRequest());
});

test('personality: what the narrator reads, and a different part of someone every third passage', () => {
  const full = personaNote(P); for (const k of PERSONA_KEYS) assert.ok(full.includes(P[k]), k);
  assert.match(full, /never announce it/); assert.match(personaNote({ ...P, out: true }), /Used to hide, now known/);
  const brief = personaNote(P, { brief: true }); assert.ok(brief.length < full.length / 2); assert.doesNotMatch(brief, /hides sentence/); assert.equal(personaNote(null), ''); assert.equal(personaNote({}), '');
  assert.ok(!hasPersona({}) && !hasPersona({ persona: { mine: [], grown: [] } }) && hasPersona({ persona: { fear: 'x' } }));
  const cast = [{ name: 'Ann', persona: P }, { name: 'Bo', persona: P }, { name: 'Cy' }], said = Array.from({ length: 60 }, (_, n) => personaNudge(cast, n));
  assert.equal(said.filter(Boolean).length, 20); assert.equal(new Set(said.filter(Boolean)).size, 14, 'both people, all seven parts'); assert.ok(!said.some((x) => /Cy/.test(x))); assert.equal(personaNudge(cast, 5), personaNudge(cast, 5));
  assert.equal(personaNudge([], 2), ''); assert.ok(!Array.from({ length: 60 }, (_, n) => personaNudge([{ name: 'Ann', persona: { ...P, out: true } }], n)).some((x) => /steer away/.test(x)));
});

test('growing: one thing per chapter, and undoing the chapter brings back who they were', () => {
  const p = { ...P, mine: ['fear', 'want'] }, g = { field: 'fear', now: 'Being left behind again', why: 'Jake drove off without her' };
  const q = growPersona(p, g, 4); assert.equal(q.fear, g.now); assert.deepEqual(q.mine, ['want']); assert.equal(q.grown[0].was, P.fear);
  assert.equal(growPersona(q, { field: 'want', now: 'something else' }, 4), q, 'once per chapter'); assert.equal(growPersona(p, { field: 'fear', now: P.fear }, 4), p); assert.equal(growPersona(p, { field: 'mine', now: 'x' }, 4), p); assert.equal(growPersona(p, null, 4), p);
  assert.equal(shrinkPersona(q, 3), q); const back = shrinkPersona(q, 4); assert.equal(back.fear, P.fear); assert.deepEqual(back.grown, []); assert.deepEqual(back.mine.sort(), ['fear', 'want']);
  const o = secretOut(p, 5); assert.ok(o.out); assert.equal(secretOut(o, 6), o); assert.equal(shrinkPersona(o, 5).out, false);
  const n = growPersona(o, { field: 'hides', now: 'Now she hides something new' }, 6); assert.equal(n.out, false); assert.equal(shrinkPersona(n, 6).out, true); assert.equal(shrinkPersona(undefined, 1), undefined);
  let many = p; for (let i = 1; i < 30; i++) many = growPersona(many, { field: 'fear', now: `fear number ${i}` }, i); assert.equal(many.grown.length, 12);
  assert.deepEqual(cleanGrowth({ changed: false }), { secretOut: false }); assert.deepEqual(cleanGrowth({ changed: true, field: 'Fear', now: 'Being left behind', why: 'He left' }), { secretOut: false, field: 'fear', now: 'Being left behind', why: 'He left' });
  assert.deepEqual(cleanGrowth({ changed: true, field: 'age', now: 'Being left behind' }), { secretOut: false }); assert.deepEqual(cleanGrowth({ changed: true, field: 'want', now: 'To kiss Jake again', secretOut: true }), { secretOut: true }); assert.equal(cleanGrowth('x'), null);
  assert.match(growRequest({ persona: p, character: { name: 'M' }, chapter: 'c' }).system, /Most chapters change nothing/);
  assert.equal(PERSONA_FIELDS.length, 12);
});
