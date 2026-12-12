// POST /api/animate — ✨ brings a story picture to life with Atlas Cloud (Wan 2.2 image-to-video).
//   { action: 'start', image: 'data:image/jpeg;base64,…', prompt, racy, duration, resolution } → { id }
//   { action: 'poll', id } → { status: 'processing' | 'completed' | 'failed', url?, error? }
//   { action: 'fetch', url } → the video bytes (only when the browser can't download Atlas's link itself)
// The key (ATLASCLOUD_API_KEY) stays on the server. The adults-only "spicy" model is used only when the app says the
// picture is cleared for it (everyone in it confirmed 18+, explicit pictures on); everything else gets the regular model
// with nudity kept out.
import { env, json, verifyUser } from '../lib/common.mjs';

const API = 'https://api.atlascloud.ai/api/v1/model';
export const MODELS = {
  spicy: 'atlascloud/wan-2.2-turbo-spicy/image-to-video',
  safe: 'atlascloud/wan-2.2-turbo/image-to-video',
};
const SAFE_NEG = 'nudity, naked, nsfw, exposed breasts, nipples, genitals, sexual content, underwear';
const BASE_NEG = 'blurry, low quality, distorted face, extra limbs, deformed hands, flicker, jitter, morphing, text, watermark';

// what we send to Atlas for a request
export function animateBody(b = {}) {
  const racy = b.racy === true;
  const model = racy ? MODELS.spicy : MODELS.safe;
  const duration = racy && Number(b.duration) === 8 ? 8 : 5; // the regular turbo model only makes 5-second clips
  const resolution = ['480p', '720p'].includes(b.resolution) ? b.resolution : '480p';
  let prompt = String(b.prompt || '').replace(/\s+/g, ' ').trim().slice(0, 800) || 'subtle natural motion, breathing, blinking, hair moving gently, slow camera push-in';
  if (!racy) prompt += ', fully clothed';
  const negative_prompt = [BASE_NEG, racy ? '' : SAFE_NEG].filter(Boolean).join(', ');
  return { model, image: String(b.image || ''), prompt, negative_prompt, resolution, duration, seed: Number.isInteger(b.seed) ? b.seed : -1 };
}

// Atlas answers either { data: {...} } or the object itself; dig out what we need either way
const inner = (j) => (j && typeof j === 'object' && j.data && typeof j.data === 'object' ? j.data : j) || {};
export function readStart(j) { const d = inner(j); return d.id || j?.id || ''; }
export function readPoll(j) {
  const d = inner(j);
  const raw = String(d.status || '').toLowerCase();
  const status = ['completed', 'succeeded', 'success'].includes(raw) ? 'completed' : ['failed', 'error', 'canceled', 'cancelled'].includes(raw) ? 'failed' : 'processing';
  const out = Array.isArray(d.outputs) ? d.outputs : Array.isArray(d.output) ? d.output : d.output ? [d.output] : [];
  const url = out.map((o) => (typeof o === 'string' ? o : o?.url)).find((u) => /^https:\/\//.test(u || '')) || '';
  return { status: status === 'completed' && !url ? 'processing' : status, ...(url ? { url } : {}), ...(status === 'failed' ? { error: String(d.error || d.message || 'Atlas couldn’t make this clip.').slice(0, 300) } : {}) };
}

export default async (req) => {
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  const user = await verifyUser(req);
  if (!user?.id) return json({ error: user?.blocked ? 'This account isn’t allowed to use this storyteller.' : 'Not signed in' }, user?.blocked ? 403 : 401);
  const key = env('ATLASCLOUD_API_KEY');
  if (!key) return json({ error: 'Animating isn’t set up yet: add your Atlas Cloud key as ATLASCLOUD_API_KEY in Netlify (Site configuration → Environment variables), then redeploy.', setup: true }, 501);
  const b = await req.json().catch(() => ({}));
  const auth = { authorization: `Bearer ${key}` };

  if (b.action === 'start') {
    if (!/^data:image\/(jpeg|png);base64,/.test(String(b.image || ''))) return json({ error: 'No picture to animate.' }, 400);
    if (String(b.image).length > 4_500_000) return json({ error: 'That picture is too big to send.' }, 413);
    const res = await fetch(`${API}/generateVideo`, { method: 'POST', headers: { ...auth, 'content-type': 'application/json' }, body: JSON.stringify(animateBody(b)) });
    const j = await res.json().catch(() => ({}));
    const id = readStart(j);
    if (!res.ok || !id) return json({ error: `Atlas Cloud said no (${res.status}): ${String(j?.message || j?.msg || j?.error || '').slice(0, 200) || 'no reason given'}` }, 502);
    return json({ id, model: animateBody(b).model });
  }

  if (b.action === 'poll') {
    const id = String(b.id || '');
    if (!/^[\w-]{4,120}$/.test(id)) return json({ error: 'Bad id' }, 400);
    const res = await fetch(`${API}/prediction/${encodeURIComponent(id)}`, { headers: auth });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) return json({ error: `Atlas Cloud error ${res.status}` }, 502);
    return json(readPoll(j));
  }

  if (b.action === 'fetch') { // fallback download, only from Atlas's own storage
    let u; try { u = new URL(String(b.url || '')); } catch { return json({ error: 'Bad link' }, 400); }
    if (u.protocol !== 'https:' || !/(^|\.)atlascloud\.ai$|(^|\.)amazonaws\.com$|(^|\.)cloudfront\.net$|(^|\.)r2\.dev$|(^|\.)aliyuncs\.com$/.test(u.hostname)) return json({ error: 'Not an Atlas Cloud link' }, 400);
    const res = await fetch(u);
    if (!res.ok) return json({ error: `Download failed (${res.status})` }, 502);
    return new Response(res.body, { headers: { 'content-type': res.headers.get('content-type') || 'video/mp4', 'cache-control': 'no-store' } });
  }
  return json({ error: 'Unknown action' }, 400);
};

export const config = { path: '/api/animate' };
