// Manga speech bubbles laid over a picture.
//
// Lettering conventions (manga / comics):
// - tall, roomy ovals with centred capital lettering; shouts get a spiky burst, whispers a dashed outline
// - one continuous outline: the tail grows out of the balloon, no seam
// - the tail starts near the balloon's centre and stops about halfway to the speaker's mouth
// - balloons never cover faces; they go in quiet background areas near the speaker, read top → bottom
//
// Where are the faces? The picture is looked at on a small grid: skin-coloured cells with lots of detail (eyes, mouth,
// hair edges) inside each speaker's column are taken as their face. Busy areas cost more than flat ones, so the
// balloons drift to sky, walls and empty space.

const NS = 'http://www.w3.org/2000/svg';
const GW = 36; // grid columns

function analyse(img) {
  try {
    const gh = Math.max(8, Math.round(GW * img.naturalHeight / img.naturalWidth));
    const c = document.createElement('canvas'); c.width = GW * 4; c.height = gh * 4;
    const x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(img, 0, 0, c.width, c.height);
    const d = x.getImageData(0, 0, c.width, c.height).data;
    const lum = new Float32Array(c.width * c.height), skin = new Float32Array(c.width * c.height);
    for (let i = 0; i < lum.length; i++) {
      const r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2];
      lum[i] = 0.299 * r + 0.587 * g + 0.114 * b;
      // anime skin: warm, light, red > green > blue, not grey
      skin[i] = r > 150 && g > 100 && b > 70 && r > g && g >= b - 6 && r - b > 18 && r - b < 120 && r - g < 75 ? 1 : 0;
    }
    const detail = new Float32Array(GW * gh), sk = new Float32Array(GW * gh);
    for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < GW; gx++) {
      let e = 0, s = 0;
      for (let yy = 0; yy < 4; yy++) for (let xx = 0; xx < 4; xx++) {
        const px = gx * 4 + xx, py = gy * 4 + yy, i = py * c.width + px;
        const r = px + 1 < c.width ? lum[i + 1] : lum[i], dn = py + 1 < c.height ? lum[i + c.width] : lum[i];
        e += Math.abs(r - lum[i]) + Math.abs(dn - lum[i]); s += skin[i];
      }
      detail[gy * GW + gx] = e / 16; sk[gy * GW + gx] = s / 16;
    }
    const sorted = [...detail].sort((a, b) => a - b), p90 = sorted[Math.floor(sorted.length * 0.9)] || 1;
    for (let i = 0; i < detail.length; i++) detail[i] = Math.min(1, detail[i] / p90);
    return { gw: GW, gh, detail, skin: sk };
  } catch { return null; }
}

// Each speaker's face: the skin-and-detail centre of mass in their column, upper part of the picture.
function findFace(grid, x) {
  const fallback = { x, y: 0.26, r: 0.1 };
  if (!grid) return fallback;
  const { gw, gh, detail, skin } = grid;
  const x0 = Math.max(0, Math.floor((x - 0.17) * gw)), x1 = Math.min(gw - 1, Math.ceil((x + 0.17) * gw));
  const yMax = Math.floor(gh * 0.68);
  let best = null;
  // slide a face-sized window; the best window has skin + detail (eyes) and sits high
  const fw = Math.max(3, Math.round(gw * 0.16)), fh = Math.max(3, Math.round(fw * 1.1));
  for (let gy = 0; gy + fh <= yMax; gy++) for (let gx = x0; gx + fw - 1 <= x1; gx++) {
    let s = 0, dsum = 0;
    for (let yy = gy; yy < gy + fh; yy++) for (let xx = gx; xx < gx + fw; xx++) { s += skin[yy * gw + xx]; dsum += detail[yy * gw + xx]; }
    const n = fw * fh, sk = s / n, de = dsum / n;
    if (sk < 0.18) continue;
    const score = sk * 1.4 + de * 0.6 - (gy / gh) * 0.5 - Math.abs((gx + fw / 2) / gw - x) * 0.8;
    if (!best || score > best.score) best = { score, x: (gx + fw / 2) / gw, y: (gy + fh / 2) / gh };
  }
  return best ? { x: best.x, y: best.y, r: 0.1 } : fallback;
}

