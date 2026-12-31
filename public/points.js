// 🧭 Turning points: three or four big moments on the way to the main goal ("the secret comes out", "someone you trust picks
// the other side"). They can come in any order and turn out any way: chapters build toward one, it's ticked off when it has
// really happened, and one that your choices made impossible is swapped for another. Yours (mine) are never rewritten.
export const POINTS_WANTED = 4, FINALE_AGE = 7; // the main goal's finale is its seventh chapter (see goalStage)
const clip = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const LETTERS = 'ABCDEFGH';
export const openPoints = (points) => (Array.isArray(points) ? points : []).filter((p) => p && !p.done && p.text).slice(0, LETTERS.length);
export const newPoint = (text, extra = {}) => ({ id: Math.random().toString(36).slice(2, 8), text: clip(text, 220), ...extra });

// Does this chapter get there, or only lead up to one? About one every other chapter, sooner when the finale is close.
// A quiet chapter only leads up to it, unless time is running out.
export function pointPace({ age = 1, open = 0, since = age - 1, quiet = false } = {}) {
  if (!open) return '';
  const left = Math.max(1, FINALE_AGE - age);
  return open >= left || (since >= 2 && !quiet) ? 'reach' : 'build';
}

// ---------- coming up with them ----------
export function pointsRequest({ you = 'the protagonist', genre = '', premise = '', memory = '', arc = '', storyline = [], chapters = [], cast = [], threads = [], points = [], want = POINTS_WANTED } = {}) {
  const open = openPoints(points), done = points.filter((p) => p?.done);
  return { system: `You plot a long interactive story. The protagonist is ${you} (a player controls them; written as "you"). Between now and the end of the story's main goal, name ${want} TURNING POINTS: big moments after which things can't go back to how they were.\n` +
      'Good ones grow out of what these characters want, fear and hide: a secret comes out, someone changes sides, a line is crossed, something precious is lost, two people can no longer both be kept, the goal turns out to cost more than anyone said. ' +
      'Make them concrete (who, and what changes) and different from each other in kind. At least one is about a relationship, not danger.\n' +
      'They are not a script: each must be able to happen early or late, in any order, and by more than one road. Say what happens in the world or what another character does, NEVER what the protagonist decides, does or feels, and leave open how it turns out. Nothing that settles the main goal itself. ' +
      'Never contradict what has happened, never repeat it. Plan feelings and consequences, never a sex scene.\n' +
      'Reply with JSON only: {"points": ["one sentence, at most 25 words", "..."]}',
    user: `Story: ${clip(genre, 100)}\n${premise ? `Premise: ${clip(premise, 1500)}\n` : ''}${storyline.length ? `Where its author thought it could go (a guide; use what still fits):\n${storyline.slice(0, 8).map((x) => `- ${clip(x, 240)}`).join('\n')}\n` : ''}${memory ? `What matters so far: ${clip(memory, 1200)}\n` : ''}Main goal: ${clip(arc, 300)}\n` +
      `Characters:\n${cast.slice(0, 16).map((c) => `${clip(c?.name, 60)}${c?.summary ? ` — ${clip(c.summary, 200)}` : ''}${c?.depth ? ` (${clip(c.depth, 420)})` : ''}`).join('\n') || '(none yet)'}\n` +
      `${chapters.length ? `What has happened:\n${chapters.slice(-8).map((c) => `${Number(c?.n) || ''}. ${clip(c?.title, 80)} — ${clip(c?.summary, 400)}`).join('\n')}\n` : ''}${threads.length ? `Open threads:\n${threads.slice(0, 8).map((t) => `- ${clip(t, 160)}`).join('\n')}\n` : ''}` +
      `${done.length ? `Turning points that already happened:\n${done.map((p) => `- ${clip(p.text, 220)}`).join('\n')}\n` : ''}${open.length ? `Turning points already planned (yours must be different):\n${open.map((p) => `- ${clip(p.text, 220)}`).join('\n')}\n` : ''}\nGive ${want}. JSON: /nothink` };
}
const words = (t) => new Set(String(t).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 3));
const alike = (a, b) => { const x = words(a), y = words(b); return x.size > 0 && y.size > 0 && [...x].filter((w) => y.has(w)).length / Math.min(x.size, y.size) >= 0.75; };
export function readPoints(j, { points = [], want = POINTS_WANTED } = {}) {
  const out = [], had = points.map((p) => p?.text || '');
  for (const x of Array.isArray(j?.points) ? j.points : []) {
    const t = clip(typeof x === 'string' ? x : x?.text, 220).replace(/^(?:[-•*]|\d+[.)]|[A-H][.)])\s*/, '');
    if (t.length > 11 && ![...had, ...out].some((o) => alike(o, t))) out.push(t);
  }
  return out.slice(0, want);
}

