// The WaveSpeed models to choose from, with what each can do and costs (dollars; WaveSpeed's list, December 2026).
// The app builds its menus from this and the server sends only what's in it.
export const CLIP_MODELS = {
  wan3: { label: 'Wan 3.0', path: 'alibaba/wan-3.0/image-to-video', res: ['480p', '720p', '1080p'], secs: [5, 8, 10, 15], sound: true, loop: true, rate: { '480p': 0.045, '720p': 0.09, '1080p': 0.18 } },
  wan27: { label: 'Wan 2.7 Spicy', path: 'alibaba/wan-2.7/image-to-video-spicy', res: ['720p', '1080p'], secs: [5, 10, 15], sound: 'auto', loop: false, rate: { '720p': 0.1, '1080p': 0.15 } },
  seed20: { label: 'Seedance 2.0 Spicy', path: 'bytedance/seedance-2.0/image-to-video-spicy', res: ['480p', '720p', '1080p'], secs: [5, 8, 10, 15], sound: true, loop: true, rate: { '480p': 0.12, '720p': 0.24, '1080p': 0.6 }, silent: 0.5 },
  seed25: { label: 'Seedance 2.5 Spicy', path: 'bytedance/seedance-2.5/image-to-video-spicy', res: ['480p', '720p'], secs: [5, 8, 10, 15], sound: true, loop: true, rate: { '480p': 0.18, '720p': 0.36 } },
};
export const clipModel = (k) => (Object.hasOwn(CLIP_MODELS, String(k)) ? String(k) : 'wan3');
// what you chose before, moved to the nearest thing this model can do
export function fitClip(k, { duration = 5, resolution = '480p', sound = true, loop = false } = {}) {
  const m = CLIP_MODELS[clipModel(k)], near = [...m.secs].sort((a, b) => Math.abs(a - duration) - Math.abs(b - duration))[0];
  return { duration: near || 5, resolution: m.res.includes(resolution) ? resolution : m.res[0], sound: m.sound === true ? sound !== false : !!m.sound, loop: m.loop && !!loop };
}
export const clipCost = (k, { duration, resolution, sound }) => { const m = CLIP_MODELS[clipModel(k)]; return (m.rate[resolution] || 0) * duration * (sound === false && m.silent ? m.silent : 1); };

// Redrawing a finished picture. NovelAI paints it again from its shot plan; WaveSpeed's models work from the picture itself.
export const PAINT_MODELS = {
  v5: { label: 'NovelAI V5', nai: true }, v45: { label: 'NovelAI V4.5', nai: true },
  sd5: { label: 'Seedream 5.0 Pro', path: 'bytedance/seedream-v5.0-pro/edit', price: 0.045 },
  sd45: { label: 'Seedream 4.5', path: 'bytedance/seedream-v4.5/edit', price: 0.04, area: 4_000_000 },
  qwen: { label: 'Qwen Image 2.0', path: 'wavespeed-ai/qwen-image-2.0/edit', price: 0.03, area: 1_600_000 },
};
// the same shape as the original, at the size the model likes
export function paintSize(w, h, area) {
  if (!(w > 0 && h > 0 && area > 0)) return ''; const r = Math.min(3, Math.max(1 / 3, w / h)), near = (x) => Math.round(x / 16) * 16;
  return `${near(Math.sqrt(area * r))}*${near(Math.sqrt(area / r))}`;
}
// WaveSpeed's rules allow no nudity, so only a picture we know is dressed goes there. Without a record of the shot we can't
// know, unless this story never draws anything explicit.
export function dressedPlan(plan, { explicit = false } = {}) {
  if (!plan || !Array.isArray(plan.people)) return !explicit;
  return !plan.sex && plan.people.every((p) => !p?.dress || p.dress === 'dressed');
}
