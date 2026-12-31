// Keeping a long story from going stale: what kind of chapter comes next, what has already been used, and where the
// main goal stands. Tension moves in waves — big chapters, then a quieter one — and a main goal is meant to be settled.

import { renumberPoints } from './points.js';

// calm: a breather; everything else is a big chapter
export const CHAPTER_KINDS = {
  mystery: { label: '🕵 A mystery', what: 'a question that has to be answered: clues, false trails, someone hiding something, and an answer that changes things' },
  heist: { label: '🗝 A daring plan', what: 'getting in, out or away with something: a plan, the people for it, and the part that goes wrong' },
  race: { label: '⏳ A race against time', what: 'one clear deadline that keeps getting closer while things get in the way' },
  clash: { label: '⚔ A clash', what: 'two sides (or two people) who cannot both get what they want, and who meet head-on' },
  dilemma: { label: '⚖ A hard choice', what: 'two things that both matter, only one of which can be kept; the pressure to choose grows' },
  survival: { label: '🌪 Against the odds', what: 'cut off, trapped or exposed: the place itself is the opponent and people show who they really are' },
  hunt: { label: '🎯 A hunt', what: 'finding someone or something that does not want to be found, or being the one who is looked for' },
  masks: { label: '🎭 Behind the mask', what: 'pretending, undercover or keeping up a front while the truth pushes to come out' },
  bond: { label: '☕ A quiet chapter', calm: true, what: 'two or three people, time together, and something true that finally gets said or shown' },
  fallout: { label: '🍂 The aftermath', calm: true, what: 'what the last events really cost: who is hurt, what is owed, what has to be repaired or let go' },
  gathering: { label: '🎉 A gathering', calm: true, what: 'a party, dinner, ceremony or festival where people who do not usually share a room do' },
  journey: { label: '🧭 Somewhere new', calm: true, what: 'on the way to, or arriving in, a place the story has never been, with its own people and customs' },
  making: { label: '🔨 Building something', calm: true, what: 'making, training, restoring or preparing something together, and what comes up while hands are busy' },
};
const KEYS = Object.keys(CHAPTER_KINDS), calm = (k) => !!CHAPTER_KINDS[k]?.calm;

// Three kinds the next chapter could be (the planner takes whichever grows best out of the story). `past` is the kind of
// every earlier chapter, oldest first; '' = from before kinds were kept, when every chapter was a big one.
export function nextKinds(past = [], { settled = false, not = '', rand = Math.random } = {}) {
  const last = past.slice(-2), recent = new Set([...past.slice(-4), not].filter(Boolean));
  const quiet = settled || (last.length === 2 && last.every((k) => !calm(k))), big = !quiet && last.length > 0 && calm(last.at(-1));
  const fits = (k) => (quiet ? calm(k) : big ? !calm(k) : true);
  const shuffle = (a) => a.map((k) => [rand(), k]).sort((x, y) => x[0] - y[0]).map(([, k]) => k);
  return [...shuffle(KEYS.filter((k) => fits(k) && !recent.has(k))), ...shuffle(KEYS.filter((k) => fits(k) && recent.has(k) && k !== not))].slice(0, 3);
}

// Where the main goal stands, by how many chapters it has been chased: built up, brought within reach, then settled for good.
export const goalStage = (age) => (!age ? 'new' : age <= 4 ? 'build' : age <= 6 ? 'close' : 'finale');
// The chapter this goal began in. Stories from before this was kept start at "within reach", so an old goal doesn't end out of nowhere.
export const goalSince = (since, number) => (Number(since) > 0 ? Math.min(Number(since), number) : number <= 4 ? 1 : number - 4);

const STOP = new Set('the and for that this with from into onto their there they them his her hers its your you who whom what when where how out off get gets has have had will must can before after while main goal story'.split(' '));
const roots = (t) => new Set(String(t || '').toLowerCase().replace(/[’']s\b/g, '').split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2 && !STOP.has(w)).map((w) => w.slice(0, 5)));
// The same goal in other words? Then it hasn't changed, and its count goes on.
export function sameGoal(a, b) {
  const x = roots(a), y = roots(b); if (!x.size || !y.size) return false;
  return [...x].filter((w) => y.has(w)).length / Math.min(x.size, y.size) >= 0.5;
}

// What earlier chapters were built on, for the planner to stay away from.
export const usedSoFar = (chapters = []) => chapters.filter((c) => c?.plan).slice(-12).map((c) => ({ n: c.n, shape: c.plan.shape || '', place: c.place || '', conflict: c.plan.conflict || '',
  twist: c.plan.twist || '', landed: (c.plan.beats || []).some((b) => b.kind === 'turn' && b.done) }));

// Main goals keep their chapter numbers when a chapter is taken out of the list.
export const withoutChapter = (ch, n) => ({ ...(ch.arcSince ? { arcSince: ch.arcSince > n ? ch.arcSince - 1 : ch.arcSince } : {}),
  ...(ch.points?.length ? { points: renumberPoints(ch.points, n) } : {}),
  ...(ch.arcs?.length ? { arcs: ch.arcs.map((a) => ({ ...a, from: a.from > n ? a.from - 1 : a.from, to: a.to >= n ? a.to - 1 : a.to })) } : {}) });
