// POST /api/animate — ✨ brings a story picture to life with WaveSpeedAI (image-to-video).
//   { action: 'start', image: 'data:image/jpeg;base64,…', prompt, racy, adults, duration, resolution, sound, loop } → { id, model }
//     model: one of public/wavemodels.js (not for explicit pictures; `dressed: true` says everyone is)
//   { action: 'repaint', image, model, about, width, height, dressed } → { id, model }: the picture painted again by another model
//   { action: 'poll', id } → { status: 'processing' | 'completed' | 'failed', url?, error? }
//   { action: 'forget', ids } → deletes finished or running clips at WaveSpeed
//   { action: 'fetch', url } → the video bytes (only when the browser can't download WaveSpeed's link itself)
// The key (WAVESPEED_API_KEY) stays on the server. The picture is uploaded to WaveSpeed, then animated by Wan 3.0 (longer
// shots, sound, a chosen last frame). The adults-only "spicy" model is used only when the app says the picture is cleared
// for it (everyone in it confirmed 18+, explicit pictures on); it's a Wan 2.2 model, so those clips are 5 or 8 silent seconds.
import { env, json, verifyUser } from '../lib/common.mjs';
import { cutUnsafe } from '../lib/art.mjs';
import { KEEP, clipSeconds } from '../lib/motion.mjs';
import { CLIP_MODELS, clipModel, fitClip, PAINT_MODELS, paintSize } from '../../public/wavemodels.js';

const API = 'https://api.wavespeed.ai/api/v3';
export const MODELS = {
  main: 'alibaba/wan-3.0/image-to-video',
  spicy: 'wavespeed-ai/wan-2.2-spicy/image-to-video',
  safe480: 'wavespeed-ai/wan-2.2/i2v-480p', // only if WaveSpeed ever drops the main one
  safe720: 'wavespeed-ai/wan-2.2/i2v-720p',
};
const SAFE_NEG = 'nudity, naked, nsfw, exposed breasts, nipples, genitals, sexual content, underwear';
const BASE_NEG = 'blurry, low quality, distorted face, extra limbs, deformed hands, flicker, jitter, morphing, text, watermark';

