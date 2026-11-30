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

function costOf(grid, faces, placed, b, cx, cy, rx, ry, W, H) {
  // in fractions of the picture
  const fx = rx / W, fy = ry / H;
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
    const ox = Math.max(0, Math.min(cx + fx, q.cx + q.fx) - Math.max(cx - fx, q.cx - q.fx));
    const oy = Math.max(0, Math.min(cy + fy, q.cy + q.fy) - Math.max(cy - fy, q.cy - q.fy));
    if (ox > -0.01 && oy > -0.01) cost += 10;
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

function burstPath(cx, cy, rx, ry) {
  const n = 18, pts = [];
  for (let i = 0; i < n * 2; i++) {
    const a = (Math.PI * 2 * i) / (n * 2) + 0.08, k = i % 2 ? 0.8 : 1.04 + ((i * 37) % 7) / 60;
    pts.push(`${(cx + Math.cos(a) * rx * k).toFixed(1)},${(cy + Math.sin(a) * ry * k).toFixed(1)}`);
  }
  return `M${pts.join('L')}Z`;
}
function ovalPath(cx, cy, rx, ry) {
  return `M${cx - rx},${cy}a${rx},${ry} 0 1,0 ${rx * 2},0a${rx},${ry} 0 1,0 ${-rx * 2},0Z`;
}
// A curved wedge from inside the balloon toward the mouth, stopping about halfway there.
function tailPath(cx, cy, rx, ry, mx, my) {
  const dx = mx - cx, dy = my - cy, len = Math.hypot(dx, dy) || 1, ux = dx / len, uy = dy / len;
  // where the straight line leaves the ellipse
  const tEdge = 1 / Math.sqrt((ux * ux) / (rx * rx) + (uy * uy) / (ry * ry));
  const reach = Math.max(Math.min(rx, ry) * 0.32, Math.min((len - tEdge) * 0.5, Math.min(rx, ry) * 1.1));
  const tip = { x: cx + ux * (tEdge + reach), y: cy + uy * (tEdge + reach) };
  const base = tEdge * 0.6, half = Math.min(rx, ry) * 0.26, px = -uy, py = ux;
  const b1 = { x: cx + ux * base + px * half, y: cy + uy * base + py * half };
  const b2 = { x: cx + ux * base - px * half, y: cy + uy * base - py * half };
  // bend the wedge a little, like a brush stroke
  const bend = half * 0.55, mid = tEdge + reach * 0.55;
  const c1 = { x: cx + ux * mid + px * (half * 0.35 + bend), y: cy + uy * mid + py * (half * 0.35 + bend) };
  const c2 = { x: cx + ux * mid - px * (half * 0.35 - bend), y: cy + uy * mid - py * (half * 0.35 - bend) };
  return `M${b1.x.toFixed(1)},${b1.y.toFixed(1)}Q${c1.x.toFixed(1)},${c1.y.toFixed(1)} ${tip.x.toFixed(1)},${tip.y.toFixed(1)}Q${c2.x.toFixed(1)},${c2.y.toFixed(1)} ${b2.x.toFixed(1)},${b2.y.toFixed(1)}Z`;
}

// items: [{ text, kind: talk|shout|whisper, x (speaker column 0..1) }]
// saved: an earlier layout to reuse (or one the player dragged into place)
// onMove(layout): called after the player drags a balloon
export function mountBubbles(wrap, img, items, { saved, onLayout, onMove } = {}) {
  const run = () => {
    const W = wrap.clientWidth, H = wrap.clientHeight;
    if (!W || !H) return;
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
    const size = (b, i) => { const k = b.kind === 'shout' ? 0.8 : 0.7; return { rx: boxes[i].w * k + fs * 0.75, ry: boxes[i].h * k + fs * 0.75 }; };
    let lay = saved && saved.length === items.length ? saved.map((s) => ({ ...s })) : null;
    if (!lay) {
      const grid = analyse(img);
      const faces = items.map((b) => b.face || (b.face = findFace(grid, b.x)));
      // try full size first; if a balloon would have to sit on a face, letter smaller and try again
      for (const sc of [1, 0.85, 0.72]) {
        if (sc !== scale) { scale = sc; ({ svg, boxes } = build()); }
        lay = []; let worst = 0;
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
          placed.push({ cx: best.cx, cy: best.cy, fx: rx / W, fy: ry / H });
          lay.push({ cx: best.cx, cy: best.cy, mx: b.face.x, my: Math.min(0.97, b.face.y + 0.06), s: scale, w: best.wm });
        });
        if (worst < 6) break;
      }
      onLayout?.(lay);
    }
    const strokeG = document.createElementNS(NS, 'g'), fillG = document.createElementNS(NS, 'g');
    strokeG.setAttribute('class', 'sbstroke'); fillG.setAttribute('class', 'sbfill');
    svg.append(strokeG, fillG);
    const dims = items.map(size);
    const paint = () => {
      strokeG.replaceChildren(); fillG.replaceChildren();
      items.forEach((b, i) => {
        const L = lay[i], { rx, ry } = dims[i], cx = L.cx * W, cy = L.cy * H;
        const body = b.kind === 'shout' ? burstPath(cx, cy, rx * 1.08, ry * 1.12) : ovalPath(cx, cy, rx, ry);
        const tail = tailPath(cx, cy, rx, ry, L.mx * W, L.my * H);
        // outline layer (thick stroke) under a fill layer: the union keeps one clean outline, no seam at the tail
        for (const [g, cls] of [[strokeG, `o ${b.kind}`], [fillG, `f ${b.kind}`]]) {
          for (const d of [body, tail]) { const p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); p.setAttribute('class', cls); g.append(p); }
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
  if (img.complete && img.naturalWidth) requestAnimationFrame(run); else img.addEventListener('load', () => requestAnimationFrame(run), { once: true });
  return run;
}
