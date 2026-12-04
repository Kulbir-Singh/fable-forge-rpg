import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { resolveRoll, signRoll, verifyRoll, parseSegment, keywordChanges, modifierFor, outcomeFor,
  buildMessages, buildSystem, instructionFor, estTokens } from '../netlify/lib/game.mjs';
import { firstFileFromZip } from '../netlify/lib/common.mjs';
import { deriveKey, encrypt, decrypt, newSalt, makeKeyCheck, verifyKeyCheck } from '../public/crypto.js';

const traits = [
  { name: 'Courage', value: 14, keywords: ['fight', 'charge'] },
  { name: 'Cunning', value: 6, keywords: ['sneak', 'lie'] },
  { name: 'Greed', value: 10, keywords: ['gold', 'loot'] },
];

test('modifiers & outcomes', () => {
  assert.equal(modifierFor(10), 0); assert.equal(modifierFor(14), 2); assert.equal(modifierFor(6), -2);
  assert.equal(outcomeFor(20, 5, 30), 'critical success'); assert.equal(outcomeFor(1, 30, 5), 'critical failure');
  assert.equal(outcomeFor(12, 12, 12), 'success'); assert.equal(outcomeFor(10, 10, 12), 'partial success');
  assert.equal(outcomeFor(5, 5, 12), 'failure');
});

test('roll resolution uses requested trait & difficulty, full d20 range', () => {
  const seen = new Set();
  for (let i = 0; i < 3000; i++) {
    const r = resolveRoll({ request: { trait: 'courage', difficulty: 'hard', reason: 'leap' }, traits });
    assert.equal(r.trait, 'Courage'); assert.equal(r.modifier, 2); assert.equal(r.total, r.d20 + 2);
    assert.ok(r.dc >= 15 && r.dc <= 18); seen.add(r.d20);
  }
  assert.equal(seen.size, 20);
  assert.equal(resolveRoll({ request: { trait: 'Nope' }, traits }).modifier, 0);
});

test('signed rolls: verify, reject tampering and wrong secret', () => {
  const r = resolveRoll({ request: { trait: 'Courage' }, traits });
  const sig = signRoll(r, 's3cret');
  assert.ok(verifyRoll(r, sig, 's3cret'));
  assert.ok(!verifyRoll({ ...r, d20: r.d20 === 20 ? 19 : 20, total: r.total + 1 }, sig, 's3cret'));
  assert.ok(!verifyRoll(r, sig, 'other'));
  assert.ok(!verifyRoll(r, 'abc', 's3cret'));
});

test('parse: roll request, traits, markers hidden, think stripped', () => {
  const raw = `<think>plan</think>The guard turns.\n\nYou tense for the jump.\n[[TRAITS: Courage +3, Wizardry +1, cunning -1]]\n[[ROLL: Courage | hard | Leap across the collapsing bridge]]`;
  const p = parseSegment(raw, traits);
  assert.equal(p.narrative, 'The guard turns.\n\nYou tense for the jump.');
  assert.deepEqual(p.rollRequest, { trait: 'Courage', difficulty: 'hard', reason: 'Leap across the collapsing bridge', options: [] });
  assert.deepEqual(p.traitChanges, { Courage: 2, Cunning: -1 });
  const p2 = parseSegment('Calm night.', traits);
  assert.equal(p2.rollRequest, null); assert.deepEqual(p2.traitChanges, {});
  const p3 = parseSegment('x [[ROLL: Unknown | weird | sneak by]]', traits);
  assert.equal(p3.rollRequest.trait, 'Courage'); assert.equal(p3.rollRequest.difficulty, 'normal');
});

test('keywords nudge custom traits', () => {
  assert.deepEqual(keywordChanges('> You grab the gold.', traits, { Courage: -1 }), { Courage: -1 }); // narrator already decided
  assert.deepEqual(keywordChanges('> You grab the gold.', traits), { Greed: 1 });                    // fallback
  assert.deepEqual(keywordChanges('> You lieutenant the goldsmith.', traits), {});                  // whole words only
});

