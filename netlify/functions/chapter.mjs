// POST /api/chapter — closes a chapter of a long story: a title, a short summary the narrator keeps for good,
// and the key moments between the protagonist and each character (for their shared timeline).
import { json, verifyUser, naiJson, looseJson, env } from '../lib/common.mjs';

const clip = (s, n) => String(s ?? '').trim().slice(0, n);

export function cleanChapter(j = {}, cast = []) {
  const names = cast.map((n) => String(n));
  const find = (n) => names.find((x) => x.toLowerCase() === String(n || '').toLowerCase()) || names.find((x) => x.split(/\s+/)[0].toLowerCase() === String(n || '').split(/\s+/)[0].toLowerCase());
  const moments = (Array.isArray(j.moments) ? j.moments : []).map((m) => ({ name: find(m?.name), text: clip(m?.moment || m?.text, 160) }))
    .filter((m) => m.name && m.text.length > 4).slice(0, 10);
  return { title: clip(j.title, 80) || 'Untitled chapter', summary: clip(j.summary, 900), moments };
}

// ---------- planning the next chapter as a mini-arc ----------
// Pacing, as a story is built from many small arcs: each chapter has a goal the protagonist is chasing, a few events that
// push and complicate it, and a mini-climax where it's won, lost or knocked sideways. Each chapter grows out of the last
// ("therefore… / because of this…") and is a little bigger than the one before, all heading for the story's main goal.
const KINDS = ['setup', 'complication', 'turn', 'climax'];
export function cleanPlan(j = {}, { number = 1 } = {}) {
  const beats = (Array.isArray(j.beats) ? j.beats : []).map((x) => ({
    text: clip(typeof x === 'string' ? x : x?.text || x?.event, 240),
    kind: KINDS.includes(x?.kind) ? x.kind : 'complication',
  })).filter((x) => x.text.length > 8).slice(0, 5);
  if (!beats.length) return null;
  return {
    n: Number(number) || 1,
    title: clip(j.title, 80) || `Chapter ${Number(number) || 1}`,
    goal: clip(j.goal, 240), stakes: clip(j.stakes, 240),
    beats: beats.map((x) => ({ ...x, done: false })),
    climax: clip(j.climax, 300),
    ...(j.arc ? { arc: clip(j.arc, 300) } : {}),
  };
}
async function planChapter(b) {
  const you = clip(b.protagonist, 60) || 'the protagonist';
  const number = Number(b.number) || 1;
  const cast = (Array.isArray(b.cast) ? b.cast : []).slice(0, 20).map((c) => typeof c === 'string' ? clip(c, 60) : `${clip(c?.name, 60)}${c?.summary ? ` — ${clip(c.summary, 160)}` : ''}`).filter(Boolean);
  const chapters = (Array.isArray(b.chapters) ? b.chapters : []).slice(-8).map((c, i) => `${c?.n || i + 1}. ${clip(c?.title, 80)} — ${clip(c?.summary, 500)}`);
  const recent = (Array.isArray(b.recent) ? b.recent : []).slice(-6).map((p) => clip(p, 1500)).join('\n\n');
  return naiJson({
    tag: 'chapter-plan', maxTokens: 1200, temperature: 0.8, parse: looseJson,
    system: `You plan the next chapter of a long interactive story, like a novelist plotting their next mini-arc. The protagonist is ${you} (the player controls them; written as "you").\n` +
      'How good pacing works: a story is many small arcs, not one big one. Each chapter is its own mini-arc with a beginning, rising tension and a mini-climax. ' +
      'In every chapter the protagonist is trying to accomplish something specific and concrete (the chapter goal) — a small step on the way to the story\'s main goal. ' +
      'The events must follow from each other and from how the last chapter ended: every event happens BECAUSE OF what came before ("therefore…", "because of this…"), never at random. ' +
      'Each chapter is a little bigger and more dramatic than the previous one. Avoid formula and cliché; surprise, but stay logical.\n' +
      'The player decides what the protagonist does, so plan SITUATIONS and PRESSURES (what other characters want and do, what the world throws at them, what is revealed), never the protagonist\'s choices, and leave the outcome of the climax open — it is decided in play.\n' +
      'Reply with JSON only: {"arc": "the story\'s main goal in one sentence (only if no main goal is given)", "title": "short evocative chapter title", ' +
      '"goal": "what the protagonist is trying to accomplish in this chapter", "stakes": "what happens if they fail", ' +
      '"beats": [{"kind": "setup|complication|turn", "text": "one planned event, 1-2 sentences, concrete: who does what, and what it changes"}], ' +
      '"climax": "the mini-climax: the moment the chapter goal is won, lost or knocked sideways — the situation, not the result"}\n' +
      'Give 3-4 beats in order: one setup that launches the goal, one or two complications that make it harder, one turn (a reveal, betrayal, reversal or new pressure) that raises the stakes right before the climax. ' +
      'Use the existing characters where it fits (their wants create conflict); at most one new character. Keep the genre, tone and every established fact.',
    user: `Story: ${clip(b.genre, 100)}\n${b.premise ? `Premise: ${clip(b.premise, 1500)}\n` : ''}${b.memory ? `What matters so far: ${clip(b.memory, 1500)}\n` : ''}` +
      `${b.arc ? `The story's main goal: ${clip(b.arc, 300)}\n` : ''}Characters:\n${cast.join('\n') || '(none yet)'}\n` +
      `${chapters.length ? `Chapters so far:\n${chapters.join('\n')}\n` : 'This is the first chapter.\n'}` +
      `${b.lastOutcome ? `How the last chapter ended: ${clip(b.lastOutcome, 600)} — this chapter grows out of that.\n` : ''}` +
      `${recent ? `Where the story is right now (latest passages):\n${recent}\n` : ''}\nPlan chapter ${number}. JSON: /nothink`,
  });
}

