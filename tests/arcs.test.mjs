// Keeping long stories fresh: kinds of chapter, nothing used twice, main goals that end, chapters that don't drag.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CHAPTER_KINDS, nextKinds, goalStage, goalSince, sameGoal, usedSoFar, withoutChapter } from '../public/arcs.js';
import { chapterGuide } from '../netlify/lib/game.mjs';
const calm = (k) => !!CHAPTER_KINDS[k].calm;

test('kinds of chapter: a quiet one after two big ones, a big one after a quiet one, no quick repeats', () => {
  for (let run = 0; run < 200; run++) {
    const past = [];
    for (let i = 0; i < 25; i++) {
      const k = nextKinds(past);
      assert.equal(k.length, 3); assert.equal(new Set(k).size, 3);
      assert.ok(!past.slice(-1).includes(k[0]), 'never the same kind twice in a row'); 
      if (past.length > 1 && past.slice(-2).every((x) => !calm(x))) assert.ok(k.every(calm));
      if (past.length && calm(past.at(-1))) assert.ok(k.every((x) => !calm(x)));
      assert.ok(!past.slice(-4).includes(k[0]), 'not one of the last four');
      past.push(k[0]);
    }
  }
  assert.ok(nextKinds(['', '', '']).every(calm), 'older chapters count as big ones');
  assert.ok(nextKinds(['bond'], { settled: true }).every(calm), 'after a main goal is settled: a breather');
  for (let i = 0; i < 50; i++) assert.ok(!nextKinds([], { not: 'heist' }).includes('heist'), 'planning again gives another kind');
});

test('main goals: built up, within reach, settled; old stories get a run-up; other words are not another goal', () => {
  assert.deepEqual([0, 1, 4, 5, 6, 7, 12].map(goalStage), ['new', 'build', 'build', 'close', 'close', 'finale', 'finale']);
  assert.equal(goalStage(20 - goalSince(undefined, 20) + 1), 'close'); assert.equal(goalSince(undefined, 3), 1); assert.equal(goalSince(6, 9), 6);
  assert.ok(sameGoal('Pull off the vault job', 'Pull off the vault job and find the traitor')); assert.ok(sameGoal('Clear your father’s name', 'Prove your father was framed and clear his name'));
  assert.ok(!sameGoal('Clear your father’s name', 'Win the regatta with Bianca')); assert.ok(!sameGoal('', 'x'));
  assert.deepEqual(withoutChapter({ arcSince: 8, arcs: [{ goal: 'a', from: 1, to: 7 }] }, 3), { arcSince: 7, arcs: [{ goal: 'a', from: 1, to: 6 }] });
  assert.deepEqual(withoutChapter({}, 3), {});
});

test('what was used: each planned chapter’s conflict and twist, and whether the twist ever came out', () => {
  const u = usedSoFar([{ n: 1, title: 'no plan' }, { n: 2, place: 'the docks', plan: { shape: 'heist', conflict: 'Rook wants Jake out', twist: 'Mindy talked', beats: [{ kind: 'turn', done: true }] } }, { n: 3, plan: { twist: 'x', beats: [{ kind: 'turn', done: false }] } }]);
  assert.deepEqual(u.map((x) => [x.n, x.shape, x.place, x.landed]), [[2, 'heist', 'the docks', true], [3, '', '', false]]);
});

test('the narrator: a dragging chapter goes to its climax; a finale settles the goal; quiet chapters stay quiet; six events all count', () => {
  const p = { n: 3, title: 'T', goal: 'G', climax: 'The vote', beats: [{ text: 'First thing', done: true }, { text: 'Second thing', done: false }] };
  const plain = chapterGuide(p); assert.match(plain, /→ NEXT: Second thing/); assert.doesNotMatch(plain, /FINALE|quieter|gone on long enough/); assert.match(plain, /tension rising a little/);
  const rush = chapterGuide({ ...p, rush: true }); assert.match(rush, /gone on long enough/); assert.match(rush, /bring the chapter to its mini-climax now/); assert.doesNotMatch(rush, /Second thing/); assert.match(rush, /First thing/);
  assert.match(chapterGuide({ ...p, finale: true, shape: 'bond' }), /FINALE of the main goal/); assert.doesNotMatch(chapterGuide({ ...p, finale: true, shape: 'bond' }), /quieter/);
  const quiet = chapterGuide({ ...p, shape: 'bond' }); assert.match(quiet, /quieter chapter/); assert.doesNotMatch(quiet, /tension rising a little/);
  const six = { ...p, beats: Array.from({ length: 6 }, (_, i) => ({ text: `Event number ${i + 1}`, done: i < 5 })) };
  assert.match(chapterGuide(six), /→ NEXT: Event number 6/); assert.doesNotMatch(chapterGuide(six), /mini-climax now/);
});
