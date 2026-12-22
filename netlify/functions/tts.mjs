// POST /api/tts — reads a chunk of narration aloud with NovelAI's streamed TTS (v2).
// The browser splits long passages into chunks of ≤ 900 characters and plays them in order.
import { env, json, verifyUser } from '../lib/common.mjs';

export default async (req) => {
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  if (!env('NOVELAI_API_KEY')) return json({ error: 'NOVELAI_API_KEY is not set on the server.' }, 500);
  const user = await verifyUser(req);
  if (!user?.id) return json({ error: user?.blocked ? 'This account isn’t allowed to use this storyteller.' : 'Not signed in' }, user?.blocked ? 403 : 401);
  const { text = '', voice = 'Aini' } = await req.json().catch(() => ({}));
  const clean = String(text).replace(/\s+/g, ' ').trim().slice(0, 1000);
  if (!clean) return json({ error: 'Nothing to read' }, 400);
  const seed = String(voice || 'Aini').slice(0, 100);
  const auth = { authorization: `Bearer ${env('NOVELAI_API_KEY')}` };

  // NovelAI moved its voices to the text server and switched the old address off on 2026-11-20
  const speak = (body) => fetch('https://text.novelai.net/ai/generate-voice', {
    method: 'POST', headers: { ...auth, 'content-type': 'application/json', accept: 'audio/mpeg, audio/webm, */*' }, body: JSON.stringify(body),
  });
  let res = await speak({ text: clean, seed, voice: -1, opus: false, version: 'v2' });
  if (res.status === 429 || res.status === 503) { await new Promise((r) => setTimeout(r, 900)); res = await speak({ text: clean, seed, voice: -1, opus: false, version: 'v2' }); }
  const type = res.headers.get('content-type') || '';
  if (!res.ok || /json|text\/plain|text\/html/i.test(type)) {
    const raw = (await res.text()).slice(0, 400);
    let why = ''; try { why = String(JSON.parse(raw).message || ''); } catch { why = /</.test(raw) ? '' : raw; }
    console.error(`[tts] ${res.status}: ${raw}`);
    return json({ error: `NovelAI’s voice didn’t come through (${res.status})${why ? `: ${why.slice(0, 160)}` : ''}`, detail: raw.slice(0, 300) }, 502);
  }
  return new Response(res.body, { headers: { 'content-type': type || 'audio/mpeg', 'cache-control': 'no-store' } });
};

export const config = { path: '/api/tts' };