// which model, and what we send it (the picture's link is filled in after upload; `loop` makes it the last frame too)
export function animateJob(b = {}, { old = false } = {}) {
  const racy = b.racy === true;
  const typed = cutUnsafe(String(b.prompt || '').slice(0, 1600), { explicit: racy, adults: racy || b.adults === true }) || 'They breathe, blink and shift their weight; hair and cloth stir. Camera: slow push-in.';
  const prompt = /[.!?"”]$/.test(typed) ? typed : `${typed}.`;
  const seed = Number.isInteger(b.seed) && b.seed >= 0 ? b.seed : null;
  if (racy || old) {
    const resolution = b.resolution === '480p' || !b.resolution ? '480p' : '720p', duration = Number(b.duration) >= 7 ? 8 : 5;
    if (racy) return { model: MODELS.spicy, body: { prompt: `${prompt} ${KEEP}`, resolution, duration, seed: seed ?? -1 } };
    return { model: resolution === '720p' ? MODELS.safe720 : MODELS.safe480, body: { prompt: `${prompt} ${KEEP} Everyone stays fully clothed.`, negative_prompt: `${BASE_NEG}, ${SAFE_NEG}`, duration, seed: seed ?? -1 } };
  }
  // 🎬 another model, picked from the menu (never for an explicit picture: that has its own path above)
  const pick = clipModel(b.model);
  if (pick !== 'wan3') {
    const m = CLIP_MODELS[pick], o = fitClip(pick, { duration: clipSeconds(b.duration), resolution: b.resolution, sound: b.sound === true, loop: b.loop === true });
    return { model: m.path, loop: o.loop, body: { prompt: `${prompt} ${KEEP} Everyone stays fully clothed.`, resolution: o.resolution, duration: o.duration,
      ...(m.sound === true ? { generate_audio: o.sound } : { negative_prompt: `${BASE_NEG}, ${SAFE_NEG}` }), ...(seed == null ? {} : { seed }) } };
  }
  return { model: MODELS.main, loop: b.loop === true, body: { prompt: `${prompt} ${KEEP} Everyone stays fully clothed.`, resolution: ['720p', '1080p'].includes(b.resolution) ? b.resolution : '480p',
    duration: clipSeconds(b.duration), generate_audio: b.sound === true, enable_prompt_expansion: false, ...(seed == null ? {} : { seed }) } };
}
// did WaveSpeed say the model itself isn't there (so nothing was started or charged)? Only then is another one tried.
export const modelGone = (status, text) => status === 404 || (status === 400 && /\bmodel\b.{0,40}\b(?:not (?:found|exist|available|supported)|does ?n[o']t exist|unknown|deprecated|removed)|(?:unknown|invalid|no such) model/i.test(String(text || '')));

// WaveSpeed answers { code, message, data: {...} } (sometimes without the wrapper); dig out what we need either way
const inner = (j) => (j && typeof j === 'object' && j.data && typeof j.data === 'object' ? j.data : j) || {};
export function readStart(j) { const d = inner(j); return d.id || j?.id || ''; }
export function readUpload(j) { const d = inner(j); return d.download_url || d.url || d.file_url || ''; }
export function readPoll(j) {
  const d = inner(j);
  const raw = String(d.status || '').toLowerCase();
  const status = ['completed', 'succeeded', 'success'].includes(raw) ? 'completed'
    : ['failed', 'error', 'canceled', 'cancelled', 'timeout', 'deleted'].includes(raw) ? 'failed' : 'processing';
  const out = Array.isArray(d.outputs) ? d.outputs : Array.isArray(d.output) ? d.output : d.output ? [d.output] : [];
  const url = out.map((o) => (typeof o === 'string' ? o : o?.url)).find((u) => /^https:\/\//.test(u || '')) || '';
  return { status: status === 'completed' && !url ? 'processing' : status, ...(url ? { url } : {}),
    ...(status === 'failed' ? { error: String(d.error || j?.message || 'WaveSpeed couldn’t make this clip.').slice(0, 300) } : {}) };
}
const why = (j, res) => String(j?.message || j?.error || j?.data?.error || '').slice(0, 200) || `error ${res.status}`;

// 🎨 a finished picture painted again by another model, from the picture itself
export function repaintJob(b = {}) {
  const m = Object.hasOwn(PAINT_MODELS, String(b.model)) ? PAINT_MODELS[b.model] : null; if (!m?.path) return null;
  const about = cutUnsafe(String(b.about || '').replace(/\s+/g, ' ').slice(0, 260), { explicit: false, adults: b.adults === true }) || '';
  const size = m.area ? paintSize(Number(b.width), Number(b.height), m.area) : '';
  return { model: m.path, body: { prompt: 'Paint this anime illustration again as a finished, highly detailed piece in the same anime art style. Keep the same people and how many there are, their faces, hair, eye colour, outfits, poses, expressions and places in the frame, the same camera angle and setting. ' +
    `Improve the hands, faces, light and background detail.${about ? ` The scene: ${about}` : ''} Everyone stays fully clothed. No text, no watermark, no extra people.`, ...(size ? { size } : {}) } };
}

export default async (req) => {
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  const user = await verifyUser(req);
  if (!user?.id) return json({ error: user?.blocked ? 'This account isn’t allowed to use this storyteller.' : 'Not signed in' }, user?.blocked ? 403 : 401);
  const key = env('WAVESPEED_API_KEY');
  if (!key) return json({ error: 'Animating isn’t set up yet: add your WaveSpeedAI key as WAVESPEED_API_KEY in Netlify (Site configuration → Environment variables), then redeploy.', setup: true }, 501);
  const b = await req.json().catch(() => ({}));
  const auth = { authorization: `Bearer ${key}` };

  if (b.action === 'check') { // free: is the key there, does WaveSpeed accept it, and what's the balance?
    let res, j = {};
    for (const path of ['/balance', '/account/balance']) {
      res = await fetch(`${API}${path}`, { headers: auth }).catch(() => null);
      if (!res) continue;
      j = await res.json().catch(() => ({}));
      if (res.ok || res.status === 401 || res.status === 403) break;
    }
    if (!res) return json({ ok: false, error: 'Couldn’t reach WaveSpeed right now — try again in a minute.' });
    if (res.status === 401 || res.status === 403) return json({ ok: false, error: 'WaveSpeed rejected the key. Copy it again from wavespeed.ai (no spaces), update WAVESPEED_API_KEY in Netlify, and redeploy. New keys only work after your first top-up.' });
    if (!res.ok) return json({ ok: false, error: `WaveSpeed answered ${res.status}: ${why(j, res)}` });
    const bal = Number(inner(j).balance);
    return json({ ok: true, balance: Number.isFinite(bal) ? bal : null });
  }

  if (b.action === 'start' || b.action === 'repaint') {
    const paint = b.action === 'repaint' ? repaintJob(b) : null;
    if (b.action === 'repaint' && !paint) return json({ error: 'That picture model isn’t available.' }, 400);
    if (b.dressed !== true && (paint || (b.racy !== true && clipModel(b.model) !== 'wan3'))) return json({ error: 'WaveSpeed’s rules don’t allow nudity, so this model only takes pictures where everyone is dressed.' }, 400);
    const m = String(b.image || '').match(/^data:(image\/(?:jpeg|png));base64,(.+)$/s);
    if (!m) return json({ error: 'No picture to send.' }, 400);
    if (m[2].length > 4_500_000) return json({ error: 'That picture is too big to send.' }, 413);
    // 1) upload the picture, 2) start the clip with its link
    const form = new FormData();
    form.append('file', new Blob([Buffer.from(m[2], 'base64')], { type: m[1] }), m[1] === 'image/png' ? 'scene.png' : 'scene.jpg');
    const up = await fetch(`${API}/media/upload/binary`, { method: 'POST', headers: auth, body: form });
    const uj = await up.json().catch(() => ({}));
    const image = readUpload(uj);
    if (!up.ok || !image) return json({ error: `WaveSpeed couldn’t take the picture (${why(uj, up)}).${up.status === 401 || up.status === 403 ? ' Check the key, and that your WaveSpeed account has been topped up (keys only work after the first top-up).' : ''}` }, 502);
    if (paint) {
      const res = await fetch(`${API}/${paint.model}`, { method: 'POST', headers: { ...auth, 'content-type': 'application/json' }, body: JSON.stringify({ ...paint.body, images: [image] }) }), j = await res.json().catch(() => ({})), id = readStart(j);
      return res.ok && id ? json({ id, model: paint.model }) : json({ error: `WaveSpeed said no (${why(j, res)}).${res.status === 402 || /balance|insufficient|credit/i.test(why(j, res)) ? ' Your WaveSpeed balance may be too low.' : ''}` }, 502);
    }
    let job = animateJob(b);
    const send = async () => { const r = await fetch(`${API}/${job.model}`, { method: 'POST', headers: { ...auth, 'content-type': 'application/json' }, body: JSON.stringify({ ...job.body, image, ...(job.loop ? { last_image: image } : {}) }) }); return [r, await r.json().catch(() => ({}))]; };
    // never retried after an unclear failure: that could start (and charge for) a second clip
    let [res, j] = await send();
    if (!res.ok && !readStart(j) && job.model === MODELS.main && modelGone(res.status, why(j, res))) { job = animateJob(b, { old: true }); [res, j] = await send(); }
    const id = readStart(j);
    if (!res.ok || !id) return json({ error: `WaveSpeed said no (${why(j, res)}).${res.status === 402 || /balance|insufficient|credit/i.test(why(j, res)) ? ' Your WaveSpeed balance may be too low.' : ''}` }, 502);
    return json({ id, model: job.model });
  }

  if (b.action === 'poll') {
    const id = String(b.id || '');
    if (!/^[\w-]{4,120}$/.test(id)) return json({ error: 'Bad id' }, 400);
    const res = await fetch(`${API}/predictions/${encodeURIComponent(id)}/result`, { headers: auth });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) return json({ error: `WaveSpeed error ${res.status}` }, 502);
    return json(readPoll(j));
  }

  if (b.action === 'forget') { // the story or picture was deleted: WaveSpeed's copy goes too (otherwise it expires in about a week)
    const ids = (Array.isArray(b.ids) ? b.ids : []).map(String).filter((id) => /^[\w-]{4,120}$/.test(id)).slice(0, 100);
    if (!ids.length) return json({ ok: true, deleted: 0 });
    const res = await fetch(`${API}/predictions/delete`, { method: 'POST', headers: { ...auth, 'content-type': 'application/json' }, body: JSON.stringify({ ids }) });
    const j = await res.json().catch(() => ({}));
    return res.ok ? json({ ok: true, deleted: Number(inner(j).deleted_count) || 0 }) : json({ error: `WaveSpeed error ${res.status}` }, 502);
  }

  if (b.action === 'fetch') { // fallback download, only from WaveSpeed's own storage
    let u; try { u = new URL(String(b.url || '')); } catch { return json({ error: 'Bad link' }, 400); }
    if (u.protocol !== 'https:' || !/(^|\.)wavespeed\.ai$|(^|\.)cloudfront\.net$|(^|\.)amazonaws\.com$|(^|\.)r2\.dev$|(^|\.)cloudflarestorage\.com$/.test(u.hostname)) return json({ error: 'Not a WaveSpeed link' }, 400);
    const res = await fetch(u);
    if (!res.ok) return json({ error: `Download failed (${res.status})` }, 502);
    return new Response(res.body, { headers: { 'content-type': res.headers.get('content-type') || 'video/mp4', 'cache-control': 'no-store' } });
  }
  return json({ error: 'Unknown action' }, 400);
};

export const config = { path: '/api/animate' };
