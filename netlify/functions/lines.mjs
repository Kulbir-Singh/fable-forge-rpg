// POST /api/lines — a few sample lines in a character's own voice (the narrator then writes them to match).
import { cut } from '../../public/emoji.js';
import { env, json, verifyUser, naiHeaders, naiChat } from '../lib/common.mjs';

const clip = (s, n) => cut(s, n);
export function cleanLines(raw) {
  return String(raw || '').replace(/<think>[\s\S]*?<\/think>/gi, '').split(/\n+/)
    .map((l) => l.trim().replace(/^[-*•\d.)\s]+/, '').replace(/^[A-Z][\w .'-]{0,30}:\s*/, '').trim())
    .filter((l) => /[\p{L}]/u.test(l) && l.length > 3 && !/:\s*$/.test(l))
    .map((l) => `“${l.replace(/^["“”]+|["“”]+$/g, '').trim()}”`)
    .slice(0, 4).join('\n');
}

export default async (req) => {
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  if (!env('NOVELAI_API_KEY')) return json({ error: 'NOVELAI_API_KEY is not set on the server.' }, 500);
  const user = await verifyUser(req);
  if (!user?.id) return json({ error: user?.blocked ? 'This account isn’t allowed to use this storyteller.' : 'Not signed in' }, user?.blocked ? 403 : 401);
  const b = await req.json().catch(() => ({}));
  const name = clip(b.name, 80).trim();
  if (!name) return json({ error: 'Which character?' }, 400);
  const stats = Object.entries(b.stats || {}).slice(0, 12).map(([k, v]) => `${clip(k, 30)} ${Number(v)}`).join(', ');
  const heard = (Array.isArray(b.heard) ? b.heard : []).slice(-4).map((t) => clip(t, 1200)).join('\n---\n');
  const res = await naiChat({
    method: 'POST', headers: naiHeaders(),
    body: JSON.stringify({ model: env('NOVELAI_MODEL', 'glm-4-6'), max_tokens: 400, temperature: 0.9, messages: [
      { role: 'system', content: 'You write sample dialogue that captures exactly how one character talks: their vocabulary, rhythm, slang, quirks and attitude. Reply with 3 or 4 lines this character might say, one per line, each in quotation marks, no names, labels or narration. Make them different moments (a greeting, a tease or jab, something heartfelt or angry).' },
      { role: 'user', content: `Story: ${clip(b.genre, 100) || 'drama'}\nCharacter: ${name}\nWho they are: ${clip(b.summary, 1500) || '(no description)'}\n${stats ? `Feelings/stats (0-10): ${stats}\n` : ''}They are talking to: ${clip(b.protagonist, 60) || 'the protagonist'}\n${heard ? `\nPassages where they appear:\n${heard}\n` : ''}\nLines: /nothink` },
    ] }),
  });
  if (!res.ok) return json({ error: `NovelAI error ${res.status}`, detail: (await res.text()).slice(0, 300) }, 502);
  const lines = cleanLines((await res.json()).choices?.[0]?.message?.content);
  if (!lines) return json({ error: 'No lines came back. Try again.' }, 502);
  return json({ lines });
};

export const config = { path: '/api/lines' };
