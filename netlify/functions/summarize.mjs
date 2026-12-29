// POST /api/summarize — condenses the story so far into an updated Memory (the player reviews it before saving).
import { env, json, verifyUser, naiHeaders, naiChat } from '../lib/common.mjs';
import { stripThink, estTokens } from '../lib/game.mjs';

export default async (req) => {
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  if (!env('NOVELAI_API_KEY')) return json({ error: 'NOVELAI_API_KEY is not set on the server.' }, 500);
  const user = await verifyUser(req);
  if (!user?.id) return json({ error: user?.blocked ? 'This account isn’t allowed to use this storyteller.' : 'Not signed in' }, user?.blocked ? 403 : 401);
  let b;
  try { b = await req.json(); } catch { return json({ error: 'Bad JSON' }, 400); }
  const { memory = '', story = [], protagonist = 'the protagonist', cast = [] } = b;

  // newest passages first until ~20k tokens, then back into reading order
  const kept = [];
  let budget = 20000;
  for (let i = story.length - 1; i >= 0; i--) {
    const t = String(story[i] || '');
    if (estTokens(t) > budget) break;
    budget -= estTokens(t);
    kept.unshift(t);
  }
  const res = await naiChat({
    method: 'POST', headers: naiHeaders(),
    body: JSON.stringify({
      model: env('NOVELAI_MODEL', 'glm-4-6'), max_tokens: 700, temperature: 0.3,
      messages: [
        { role: 'system', content: `You maintain the long-term Memory for an interactive story. Write a concise, factual summary a narrator can rely on: who ${String(protagonist).slice(0, 60)} is, key events in order, relationships and how each character currently feels about them, promises/debts/secrets, open threads and current situation. Bullet points, present tense, under 250 words. Keep every important fact from the existing Memory unless the story contradicts it — the player may have edited it by hand, so keep their wording where it still holds. Never contradict the player's Facts. Include where things stand right now (place, time, who is with the protagonist) as the last bullet. Output only the Memory.` },
        { role: 'user', content: `Existing Memory:\n${String(memory).slice(0, 6000) || '(empty)'}\n\n${Array.isArray(b.facts) && b.facts.length ? `Facts (canon, set by the player):\n${b.facts.slice(0, 25).map((f) => `- ${String(f).slice(0, 200)}`).join('\n')}\n\n` : ''}Characters: ${cast.slice(0, 20).join(', ') || '(none listed)'}\n\nStory so far${kept.length < story.length ? ' (most recent part)' : ''}:\n${kept.join('\n\n')}\n\nWrite the updated Memory. /nothink` },
      ],
    }),
  });
  if (!res.ok) return json({ error: `NovelAI error ${res.status}`, detail: (await res.text()).slice(0, 300) }, 502);
  const j = await res.json();
  const text = stripThink(j.choices?.[0]?.message?.content || '').trim();
  if (!text) return json({ error: 'The summary came back empty. Try again.' }, 502);
  return json({ memory: text, covered: kept.length, total: story.length });
};

export const config = { path: '/api/summarize' };
