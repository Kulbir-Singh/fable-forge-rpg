// 🎬 Little motion clips from a story picture: a slow camera move, a breath of life, weather from the scene,
// the line read aloud, and a caption — drawn on a canvas and recorded on this device. Nothing is uploaded.

export const MOVES = [['auto', '✨ Auto'], ['push', '🔍 Push in'], ['pan', '↔ Pan across'], ['pull', '🔭 Pull back']];
export const EFFECTS = [['none', 'None'], ['rain', '🌧 Rain'], ['snow', '❄ Snow'], ['dust', '✨ Dust'], ['petals', '🌸 Petals'], ['embers', '🔥 Embers'], ['sparkles', '💫 Sparkles']];

// weather/atmosphere from the passage
export function effectFor(text = '') {
  const t = String(text).toLowerCase();
  if (/\b(rain|rains|raining|rainy|drizzl\w*|downpour|storm\w*|thunder\w*)\b/.test(t)) return 'rain';
  if (/\b(snow\w*|blizzard|sleet|frost\w*)\b/.test(t)) return 'snow';
  if (/\b(petals?|cherry blossoms?|sakura|blossoms?)\b/.test(t)) return 'petals';
  if (/\b(fire|fires|campfire|fireplace|hearth|embers?|forge|torch\w*|candle\w*|flames?|burning|bonfire)\b/.test(t)) return 'embers';
  if (/\b(magic\w*|spell\w*|sparkl\w*|glitter\w*|starlight|fairy|fairies|enchant\w*)\b/.test(t)) return 'sparkles';
  if (/\b(dust\w*|sunbeams?|shafts? of light|library|attic|archive|old books)\b/.test(t)) return 'dust';
  return 'none';
}

// the line to read: the first real piece of dialogue (who said it), else the first sentence or two of narration
export function pickLine(segs = []) {
  const said = segs.find((s) => s.who && s.text.replace(/[^\p{L}]/gu, '').length >= 4);
  if (said) {
    // keep the whole of that speaker's next line too, if it's short — "You came back," … "I thought you wouldn't."
    const i = segs.indexOf(said), more = segs.slice(i + 1, i + 3).find((s) => s.who === said.who);
    let text = said.text.trim().replace(/,$/, '…');
    if (more && (text + ' ' + more.text).length <= 130) text = `${text} ${more.text.trim()}`;
    return { text: shorten(text, 140), who: said.who };
  }
  const prose = segs.filter((s) => !s.who).map((s) => s.text).join(' ').trim();
  const sentences = prose.split(/(?<=[.!?…]["”’)]?)\s+/).filter(Boolean);
  let text = sentences[0] || '';
  if (sentences[1] && (text + ' ' + sentences[1]).length <= 120) text += ' ' + sentences[1];
  return { text: shorten(text, 140), who: null };
}
function shorten(t, max) {
  t = String(t).replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max), at = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '), cut.lastIndexOf(', '));
  return (at > max * 0.5 ? cut.slice(0, at + 1) : cut.replace(/\s+\S*$/, '')) .replace(/[,;:]$/, '') + (at > max * 0.5 && cut[at] !== ',' ? '' : '…');
}

// pick a move when it's left on auto: two people → pan between them, one → push in, a wide/empty shot → pull back
export function autoMove(spots = [], seed = 0) {
  if (spots.length >= 2 && Math.max(...spots) - Math.min(...spots) > 0.3) return 'pan';
  if (spots.length === 0) return seed % 2 ? 'pull' : 'push';
  return seed % 3 === 2 ? 'pull' : 'push';
}

const ease = (x) => x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;

// where the camera is at progress p (0..1): { scale, cx, cy } — cx/cy is the point of the picture at the centre of the frame
export function cameraAt(p, move, focus = { x: 0.5, y: 0.35 }, spots = []) {
  const e = ease(Math.max(0, Math.min(1, p)));
  const fx = Math.max(0.3, Math.min(0.7, focus.x)), fy = Math.max(0.3, Math.min(0.55, focus.y));
  if (move === 'pan') {
    const xs = spots.length >= 2 ? [Math.min(...spots), Math.max(...spots)] : [0.38, 0.62];
    const a = Math.max(0.36, Math.min(0.64, xs[0])), b = Math.max(0.36, Math.min(0.64, xs[1]));
    return { scale: 1.22, cx: a + (b - a) * e, cy: fy + 0.04 };
  }
  if (move === 'pull') return { scale: 1.26 - 0.24 * e, cx: fx + (0.5 - fx) * e, cy: fy + (0.5 - fy) * e };
  return { scale: 1.02 + 0.22 * e, cx: 0.5 + (fx - 0.5) * e, cy: 0.5 + (fy - 0.5) * e }; // push in, towards the faces
}

// a little seeded randomness, so the same clip comes out the same when made again
export function rng(seed = 1) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 100000) / 100000; };
}