export default async (req) => {
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  if (!env('NOVELAI_API_KEY')) return json({ error: 'NOVELAI_API_KEY is not set on the server.' }, 500);
  const user = await verifyUser(req);
  if (!user?.id) return json({ error: 'Not signed in' }, 401);
  const b = await req.json().catch(() => ({}));
  if (b.action === 'plan') {
    const r = await planChapter(b);
    if (r.error === 'garbled') return json({ error: 'The chapter plan came back garbled. Try again.' }, 502);
    if (r.error) return json({ error: r.error, detail: r.detail }, 502);
    const plan = cleanPlan(r.value, { number: b.number });
    return plan ? json({ plan }) : json({ error: 'The chapter plan came back empty. Try again.' }, 502);
  }
  const passages = (Array.isArray(b.passages) ? b.passages : []).map((p) => clip(p, 4000)).filter(Boolean);
  if (!passages.length) return json({ error: 'Nothing to summarize yet.' }, 400);
  // newest last; keep the most recent ~30k characters if it's very long
  let text = passages.join('\n\n');
  if (text.length > 30000) text = '…' + text.slice(-30000);
  const cast = (Array.isArray(b.cast) ? b.cast : []).map((n) => clip(n, 60)).filter(Boolean).slice(0, 25);
  const you = clip(b.protagonist, 60) || 'the protagonist';
  const r = await naiJson({
    tag: 'chapter', maxTokens: 1100, temperature: 0.3, parse: looseJson,
    system: `You keep the chronicle of a long interactive story. The protagonist is ${you} (written as "you"). Read one chapter of it and reply with JSON only:\n` +
      '{"title": "a short evocative chapter title", "summary": "4-6 sentences in past tense: what happened, what changed, what is still unresolved — the facts a narrator must never forget", ' +
      '"moments": [{"name": "character\'s full name", "moment": "one short line: a key moment between them and the protagonist (a first kiss, a fight, a confession, a promise, a betrayal, a gift)"}]}\n' +
      'Only real turning points go in "moments" (0-2 per character, skip characters with none). Use names from the list. No invented events.',
    user: `Characters: ${cast.join(', ') || '(none listed)'}\n${b.previous ? `The previous chapter ended: ${clip(b.previous, 600)}\n` : ''}Chapter ${Number(b.number) || 1}:\n${text}\n\nJSON: /nothink`,
  });
  if (r.error === 'garbled') return json({ error: 'The chapter summary came back garbled. Try again.' }, 502);
  if (r.error) return json({ error: r.error, detail: r.detail }, 502);
  return json(cleanChapter(r.value, cast));
};

export const config = { path: '/api/chapter' };