// Every face in the picture: face-sized windows full of skin with eye/mouth detail, strongest first, no two overlapping.
function findFaces(grid, max = 4) {
  if (!grid) return [];
  const { gw, gh, detail, skin } = grid, found = [];
  for (const frac of [0.13, 0.17, 0.22]) {
    const fw = Math.max(3, Math.round(gw * frac)), fh = Math.max(3, Math.round(fw * 1.1));
    for (let gy = 0; gy + fh <= Math.floor(gh * 0.8); gy++) for (let gx = 0; gx + fw <= gw; gx++) {
      let s = 0, d = 0;
      for (let yy = gy; yy < gy + fh; yy++) for (let xx = gx; xx < gx + fw; xx++) { s += skin[yy * gw + xx]; d += detail[yy * gw + xx]; }
      const n = fw * fh, sk = s / n, de = d / n;
      if (sk < 0.3 || de < 0.12) continue;
      found.push({ score: sk * 1.4 + de * 0.7 - (gy / gh) * 0.4, x: (gx + fw / 2) / gw, y: (gy + fh / 2) / gh, w: fw / gw, h: fh / gh });
    }
  }
  found.sort((a, b) => b.score - a.score);
  const keep = [];
  for (const f of found) {
    if (keep.some((k) => Math.abs(k.x - f.x) < (k.w + f.w) / 2 && Math.abs(k.y - f.y) < (k.h + f.h) / 2)) continue;
    keep.push(f); if (keep.length >= max) break;
  }
  return keep.map((f) => ({ x: f.x, y: f.y, r: Math.max(0.08, f.w * 0.6) }));
}
// Match speakers to faces: same count → left-to-right order (the model puts people roughly where asked, in order);
// otherwise the nearest face to where they were asked to stand.
function assignFaces(grid, items, people) {
  const faces = findFaces(grid, Math.max(people.length || 0, items.length, 2) + 1);
  const ppl = people.length ? [...people].sort((a, b) => a.x - b.x) : [];
  const byName = new Map();
  if (ppl.length && faces.length >= ppl.length) {
    // the strongest N faces, sorted left to right, go to the N people sorted left to right
    const top = faces.slice(0, ppl.length).sort((a, b) => a.x - b.x);
    ppl.forEach((p, i) => byName.set(p.name, top[i]));
  }
  return { faces: faces.length ? faces : items.map((b) => findFace(grid, b.x)), faceOf: (b) => byName.get(b.who) || nearest(faces, b.x) || findFace(grid, b.x) };
}
function nearest(faces, x) { let best = null; for (const f of faces) if (Math.abs(f.x - x) < 0.3 && (!best || Math.abs(f.x - x) < Math.abs(best.x - x))) best = f; return best; }

