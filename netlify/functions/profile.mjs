// POST /api/profile — fill in a new character from a name and a rough idea: who they are, their look (image tags),
// starting stats, a few sample lines, and an age only if the idea makes it clear.
import { cut } from '../../public/emoji.js';
import { json, verifyUser, naiJson, looseJson, env } from '../lib/common.mjs';
import { verdictRequest, cleanVerdict } from '../lib/romance.mjs';
import { depthRequest, cleanPersona, growRequest, cleanGrowth } from '../lib/persona.mjs';

const clip = (s, n) => cut(s, n);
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

// Rate story characters on the protagonist's traits (0-20, 10 = ordinary), from who they are. Several at once.
export function cleanRatings(j, names = [], traits = []) {
  const out = {};
  const norm = (x) => String(x).toLowerCase().replace(/[\s_-]+/g, ' ').trim();
  for (const [n, vals] of Object.entries(j?.characters || j || {})) {
    const who = names.find((x) => norm(x) === norm(n)) || names.find((x) => norm(x).split(' ')[0] === norm(n).split(' ')[0]);
    if (!who || !vals || typeof vals !== 'object') continue;
    const row = {};
    for (const t of traits) {
      const k = Object.keys(vals).find((x) => norm(x) === norm(t));
      const v = Math.round(Number(k ? vals[k] : NaN));
      row[t] = Number.isFinite(v) ? Math.max(0, Math.min(20, v)) : 10;
    }
    out[who] = row;
  }
  return out;
}
async function rate(b) {
  const traits = (Array.isArray(b.traits) ? b.traits : []).slice(0, 16).map((t) => ({ name: clip(t?.name || t, 40), description: clip(t?.description, 120) })).filter((t) => t.name);
  const people = (Array.isArray(b.characters) ? b.characters : []).slice(0, 12).map((c) => ({ name: clip(c?.name, 60), summary: clip(c?.summary, 500) })).filter((c) => c.name);
  if (!traits.length || !people.length) return json({ ratings: {} });
  const r = await naiJson({ tag: 'rate', priority: b.later ? 0 : 1, maxTokens: 1400, temperature: 0.4, parse: looseJson,
    system: 'You rate characters from a story on personality traits. Each value is an integer from 0 to 20: 10 is ordinary, 14-16 is a real strength, 18-20 is exceptional, 4-6 is a clear weakness, 0-3 is almost none. Base every rating on who the character is (their personality, history, behaviour) — spread them out, most characters have a few strengths and a few weaknesses. Reply with JSON only: {"characters": {"Name": {"Trait": value}}} with every trait for every character.',
    user: `Story: ${clip(b.genre, 100) || 'drama'}\nTraits:\n${traits.map((t) => `- ${t.name}${t.description ? `: ${t.description}` : ''}`).join('\n')}\n\nCharacters:\n${people.map((c) => `- ${c.name}: ${c.summary || '(no description yet)'}`).join('\n')}\n\nJSON: /nothink` });
  if (r.error) return json({ error: r.error === 'garbled' ? 'The ratings came back garbled. Try again.' : r.error }, 502);
  return json({ ratings: cleanRatings(r.value, people.map((c) => c.name), traits.map((t) => t.name)) });
}