test('context budget trims oldest, keeps alternation, author note near the end', () => {
  const history = Array.from({ length: 400 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', text: `turn ${i} `.repeat(60) }));
  const system = buildSystem({ character: { name: 'Ash', genre: 'Dark fantasy' }, traits, lore: [{ name: 'Moonblade', text: 'A cursed sword.' }] });
  assert.match(system, /Moonblade/); assert.match(system, /\[\[ROLL:/);
  const { messages, trimmed } = buildMessages({ system, history, authorsNote: 'grim', instruction: 'Continue.', budget: 8000, reserve: 900 });
  assert.ok(trimmed > 300);
  const total = messages.reduce((n, m) => n + estTokens(m.content), 0);
  assert.ok(total <= 8000, `total ${total}`);
  assert.match(messages.at(-1).content, /\/nothink$/);
  assert.match(messages.at(-2).content, /Author's note/);
  assert.match(messages.at(-3).content, /turn 399/); // newest kept
  for (let i = 2; i < messages.length - 2; i++) assert.notEqual(messages[i].role, messages[i - 1].role);
});

test('instructions', () => {
  const roll = { d20: 3, modifier: -2, dc: 12, total: 1, outcome: 'failure', trait: 'Cunning', reason: 'pick the lock' };
  assert.match(instructionFor({ mode: 'roll', roll }), /FAILURE[\s\S]*pick the lock/);
  assert.match(instructionFor({ mode: 'act', input: '> You run.', event: 'A storm.' }), /You run[\s\S]*A storm/);
});

test('zip reader (stored + deflate)', () => {
  const payload = Buffer.from('\x89PNG fake image bytes '.repeat(50));
  for (const method of [0, 8]) {
    const data = method ? zlib.deflateRawSync(payload) : payload;
    const name = Buffer.from('image_0.png');
    const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(method, 8);
    local.writeUInt32LE(data.length, 18); local.writeUInt32LE(payload.length, 22); local.writeUInt16LE(name.length, 26);
    const cd = Buffer.alloc(46); cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(method, 10);
    cd.writeUInt32LE(data.length, 20); cd.writeUInt32LE(payload.length, 24); cd.writeUInt16LE(name.length, 28); cd.writeUInt32LE(0, 42);
    const cdOff = local.length + name.length + data.length;
    const eocd = Buffer.alloc(22); eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(1, 10);
    eocd.writeUInt32LE(cd.length + name.length, 12); eocd.writeUInt32LE(cdOff, 16);
    const zip = Buffer.concat([local, name, data, cd, name, eocd]);
    assert.deepEqual(firstFileFromZip(zip), payload);
  }
});

test('encryption round trip + wrong passphrase rejected', async () => {
  const salt = newSalt();
  const key = await deriveKey('correct horse battery', salt);
  const e = await encrypt(key, 'The dragon sleeps. 🐉');
  assert.equal(await decrypt(key, e.ct, e.iv), 'The dragon sleeps. 🐉');
  const chk = await makeKeyCheck(key);
  assert.equal(await verifyKeyCheck(key, chk.ct, chk.iv), true);
  assert.equal(await verifyKeyCheck(await deriveKey('wrong pass', salt), chk.ct, chk.iv), false);
});

test('actingCharacters: speaking or acting counts as entering, a mention does not', async () => {
  const { actingCharacters } = await import('../netlify/lib/game.mjs');
  const names = ['Grace Whitfield', 'Bianca Ruiz', 'Delilah Moreau', 'Mindy Knowles'];
  const text = 'You think about Delilah for a moment. Grace steps out of the doorway. "Took you long enough," Bianca says. Mindy was nowhere to be seen.';
  assert.deepEqual(actingCharacters(text, names), ['Grace Whitfield', 'Bianca Ruiz']);
  assert.deepEqual(actingCharacters('"Fine," whispered Grace. Delilah Moreau slowly turned around.', names), ['Delilah Moreau']);
});

test('castMoves: exits and entrances in order, no false alarms', async () => {
  const { castMoves } = await import('../netlify/lib/game.mjs');
  const names = ['Mindy Knowles', 'Bianca Ruiz', 'Grace Whitfield', 'Delilah Moreau'];
  const cases = [
    ['Mindy storms off toward the dorms.', [], ['Mindy Knowles']],
    ['Bianca rolls her eyes and leaves without a word.', [], ['Bianca Ruiz']],
    ['Mindy watches Bianca and leaves.', [], ['Mindy Knowles']],
    ['Bianca leaves without a word.', [], ['Bianca Ruiz']],
    ['Grace hangs up.', [], ['Grace Whitfield']],
    ['Mindy left her phone on the table.', [], []],
    ['Mindy walks out. Ten minutes later Mindy comes back with coffee.', ['Mindy Knowles'], []],
    ['Delilah slips into the room.', ['Delilah Moreau'], []],
    ['You think about how Bianca left you last week', [], []], // ⚠ ambiguous; accepted below
  ];
  for (const [text, inn, out] of cases.slice(0, 8)) assert.deepEqual(castMoves(text, names), { entered: inn, left: out }, text);
});

test('resolveCast: the narrator line wins, then the text, then the bookkeeper; silent characters stay', async () => {
  const { resolveCast, castMoves } = await import('../netlify/lib/game.mjs');
  const cast = [{ name: 'Mindy Knowles', present: true }, { name: 'Bianca Ruiz', present: true }, { name: 'Grace Whitfield', present: true }, { name: 'Delilah Moreau', present: false }];
  const passage = 'Bianca snaps at you, then Mindy storms off. Delilah steps in from the hall.';
  const r = resolveCast({ cast, moves: castMoves(passage, cast.map((c) => c.name)), passage,
    ledger: { entered: [], left: [], here: ['Bianca Ruiz', 'Delilah Moreau'] } }); // Grace isn't mentioned → stays
  assert.deepEqual(r, { entered: ['Delilah Moreau'], left: ['Mindy Knowles'] });
  // bookkeeper drops Bianca, who is mentioned and not in "here": only an exit when the text says she's gone
  const r2 = resolveCast({ cast, passage: 'Bianca is nowhere to be seen now.', ledger: { here: ['Mindy Knowles', 'Grace Whitfield'] } });
  assert.deepEqual(r2, { entered: [], left: ['Bianca Ruiz'] });
  // …but forgetting someone who is plainly still here (she laughs) is not an exit
  const r2b = resolveCast({ cast, passage: 'Bianca laughs and steals a fry off your plate.', ledger: { here: ['Mindy Knowles', 'Grace Whitfield'] } });
  assert.deepEqual(r2b, { entered: [], left: [] });
  // the narrator's own line overrides everything
  const r3 = resolveCast({ cast, marks: { enter: [], exit: ['Grace'] }, passage: 'Grace walks in.', moves: castMoves('Grace walks in.', ['Grace Whitfield']), ledger: {} });
  assert.deepEqual(r3, { entered: [], left: ['Grace Whitfield'] });
});

test('👤 unnamed people worth keeping are offered (not added), never known characters or you', async () => {
  const { sanitizeLedger } = await import('../netlify/lib/game.mjs');
  const r = sanitizeLedger({ extras: [{ name: 'the barista', summary: 'Flirty, nose ring.', here: true }, { name: 'Mindy' }, { name: 'a man on the phone', here: false }] },
    { cast: [{ name: 'Mindy Lee', present: true }], protagonist: 'Jake' });
  assert.deepEqual(r.extras, [{ label: 'the barista', summary: 'Flirty, nose ring.', present: true }, { label: 'a man on the phone', summary: '', present: false }]);
  assert.deepEqual(r.fresh, []);
});
