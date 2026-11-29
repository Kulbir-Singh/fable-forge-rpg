// POST /api/profile — fill in a new character from a name and a rough idea: who they are, their look (image tags),
// starting stats, a few sample lines, and an age only if the idea makes it clear.
import { json, verifyUser, naiJson, looseJson, env } from '../lib/common.mjs';

const clip = (s, n) => String(s ?? '').slice(0, n);
export function cleanProfile(j = {}) {
  const stats = {};
  for (const [k, v] of Object.entries(j.stats || {}).slice(0, 8)) {
    const n = Math.round(Number(v));
    const key = clip(String(k).trim().toLowerCase().replace(/\s+/g, '_'), 30);
    if (key && Number.isFinite(n)) stats[key] = Math.max(0, Math.min(10, n));
  }
  if (!('trust' in stats)) stats.trust = 5;
  if (!('affection' in stats)) stats.affection = 4;
  if (!('hostility' in stats)) stats.hostility = 2;
  const lines = (Array.isArray(j.speech) ? j.speech : String(j.speech || '').split(/\n+/))
    .map((l) => String(l).trim().replace(/^["“”]+|["“”]+$/g, '')).filter((l) => l.length > 2).slice(0, 4).map((l) => `“${l}”`).join('\n');
  const age = Math.round(Number(j.age));
  return {
    summary: clip(String(j.summary || '').trim(), 1200),
    appearance: clip(String(j.appearance || '').trim(), 800),
    imagePrompt: clip(String(j.image_prompt || j.imagePrompt || '').replace(/\b(?:loli|shota|child|toddler)\b/gi, '').trim(), 600),
    stats, speech: lines,
    ...(age >= 1 && age < 1000 ? { age } : {}),
  };
}

export default async (req) => {
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  if (!env('NOVELAI_API_KEY')) return json({ error: 'NOVELAI_API_KEY is not set on the server.' }, 500);
  const user = await verifyUser(req);
  if (!user?.id) return json({ error: 'Not signed in' }, 401);
  const b = await req.json().catch(() => ({}));
  const name = clip(b.name, 80).trim();
  if (!name) return json({ error: 'Give the character a name first.' }, 400);
  const cast = (Array.isArray(b.cast) ? b.cast : []).slice(0, 12).map((c) => `- ${clip(c.name, 60)}: ${clip(c.summary, 160)}`).join('\n');
  const r = await naiJson({ tag: 'profile', maxTokens: 1500, temperature: 0.8, parse: looseJson,
    system: 'You create a new character for an interactive story. Reply with JSON only: {"summary": "", "appearance": "", "image_prompt": "", "stats": {}, "speech": [], "age": null}. ' +
        'summary: 3-4 sentences — who they are, personality, what they want, and how they feel about the protagonist. ' +
        'appearance: 2-3 sentences in plain prose describing how they look — face, hair, eyes, skin, build, height, how they dress, anything distinctive. Always fill this in (invent fitting details if the idea gives none). ' +
        'image_prompt: NovelAI tags that match the appearance exactly,  starting with 1girl/1boy/1other, then build, hair, eyes, face, typical clothing (no names). ' +
        'stats: 5-7 integers 0-10 that fit them, always including trust, affection and hostility toward the protagonist. ' +
        'speech: 3 short lines they might say, in their own voice. ' +
        'age: a number ONLY if the idea states or clearly implies it, otherwise null. Keep everything consistent with the idea and the story.',
    user: `Story: ${clip(b.genre, 100) || 'drama'}\nProtagonist: ${clip(b.protagonist, 60) || 'the protagonist'}\nNew character: ${name}\nIdea: ${clip(b.idea, 1200) || '(none — invent someone who fits the story)'}\n` +
        `${b.age ? `Age: ${Number(b.age)}\n` : ''}${b.look ? `Their look so far (keep it): ${clip(b.look, 600)}\n` : ''}${cast ? `Other characters:\n${cast}\n` : ''}${b.recent ? `\nRecent story:\n${clip(b.recent, 2500)}\n` : ''}\nJSON: /nothink` });
  if (r.error === 'garbled') return json({ error: 'The profile came back garbled. Try again.' }, 502);
  if (r.error) return json({ error: r.error, detail: r.detail }, 502);
  const j = r.value;
  return json(cleanProfile(j));
};

export const config = { path: '/api/profile' };
