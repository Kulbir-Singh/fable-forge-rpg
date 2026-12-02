// POST /api/tts — reads a chunk of narration aloud with NovelAI's streamed TTS (v2).
// The browser splits long passages into chunks of ≤ 900 characters and plays them in order.
// NovelAI deprecated GET /ai/generate-voice; the POST form is used, with GET kept as a fallback.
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

  let res = await fetch('https://api.novelai.net/ai/generate-voice', {
    method: 'POST', headers: { ...auth, 'content-type': 'application/json', accept: 'audio/mpeg, audio/webm, */*' },
    body: JSON.stringify({ text: clean, seed, voice: -1, opus: false, version: 'v2' }),
  });
  if (res.status === 404 || res.status === 405) { // older API without the POST form
    const qs = new URLSearchParams({ text: clean, voice: '-1', seed, opus: 'false', version: 'v2' });
    res = await fetch(`https://api.novelai.net/ai/generate-voice?${qs}`, { headers: auth });
  }
  const type = res.headers.get('content-type') || '';
  if (!res.ok || /json|text\/plain|text\/html/i.test(type)) {
    return json({ error: `NovelAI voice error ${res.status}`, detail: (await res.text()).slice(0, 300) }, 502);
  }
  return new Response(res.body, { headers: { 'content-type': type || 'audio/mpeg', 'cache-control': 'no-store' } });
};

export const config = { path: '/api/tts' };
