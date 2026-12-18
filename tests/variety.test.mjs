import test from 'node:test';
import assert from 'node:assert/strict';
import { repeatedPhrases, clichesIn, openingOf, pickShape, varietyInstruction, SHAPES } from '../netlify/lib/variety.mjs';

const P = [
  'Mindy leans against the doorframe, a smile tugging at her lips. Her breath hitches when you step closer. "You came back."',
  '"Of course I did." A beat passes. Mindy leans against the doorframe, arms crossed, the air between you thick with everything unsaid.',
  'The rain keeps falling. Mindy leans against the doorframe again, and her breath hitches as thunder rolls.',
];

test('variety: finds the phrases the narrator keeps reusing (not names, not glue words)', () => {
  const r = repeatedPhrases(P, { names: ['Mindy Lee'] });
  assert.ok(r.some((x) => x.includes('leans against the doorframe')), r.join(' | '));
  assert.ok(r.some((x) => x.includes('breath hitches')), r.join(' | '));
  assert.ok(!r.some((x) => /^(of the|in the|and the)/.test(x)));
  assert.deepEqual(repeatedPhrases(['A quiet morning in the bakery.', 'Thunder over the harbour at night.']), []);
});

test('variety: spots the classic clichés and how passages open', () => {
  const c = clichesIn(P);
  assert.ok(c.includes('breath hitching / catching')); assert.ok(c.includes('"a beat passes"')); assert.ok(c.includes('the air being thick / charged'));
  assert.deepEqual(clichesIn(['She laughs and throws the dice across the table.']), []);
  assert.equal(openingOf('"Of course I did." She grins.').kind, 'dialogue');
  assert.equal(openingOf('You push the door open.').kind, 'you');
  assert.equal(openingOf('The rain keeps falling.').kind, 'description');
});

test('variety: the instruction names what to avoid and suggests a different opening each time', () => {
  const ins = varietyInstruction(P, { names: ['Mindy Lee'], rand: () => 0 });
  assert.match(ins, /FRESH WRITING/); assert.match(ins, /do NOT reuse these phrases/); assert.match(ins, /leans against the doorframe/);
  assert.match(ins, /Recent passages opened with: "mindy leans against the doorframe…"/); assert.match(ins, /Banned clichés/);
  assert.match(ins, /You've slipped into .*breath hitching/);
  // never suggests opening with dialogue right after a dialogue opening
  for (let i = 0; i < 20; i++) assert.notEqual(pickShape('dialogue', () => i / 20)[0], 'dialogue');
  assert.equal(SHAPES.length, 6);
  // a fresh story: no history, still asks for fresh writing
  assert.match(varietyInstruction([]), /FRESH WRITING/);
});
