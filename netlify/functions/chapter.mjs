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

export default async (req) => {
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  if (!env('NOVELAI_API_KEY')) return json({ error: 'NOVELAI_API_KEY is not set on the server.' }, 500);
  const user = await verifyUser(req);
  if (!user?.id) return json({ error: 'Not signed in' }, 401);
  const b = await req.json().catch(() => ({}));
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