function makeParticles(kind, n, r) {
  return Array.from({ length: n }, () => ({ x: r(), y: r(), z: 0.4 + r() * 0.6, a: r() * Math.PI * 2, s: r() }));
}
const COUNTS = { rain: 140, snow: 90, dust: 45, petals: 28, embers: 40, sparkles: 34 };

// Draw one frame at time t (seconds) of a clip `dur` seconds long.
export function drawFrame(ctx, img, W, H, t, dur, o) {
  const p = t / dur, cam = cameraAt(p, o.move, o.focus, o.spots);
  // a slow breath: the frame swells and settles a touch, with the faintest drift
  const breath = 1 + 0.006 * Math.sin((t / 3.4) * Math.PI * 2), drift = 0.0025 * Math.sin((t / 4.1) * Math.PI * 2);
  const s = cam.scale * breath, iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
  const base = Math.max(W / iw, H / ih), dw = iw * base * s, dh = ih * base * s;
  let x = W / 2 - cam.cx * dw, y = H / 2 - (cam.cy + drift) * dh;
  x = Math.min(0, Math.max(W - dw, x)); y = Math.min(0, Math.max(H - dh, y)); // never show past the picture's edge
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
  ctx.drawImage(img, x, y, dw, dh);

  // light: a soft glow that slowly breathes, warm for fire, cool for rain/snow
  const glow = o.effect === 'embers' ? '255,170,90' : o.effect === 'rain' || o.effect === 'snow' ? '150,185,255' : '255,235,200';
  const ga = 0.07 + 0.04 * Math.sin((t / 2.3) * Math.PI * 2) + (o.effect === 'embers' ? 0.03 * Math.sin(t * 17) * Math.sin(t * 7) : 0);
  const g = ctx.createRadialGradient(W * cam.cx, H * 0.35, 0, W * 0.5, H * 0.4, Math.max(W, H) * 0.7);
  g.addColorStop(0, `rgba(${glow},${ga.toFixed(3)})`); g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  if (o.effect === 'rain') { ctx.fillStyle = 'rgba(20,30,55,.18)'; ctx.fillRect(0, 0, W, H); }
  // vignette
  const v = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75);
  v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,.45)');
  ctx.fillStyle = v; ctx.fillRect(0, 0, W, H);

  drawEffect(ctx, W, H, t, o);
  if (o.caption) drawCaption(ctx, W, H, t, dur, o);
  // fade in from black, and out at the end
  const fade = Math.max(0, 1 - t / 0.45, (t - (dur - 0.6)) / 0.6);
  if (fade > 0) { ctx.fillStyle = `rgba(0,0,0,${Math.min(1, fade).toFixed(3)})`; ctx.fillRect(0, 0, W, H); }
}