function costOf(grid, faces, placed, b, cx, cy, rx, ry, W, H) {
  // in fractions of the picture
  const ext = b.kind === 'shout' ? 1.5 : b.kind === 'thought' ? 1.2 : 1.1, fx = (rx * ext) / W, fy = (ry * ext) / H;
  if (cx - fx < 0.015 || cx + fx > 0.985 || cy - fy < 0.012 || cy + fy > 0.985) return Infinity;
  let cost = 0;
  // faces: hard no (any face — covering the listener's face is just as bad)
  for (const f of faces) {
    const ox = Math.max(0, Math.min(cx + fx, f.x + f.r) - Math.max(cx - fx, f.x - f.r));
    const oy = Math.max(0, Math.min(cy + fy, f.y + 0.115) - Math.max(cy - fy, f.y - 0.075));
    if (ox > 0 && oy > 0) cost += 8 + (ox * oy) / (fx * fy) * 20;
  }
  // other balloons
  for (const q of placed) {
    // positive = overlapping, negative = the gap between them; keep at least a small gap
    const ox = Math.min(cx + fx, q.cx + q.fx) - Math.max(cx - fx, q.cx - q.fx);
    const oy = Math.min(cy + fy, q.cy + q.fy) - Math.max(cy - fy, q.cy - q.fy);
    if (ox > -0.02 && oy > -0.02) cost += 60;
  }
  // busy / skin areas cost more (bodies, hands, props)
  if (grid) {
    const { gw, gh, detail, skin } = grid;
    const a = Math.floor((cx - fx * 0.8) * gw), z = Math.ceil((cx + fx * 0.8) * gw), t = Math.floor((cy - fy * 0.8) * gh), u = Math.ceil((cy + fy * 0.8) * gh);
    let dsum = 0, ssum = 0, n = 0;
    for (let gy = Math.max(0, t); gy < Math.min(gh, u); gy++) for (let gx = Math.max(0, a); gx < Math.min(gw, z); gx++) { dsum += detail[gy * gw + gx]; ssum += skin[gy * gw + gx]; n++; }
    if (n) cost += (dsum / n) * 1.6 + (ssum / n) * 2.5;
  }
  // close to the speaker's head, preferably above or beside it, not down on the body
  const face = b.face;
  const dx = cx - face.x, dy = cy - face.y;
  cost += Math.hypot(dx, dy * 0.8) * 1.4;
  if (cy > face.y) cost += (cy - face.y) * 2.2;
  // reading order: the first line sits higher
  for (const q of placed) if (cy < q.cy - 0.02) cost += 0.6;
  // a little pull to the top of the frame, where manga puts dialogue
  cost += cy * 0.35;
  return cost;
}

