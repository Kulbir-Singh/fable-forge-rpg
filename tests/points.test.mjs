// 🧭 Turning points: big moments chapters work toward, ticked off when they really happen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openPoints, newPoint, pointPace, pointsRequest, readPoints, pointsRule, readPlanPoint, swapPoint, reachedRule, readReached, tickPoints, untickPoints, renumberPoints, sincePoint } from '../public/points.js';
import { withoutChapter } from '../public/arcs.js';
const P = [{ id: 'a', text: 'Mira learns who sold the ledger' }, { id: 'b', text: 'Jonah sides with the harbour master', done: true, n: 3, how: 'He walked out.' }, { id: 'c', text: 'The lighthouse burns down', mine: true }, { id: 'd', text: 'Chloe has to leave town for good' }];

test('pace: they are spread out, and all fit before the finale', () => {
  for (const n of [1, 2, 3, 4]) { let open = n, last = 0; const at = [];
    for (let age = 2; age <= 6; age++) if (pointPace({ age, open, since: age - 1 - last }) === 'reach') { at.push(age); open--; last = age; }
    assert.equal(open, 0, `${n} points: reached in ${at}`); assert.ok(at[0] > 2, 'the first one is led up to'); }
  assert.equal(pointPace({ age: 3, open: 0 }), ''); assert.equal(pointPace({ age: 3, open: 1, since: 2, quiet: true }), 'build'); assert.equal(pointPace({ age: 6, open: 1, since: 0, quiet: true }), 'reach');
  assert.equal(sincePoint(P, 6, 1), 2); assert.equal(sincePoint([], 3, 1), 2); assert.equal(sincePoint(undefined, 5, 5), 0); assert.equal(sincePoint(P, 9, 8), 1);
});
test('coming up with them: clean, different, never what you already have; the player is never decided for', () => {
  const q = pointsRequest({ you: 'Jake', arc: 'Clear your name', points: P, want: 2, storyline: ['A fire'], cast: [{ name: 'Mira', depth: 'Hides: it was her' }] });
  assert.match(q.system, /name 2 TURNING POINTS/); assert.match(q.system, /NEVER what the protagonist decides/); assert.match(q.system, /never a sex scene/); assert.match(q.user, /already happened:\n- Jonah sides[\s\S]*already planned[^\n]*\n- Mira learns/); assert.match(q.user, /Hides: it was her/);
  assert.deepEqual(readPoints({ points: ['1. A storm cuts the island off', 'The lighthouse burns down.', { text: 'A storm cuts the island off again' }, 'no', 7, 'B. Mira’s brother comes back'] }, { points: P }), ['A storm cuts the island off', 'Mira’s brother comes back']);
  assert.deepEqual(readPoints(null), []); assert.deepEqual(readPoints({ points: 'x' }), []); assert.equal(readPoints({ points: ['Alpha betrays everyone', 'Bridges collapse overnight', 'Someone returns married'] }, { want: 2 }).length, 2);
});
test('planning: the letter chosen comes back as the point; swaps never touch yours or what happened', () => {
  const r = pointsRule(P, { pace: 'reach' }); assert.match(r.rule, /GET THERE/); assert.match(r.list, /A\. Mira[^\n]*\nB\. The lighthouse burns down \(the player wrote this one\)\nC\. Chloe/); assert.ok(!/Jonah/.test(r.list)); assert.match(pointsRule(P, {}).rule, /does not happen yet/); assert.match(pointsRule(P, { current: 'd' }).rule, /heading for C/); assert.equal(pointsRule([]), null); assert.equal(pointsRule(undefined), null);
  assert.deepEqual(readPlanPoint({ point: 'C', reach: true, swap: { point: 'A', text: 'Mira is arrested for it instead' } }, P), { point: 'd', reach: true, swap: { id: 'a', text: 'Mira is arrested for it instead' } });
  assert.deepEqual(readPlanPoint({ point: 'Z', swap: { point: 'B', text: 'Something else entirely happens' } }, P), {}, 'yours is never swapped'); assert.deepEqual(readPlanPoint({}, undefined), {}); assert.deepEqual(readPlanPoint({ point: 'a.' }, P), { point: 'a', reach: false });
  assert.equal(swapPoint(P, { id: 'a', text: 'New' })[0].text, 'New'); assert.equal(swapPoint(P, { id: 'c', text: 'New' })[2].text, P[2].text); assert.equal(swapPoint(P, { id: 'b', text: 'New' })[1].text, P[1].text); assert.equal(swapPoint(P, null), P);
});
test('ticked off only when it happened; undo and removed chapters keep it right', () => {
  assert.match(reachedRule(P).rule, /TRULY HAPPENED/); assert.equal(reachedRule([P[1]]), null);
  const hit = readReached({ reached: [{ point: 'A', how: 'She read it aloud.' }, { point: 'A' }, { point: 'H' }, 'nope'] }, P); assert.deepEqual(hit, [{ id: 'a', how: 'She read it aloud.' }]); assert.deepEqual(readReached({ reached: 'all' }, P), []);
  const t = tickPoints(P, hit, 5); assert.deepEqual(t[0], { ...P[0], done: true, n: 5, how: 'She read it aloud.' }); assert.equal(openPoints(t).length, 2); assert.deepEqual(untickPoints(t, 5)[0], { ...P[0], done: false }); assert.equal(untickPoints(t, 5)[1].done, true);
  assert.equal(renumberPoints(t, 2)[0].n, 4); assert.equal(renumberPoints(t, 3)[1].done, true); assert.equal(renumberPoints(t, 3)[1].n, undefined); assert.deepEqual(withoutChapter({ points: t }, 1).points.map((p) => p.n), [4, 2, undefined, undefined]); assert.deepEqual(withoutChapter({}, 1), {});
  const n = newPoint('  x  y ', { mine: true }); assert.equal(n.text, 'x y'); assert.ok(n.id && n.mine);
});
