// POST /api/brainstorm — from a few sentences, suggest a storyline and a cast of characters for a new story.
// Streams progress (so a long answer never times out) and ends with one cleaned-up result:
// { title, genre, premise, storyline: [beats], opening, protagonist: { name, appearance, backstory }, authorsNote,
//   characters: [{ name, age, role, text, imagePrompt, speech, stats }] }
import { cut } from '../../public/emoji.js';
import { env, json, verifyUser, naiHeaders, naiChat } from '../lib/common.mjs';
import { cleanProfile } from './profile.mjs';

const clip = (s, n) => cut(String(s ?? '').trim(), n);
const list = (v) => (Array.isArray(v) ? v : String(v || '').split(/\n+/)).map((x) => clip(typeof x === 'string' ? x.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '') : '', 400)).filter(Boolean);

export function parseLoose(raw) {
  const s = String(raw || '').replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/```(?:json)?/gi, '');
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  try { return JSON.parse(s.slice(a, b + 1)); } catch { /* try trimming a trailing comma */ }
  try { return JSON.parse(s.slice(a, b + 1).replace(/,\s*([}\]])/g, '$1')); } catch { return null; }
}

// Cut off part-way? Keep everything up to the last complete character and close the brackets.
export function salvage(raw) {
  const s = String(raw || '').replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/```(?:json)?/gi, '');
  const a = s.indexOf('{'), at = s.indexOf('"characters"');
  if (a < 0 || at < 0) return null;
  for (let end = s.lastIndexOf('}'); end > at; end = s.lastIndexOf('}', end - 1)) {
    try { return JSON.parse(s.slice(a, end + 1) + ']}'); } catch { /* step back to the previous object */ }
  }
  try { return { ...JSON.parse(s.slice(a, at).replace(/,\s*$/, '') + '}'), characters: [] }; } catch { return null; }
}

export function cleanBrainstorm(j = {}, { protagonist = '', nsfw = false } = {}) {
  const seen = new Set();
  const me = clip(protagonist || j.protagonist?.name, 80).toLowerCase();
  const characters = (Array.isArray(j.characters) ? j.characters : []).map((c) => {
    const name = clip(c?.name, 80).replace(/\s+/g, ' ');
    if (!name || seen.has(name.toLowerCase()) || name.toLowerCase() === me) return null;
    seen.add(name.toLowerCase());
    const p = cleanProfile({ summary: c.summary || c.description, image_prompt: c.image_prompt || c.imagePrompt, stats: c.stats, speech: c.speech, age: c.age });
    return { name, role: clip(c.role, 80), text: p.summary || `${name}.`, imagePrompt: p.imagePrompt || undefined, speech: p.speech || undefined, stats: p.stats, ...(p.age ? { age: p.age } : nsfw ? { age: 21 } : {}) };
  }).filter(Boolean).slice(0, 12);
  const pr = j.protagonist || {};
  return {
    title: clip(j.title, 100), genre: clip(j.genre, 100), premise: clip(j.premise, 1200),
    storyline: list(j.storyline).slice(0, 8), opening: clip(j.opening, 800),
    protagonist: { name: clip(pr.name, 80), ...(Number(pr.age) >= 1 && Number(pr.age) < 1000 ? { age: Math.round(Number(pr.age)) } : {}), appearance: clip(pr.appearance, 600), backstory: clip(pr.backstory, 1200) },
    authorsNote: clip(j.authors_note || j.authorsNote, 400),
    characters,
  };
}