// ---------- hand-drawn balloon shapes ----------
// Every balloon gets its own small wobble (seeded from its words, so it keeps its shape between redraws),
// a brush-like ink line that is heavier on the lower right, and a thin white outer rim so it reads on any art.
function rng(seed) { let x = seed >>> 0 || 1; return () => ((x = Math.imul(x ^ (x >>> 15), 0x2c1b3c6d) ^ (x + 0x6d2b79f5)) >>> 0) / 4294967296; }
function hashOf(s) { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; }
const f1 = (n) => n.toFixed(1);
// smooth closed curve through points (Catmull–Rom → cubic Bézier)
function smooth(pts) {
  const n = pts.length; let d = `M${f1(pts[0].x)},${f1(pts[0].y)}`;
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
    d += `C${f1(p1.x + (p2.x - p0.x) / 6)},${f1(p1.y + (p2.y - p0.y) / 6)} ${f1(p2.x - (p3.x - p1.x) / 6)},${f1(p2.y - (p3.y - p1.y) / 6)} ${f1(p2.x)},${f1(p2.y)}`;
  }
  return d + 'Z';
}
const sharp = (pts) => `M${pts.map((p) => `${f1(p.x)},${f1(p.y)}`).join('L')}Z`;
// a rounded, slightly lumpy "squircle" blob — rounder than a box, flatter than an oval
function blobPts(cx, cy, rx, ry, r, grow = 0, lump = 0.045) {
  const n = 40, ph = [r() * 6.28, r() * 6.28], amp = [lump, lump * 0.6], pts = [];
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2, c = Math.cos(t), s = Math.sin(t);
    const e = 2.6, k = 1 + amp[0] * Math.sin(2 * t + ph[0]) + amp[1] * Math.sin(3 * t + ph[1]);
    const x = Math.sign(c) * Math.abs(c) ** (2 / e), y = Math.sign(s) * Math.abs(s) ** (2 / e);
    // ink is heavier toward the lower right, like a brush pulled down-right
    const g = grow ? grow * (1 + 0.35 * Math.max(0, Math.cos(t - 0.8))) : 0;
    pts.push({ x: cx + x * (rx * k + g), y: cy + y * (ry * k + g) });
  }
  return pts;
}
// shouting: an irregular burst — spikes of different lengths and widths, some leaning
function burstPts(cx, cy, rx, ry, r, grow = 0) {
  const pts = []; let t = r() * 0.5;
  while (t < Math.PI * 2 - 0.15) {
    const step = 0.22 + r() * 0.32, spike = 1.16 + r() * 0.42, lean = (r() - 0.5) * step * 0.6;
    const inner = 0.86 + r() * 0.08;
    pts.push({ x: cx + Math.cos(t) * (rx * inner + grow), y: cy + Math.sin(t) * (ry * inner + grow) });
    const ts = t + step / 2 + lean;
    pts.push({ x: cx + Math.cos(ts) * (rx * spike + grow * 1.6), y: cy + Math.sin(ts) * (ry * spike + grow * 1.6) });
    t += step;
  }
  return pts;
}
// thinking: a scalloped cloud
function cloudPath(cx, cy, rx, ry, r, grow = 0) {
  const n = 9 + Math.floor(r() * 3), pts = [];
  for (let i = 0; i < n; i++) { const t = (i / n) * Math.PI * 2 + 0.2; pts.push({ x: cx + Math.cos(t) * (rx + grow), y: cy + Math.sin(t) * (ry + grow) }); }
  let d = `M${f1(pts[0].x)},${f1(pts[0].y)}`;
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n], len = Math.hypot(b.x - a.x, b.y - a.y), bulge = len * (0.55 + r() * 0.12);
    d += `A${f1(bulge)},${f1(bulge)} 0 0,1 ${f1(b.x)},${f1(b.y)}`;
  }
  return d + 'Z';
}
// a short, curved tail: thin and swept, like a pen flick, aimed at the mouth and stopping well short of it
function tailPts(cx, cy, rx, ry, mx, my, kind, grow = 0) {
  const dx = mx - cx, dy = my - cy, len = Math.hypot(dx, dy) || 1, ux = dx / len, uy = dy / len;
  const tEdge = 1 / Math.sqrt((ux * ux) / (rx * rx) + (uy * uy) / (ry * ry));
  const reach = Math.max(Math.min(rx, ry) * 0.38, Math.min((len - tEdge) * 0.45, Math.min(rx, ry) * 0.85));
  const px = -uy, py = ux, half = Math.min(rx, ry) * (kind === 'shout' ? 0.2 : 0.13) + grow * 0.6, base = tEdge * 0.72;
  const tip = { x: cx + ux * (tEdge + reach + grow) + px * reach * 0.22, y: cy + uy * (tEdge + reach + grow) + py * reach * 0.22 };
  const b1 = { x: cx + ux * base + px * half, y: cy + uy * base + py * half };
  const b2 = { x: cx + ux * base - px * half, y: cy + uy * base - py * half };
  if (kind === 'shout') return sharp([b1, tip, b2]);
  const sweep = reach * 0.28, mid = tEdge + reach * 0.5;
  const c1 = { x: cx + ux * mid + px * (half * 0.5 + sweep), y: cy + uy * mid + py * (half * 0.5 + sweep) };
  const c2 = { x: cx + ux * mid + px * (sweep - half * 0.2), y: cy + uy * mid + py * (sweep - half * 0.2) };
  return `M${f1(b1.x)},${f1(b1.y)}Q${f1(c1.x)},${f1(c1.y)} ${f1(tip.x)},${f1(tip.y)}Q${f1(c2.x)},${f1(c2.y)} ${f1(b2.x)},${f1(b2.y)}Z`;
}
// thought trail: little bubbles getting smaller toward the head
function thoughtDots(cx, cy, rx, ry, mx, my) {
  const dx = mx - cx, dy = my - cy, len = Math.hypot(dx, dy) || 1, ux = dx / len, uy = dy / len;
  const tEdge = 1 / Math.sqrt((ux * ux) / (rx * rx) + (uy * uy) / (ry * ry)), m = Math.min(rx, ry);
  return [0.18, 0.12, 0.075].map((k, i) => { const d = tEdge + m * (0.28 + i * 0.36); return { x: cx + ux * d, y: cy + uy * d, r: m * k }; });
}
const circ = (c, g = 0) => `M${f1(c.x - c.r - g)},${f1(c.y)}a${f1(c.r + g)},${f1(c.r + g)} 0 1,0 ${f1(2 * (c.r + g))},0a${f1(c.r + g)},${f1(c.r + g)} 0 1,0 ${f1(-2 * (c.r + g))},0Z`;