// ---------- planning a chapter around one ----------
export function pointsRule(points, { pace = 'build', wish = false, finale = false, current = '' } = {}) {
  const open = openPoints(points); if (!open.length) return null;
  const list = open.map((p, i) => `${LETTERS[i]}. ${clip(p.text, 220)}${p.mine ? ' (the player wrote this one)' : ''}`).join('\n'), now = open.findIndex((p) => p.id === current);
  const aim = finale ? 'This is the finale: use one only if it leads straight into the climax, otherwise leave "point" empty.'
    : now >= 0 ? `This chapter has been heading for ${LETTERS[now]}. Keep heading for it if what happened still allows it; otherwise pick another.`
      : pace === 'reach' ? 'Choose the ONE that grows best out of how things stand and let this chapter GET THERE: the climax is that moment, reached step by step because of what people want. Set "reach" to true.'
        : 'Choose the ONE that grows best out of how things stand and let this chapter lead UP to it: plant what will cause it, bring the right people closer to it. It does not happen yet. Set "reach" to false.';
  return { rule: `TURNING POINTS: big moments the story is on its way to, listed below. They can come in any order. ${aim} Never force it: the player's choices decide how it goes and may prevent it. ${wish ? 'The player\'s wish for this chapter comes before any of them. ' : ''}` +
      'If what really happened has made one impossible or pointless, put its letter and a new turning point that fits the story as it is now in "swap" (never one the player wrote). Otherwise leave "swap" out.\n',
  keys: '"point": "the letter of the turning point this chapter heads for, or empty", "reach": true or false, "swap": {"point": "letter", "text": "a different big moment, one sentence"}, ',
  list: `Turning points still to come:\n${list}\n` };
}
const byLetter = (open, x) => { const m = String(x ?? '').trim().match(/^([A-H])\b/i); return m ? open[LETTERS.indexOf(m[1].toUpperCase())] : undefined; };
export function readPlanPoint(j, points, { finale = false } = {}) {
  const open = openPoints(points), at = byLetter(open, j?.point), old = byLetter(open, j?.swap?.point), text = clip(j?.swap?.text, 220);
  const swap = old && !old.mine && text.length > 11 && !open.some((p) => alike(p.text, text)) ? { id: old.id, text } : null;
  return { ...(at ? { point: at.id, reach: finale || j.reach === true } : {}), ...(swap ? { swap } : {}) };
}
export const swapPoint = (points, swap) => (swap ? (points || []).map((p) => (p.id === swap.id && !p.mine && !p.done ? { ...p, text: swap.text } : p)) : points || []);

// ---------- ticking them off ----------
export function reachedRule(points) {
  const open = openPoints(points); if (!open.length) return null;
  return { rule: 'The story is on its way to the turning points listed. In "reached" put the ones that TRULY HAPPENED in this chapter, on the page: usually none, seldom more than one. Hinted at, planned, feared or half done does not count.\n',
    keys: ', "reached": [{"point": "letter", "how": "one short line in past tense: how it happened"}]', list: `Turning points:\n${open.map((p, i) => `${LETTERS[i]}. ${clip(p.text, 220)}`).join('\n')}\n` };
}
export const readReached = (j, points) => { const open = openPoints(points), seen = new Set();
  return (Array.isArray(j?.reached) ? j.reached : []).map((x) => ({ p: byLetter(open, typeof x === 'string' ? x : x?.point), how: clip(x?.how, 200) })).filter((x) => x.p && !seen.has(x.p.id) && seen.add(x.p.id)).map((x) => ({ id: x.p.id, how: x.how })); };
export const tickPoints = (points, reached = [], n = 0) => (points || []).map((p) => { const r = !p.done && reached.find((x) => x.id === p.id); return r ? { ...p, done: true, n, ...(r.how ? { how: r.how } : {}) } : p; });
// the chapter it happened in was undone: it's still to come
export const untickPoints = (points, n) => (points || []).map((p) => { if (!p.done || p.n !== n) return p; const { how, n: _, ...rest } = p; return { ...rest, done: false }; });
// a chapter was taken out of the list: it still happened, the numbers move up
export const renumberPoints = (points, n) => (points || []).map((p) => (p.n > n ? { ...p, n: p.n - 1 } : p.n === n ? (({ n: _, ...r }) => r)(p) : p));
export const sincePoint = (points, number, since) => { const last = Math.max(since - 1, ...(points || []).filter((p) => p.done && p.n).map((p) => p.n)); return Math.max(0, number - 1 - last); }; // chapters since the last one