export default async (req) => {
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  if (!env('NOVELAI_API_KEY')) return json({ error: 'NOVELAI_API_KEY is not set on the server.' }, 500);
  const user = await verifyUser(req);
  if (!user?.id) return json({ error: user?.blocked ? 'This account isn’t allowed to use this storyteller.' : 'Not signed in' }, user?.blocked ? 403 : 401);
  const b = await req.json().catch(() => ({}));
  const idea = clip(b.idea, 2000);
  if (idea.length < 8) return json({ error: 'Write a sentence or two about the story you want first.' }, 400);
  const count = Math.max(3, Math.min(10, Math.round(Number(b.count) || 6)));
  const keep = (Array.isArray(b.keep) ? b.keep : []).slice(0, 10).map((c) => `- ${clip(c.name, 60)}: ${clip(c.text, 200)}`).join('\n');
  const system = 'You help someone start an interactive story (they play the protagonist, written as "you"). From their idea, plan the story and its cast. Reply with JSON only:\n' +
    '{"title": "", "genre": "short genre/setting label", "premise": "3-4 sentences: the world, the situation, and what is at stake for the protagonist", ' +
    '"storyline": ["5-7 short beats: how the story could unfold — hooks, conflicts, a turning point, possible endings; leave room for the player\'s choices"], ' +
    '"opening": "1-2 sentences: where and how the first scene starts", ' +
    '"protagonist": {"name": "", "age": number, "appearance": "plain description", "backstory": "2-3 sentences"}, ' +
    '"authors_note": "tone and style in one line (e.g. slow-burn, witty banter, vivid sensory detail)", ' +
    '"characters": [{"name": "full name", "age": number, "role": "a few words: their part in the story", ' +
    '"summary": "2 sentences — personality, what they want, their secret or flaw, and how they feel about the protagonist"}]}\n' +
    'Be brief: this is an outline (each character gets a full profile afterwards). ' +
    `Make exactly ${count} characters, each distinct, each with a reason to clash with or be drawn to the protagonist or each other. ` +
    (b.surprise ? 'The idea is only a loose seed: invent something original and specific — a vivid hook, a memorable setting, a cast with chemistry and secrets — not a generic version of the seed. ' : '') +
    (b.nsfw ? 'ADULTS-ONLY, SPICY STORY: every person in it — protagonist and cast — is an adult of 18 or older (give each a real age, usually 20s-30s; never anyone younger, not even in a side role or flashback). Build the premise and storyline around attraction, flirting, sexual tension, temptation and intimate encounters between consenting adults, with real feelings and stakes underneath. Each character summary says what draws them to the protagonist and what they want from them. The authors note asks for sensual, explicit-when-it-happens writing with consent and chemistry. ' : '') +
    'Follow the idea closely: keep every name, place, relationship and detail it gives, and fill in the rest so it fits. Distinct names (no two sharing a first name or initial). Ages are numbers.';
  const user_ = `Idea:\n${idea}\n` + (b.genre ? `Genre/setting: ${clip(b.genre, 100)}\n` : '') + (b.protagonist ? `The protagonist's name: ${clip(b.protagonist, 60)}\n` : '') +
    (keep ? `Already in the cast (keep them, add others):\n${keep}\n` : '') + '\nJSON: /nothink';

  const upstream = new AbortController();
  req.signal?.addEventListener?.('abort', () => upstream.abort());
  const budget = Number(env('BRAINSTORM_BUDGET_MS', '24000'));
  const timer = setTimeout(() => upstream.abort(), budget);
  const ai = await naiChat({
    method: 'POST', headers: naiHeaders(), signal: upstream.signal,
    body: JSON.stringify({ model: env('NOVELAI_MODEL', 'glm-4-6'), max_tokens: 700 + count * 110, temperature: 0.9, stream: true,
      messages: [{ role: 'system', content: system }, { role: 'user', content: user_ }] }),
  }).catch((e) => ({ ok: false, status: 0, text: async () => e.message }));
  if (!ai.ok || !ai.body) return json({ error: `NovelAI error ${ai.status}`, detail: (await ai.text()).slice(0, 300) }, 502);

  const enc = new TextEncoder();
  const stream = new ReadableStream({
    cancel() { upstream.abort(); },
    async start(controller) {
      const send = (o) => { try { controller.enqueue(enc.encode(`data: ${JSON.stringify(o)}\n\n`)); } catch { upstream.abort(); } };
      send({ type: 'start' });
      let full = '', buf = '', names = 0, thought = '';
      const reader = ai.body.getReader(), dec = new TextDecoder();
      try {
        for (;;) {
          const { value, done } = await reader.read().catch((e) => { if (upstream.signal.aborted) return { done: true }; throw e; });
          if (done) break;
          buf += dec.decode(value, { stream: true });
          let i;
          while ((i = buf.indexOf('\n')) >= 0) {
            const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
            if (!line.startsWith('data:') || line.includes('[DONE]')) continue;
            try { const c = JSON.parse(line.slice(5)).choices?.[0]; full += c?.delta?.content ?? c?.text ?? ''; thought += c?.delta?.reasoning_content ?? c?.delta?.reasoning ?? ''; } catch { /* keep-alive */ }
          }
          // progress: how many characters have been written so far (names inside the "characters" list)
          const src = full || thought, at = src.indexOf('"characters"');
          const n = at < 0 ? 0 : (src.slice(at).match(/"name"\s*:/g) || []).length;
          if (n !== names) { names = n; send({ type: 'progress', characters: n }); }
        }
        clearTimeout(timer);
        const unthink = full.replace(/<think>[\s\S]*?(<\/think>|$)/gi, '');
        const j = parseLoose(unthink) || salvage(unthink) || parseLoose(full.replace(/<\/?think>/gi, '')) || parseLoose(thought) || salvage(thought);
        if (!j) console.error(`[brainstorm] unusable reply (${full.length} chars): ${full.slice(0, 400)} | thought: ${thought.slice(0, 200)}`);
        if (!j) send({ type: 'error', error: 'The ideas came back garbled. Try again.' });
        else {
          const result = cleanBrainstorm(j, { protagonist: b.protagonist, nsfw: !!b.nsfw });
          // adults-only means adults only: a younger character in the idea stops it instead of being quietly aged up
          const young = b.nsfw ? [result.protagonist.age < 18 ? result.protagonist.name || 'the protagonist' : null, ...result.characters.filter((c) => c.age < 18).map((c) => c.name)].filter(Boolean) : [];
          if (young.length) send({ type: 'error', error: `🔞 stories can only include adults (18+), but this one has ${young.join(', ')} younger than that. Change the idea or turn off 🔞.` });
          else send({ type: 'done', result: b.nsfw && !result.protagonist.age ? { ...result, protagonist: { ...result.protagonist, age: 21 } } : result });
        }
      } catch (e) { send({ type: 'error', error: e.message }); }
      controller.close();
    },
  });
  return new Response(stream, { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' } });
};

export const config = { path: '/api/brainstorm' };