function drawEffect(ctx, W, H, t, o) {
  if (!o.effect || o.effect === 'none') return;
  o._parts ||= makeParticles(o.effect, COUNTS[o.effect] || 40, rng(o.seed || 7));
  const u = Math.min(W, H) / 720;
  ctx.save();
  for (const q of o._parts) {
    if (o.effect === 'rain') {
      const y = ((q.y + t * (1.6 + q.z)) % 1.1) - 0.05, x = (q.x + y * 0.12) % 1;
      ctx.strokeStyle = `rgba(200,215,255,${(0.25 + 0.35 * q.z).toFixed(2)})`; ctx.lineWidth = (0.8 + q.z) * u;
      ctx.beginPath(); ctx.moveTo(x * W, y * H); ctx.lineTo(x * W - 6 * u * q.z, y * H + 34 * u * q.z); ctx.stroke();
    } else if (o.effect === 'snow') {
      const y = ((q.y + t * (0.05 + 0.07 * q.z)) % 1.05) - 0.02, x = (q.x + 0.03 * Math.sin(t * 0.9 + q.a)) % 1;
      ctx.fillStyle = `rgba(255,255,255,${(0.5 + 0.4 * q.z).toFixed(2)})`;
      ctx.beginPath(); ctx.arc(x * W, y * H, (1.5 + 3 * q.z) * u, 0, Math.PI * 2); ctx.fill();
    } else if (o.effect === 'dust') {
      const x = (q.x + 0.012 * t + 0.01 * Math.sin(t * 0.6 + q.a)) % 1, y = (q.y - 0.006 * t + 0.008 * Math.cos(t * 0.5 + q.a) + 1) % 1;
      const a = 0.15 + 0.35 * (0.5 + 0.5 * Math.sin(t * 1.3 + q.a));
      ctx.fillStyle = `rgba(255,240,210,${(a * q.z).toFixed(2)})`;
      ctx.beginPath(); ctx.arc(x * W, y * H, (1 + 1.8 * q.z) * u, 0, Math.PI * 2); ctx.fill();
    } else if (o.effect === 'petals') {
      const y = ((q.y + t * (0.06 + 0.05 * q.z)) % 1.08) - 0.04, x = (q.x + 0.05 * t * q.z + 0.03 * Math.sin(t * 1.1 + q.a) + 1) % 1;
      ctx.save(); ctx.translate(x * W, y * H); ctx.rotate(q.a + t * (0.8 + q.s));
      ctx.fillStyle = `rgba(255,${180 + Math.round(30 * q.s)},${200 + Math.round(20 * q.s)},${(0.6 + 0.3 * q.z).toFixed(2)})`;
      ctx.beginPath(); ctx.ellipse(0, 0, 7 * u * q.z, 3.6 * u * q.z, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();
    } else if (o.effect === 'embers') {
      const y = 1.02 - ((q.y + t * (0.07 + 0.08 * q.z)) % 1.1), x = (q.x + 0.025 * Math.sin(t * 1.7 + q.a) + 1) % 1;
      const a = 0.4 + 0.5 * (0.5 + 0.5 * Math.sin(t * 6 + q.a));
      ctx.fillStyle = `rgba(255,${140 + Math.round(60 * q.s)},60,${(a * q.z).toFixed(2)})`;
      ctx.shadowColor = 'rgba(255,140,50,.9)'; ctx.shadowBlur = 8 * u;
      ctx.beginPath(); ctx.arc(x * W, y * H, (1 + 1.6 * q.z) * u, 0, Math.PI * 2); ctx.fill();
    } else if (o.effect === 'sparkles') {
      const tw = Math.max(0, Math.sin(t * (1.5 + q.s * 2) + q.a)), x = q.x * W, y = (q.y * 0.9 + 0.05) * H, r = (2 + 5 * q.z) * u * tw;
      if (r < 0.3) continue;
      ctx.strokeStyle = `rgba(255,250,220,${(0.8 * tw).toFixed(2)})`; ctx.lineWidth = 1.2 * u;
      ctx.beginPath(); ctx.moveTo(x - r, y); ctx.lineTo(x + r, y); ctx.moveTo(x, y - r); ctx.lineTo(x, y + r); ctx.stroke();
    }
  }
  ctx.restore();
}

function wrap(ctx, text, maxW) {
  const words = String(text).split(/\s+/), lines = [];
  let cur = '';
  for (const w of words) { const next = cur ? `${cur} ${w}` : w; if (ctx.measureText(next).width > maxW && cur) { lines.push(cur); cur = w; } else cur = next; }
  if (cur) lines.push(cur);
  return lines.slice(0, 4);
}
function drawCaption(ctx, W, H, t, dur, o) {
  const show = Math.min(1, Math.max(0, (t - 0.5) / 0.4));
  if (show <= 0) return;
  const u = W / 720, size = Math.round(34 * u);
  ctx.save(); ctx.globalAlpha = show;
  ctx.font = `600 ${size}px system-ui, -apple-system, "Segoe UI", sans-serif`;
  const quoted = o.who ? `“${o.caption}”` : o.caption;
  const lines = wrap(ctx, quoted, W * 0.84), lh = size * 1.28;
  const nameH = o.who ? size * 0.9 : 0, boxH = lines.length * lh + nameH + size * 1.1, y0 = H - boxH - H * 0.05;
  const band = ctx.createLinearGradient(0, y0 - size, 0, H);
  band.addColorStop(0, 'rgba(0,0,0,0)'); band.addColorStop(0.35, 'rgba(0,0,0,.55)'); band.addColorStop(1, 'rgba(0,0,0,.75)');
  ctx.fillStyle = band; ctx.fillRect(0, y0 - size, W, H - y0 + size);
  ctx.textAlign = 'center'; ctx.textBaseline = 'top';
  if (o.who) { ctx.font = `700 ${Math.round(size * 0.66)}px system-ui, -apple-system, sans-serif`; ctx.fillStyle = '#e8c67a'; ctx.fillText(o.whoLabel || o.who, W / 2, y0); }
  ctx.font = `600 ${size}px system-ui, -apple-system, "Segoe UI", sans-serif`; ctx.fillStyle = '#fff';
  ctx.shadowColor = 'rgba(0,0,0,.8)'; ctx.shadowBlur = 6 * u;
  lines.forEach((l, i) => ctx.fillText(l, W / 2, y0 + nameH + i * lh));
  ctx.restore();
}

// the best video format this browser can record: MP4 where it can (plays everywhere), else WebM
export function pickMime(isOk = (t) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(t)) {
  for (const t of ['video/mp4;codecs=avc1.42E01F,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']) {
    try { if (isOk(t)) return t; } catch {}
  }
  return '';
}
export const extFor = (mime) => /mp4/.test(mime) ? 'mp4' : 'webm';

// Record the clip. audio: { ctx, buffer } or null. onFrame(p) for progress. Resolves to a Blob.
export async function recordClip({ img, width = 720, dur = 5, audio = null, onFrame = () => {}, canvas = null, ...o }) {
  const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
  const W = width, H = Math.round((width * Math.min(16 / 9, Math.max(1, ih / iw))) / 2) * 2; // portrait-friendly, even size
  const cv = canvas || document.createElement('canvas'); cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  const opts = { ...o };
  drawFrame(ctx, img, W, H, 0, dur, opts);
  const stream = cv.captureStream(30);
  let src = null;
  if (audio?.ctx && audio.buffer) {
    const dest = audio.ctx.createMediaStreamDestination();
    src = audio.ctx.createBufferSource(); src.buffer = audio.buffer;
    const g = audio.ctx.createGain(); src.connect(g); g.connect(dest); if (audio.hear) g.connect(audio.ctx.destination);
    for (const tr of dest.stream.getAudioTracks()) stream.addTrack(tr);
  }
  const mime = pickMime();
  const rec = new MediaRecorder(stream, { ...(mime ? { mimeType: mime } : {}), videoBitsPerSecond: 5_000_000, audioBitsPerSecond: 128_000 });
  const chunks = [];
  rec.ondataavailable = (e) => { if (e.data?.size) chunks.push(e.data); };
  const done = new Promise((ok) => { rec.onstop = () => ok(new Blob(chunks, { type: (mime || 'video/webm').split(';')[0] })); });
  rec.start(250);
  const t0 = performance.now();
  if (src) src.start(audio.ctx.currentTime + (o.voiceAt ?? 0.5));
  await new Promise((resolve) => {
    const tick = () => {
      const t = (performance.now() - t0) / 1000;
      drawFrame(ctx, img, W, H, Math.min(t, dur), dur, opts);
      onFrame(Math.min(1, t / dur));
      if (t >= dur) return resolve();
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  try { src?.stop(); } catch {}
  rec.stop();
  for (const tr of stream.getTracks()) tr.stop();
  return done;
}