// All the layers for one balloon, bottom to top: white rim, ink, paper, and any line work drawn on top.
function balloonLayers(b, cx, cy, rx, ry, mx, my, lw) {
  const seed = hashOf(b.text), R = () => rng(seed), out = [];
  const add = (cls, d) => out.push({ cls, d });
  const ink = lw, rim = lw * 0.9;
  if (b.kind === 'thought') {
    const dots = thoughtDots(cx, cy, rx, ry, mx, my);
    for (const [cls, g] of [['rim', ink + rim], ['ink', ink], ['paper', 0]]) { add(cls, cloudPath(cx, cy, rx, ry, R(), g)); dots.forEach((c) => add(cls, circ(c, g))); }
    return out;
  }
  if (b.kind === 'whisper') {
    const tail = (g) => tailPts(cx, cy, rx, ry, mx, my, 'talk', g);
    add('rim', smooth(blobPts(cx, cy, rx, ry, R(), rim + ink))); add('rim', tail(ink + rim));
    add('ink', tail(ink * 0.8));
    add('paper', smooth(blobPts(cx, cy, rx, ry, R())));
    add('dash', smooth(blobPts(cx, cy, rx, ry, R())));
    add('cap', tail(0)); // the tail's paper covers the dashes where it leaves the balloon
    return out;
  }
  const pts = b.kind === 'shout' ? burstPts : blobPts, join = b.kind === 'shout' ? sharp : smooth;
  const body = (g) => join(pts(cx, cy, rx, ry, R(), g));
  const tail = (g) => tailPts(cx, cy, rx, ry, mx, my, b.kind, g);
  add('rim', body(ink * 1.1 + rim)); add('rim', tail(ink + rim));
  add('ink', body(ink * 1.1)); add('ink', tail(ink));
  add('paper', body(0)); add('paper', tail(0));
  if (b.kind === 'shaky') { // a second, looser pen line, like a nervous scribble
    add('scribble', smooth(blobPts(cx + lw, cy - lw * 0.6, rx * 1.05, ry * 1.07, rng(seed + 7), 0, 0.07)));
    add('scribble', smooth(blobPts(cx - lw * 0.8, cy + lw * 0.5, rx * 1.09, ry * 1.03, rng(seed + 13), 0, 0.08)));
  }
  return out;
}