// Write an author's note (style and direction for the narrator) from the story and its characters:
// their traits, what they're like and how they talk.
async function note(b) {
  const people = (Array.isArray(b.characters) ? b.characters : []).slice(0, 12).map((c) => {
    const tr = c?.traits && typeof c.traits === 'object' ? Object.entries(c.traits).filter(([, v]) => v >= 13 || v <= 7).slice(0, 6).map(([k, v]) => `${clip(k, 30)} ${Number(v)}`).join(', ') : '';
    return `- ${clip(c?.name, 60)}: ${clip(c?.about, 400)}${tr ? ` | notable traits: ${tr}` : ''}${c?.speech ? ` | how they talk: ${clip(c.speech, 200)}` : ''}`;
  }).filter((x) => x.length > 4);
  const mine = Array.isArray(b.traits) ? b.traits.slice(0, 16).map((t) => `${clip(t?.name, 30)} ${Number(t?.value) || 10}`).join(', ') : '';
  if (b.character && typeof b.character === 'object') {
    const c = b.character;
    const r1 = await naiJson({ tag: 'note-one', maxTokens: 600, temperature: 0.7, parse: looseJson,
      system: 'You write the author\'s note for ONE character in an interactive story: direction the narrator reads whenever this character is in the scene. ' +
        'Reply with JSON only: {"note": "..."}. 3-5 short lines, plain text, about this character only: their attitude and what drives them; how they behave; how they talk — vocabulary, rhythm, verbal habits, what they never say — so their voice is unmistakable; and how they treat the protagonist. ' +
        'Their trait values change during the story and are given to the narrator separately, so never mention traits, scores, numbers or stats — describe the person, not their ratings. ' +
        'Be specific, never generic. Under 600 characters. Do not write about other characters and never decide what the protagonist does.',
      user: `Story: ${clip(b.genre, 100) || 'drama'}\nProtagonist: ${clip(b.protagonist, 60) || 'the protagonist'}\nCharacter: ${clip(c.name, 60)}\nWhat they're like: ${clip(c.about, 900) || '(not much known yet)'}\n` +
        `${c.feelings ? `How they feel about the protagonist: ${clip(c.feelings, 200)}\n` : ''}${c.speech ? `How they talk (sample lines): ${clip(c.speech, 300)}\n` : ''}${c.current ? `Their note so far (keep what still fits): ${clip(c.current, 600)}\n` : ''}\nJSON: /nothink` });
    if (r1.error) return json({ error: r1.error === 'garbled' ? 'The note came back garbled. Try again.' : r1.error }, 502);
    const t1 = clip(String(r1.value?.note || '').replace(/\r/g, '').replace(/\s*\((?:[A-Za-z ]+\s*\d{1,2}[,;\s]*)+\)/g, '').replace(/\b([A-Z][a-z]+)\s+(?:of\s+)?\d{1,2}(?:\/20)?\b/g, '$1').trim(), 900);
    return t1 ? json({ note: t1 }) : json({ error: 'The note came back empty. Try again.' }, 502);
  }
  const r = await naiJson({ tag: 'note', maxTokens: 900, temperature: 0.7, parse: looseJson,
    system: 'You write the author\'s note for an interactive story: short, punchy direction the narrator reads every turn about tone, style and how to play the characters. ' +
      'Reply with JSON only: {"note": "..."}. This is the story-wide note — each character has their own separate note, so do NOT describe individual characters here. 3-5 lines, plain text, no headings: the tone and mood, pacing, prose style and point of view that fit this story and its cast (the characters below are context for the feel of it); then one line on how the world and its people tend to react to the protagonist given their traits. ' +
      'Be specific to this story, never generic. Under 700 characters. Never decide what the protagonist does.',
    user: `Story: ${clip(b.genre, 100) || 'drama'}\n${b.premise ? `Premise: ${clip(b.premise, 1200)}\n` : ''}${b.current ? `The author's note so far (keep what still fits): ${clip(b.current, 800)}\n` : ''}` +
      `Protagonist: ${clip(b.protagonist, 60) || 'the protagonist'}${mine ? ` — traits: ${mine}` : ''}\nCharacters:\n${people.join('\n') || '(none yet)'}\n\nJSON: /nothink` });
  if (r.error) return json({ error: r.error === 'garbled' ? 'The note came back garbled. Try again.' : r.error }, 502);
  const text = clip(String(r.value?.note || '').replace(/\r/g, '').trim(), 1500);
  return text ? json({ note: text }) : json({ error: 'The note came back empty. Try again.' }, 502);
}

export default async (req) => {
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  if (!env('NOVELAI_API_KEY')) return json({ error: 'NOVELAI_API_KEY is not set on the server.' }, 500);
  const user = await verifyUser(req);
  if (!user?.id) return json({ error: user?.blocked ? 'This account isn’t allowed to use this storyteller.' : 'Not signed in' }, user?.blocked ? 403 : 401);
  const b = await req.json().catch(() => ({}));
  if (b.action === 'rate') return rate(b);
  if (b.action === 'note') return note(b);
  // 🧠 who they are underneath, built from their traits; and whether a chapter changed it
  if (b.action === 'depth') {
    if (!clip(b.character?.name, 60).trim()) return json({ error: 'Which character?' }, 400);
    const r = await naiJson({ tag: 'depth', priority: b.later ? 0 : 1, maxTokens: 1700, temperature: 0.9, parse: (t) => cleanPersona(looseJson(t), { adult: !!b.adult }), ...depthRequest(b) });
    return r.value ? json({ persona: r.value }) : json({ error: r.error && r.error !== 'garbled' ? r.error : 'Their personality came back garbled. Try again.' }, 502);
  }
  // 💞 where two adults stand after something real happened, and what it leaves behind
  if (b.action === 'romance') {
    const you = b.protagonistAge == null || b.protagonistAge === '' ? null : Number(b.protagonistAge);
    if (!(Number(b.character?.age) >= 18) || (you != null && !(you >= 18))) return json({ error: 'Adults only.' }, 403);
    if (!clip(b.character?.name, 60).trim() || !(Array.isArray(b.passages) && b.passages.some((t) => String(t || '').trim()))) return json({ error: 'Nothing to go on.' }, 400);
    const r = await naiJson({ tag: 'romance', maxTokens: 700, temperature: 0.6, parse: (t) => cleanVerdict(looseJson(t), { moment: !!b.moment }), ...verdictRequest(b) });
    return r.value ? json(r.value) : json({ error: r.error || 'garbled' }, 502);
  }
  if (b.action === 'grow') {
    if (!clip(b.character?.name, 60).trim() || !b.persona || !String(b.chapter || '').trim()) return json({ error: 'Nothing to go on.' }, 400);
    const r = await naiJson({ tag: 'grow', priority: b.later ? 0 : 1, maxTokens: 500, temperature: 0.5, parse: (t) => cleanGrowth(looseJson(t), { adult: !!b.adult }), ...growRequest(b) });
    return r.value ? json(r.value) : json({ error: r.error || 'garbled' }, 502);
  }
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