// items: [{ text, kind: talk|shout|whisper, x (speaker column 0..1) }]
// saved: an earlier layout to reuse (or one the player dragged into place)
// onMove(layout): called after the player drags a balloon
export function mountBubbles(wrap, img, items, { saved, manual = false, people = [], onLayout, onMove } = {}) {
  let lastSize = '';
  const run = () => {
    const W = wrap.clientWidth, H = wrap.clientHeight;
    if (!W || !H) return;
    lastSize = `${W}x${H}`;
    let scale = saved?.[0]?.s || 1, fs = 0;
    const wide = items.map((_, i) => saved?.[i]?.w || 1);
    const widthFor = (b, i) => {
      const want = 0.78 * Math.sqrt(b.text.length) * fs * (b.kind === 'shout' ? 1.15 : 1);
      return Math.round(Math.min(W * 0.52, Math.max(fs * 5.2, Math.min(W * 0.36, want)) * wide[i]));
    };
    const build = () => {
    fs = Math.max(8, Math.min(16, W * 0.029 * scale));
    wrap.style.fontSize = `${fs}px`;
    wrap.replaceChildren();
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'sbsvg'); svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.setAttribute('aria-hidden', 'true');
    wrap.append(svg);
    // measure the lettering at a tall, manga-ish width
    const boxes = items.map((b, i) => {
      const t = document.createElement('div');
      t.className = `stext ${b.kind}`; t.textContent = b.text;
      t.style.width = `${widthFor(b, i)}px`;
      wrap.append(t);
      return { el: t, w: t.offsetWidth, h: t.offsetHeight };
    });
    return { svg, boxes };
    };
    let { svg, boxes } = build();
    const size = (b, i) => { const k = b.kind === 'shout' ? 0.92 : b.kind === 'thought' ? 0.8 : 0.74; return { rx: boxes[i].w * k + fs * 0.8, ry: boxes[i].h * k + fs * 0.8 }; };
    const extOf = (b) => (b.kind === 'shout' ? 1.5 : b.kind === 'thought' ? 1.2 : 1.1);
    const clash = (L) => {
      const r = items.map((b, i) => { const { rx, ry } = size(b, i), e = extOf(b); return { cx: L[i].cx, cy: L[i].cy, fx: (rx * e) / W, fy: (ry * e) / H }; });
      for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++)
        if (Math.abs(r[i].cx - r[j].cx) < r[i].fx + r[j].fx + 0.01 && Math.abs(r[i].cy - r[j].cy) < r[i].fy + r[j].fy + 0.01) return { i, j, r };
      return null;
    };
    let lay = saved && saved.length === items.length ? saved.map((s) => ({ ...s })) : null;
    if (lay && clash(lay)) {
      if (!manual) lay = null;
      else for (let n = 0; n < 40; n++) { // push the later balloon away from the earlier one until they're clear
        const c = clash(lay); if (!c) break;
        const a = c.r[c.i], b = c.r[c.j], up = lay[c.j].cy < lay[c.i].cy ? -1 : 1;
        lay[c.j].cy = Math.min(0.97, Math.max(0.03, lay[c.j].cy + up * 0.02));
        if (lay[c.j].cy <= 0.03 || lay[c.j].cy >= 0.97) lay[c.j].cx = Math.min(0.97, Math.max(0.03, lay[c.j].cx + (b.cx >= a.cx ? 0.02 : -0.02)));
      }
    }
    if (!lay) {
      const grid = analyse(img);
      const { faces, faceOf } = assignFaces(grid, items, people);
      items.forEach((b) => { b.face = faceOf(b); });
      // try full size first; if a balloon would have to sit on a face, letter smaller and try again
      let worst = 0;
      for (const sc of [1, 0.85, 0.72, 0.6]) {
        if (sc !== scale) { scale = sc; ({ svg, boxes } = build()); }
        lay = []; worst = 0;
        const placed = [];
        items.forEach((b, i) => {
          // tall manga oval first; wider shapes if they fit clear space better
          let best = null;
          for (const wm of [1, 1.4, 1.85]) {
            wide[i] = wm; const el = boxes[i].el;
            el.style.width = `${widthFor(b, i)}px`; boxes[i].w = el.offsetWidth; boxes[i].h = el.offsetHeight;
            const { rx, ry } = size(b, i);
            for (let cy = 0.03; cy <= 0.97; cy += 0.02) for (let cx = 0.03; cx <= 0.97; cx += 0.02) {
              const c = costOf(grid, faces, placed, b, cx, cy, rx, ry, W, H) + (wm - 1) * 0.5;
              if (!best || c < best.c) best = { c, cx, cy, wm, rx, ry };
            }
          }
          best ||= { c: 99, cx: 0.5, cy: 0.12, wm: 1 };
          wide[i] = best.wm; const el = boxes[i].el;
          el.style.width = `${widthFor(b, i)}px`; boxes[i].w = el.offsetWidth; boxes[i].h = el.offsetHeight;
          const { rx, ry } = size(b, i);
          worst = Math.max(worst, best.c);
          { const ext = b.kind === 'shout' ? 1.5 : b.kind === 'thought' ? 1.2 : 1.1; placed.push({ cx: best.cx, cy: best.cy, fx: (rx * ext) / W, fy: (ry * ext) / H }); }
          lay.push({ cx: best.cx, cy: best.cy, mx: b.face.x, my: Math.min(0.97, b.face.y + 0.06), s: scale, w: best.wm });
        });
        if (worst < 6) break;
      }
      // still no room for every line without overlap (small picture, long lines): keep only the latest line
      if (worst >= 50 && items.length > 1) { items = items.slice(-1); saved = null; scale = 1; return run(); }
      onLayout?.(lay);
    }
    const groups = Object.fromEntries(['rim', 'ink', 'paper', 'dash', 'cap', 'scribble'].map((k) => { const g = document.createElementNS(NS, 'g'); g.setAttribute('class', `sb-${k}`); svg.append(g); return [k, g]; }));
    const dims = items.map(size);
    const lw = Math.max(0.8, Math.min(1.6, W * 0.0026));
    const paint = () => {
      for (const g of Object.values(groups)) g.replaceChildren();
      items.forEach((b, i) => {
        const L = lay[i], { rx, ry } = dims[i], cx = L.cx * W, cy = L.cy * H;
        for (const { cls, d } of balloonLayers(b, cx, cy, rx, ry, L.mx * W, L.my * H, lw)) {
          const p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); p.setAttribute('class', cls);
          groups[cls].append(p);
        }
        const t = boxes[i].el;
        t.style.left = `${cx - boxes[i].w / 2}px`; t.style.top = `${cy - boxes[i].h / 2}px`;
      });
    };
    paint();
    // drag a balloon to move it; the tail keeps pointing at the speaker
    items.forEach((b, i) => {
      const t = boxes[i].el, L = lay[i];
      t.addEventListener('click', (ev) => ev.stopPropagation());
      t.onpointerdown = (ev) => {
        ev.stopPropagation(); ev.preventDefault();
        try { t.setPointerCapture(ev.pointerId); } catch {}
        const sx = ev.clientX, sy = ev.clientY, ox = L.cx, oy = L.cy; let moved = false;
        t.onpointermove = (e) => {
          if (!moved && Math.hypot(e.clientX - sx, e.clientY - sy) < 4) return;
          moved = true;
          L.cx = Math.min(0.97, Math.max(0.03, ox + (e.clientX - sx) / W));
          L.cy = Math.min(0.97, Math.max(0.03, oy + (e.clientY - sy) / H));
          paint();
        };
        t.onpointerup = t.onpointercancel = () => { t.onpointermove = null; t.onpointerup = t.onpointercancel = null; if (moved) onMove?.(lay.map((x) => ({ ...x }))); };
      };
    });
  };
  const go = () => (document.fonts?.ready || Promise.resolve()).then(() => requestAnimationFrame(() => { if (wrap.isConnected) run(); }));
  if (img.complete && img.naturalWidth) go(); else img.addEventListener('load', go, { once: true });
  try { new ResizeObserver(() => { const now = `${wrap.clientWidth}x${wrap.clientHeight}`; if (wrap.clientWidth && now !== lastSize && (img.complete && img.naturalWidth)) requestAnimationFrame(run); }).observe(wrap); } catch {}
  try { document.fonts?.addEventListener('loadingdone', () => { if (wrap.isConnected) run(); }, { once: true }); } catch {}
  return run;
}
