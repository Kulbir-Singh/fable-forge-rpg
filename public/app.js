import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { deriveKey, encrypt, decrypt, newSalt, makeKeyCheck, verifyKeyCheck, openDataKey, rewrapForPassphrase, encryptBytes, decryptBytes, toB64, fromB64 } from './crypto.js';
import { normalizeImport, summarize, EXAMPLE, fillNames, lenientParse } from './importer.js';
import { mountBubbles } from './bubbles.js';
import { loadAll, insertOnce } from './saving.js';
import { storySoFar } from './chronicle.js';
import { typedInput } from './typed.js';
import { PACES, PACE_KEYS, STAGES, STAGE_KEYS, ECHOES, naturalPace, paceWith, settle, readyFor, burnBeat, stageOf, stageLabel, openEchoes, dueEcho, applyVerdict } from './romance.js';
import { rewindPerson, rewindInbox, closeGap } from './rewind.js';
import { PERSONA_FIELDS, PERSONA_KEYS, hasPersona, personaNote, personaNudge, growPersona, secretOut, shrinkPersona } from './persona.js';
import { CHAPTER_KINDS, goalSince, sameGoal, usedSoFar, withoutChapter } from './arcs.js';
import { scrubWords, revealing } from './wordfilter.js';
import { icon, iconify, plainLabel } from './icons.js';
import { cut, mend } from './emoji.js';
import { dropTags, cleanPassage, tidyProse } from './tags.js';
import { namelessTags, nameSpeakers } from './speakers.js';
import { withoutFill } from './look.js';
import { findLeftovers } from './leftovers.js';
import { CLIP_MODELS, clipModel, fitClip, clipCost, PAINT_MODELS, dressedPlan } from './wavemodels.js';
import { POINTS_WANTED, FINALE_AGE, openPoints, newPoint, swapPoint, tickPoints, untickPoints, sincePoint } from './points.js';
import { noThink, isNarration, cleanThread, closing, replyPlan, replyDelay } from './textline.js';
import { segmentSpeech, speechPlan, pickSeed, guessSex, SEED_POOLS, KOKORO, KOKORO_NARRATOR, kokoroLabel, pickKokoro, wav16 } from './voices.js';

// ---------- backend: the Netlify copy sends its /api calls to Render (no 30-second limit) when it's awake ----------
const RENDER_API = 'https://fable-forge-rpg.onrender.com';
const apiPref = () => { try { return localStorage.getItem('ff_backend') || 'auto'; } catch { return 'auto'; } }; // auto | render | here
const backend = { base: '', state: 'here', checked: 0 };
const onNetlify = /\.netlify\.app$/.test(location.hostname);
async function probeRender() {
  if (!onNetlify || apiPref() === 'here') { backend.base = ''; backend.state = 'here'; return; }
  backend.state = backend.base ? 'render' : 'waking';
  try {
    const r = await origFetch(`${RENDER_API}/healthz`, { cache: 'no-store', signal: AbortSignal.timeout(6000) });
    if (r.ok) { backend.base = RENDER_API; backend.state = 'render'; return; }
  } catch { /* asleep (free plan) or unreachable */ }
  backend.base = ''; backend.state = 'waking';
  setTimeout(probeRender, 20000); // keep nudging it awake; switch over once it answers
}
const origFetch = window.fetch.bind(window);
window.fetch = async (url, opts) => {
  // ✨ animate calls are quick and need this site's WaveSpeed key, so they always stay on this site
  if (typeof url === 'string' && url.startsWith('/api/') && backend.base && !url.startsWith('/api/animate')) {
    try { return await origFetch(backend.base + url, opts); }
    catch (e) {
      if (opts?.signal?.aborted) throw e;
      backend.base = ''; backend.state = 'waking'; setTimeout(probeRender, 5000); // Render hiccup: use this site's backend meanwhile
    }
  }
  return origFetch(url, opts);
};
probeRender();
// Render's free plan sleeps after ~15 idle minutes and then takes up to a minute to wake: while the app is open and
// visible, a tiny ping every 10 minutes keeps it awake, so the next passage after a long read starts right away.
setInterval(() => { if (backend.base && document.visibilityState === 'visible') origFetch(`${backend.base}/healthz`, { cache: 'no-store' }).catch(() => {}); }, 10 * 60 * 1000);

const DEFAULT_TRAITS = [
  { name: 'Courage',    description: 'Faces danger head-on.',           keywords: ['fight', 'charge', 'protect', 'defend', 'stand my ground', 'brave'] },
  { name: 'Compassion', description: 'Cares for others, even enemies.', keywords: ['help', 'heal', 'comfort', 'spare', 'share', 'forgive'] },
  { name: 'Cunning',    description: 'Clever, sly, resourceful.',       keywords: ['trick', 'lie', 'sneak', 'steal', 'deceive', 'bluff'] },
  { name: 'Honor',      description: 'Keeps word and code.',            keywords: ['promise', 'oath', 'truth', 'duel', 'fair', 'swear'] },
  { name: 'Wisdom',     description: 'Thinks before acting.',           keywords: ['think', 'study', 'observe', 'wait', 'listen', 'examine'] },
  { name: 'Charisma',   description: 'Persuasive and magnetic.',        keywords: ['persuade', 'charm', 'negotiate', 'convince', 'flirt', 'inspire'] },
];
const HISTORY_LIMIT = 160;     // messages sent to the server; it trims further to fit the model's context
const LORE_SCAN_MESSAGES = 4;  // how far back to look for lorebook trigger words
const LORE_MAX_CHARS = 16000;

const S = {
  sb: null, session: null, key: null, profile: null,
  characters: [], char: null, traits: [], messages: [], decisions: [], lore: [], images: [],
  tab: 'story', busy: false, error: '', notice: '', live: null, editing: null, inputMode: 'do',
};
const settings = {
  get voice() { try { return localStorage.getItem('ff_voice') || 'Aini'; } catch { return 'Aini'; } },
  set voice(v) { try { localStorage.setItem('ff_voice', v); } catch {} },
  get musicMix() { try { return localStorage.getItem('ff_musicmix') !== 'off'; } catch { return true; } },
  set musicMix(v) { try { localStorage.setItem('ff_musicmix', v ? 'on' : 'off'); } catch {} },
  get autoRead() { try { return localStorage.getItem('ff_autoread') === '1'; } catch { return false; } },
  set autoRead(v) { try { localStorage.setItem('ff_autoread', v ? '1' : '0'); } catch {} },
  get clips() { try { return localStorage.getItem('ff_clips') !== 'off'; } catch { return true; } }, // play animations inside the story
  set clips(v) { try { localStorage.setItem('ff_clips', v ? 'on' : 'off'); } catch {} },
  get textSize() { try { return localStorage.getItem('ff_size') || 'm'; } catch { return 'm'; } },
  set textSize(v) { try { localStorage.setItem('ff_size', v); } catch {} },
  get spacing() { try { return localStorage.getItem('ff_spacing') || 'normal'; } catch { return 'normal'; } },
  set spacing(v) { try { localStorage.setItem('ff_spacing', v); } catch {} },
  get theme() { try { return localStorage.getItem('ff_theme') || 'dark'; } catch { return 'dark'; } },
  set theme(v) { try { localStorage.setItem('ff_theme', v); } catch {} },
  get surprise() { try { const v = localStorage.getItem('ff_surprise'); return v == null ? 10 : Number(v); } catch { return 10; } },
  get continuity() { try { return localStorage.getItem('ff_continuity') !== 'off'; } catch { return true; } },
  set continuity(v) { try { localStorage.setItem('ff_continuity', v ? 'on' : 'off'); } catch {} },
  set surprise(v) { try { localStorage.setItem('ff_surprise', String(v)); } catch {} },
  get ttsEngine() { try { return localStorage.getItem('ff_tts') || 'novelai'; } catch { return 'novelai'; } },
  set ttsEngine(v) { try { localStorage.setItem('ff_tts', v); } catch {} },
  get castVoices() { try { return localStorage.getItem('ff_castvoices') !== '0'; } catch { return true; } },
  set castVoices(v) { try { localStorage.setItem('ff_castvoices', v ? '1' : '0'); } catch {} },
  get deviceNarrator() { try { return localStorage.getItem('ff_devnarr') || ''; } catch { return ''; } },
  get paragraphs() { try { return localStorage.getItem('ff_paras') || 'short'; } catch { return 'short'; } },
  set paragraphs(v) { try { localStorage.setItem('ff_paras', v); } catch {} },
  get passageLength() { try { return localStorage.getItem('ff_plen') || 'medium'; } catch { return 'medium'; } },
  set passageLength(v) { try { localStorage.setItem('ff_plen', v); } catch {} },
  get readSpeed() { try { return Number(localStorage.getItem('ff_rspeed')) || 1; } catch { return 1; } },
  set readSpeed(v) { try { localStorage.setItem('ff_rspeed', String(v)); } catch {} },
  get kokoroNarrator() { try { return localStorage.getItem('ff_knarr') || KOKORO_NARRATOR; } catch { return KOKORO_NARRATOR; } },
  set kokoroNarrator(v) { try { localStorage.setItem('ff_knarr', v); } catch {} },
  set deviceNarrator(v) { try { localStorage.setItem('ff_devnarr', v); } catch {} },
  get newChars() { try { return localStorage.getItem('ff_newchars') || 'auto'; } catch { return 'auto'; } },
  set newChars(v) { try { localStorage.setItem('ff_newchars', v); } catch {} },
  get textPace() { try { return localStorage.getItem('ff_textpace') || 'natural'; } catch { return 'natural'; } }, // how soon characters text back
  set textPace(v) { try { localStorage.setItem('ff_textpace', v); } catch {} },
  get eventTexts() { try { return localStorage.getItem('ff_eventtexts') !== '0'; } catch { return true; } },
  set eventTexts(v) { try { localStorage.setItem('ff_eventtexts', v ? '1' : '0'); } catch {} },
  get lateTexts() { try { return localStorage.getItem('ff_latetexts') !== '0'; } catch { return true; } },
  set lateTexts(v) { try { localStorage.setItem('ff_latetexts', v ? '1' : '0'); } catch {} },
  get companion() { try { return localStorage.getItem('ff_companion') !== '0'; } catch { return true; } },
  set companion(v) { try { localStorage.setItem('ff_companion', v ? '1' : '0'); } catch {} },
  get avoidGod() { try { return localStorage.getItem('ff_avoidgod') !== '0'; } catch { return true; } },
  set avoidGod(v) { try { localStorage.setItem('ff_avoidgod', v ? '1' : '0'); } catch {} },
  get avoidWords() { try { return JSON.parse(localStorage.getItem('ff_avoidwords') || '[]'); } catch { return []; } },
  set avoidWords(v) { try { localStorage.setItem('ff_avoidwords', JSON.stringify(v)); } catch {} },
  get trackCast() { try { return localStorage.getItem('ff_track') !== '0'; } catch { return true; } },
  set trackCast(v) { try { localStorage.setItem('ff_track', v ? '1' : '0'); } catch {} },
  get paintNew() { try { return localStorage.getItem('ff_paintnew') === '1'; } catch { return false; } },
  set paintNew(v) { try { localStorage.setItem('ff_paintnew', v ? '1' : '0'); } catch {} },
  get wardrobe() { try { return localStorage.getItem('ff_wardrobe') !== 'off'; } catch { return true; } },
  set wardrobe(v) { try { localStorage.setItem('ff_wardrobe', v ? 'on' : 'off'); } catch {} },
  get vn() { try { return localStorage.getItem('ff_vn') === '1'; } catch { return false; } },
  set vn(v) { try { localStorage.setItem('ff_vn', v ? '1' : '0'); } catch {} },
  get bubbles() { try { return localStorage.getItem('ff_bubbles') !== 'off'; } catch { return true; } },
  set bubbles(v) { try { localStorage.setItem('ff_bubbles', v ? 'on' : 'off'); } catch {} },
  get choices() { try { return localStorage.getItem('ff_choices') !== 'off'; } catch { return true; } },
  set choices(v) { try { localStorage.setItem('ff_choices', v ? 'on' : 'off'); } catch {} },
  get chapters() { try { return localStorage.getItem('ff_chplan') !== 'off'; } catch { return true; } },
  set chapters(v) { try { localStorage.setItem('ff_chplan', v ? 'on' : 'off'); } catch {} },
  get autoPicture() { try { return localStorage.getItem('ff_autopic') || 'every'; } catch { return 'every'; } },
  set autoPicture(v) { try { localStorage.setItem('ff_autopic', v); } catch {} },
  // how the shot is worked out: 'quick' says everything once; 'full' is the long plan it always used before
  get planning() { try { return localStorage.getItem('ff_planning') === 'full' ? 'full' : 'quick'; } catch { return 'quick'; } },
  set planning(v) { try { localStorage.setItem('ff_planning', v); } catch {} },
  get artStyle() { try { return localStorage.getItem('ff_artstyle') || 'anime'; } catch { return 'anime'; } },
  set artStyle(v) { try { localStorage.setItem('ff_artstyle', v); } catch {} },
  // V5 since December 2026: whoever was on V4.5 is moved over once; choosing V4.5 again after that sticks
  get haptics() { try { return localStorage.getItem('ff_haptics') !== '0'; } catch { return true; } },
  set haptics(v) { try { localStorage.setItem('ff_haptics', v ? '1' : '0'); } catch {} },
  get imageModel() { try { if (!localStorage.getItem('ff_v5moved')) { localStorage.setItem('ff_v5moved', '1'); localStorage.setItem('ff_imgmodel', 'v5'); } return localStorage.getItem('ff_imgmodel') || 'v5'; } catch { return 'v5'; } },
  set imageModel(v) { try { localStorage.setItem('ff_v5moved', '1'); localStorage.setItem('ff_imgmodel', v); } catch {} },
  // whose words you read: Xialong (NovelAI's storytelling model) or GLM-4.6
  get writer() { try { return localStorage.getItem('ff_writer') || 'xialong'; } catch { return 'xialong'; } },
  set writer(v) { try { localStorage.setItem('ff_writer', v); } catch {} },
  // portraits as references: 'solo' (one person in the picture), 'all' (up to two, V5), 'off'
  get refMode() { try { return localStorage.getItem('ff_refmode') || (localStorage.getItem('ff_ref') === '0' ? 'off' : 'solo'); } catch { return 'solo'; } },
  set refMode(v) { try { localStorage.setItem('ff_refmode', v); } catch {} },
};
const $app = document.getElementById('app');

// ---------- DOM helper (textContent only → no HTML injection) ----------
// Controls, headings and help text show line icons; story text, chats and people's own words are never touched.
const ICON_TAGS = new Set(['button', 'summary', 'label', 'h1', 'h2', 'h3', 'h4']);
const ICON_CLASS = /(?:^|\s)(?:muted|ticon|spin|sbbusy|heatnum|awayhint|barctx|chip|vnpos|irisname|event|roll|achicon|txtsys|txtplan|athead)(?:\s|$)/;
// Pictures are kept as text (that's how they're encrypted). Handing that text to the browser again and again makes it decode
// the whole picture every time, so each one is turned into a real picture file in memory once, and shown from there.
const picBlobs = new Map();
function srcOf(url) {
  if (typeof url !== 'string' || url.length < 4000 || !url.startsWith('data:image/')) return url;
  let b = picBlobs.get(url);
  if (!b) {
    try {
      const at = url.indexOf(','), bin = atob(url.slice(at + 1)), a = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i);
      b = URL.createObjectURL(new Blob([a], { type: url.slice(5, url.indexOf(';')) }));
    } catch { return url; }
    picBlobs.set(url, b);
    if (picBlobs.size > 400) { const old = picBlobs.keys().next().value; URL.revokeObjectURL(picBlobs.get(old)); picBlobs.delete(old); }
  }
  return b;
}
// a button whose work is still going shows it, until it's done (or the screen moves on)
function whileBusy(el, job) {
  const on = setTimeout(() => { el.classList.add('working'); el.setAttribute('aria-busy', 'true'); }, 220);
  const off = () => { clearTimeout(on); clearTimeout(cap); el.classList.remove('working'); el.removeAttribute('aria-busy'); };
  const cap = setTimeout(off, 8000);
  job.then(off, off);
}
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'onclick' && tag === 'button') el.addEventListener('click', (e) => { const r = v.call(el, e); if (typeof r?.then === 'function') whileBusy(el, r); });
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'value') el.value = v;
    else if (k === 'checked') el.checked = !!v;
    else if (k === 'keep') el.dataset.keep = v === true ? '1' : String(v);
    else el.setAttribute(k, v === true ? '' : k === 'src' ? srcOf(v) : v);
  }
  const icons = ICON_TAGS.has(tag) || (attrs?.class && ICON_CLASS.test(attrs.class));
  for (const kid of kids.flat(Infinity)) if (kid != null && kid !== false) {
    if (kid instanceof Node) el.append(kid);
    else if (icons) { const parts = iconify(kid); el.append(...(tag === 'label' && parts.length > 1 ? [h('span', {}, ...parts)] : parts)); } // one piece, so a label's layout can't split it
    else el.append(tag === 'option' ? plainLabel(kid) : String(kid));
  }
  if (tag === 'button' && !el.textContent.trim() && el.querySelector('svg.ic')) { el.classList.add('icononly'); if (!el.hasAttribute('aria-label') && attrs?.title) el.setAttribute('aria-label', attrs.title); }
  return el;
}
// a section that opens on tap and stays the way you left it across redraws
const fold = (key, cls, summary, defOpen, ...kids) => h('details', { class: cls, open: (S.folds?.[key] ?? defOpen) || undefined, ontoggle: (e) => { (S.folds ||= {})[key] = e.target.open; } },
  h('summary', {}, summary), ...kids);
// Redraws rebuild the screen, but never the box you're typing in: the text field and the containers around it stay
// in place and only everything else is swapped, so the keyboard stays up and nothing jumps.
const isTextField = (el) => !!el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !['checkbox', 'radio', 'button', 'submit', 'file', 'range', 'color'].includes(el.type)));
function syncAttrs(o, n, leaf) {
  for (const { name } of [...o.attributes]) if (!n.hasAttribute(name) && !(leaf && name === 'style')) o.removeAttribute(name);
  for (const { name, value } of [...n.attributes]) if (o.getAttribute(name) !== value && !(leaf && name === 'style')) o.setAttribute(name, value);
  if (leaf && 'disabled' in n) o.disabled = n.disabled;
}
// pairs: [element on screen, its twin in the new tree]. Those elements and everything around them stay where they are.
function patchKeep(oldRoot, newRoot, pairs) {
  const plan = []; // worked out completely before anything is touched
  const walk = (o, n, ps) => {
    const kids = new Map(); // old child → { nc, ps }
    for (const [oe, ne] of ps) {
      const oc = [...o.childNodes].find((c) => c.contains(oe)), nc = [...n.childNodes].find((c) => c.contains(ne));
      if (!oc || !nc || oc.nodeName !== nc.nodeName || (oc === oe) !== (nc === ne)) return false;
      const k = kids.get(oc);
      if (k ? k.nc !== nc : [...kids.values()].some((x) => x.nc === nc)) return false;
      if (k) k.ps.push([oe, ne]); else kids.set(oc, { nc, ps: [[oe, ne]] });
    }
    const order = (list, pick) => [...kids].map(([oc, k]) => list.indexOf(pick(oc, k))).every((x, i, a) => !i || a[i - 1] < x);
    const sorted = [...kids].sort((x, y) => (x[0].compareDocumentPosition(y[0]) & 4 ? -1 : 1)); kids.clear(); for (const [k, v] of sorted) kids.set(k, v);
    if (!order([...o.childNodes], (oc) => oc) || !order([...n.childNodes], (_, k) => k.nc)) return false;
    plan.push([o, n, kids]);
    for (const [oc, k] of kids) if (oc !== k.ps[0][0] && !walk(oc, k.nc, k.ps)) return false;
    return true;
  };
  if (!pairs.length || !walk(oldRoot, newRoot, pairs)) return false;
  for (const [o, n, kids] of plan) {
    const twin = new Map([...kids].map(([oc, k]) => [k.nc, oc]));
    const want = [...n.childNodes].map((c) => twin.get(c) || c);
    for (const c of [...o.childNodes]) if (!kids.has(c)) c.remove();
    let at = o.firstChild;
    for (const c of want) { if (c === at) at = at.nextSibling; else o.insertBefore(c, at); }
    for (const [oc, k] of kids) syncAttrs(oc, k.nc, oc === k.ps[0][0]);
  }
  return true;
}
// The story page: one element for as long as a story is open. Finished passages stay on it untouched.
const Page = { doc: null, char: null, seen: new Map(), keep: null };
const SCROLLERS = ['.overlay .sheet', '.phonethread', '.attachgrid', '.withchips', '.traytools', '.sbcast2', '.irislog'];
const render = (...nodes) => {
  const kept = [...document.querySelectorAll('[data-keep]')].map((el) => [el.id, el.dataset.keep, el.type === 'checkbox' ? el.checked : el.value]);
  const old = document.getElementById('scroller');
  const keep = Page.keep || (old ? { top: old.scrollTop, atEnd: old.scrollTop + old.clientHeight >= old.scrollHeight - 40 } : null);
  Page.keep = null;
  // panels and rows remember where they were scrolled to
  const scrolls = SCROLLERS.flatMap((sel) => [...$app.querySelectorAll(sel)].map((el, i) => [sel, i, el.getAttribute('aria-label') || '', el.scrollTop, el.scrollLeft]));
  const act = document.activeElement, over = overlays(), box = document.createElement('div');
  box.append(...nodes, ...(over ? [over] : []));
  if (over && !document.body.classList.contains('hasoverlay')) { over.classList.add('arrive'); over.querySelector('.sheet')?.classList.add('arrive'); }
  document.body.classList.toggle('hasoverlay', !!over);
  document.body.classList.toggle('inphone', !!over?.classList.contains('phone'));
  // what stays put: the box you're typing in, and the story page
  const pairs = [], twin = isTextField(act) && act.id && $app.contains(act) ? box.querySelector(`#${CSS.escape(act.id)}`) : null;
  if (twin && twin.tagName === act.tagName) pairs.push([act, twin]);
  const page = box.querySelector('#scroller');
  if (page && old && $app.contains(old) && page.dataset.page && page.dataset.page === old.dataset.page) pairs.push([old, page]);
  else if (page && Page.doc) page.append(Page.doc);
  const start = act?.selectionStart, end = act?.selectionEnd;
  let done = patchKeep($app, box, pairs);
  if (!done && pairs.length > 1) done = patchKeep($app, box, pairs.slice(0, 1)) && (pairs.length = 1, true);
  if (page && Page.doc && !$app.querySelector('#scroller > .doc')) (done ? document.getElementById('scroller') : page).append(Page.doc);
  if (!done) $app.replaceChildren(...box.childNodes);
  if (twin && done && document.activeElement !== act) { act.focus({ preventScroll: true }); try { act.setSelectionRange(start, end); } catch {} }
  for (const [sel, i, label, top, left] of scrolls) {
    const el = [...$app.querySelectorAll(sel)][i];
    if (el && (el.getAttribute('aria-label') || '') === label) { if (top) el.scrollTop = top; if (left) el.scrollLeft = left; }
  }
  for (const id of ['action', 'phonemsg']) { const ab = document.getElementById(id); if (ab?.value) autosize(ab); }
  for (const [id, k, v] of kept) { const el = id && document.getElementById(id); if (el && el.dataset.keep === k) { if (el.type === 'checkbox') el.checked = v; else el.value = v; } }
  const sc = document.getElementById('scroller');
  // while the narrator writes (and right after) the reader's position is never moved by a redraw
  if (sc && keep && !S.scrollEnd) { const to = S.live || S.holdScroll || !keep.atEnd ? keep.top : sc.scrollHeight - sc.clientHeight; if (Math.abs(sc.scrollTop - to) > 1) sc.scrollTop = to; }
  S.holdScroll = false;
  watchReader(sc);
  syncToast();
};
const fail = (e) => { console.error(e); S.error = e?.message || String(e); S.busy = false; S.live = null; draw(); };
const val = (id) => document.getElementById(id)?.value ?? '';
const safeDecrypt = async (ct, iv) => { try { return await decrypt(S.key, ct, iv); } catch { return '[could not decrypt]'; } };
const sealed = async (obj) => { const e = await encrypt(S.key, JSON.stringify(obj)); return { data_ct: e.ct, data_iv: e.iv }; };
const unseal = async (ct, iv) => { try { return JSON.parse(await decrypt(S.key, ct, iv)); } catch { return null; } };
// NovelAI runs one text generation at a time per account, so the app's own background/helper calls go in a line.
let aiLine = Promise.resolve();
const aiFetch = (url, opts) => { const run = aiLine.then(() => fetch(url, opts)); aiLine = run.then(() => {}, () => {}); return run; };
const whileWriting = async () => { while (S.live || S.busy) await new Promise((r) => setTimeout(r, 800)); };
const authHeaders = () => ({ 'content-type': 'application/json', authorization: `Bearer ${S.session.access_token}` });

// ---------- boot ----------
async function boot() {
  applyPrefs();
  try {
    const cfg = await (await fetch('/api/config')).json();
    if (!cfg.supabaseUrl || !cfg.supabaseAnonKey) throw new Error('Server is missing SUPABASE_URL / SUPABASE_ANON_KEY.');
    S.sb = createClient(cfg.supabaseUrl, cfg.supabaseAnonKey);
    S.session = (await S.sb.auth.getSession()).data.session;
    S.sb.auth.onAuthStateChange((_e, session) => {
      const changed = session?.user?.id !== S.session?.user?.id;
      S.session = session;
      if (changed) { S.key = null; S.profile = null; S.char = null; forgetKey(); draw(); }
    });
    if (S.session) await restoreSession();
  } catch (e) { S.error = e.message; }
  draw();
  watchForUpdates();
}

// ---------- refresh: keep the key for this session only, come back to the same place ----------
const KEYDB = 'ff-session', MARK = 'ff_unlocked', VIEW = 'ff_view';
function keyStore(mode, fn) {
  return new Promise((resolve, reject) => {
    if (!window.indexedDB) return reject(new Error('no IndexedDB'));
    const open = indexedDB.open(KEYDB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore('k');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction('k', mode);
      const req = fn(tx.objectStore('k'));
      tx.oncomplete = () => { open.result.close(); resolve(req?.result); };
      tx.onerror = () => { open.result.close(); reject(tx.error); };
    };
  });
}
const tabToken = () => {
  let t = sessionStorage.getItem(MARK);
  if (!t) { t = crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2); sessionStorage.setItem(MARK, t); }
  return t;
};
async function rememberKey() {
  try {
    const tok = tabToken();
    await keyStore('readwrite', (st) => st.put({ key: S.key, uid: S.session.user.id, at: Date.now() }, tok));
  } catch { /* private mode etc. — refresh will just ask for the passphrase */ }
}
function forgetKey() { // Lock / sign-out: forget the key everywhere
  try { sessionStorage.removeItem(MARK); sessionStorage.removeItem(VIEW); } catch {}
  keyStore('readwrite', (st) => st.clear()).catch(() => {});
  // nothing readable stays behind in memory either
  saveView.last = null; for (const b of picBlobs.values()) URL.revokeObjectURL(b); picBlobs.clear(); forgetClips();
  Object.assign(Page, { doc: null, char: null, seen: new Map(), keep: null }); vnHeld = {};
}
function sweepKeys() { // drop keys left behind by tabs/apps that were closed long ago
  keyStore('readwrite', (st) => {
    const r = st.openCursor();
    r.onsuccess = () => { const c = r.result; if (!c) return; if (!(Date.now() - (c.value?.at || 0) < 12 * 3600e3)) c.delete(); c.continue(); };
  }).catch(() => {});
}
function saveView() {
  try {
    if (!S.key) return;
    const v = JSON.stringify({ charId: S.char?.id || null, tab: S.tab || 'story' });
    if (v !== saveView.last) { sessionStorage.setItem(VIEW, v); saveView.last = v; }
  } catch {}
}
async function restoreSession() {
  let tok = null;
  try { tok = sessionStorage.getItem(MARK); } catch {}
  sweepKeys();
  if (!tok) return; // the app was closed and reopened: stay locked
  try {
    const saved = await keyStore('readonly', (st) => st.get(tok));
    if (!saved?.key || saved.uid !== S.session.user.id) return;
    keyStore('readwrite', (st) => st.put({ ...saved, at: Date.now() }, tok)).catch(() => {});
    const { data, error } = await S.sb.from('profiles').select('*').maybeSingle();
    if (error || !data) return;
    if (!(await verifyKeyCheck(saved.key, data.key_check, data.key_check_iv))) return forgetKey();
    S.profile = data; S.key = saved.key;
    let view = {};
    try { view = JSON.parse(sessionStorage.getItem(VIEW) || '{}'); } catch {}
    const { data: chars, error: e2 } = await S.sb.from('characters').select('*').order('updated_at', { ascending: false });
    if (e2) throw e2;
    S.characters = chars; sweepSoon();
    const c = view.charId && chars.find((x) => x.id === view.charId);
    if (c) {
      await openCharacter(c);
      if (S.char && view.tab && view.tab !== 'story') { S.tab = view.tab; draw(); }
    } else { draw(); loadListExtras(); }
  } catch { /* fall back to the unlock screen */ }
}
function refreshApp() {
  if (S.busy && S.live && !confirm('The narrator is still writing. Refresh anyway? This passage will be lost.')) return;
  try { stopReading(); } catch {}
  saveView();
  location.reload();
}
const refreshBtn = () => h('button', { class: 'ghost small', 'aria-label': 'Refresh', title: 'Refresh the app', onclick: refreshApp }, '↻');

// ---------- "update ready" notice ----------
let seenVersion = null;
async function checkVersion() {
  try {
    const r = await fetch('/version.json', { cache: 'no-store' });
    if (!r.ok) return;
    const v = (await r.json()).version;
    if (!v) return;
    if (seenVersion === null) { seenVersion = v; return; }
    if (v !== seenVersion && !document.getElementById('updatebar')) {
      document.body.append(h('div', { id: 'updatebar', class: 'updatebar', role: 'status' },
        h('span', {}, '✨ Update ready'),
        h('button', { onclick: refreshApp }, 'Refresh'),
        h('button', { class: 'x', 'aria-label': 'Later', onclick: () => document.getElementById('updatebar')?.remove() }, '×')));
    }
  } catch {}
}
function watchForUpdates() {
  checkVersion();
  setInterval(checkVersion, 5 * 60 * 1000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkVersion(); });
}

// ---------- press feedback ----------
// Every button answers the moment it's touched (before the tap has even finished), and Android phones give a light tick.
const PRESS = 'button, summary, .btn, .phead, .story, [role="button"]';
let pressed = null, pressedAt = 0;
const letGo = () => { const el = pressed; pressed = null; if (el) setTimeout(() => el.classList.remove('press'), Math.max(0, 110 - (performance.now() - pressedAt))); };
document.addEventListener('pointerdown', (e) => {
  const el = e.target.closest?.(PRESS); letGo();
  if (!el || el.disabled) return;
  pressed = el; pressedAt = performance.now(); el.classList.add('press');
}, { passive: true });
for (const ev of ['pointerup', 'pointercancel', 'dragstart']) document.addEventListener(ev, letGo, { passive: true });
document.addEventListener('click', (e) => { const el = e.target.closest?.(PRESS); if (el && !el.disabled && settings.haptics) { try { navigator.vibrate?.(8); } catch {} } }, { capture: true, passive: true });
document.addEventListener('touchstart', () => {}, { passive: true }); // iPhones only show pressed states once a page listens for touches

function storyMood() {
  if (!S.char || S.tab !== 'story') return '';
  if (S.moment) return 'intimate';
  const st = sceneState() || {};
  const txt = `${st.time || ''} ${st.mood || ''} ${st.place || ''}`.toLowerCase();
  if (/\b(?:rain|storm|thunder|drizzle|snow|fog|mist|cold|winter)\b/.test(txt)) return 'rain';
  if (/\b(?:night|midnight|dark|shadow|alley|moon|late|dim|candle|bar|club)\b/.test(txt)) return 'night';
  if (/\b(?:tense|danger|fight|blood|chase|fear|secret|angry|arguing|confront)\b/.test(txt)) return 'tense';
  if (/\b(?:sunset|dusk|evening|morning|golden|sun|warm|cafe|coffee|hearth|fireplace|cozy|beach)\b/.test(txt)) return 'warm';
  return '';
}
window.__ffdraw = () => draw(); // lets tests (and the console) force a redraw
window.__ffnpc = (n) => { const e = npcs().find((x) => x.name.startsWith(n)); return e ? { name: e.name, stats: e.stats, kind: e.kind, shown: npcStats(e), nudge: e.nudge || null, pinged: e.pinged ?? null } : null; }; // test hook
function draw() {
  const story = !!(S.sb && S.session && S.key && S.char && S.tab === 'story');
  document.body.classList.toggle('storymode', story);
  document.body.classList.toggle('reading', story && S.reading !== false);
  document.body.classList.toggle('trayopen', story && !!S.tray);
  const mood = story ? storyMood() : '';
  if (mood) document.body.dataset.mood = mood; else delete document.body.dataset.mood;
  saveView();
  if (!S.sb) return render(card(h('h1', {}, 'Fable Forge'), errorBox()));
  if (!S.session) return drawAuth();
  if (!S.key) return drawUnlock();
  if (!S.char) return drawCharacters();
  return drawGame();
}
const card = (...kids) => h('div', { class: 'card narrow' }, ...kids);
const errorBox = () => [
  S.error ? h('div', { class: 'error', onclick: () => { S.error = ''; draw(); } }, S.error, h('span', { class: 'muted small' }, '  (tap to dismiss)')) : null,
];

// ---------- auth ----------
function drawAuth() {
  const go = async (mode) => {
    S.error = '';
    const email = val('email').trim(), password = val('password');
    const { data, error } = mode === 'up'
      ? await S.sb.auth.signUp({ email, password })
      : await S.sb.auth.signInWithPassword({ email, password });
    if (error) return fail(error);
    if (mode === 'up' && !data.session) S.notice = 'Check your email to confirm your account, then sign in.';
    draw();
  };
  render(card(
    h('h1', {}, 'Fable Forge'), h('p', { class: 'muted' }, 'An encrypted, dice-driven story narrated by NovelAI.'),
    errorBox(),
    h('input', { id: 'email', type: 'email', placeholder: 'Email', autocomplete: 'email' }),
    h('input', { id: 'password', type: 'password', placeholder: 'Password (8+ chars)', autocomplete: 'current-password' }),
    h('div', { class: 'row' },
      h('button', { onclick: () => go('in') }, 'Sign in'),
      h('button', { class: 'ghost', onclick: () => go('up') }, 'Create account'))));
}

// ---------- encryption unlock ----------
async function drawUnlock() {
  if (!S.profile) {
    const { data, error } = await S.sb.from('profiles').select('*').maybeSingle();
    if (error) return fail(error);
    S.profile = data || 'none';
  }
  const isNew = S.profile === 'none';
  const unlock = async () => {
    S.error = '';
    const pass = val('pass');
    if (pass.length < 8) return fail('Passphrase must be at least 8 characters.');
    try {
      if (isNew) {
        if (pass !== val('pass2')) return fail('Passphrases do not match.');
        const salt = newSalt();
        const key = await deriveKey(pass, salt);
        const chk = await makeKeyCheck(key);
        const { data, error } = await S.sb.from('profiles')
          .insert({ enc_salt: salt, key_check: chk.ct, key_check_iv: chk.iv }).select().single();
        if (error) throw error;
        S.profile = data; S.key = key; rememberKey();
      } else {
        const key = await openDataKey(pass, S.profile);
        if (!key) return fail('Wrong passphrase.');
        S.key = key; rememberKey();
      }
      await loadCharacters();
    } catch (e) { fail(e); }
  };
  render(card(
    h('h2', {}, isNew ? 'Create your encryption passphrase' : 'Unlock your stories'),
    h('p', { class: 'muted' }, isNew
      ? 'Everything you and the narrator write is encrypted in this browser before it is saved. The passphrase never leaves this device. If you lose it, your stories cannot be recovered.'
      : 'Enter your passphrase to decrypt your adventures.'),
    errorBox(),
    h('input', { id: 'pass', type: 'password', placeholder: 'Passphrase', onkeydown: (e) => e.key === 'Enter' && !isNew && unlock() }),
    isNew ? h('input', { id: 'pass2', type: 'password', placeholder: 'Repeat passphrase' }) : null,
    h('div', { class: 'row' },
      h('button', { onclick: unlock }, isNew ? 'Create & unlock' : 'Unlock'),
      h('button', { class: 'ghost', onclick: () => { forgetKey(); S.sb.auth.signOut(); } }, 'Sign out'))));
}

// ---------- characters ----------
async function loadCharacters() {
  const { data, error } = await S.sb.from('characters').select('*').order('updated_at', { ascending: false });
  if (error) return fail(error);
  S.characters = data; draw();
  loadListExtras();
  sweepSoon();
}
function sweepSoon() { setTimeout(() => sweepPictures().catch((e) => console.warn('clean-up', e)), 2500); }
// 🗑 A story goes with everything that was drawn for it: pictures in the database, clips on this device, and the copies
// WaveSpeed still has of clips made in the last days.
async function deleteStory(c) {
  if (!confirm(`Delete “${c.name}” and its whole story, with all its pictures and animations? This cannot be undone.`)) return;
  try {
    const ids = [];
    for (let from = 0; ; from += 500) {
      const { data, error } = await S.sb.from('images').select('id').eq('character_id', c.id).order('id').range(from, from + 499);
      if (error) throw error;
      ids.push(...data.map((x) => x.id)); if (data.length < 500) break;
    }
    const { error } = await S.sb.from('characters').delete().eq('id', c.id);
    if (error) throw error;
    const { error: left } = await S.sb.from('images').delete().eq('character_id', c.id); // they go with the story; this makes sure
    await forgetPictures(ids, c.id);
    delete S.listExtras?.[c.id]; if (S.redo?.at(-1)?.charId === c.id) S.redo = []; if (!S.char) S.images = [];
    S.notice = left ? `“${c.name}” is deleted. Some of its pictures couldn’t be reached; they’ll be cleared next time you open the app.` : `“${c.name}” and its pictures are deleted.`;
    if (left) swept = false;
  } catch (e) { return fail(e); }
  loadCharacters();
}
async function forgetPictures(ids, charId = null) {
  const jobs = [];
  for (const [pid, j] of Object.entries(animJobs)) if ((charId && j.charId === charId) || ids.includes(pid)) { jobs.push(j.id); delete animJobs[pid]; } // still being made
  if (jobs.length) saveJobs();
  let kept = new Set(); try { kept = new Set(await cachedClips()); } catch {}
  for (const id of ids) {
    if (kept.has(id)) try { const j = await (await (await caches.open('ff-anim-v1')).match(`/__anim/${id}`)).json(); if (j.clip?.job) jobs.push(j.clip.job); } catch {}
    if (kept.has(id) || hasAnim(id)) await dropAnim(id);
  }
  try { const all = clipPrefs(); if (ids.some((id) => all[id])) { for (const id of ids) delete all[id]; localStorage.setItem('ff_clipprefs', JSON.stringify(all)); } } catch {}
  if (jobs.length) animApi({ action: 'forget', ids: jobs }).catch(() => {}); // they'd expire by themselves within days
}
const cachedClips = async () => (window.caches ? (await (await caches.open('ff-anim-v1')).keys()).map((q) => decodeURIComponent(new URL(q.url).pathname.split('/__anim/')[1] || '')).filter(Boolean) : []);
// 🧹 Once each time the app is opened: pictures and clips of stories that no longer exist are removed. Nothing is touched
// unless every list came back complete and we're certainly signed in (signed out, the database just answers "nothing here").
let swept = false;
async function sweepPictures() {
  if (swept || !S.key || !S.session?.user?.id) return;
  swept = true;
  try {
    const uid = S.session.user.id, cached = [...(await cachedClips()), ...animIds()], others = [];
    for (const k of Object.keys(localStorage)) if (k.startsWith('ff_anim_') && k !== animKey()) try { others.push(...JSON.parse(localStorage.getItem(k))); } catch {}
    const pics = await allRows('images', 'id,character_id'), stories = (await allRows('characters', 'id')).map((x) => x.id);
    const me = await S.sb.from('profiles').select('user_id').eq('user_id', uid).single();
    if (me.error || me.data?.user_id !== uid || S.session?.user?.id !== uid) throw me.error || new Error('not signed in');
    const left = findLeftovers({ pics, stories, cached, others, keep: (S.redo || []).flatMap((x) => (x.images || []).map((i) => i.id)) });
    let n = 0;
    if (left.pics.length) {
      const again = await S.sb.from('characters').select('id').in('id', left.stories.slice(0, 100)); if (again.error) throw again.error; // ask once more about exactly these
      const back = new Set(again.data.map((x) => x.id)), sure = new Set(left.stories.slice(0, 100).filter((id) => !back.has(id)));
      const ids = pics.filter((p) => sure.has(p.character_id)).map((p) => p.id);
      for (let i = 0; i < ids.length; i += 100) { const { error } = await S.sb.from('images').delete().in('id', ids.slice(i, i + 100)); if (error) throw error; n += Math.min(100, ids.length - i); }
    }
    if (left.clips.length) { await forgetPictures(left.clips); n += left.clips.length; }
    if (n) { S.notice = `🧹 Cleared ${n} leftover picture${n === 1 ? '' : 's'} from stories that no longer exist.`; S.storage = null; if (!S.char) draw(); else syncToast(); }
  } catch (e) { swept = false; throw e; }
}

function drawCharacters() {
  const picked = new Set(DEFAULT_TRAITS.map((t) => t.name));
  const custom = [];
  const customList = h('div', { class: 'chips' });
  const refreshCustom = () => customList.replaceChildren(...custom.map((c, i) =>
    h('span', { class: 'chip' }, c.name, h('button', { class: 'x', onclick: () => { custom.splice(i, 1); refreshCustom(); } }, '×'))));

  const create = async () => {
    S.error = '';
    const name = val('cname').trim();
    if (!name) return fail('Give your character a name.');
    S.busy = true;
    try {
      const bs = await encrypt(S.key, val('cback'));
      const ap = await encrypt(S.key, val('cappear'));
      const an = await encrypt(S.key, val('cnote'));
      const { data: ch, error } = await S.sb.from('characters').insert({
        name, genre: val('cgenre').trim() || 'High fantasy',
        backstory_ct: bs.ct, backstory_iv: bs.iv, appearance_ct: ap.ct, appearance_iv: ap.iv,
        authors_note_ct: an.ct, authors_note_iv: an.iv,
      }).select().single();
      if (error) throw error;
      if (Number(val('cage'))) setYouAge(val('cage'), ch.id);
      let base = DEFAULT_TRAITS.filter((t) => picked.has(t.name)).map((t) => ({ ...t, value: 10 }));
      const source = traitSource();
      if (source === 'all') {
        try { base = await traitUnion(); }
        catch (e) { S.error = `Couldn’t copy your traits (${e.message}) — using the standard ones.`; }
      } else if (source === 'last') {
        try { base = await traitsOf(traitSourceStory().id); }
        catch (e) { S.error = `Couldn’t copy your traits (${e.message}) — using the standard ones.`; }
      } else if (source === 'fit') {
        S.notice = '✦ Choosing traits for this story…'; syncToast();
        try {
          const fit = await suggestTraits({ name, genre: val('cgenre').trim() || 'High fantasy', backstory: val('cback'), appearance: val('cappear') });
          base = fit.map(({ name: n, description, keywords, value }) => ({ name: n, description, keywords, value, is_custom: true }));
        } catch (e) { S.error = `Couldn’t fit traits (${e.message}) — using the standard ones.`; }
      }
      const rows = [
        ...base.filter((t) => !custom.some((c) => c.name.toLowerCase() === t.name.toLowerCase())).map((t) => ({ ...t, character_id: ch.id })),
        ...custom.map((t) => ({ ...t, character_id: ch.id, is_custom: true })),
      ];
      if (rows.length) { const { error: e2 } = await S.sb.from('traits').insert(rows); if (e2) throw e2; }
      const cast = castEntries('new');
      const plot = S.brain?.used && S.brain.result ? storylineEntry(S.brain.result) : null;
      if (cast.length || plot) await insertLore(ch.id, [...(plot ? [plot] : []), ...cast]);
      const spicyNew = !!(S.brain?.used && S.brain?.nsfw);
      S.casts = { ...(S.casts || {}), new: [] }; S.brain = null;
      S.busy = false;
      await openCharacter(ch);
      if (spicyNew) { setSpice({ heat: 'explicit', art: true }); S.notice = '🔞 Explicit story and pictures are on (adults only). Change it in Settings → Story & AI.'; }
      makePortrait(); // first thing: paint the hero
    } catch (e) { fail(e); }
  };

  render(h('div', { class: 'wrap' },
    h('header', { class: 'top' }, h('h1', {}, 'Fable Forge'),
      h('button', { class: 'ghost small hbtn', 'aria-label': 'Settings', onclick: () => { S.sheet = 'settings'; draw(); } }, '⚙'),
      h('button', { class: 'ghost small hbtn', title: 'Lock — your passphrase is needed to open your stories again', onclick: () => { S.key = null; forgetKey(); draw(); } }, '🔒 Lock')),
    errorBox(),
    S.characters.length ? h('section', { class: 'card' }, h('h2', {}, 'Your stories'), ...S.characters.map(storyCard)) : null,
    h('section', { class: 'card' }, h('h2', {}, 'New story'),
      ideaBox(),
      h('div', { class: 'row' },
        h('input', { id: 'cname', keep: true, class: 'grow', placeholder: 'Your character’s name' }),
        h('input', { id: 'cage', keep: true, type: 'number', min: 1, max: 999, class: 'num', placeholder: 'Age' })),
      h('input', { id: 'cgenre', keep: true, placeholder: 'Genre or setting, e.g. college romance' }),
      h('textarea', { id: 'cappear', keep: true, rows: 2, placeholder: 'Your look (for pictures)' }),
      h('textarea', { id: 'cback', keep: true, rows: 3, placeholder: 'Backstory' }),
      h('h3', {}, 'Other characters'),
      h('p', { class: 'muted small' }, 'Who else is in your story? They start in the opening scene unless marked “joins later”. You can add more later too.'),
      castBuilder('new'),
      h('h3', {}, 'Starting traits'),
      h('div', { class: 'optlist', role: 'radiogroup' },
        ...[S.characters.length ? ['last', 'Same traits as one of my stories'] : null, S.characters.length ? ['all', 'Every trait from all my characters'] : null,
          ['fit', '✦ Traits that fit this genre and backstory'], ['pick', 'Pick from the standard traits']].filter(Boolean).map(([k, label]) =>
          h('button', { class: `opt${traitSource() === k ? ' on' : ''}`, role: 'radio', 'aria-checked': String(traitSource() === k),
            onclick: () => { if (k !== 'all') setTraitSync(false); setTraitSource(k); draw(); } }, h('span', { class: 'dot' }), label))),
      traitSource() === 'last' && S.characters.length ? h('label', { class: 'muted small block' }, 'Copy from ',
        h('select', { onchange: (ev) => { S.traitFrom = ev.target.value; } }, ...S.characters.map((c) => h('option', { value: c.id, selected: c.id === traitSourceStory()?.id }, c.name))), ' — they start at 10') : null,
      traitSource() === 'pick' ? h('div', { class: 'chips' }, ...DEFAULT_TRAITS.map((t) => h('label', { class: 'chip' },
        h('input', { type: 'checkbox', checked: true, onchange: (e) => e.target.checked ? picked.add(t.name) : picked.delete(t.name) }), t.name))) : null,
      fold('newmore', 'more', 'More options — author’s note, your own traits', false,
        h('textarea', { id: 'cnote', keep: true, rows: 2, placeholder: "Author's note — tone & style (e.g. grim, slow-burn, vivid sensory detail)" }),
        h('h3', {}, 'Your own traits'), customList,
        traitForm((t) => { custom.push(t); refreshCustom(); })),
      h('p', { class: 'muted small' }, 'Everything above except the name, genre and trait names/values is encrypted.'),
      h('button', { id: 'createbtn', class: 'big', onclick: create, disabled: S.busy }, S.busy ? 'Creating…' : 'Create & begin')),
    // importing is occasional: tucked under the form (open when there are no stories yet)
    fold('newimport', 'card importmore', '📥 Import a story file (Fable Forge, NovelAI, SillyTavern)', !S.characters.length, importCard('new'))));
}

// ---------- one set of traits for all your characters ----------
// With sync on, every character has every trait (each with its own value): new characters start with all of them,
// and a trait added to one character is added to all the others (starting at 10). Removing stays per character.
const traitSyncOn = () => { try { return localStorage.getItem('ff_traitsync') === 'on'; } catch { return false; } };
const setTraitSync = (on) => { try { localStorage.setItem('ff_traitsync', on ? 'on' : 'off'); } catch {} };
async function allTraits() {
  const ids = S.characters.map((c) => c.id);
  if (!ids.length) return [];
  const { data, error } = await S.sb.from('traits').select('character_id,name,description,keywords,created_at').in('character_id', ids).order('created_at');
  if (error) throw error;
  return data;
}
// Give each listed trait to every character that doesn't have it yet. Returns how many traits were added in total.
async function shareTraits(list, { skip } = {}) {
  const rows = await allTraits(), seen = new Map();
  for (const r of rows) { const k = r.character_id; if (!seen.has(k)) seen.set(k, new Set()); seen.get(k).add(r.name.toLowerCase()); }
  const add = [];
  for (const c of S.characters) {
    if (c.id === skip) continue;
    const has = seen.get(c.id) || new Set();
    for (const t of list) if (t?.name && !has.has(t.name.toLowerCase())) { has.add(t.name.toLowerCase()); add.push({ character_id: c.id, name: t.name, description: t.description || '', keywords: t.keywords || [], value: 10, is_custom: true }); }
  }
  for (let i = 0; i < add.length; i += 200) { const { error } = await S.sb.from('traits').insert(add.slice(i, i + 200)); if (error) throw error; }
  return add.length;
}
// Every trait from every character, once each (the first description wins).
async function traitUnion() {
  const out = new Map();
  for (const r of await allTraits()) if (!out.has(r.name.toLowerCase())) out.set(r.name.toLowerCase(), { name: r.name, description: r.description || '', keywords: r.keywords || [], value: 10, is_custom: true });
  return [...out.values()];
}
// After adding traits to this character: with sync on, everyone else gets them too.
function spreadTraits(list) {
  if (!traitSyncOn() || !list?.length) return;
  shareTraits(list, { skip: S.char?.id }).then((n) => { if (n) { S.notice = `Also added to your other characters (${list.map((t) => t.name).join(', ')}).`; draw(); } }).catch((e) => { S.error = `Couldn’t add to your other characters: ${e.message}`; draw(); });
}
function shareTraitsRow() {
  if (S.characters.length < 2) return null;
  return [h('h3', {}, 'All your characters'),
    h('button', { class: 'ghost full', disabled: S.busy, onclick: async (ev) => {
      const btn = ev.currentTarget; btn.disabled = true; btn.textContent = 'Adding…';
      try {
        const n = await shareTraits(S.traits, { skip: S.char.id });
        // and anything the others have that this character doesn't
        const mine = new Set(S.traits.map((t) => t.name.toLowerCase()));
        const missing = (await traitUnion()).filter((t) => !mine.has(t.name.toLowerCase()));
        if (missing.length) { const { data, error } = await S.sb.from('traits').insert(missing.map((t) => ({ ...t, character_id: S.char.id }))).select(); if (error) throw error; S.traits.push(...data); }
        setTraitSync(true);
        S.notice = n || missing.length ? `Done: every character now has all ${S.traits.length} traits (new ones start at 10; existing values unchanged). New characters will get them too.` : 'Every character already has all of these traits. New characters will get them too.';
      } catch (e) { fail(e); }
      draw();
    } }, '⇶ Give these traits to all my characters'),
    h('label', { class: 'muted small block' }, h('input', { type: 'checkbox', checked: traitSyncOn(), onchange: (e) => { setTraitSync(e.target.checked); if (e.target.checked) setTraitSource('all'); draw(); } }),
      ' Keep traits the same for all my characters: new characters start with every trait, and a trait added to one is added to all (each keeps its own value; removing only affects this character).')];
}

// ---------- traits carried over from another story ----------
// New stories copy the traits of your last story by default (your choice is remembered).
const traitSource = () => { let v = null; try { v = localStorage.getItem('ff_traitsrc'); } catch {}
  if ((v === 'last' || v === 'all') && !S.characters.length) v = null; if (traitSyncOn() && S.characters.length) v = 'all'; return v || (S.characters.length ? 'last' : 'fit'); };
const setTraitSource = (v) => { try { localStorage.setItem('ff_traitsrc', v); } catch {} };
const traitSourceStory = () => S.characters.find((c) => c.id === S.traitFrom) || S.characters.find((c) => c.id !== S.char?.id);
async function traitsOf(storyId) {
  const { data, error } = await S.sb.from('traits').select('name,description,keywords,is_custom').eq('character_id', storyId).order('created_at');
  if (error) throw error;
  return data.map((t) => ({ name: t.name, description: t.description || '', keywords: t.keywords || [], is_custom: true, value: 10 }));
}
async function copyTraitsInto(storyId, fromId) {
  const have = new Set(S.traits.map((t) => t.name.toLowerCase()));
  const rows = (await traitsOf(fromId)).filter((t) => !have.has(t.name.toLowerCase())).map((t) => ({ ...t, character_id: storyId }));
  if (!rows.length) return [];
  const { data, error } = await S.sb.from('traits').insert(rows).select();
  if (error) throw error;
  S.traits.push(...data);
  spreadTraits(data);
  return data;
}
function copyTraitsRow() {
  const others = S.characters.filter((c) => c.id !== S.char.id);
  if (!others.length) return null;
  const from = traitSourceStory();
  return [h('h3', {}, 'Copy traits from another story'),
    h('div', { class: 'row' },
      h('select', { class: 'grow', onchange: (ev) => { S.traitFrom = ev.target.value; } }, ...others.map((c) => h('option', { value: c.id, selected: c.id === from?.id }, c.name))),
      h('button', { class: 'ghost', disabled: S.busy, onclick: async (ev) => {
        const btn = ev.currentTarget; btn.disabled = true;
        try {
          const added = await copyTraitsInto(S.char.id, traitSourceStory().id);
          S.notice = added.length ? `Added ${added.length} trait${added.length === 1 ? '' : 's'}: ${added.map((t) => t.name).join(', ')} (starting at 10).` : 'You already have all of those traits.';
          draw();
        } catch (err) { fail(err); }
        btn.disabled = false;
      } }, '⇆ Copy')),
    h('p', { class: 'muted small' }, 'Adds any of that story’s traits you don’t have yet, with the same descriptions and keywords, starting at 10. Traits you already have aren’t changed.')];
}

// ---------- every character gets a written appearance ----------
async function describeLook(e, { force = false } = {}) {
  if ((!force && e.appearance) || (S.describing ||= new Set()).has(e.name)) return;
  S.describing.add(e.name);
  try {
    const res = await aiFetch('/api/profile', { method: 'POST', headers: authHeaders(), body: JSON.stringify({
      name: e.name, idea: fillNames(e.text, S.char.name, e.name).slice(0, 1200), age: e.age || undefined, look: e.imagePrompt || undefined,
      genre: S.char.genre, protagonist: S.char.name }) });
    const j = await res.json().catch(() => ({}));
    if (res.ok && j.appearance) {
      const { id, ...rest } = e;
      await persistLore({ id, ...rest, appearance: j.appearance, ...(e.imagePrompt ? {} : j.imagePrompt ? { imagePrompt: j.imagePrompt } : {}) });
      e.appearance = j.appearance; if (!e.imagePrompt && j.imagePrompt) e.imagePrompt = j.imagePrompt;
    } else if (force) S.error = j.error || 'Couldn’t describe them — try again.';
  } catch (err) { if (force) S.error = err.message; }
  S.describing.delete(e.name);
}
// Opening a story: quietly describe anyone who doesn't have an appearance yet (two at a time).
async function backfillLooks() {
  const charId = S.char?.id, queue = npcs().filter((e) => !e.appearance && e.id);
  if (!queue.length) return;
  while (queue.length && S.char?.id === charId) { await whileWriting(); await describeLook(queue.shift()); }
  if (S.char?.id === charId && (S.sheet?.type === 'npc' || S.tab === 'world')) draw();
}

// ---------- start from an idea: a few sentences → storyline + cast ----------
const storylineEntry = (r) => ({ name: r.title ? `Storyline — ${r.title}` : 'Storyline', kind: 'other', keys: [], enabled: true, alwaysOn: true,
  storyline: true, title: r.title || '', premise: r.premise || '', beats: r.storyline || [], opening: r.opening || '',
  text: [r.premise, r.storyline?.length ? `Where the story could go (a guide, not a script — the player's choices come first):\n${r.storyline.map((x) => `- ${x}`).join('\n')}` : '',
    r.opening ? `The story opens: ${r.opening}` : ''].filter(Boolean).join('\n\n') });
// 📖 The storyline & synopsis, readable any time (World tab). Older stories keep it only as text — read it back from that.
const storylineOf = () => S.lore.find((e) => e.storyline || /^Storyline\b/.test(e.name || ''));
function parseStoryline(e) {
  if (!e) return null;
  if (e.storyline && (e.premise || e.beats?.length)) return { title: e.title || '', premise: e.premise || '', beats: e.beats || [], opening: e.opening || '' };
  const parts = String(e.text || '').split(/\n\s*\n/);
  const beatsPart = parts.find((x) => /^Where the story could go/.test(x)) || '';
  return { title: String(e.name || '').replace(/^Storyline\s*—?\s*/, ''), premise: parts.filter((x) => !/^(Where the story could go|The story opens:)/.test(x)).join('\n\n'),
    beats: beatsPart.split('\n').filter((l) => /^\s*-\s+/.test(l)).map((l) => l.replace(/^\s*-\s+/, '')), opening: (parts.find((x) => /^The story opens:/.test(x)) || '').replace(/^The story opens:\s*/, '') };
}
function storylineCard() {
  const e = storylineOf(), sl = parseStoryline(e), editing = S.editStoryline;
  const save = async () => {
    const r = { title: val('sl_title').trim(), premise: val('sl_premise').trim(), storyline: val('sl_beats').split('\n').map((x) => x.replace(/^\s*(?:[-•*]|\d+[.)])\s*/, '').trim()).filter(Boolean), opening: val('sl_open').trim() };
    if (!r.premise && !r.storyline.length) return fail('Write a synopsis or at least one storyline step.');
    try { const ent = storylineEntry(r); await persistLore(e ? { ...e, ...ent, enabled: e.enabled, alwaysOn: e.alwaysOn } : ent); S.editStoryline = false; S.notice = '📖 Storyline saved — the narrator follows it.'; draw(); } catch (err) { fail(err); }
  };
  if (editing) return fold('w_story', 'card sect', '📖 Storyline & synopsis', true,
    h('input', { id: 'sl_title', placeholder: 'Title', value: sl?.title || '' }),
    h('label', { class: 'muted small' }, 'Synopsis'), h('textarea', { id: 'sl_premise', rows: 5, value: sl?.premise || '' }),
    h('label', { class: 'muted small' }, 'Storyline — one step per line (a guide, not a script)'), h('textarea', { id: 'sl_beats', rows: 6, value: (sl?.beats || []).join('\n') }),
    h('label', { class: 'muted small' }, 'Opening'), h('textarea', { id: 'sl_open', rows: 2, value: sl?.opening || '' }),
    h('div', { class: 'row' }, h('button', { onclick: save }, 'Save'), h('button', { class: 'ghost', onclick: () => { S.editStoryline = false; draw(); } }, 'Cancel')));
  return fold('w_story', 'card sect', `📖 Storyline & synopsis${sl?.title ? ` — ${sl.title}` : ''}`, true,
    sl ? [
      sl.premise ? [h('div', { class: 'muted small' }, 'Synopsis'), h('p', { class: 'synopsis' }, sl.premise)] : null,
      sl.beats.length ? [h('div', { class: 'muted small' }, 'Storyline'), h('ol', { class: 'slbeats' }, ...sl.beats.map((b) => h('li', {}, b)))] : null,
      sl.opening ? [h('div', { class: 'muted small' }, 'Opening'), h('p', { class: 'small' }, sl.opening)] : null,
      e?.enabled === false ? h('p', { class: 'muted small' }, '⏸ Switched off — the narrator isn’t following it (turn it back on in the Lorebook).') : h('p', { class: 'muted small' }, 'The narrator follows this as a guide; your choices come first.')]
      : h('p', { class: 'muted small' }, 'No storyline yet. Stories started from ✦ an idea or 🎲 Surprise me save theirs here — or write your own.'),
    h('button', { class: 'ghost small', onclick: () => { S.editStoryline = true; draw(); } }, sl ? '✎ Edit' : '＋ Write a storyline'));
}
// 🎲 Surprise me: no idea needed — a random seed (setting × hook × mood) that the AI turns into an original pitch.
const SURPRISE = {
  setting: ['a seaside college town', 'a neon-lit near-future Tokyo', 'a floating academy of magic', 'a snowed-in mountain resort', 'a royal court on the edge of war',
    'a run-down idol agency', 'a small café that only opens at night', 'a cyberpunk bounty-hunter crew', 'a summer festival in a rural shrine town', 'a pirate fleet in a sky archipelago',
    'an exclusive boarding school with a secret society', 'a monster-hunters’ guild', 'a luxury cruise ship', 'a demon lord’s castle after the hero won', 'a rival fashion house in Paris'],
  hook: ['you inherit something you shouldn’t have', 'someone from your past shows up with a favour to ask', 'you’re mistaken for someone important', 'a contract binds you to a stranger',
    'you have to share a room with the person you clash with most', 'a secret you’re keeping is about to come out', 'you’re hired to protect someone who doesn’t want protecting',
    'a bet goes too far', 'you wake up with no memory of last night and three people who remember it differently', 'you’re the new arrival everyone has an opinion about'],
  mood: ['slow-burn romance with banter', 'flirty comedy with real feelings underneath', 'tense drama full of secrets', 'cozy and warm with growing attraction',
    'adventure with rivals who might become more', 'dark and seductive intrigue', 'bittersweet and emotional', 'chaotic ensemble with a love triangle'],
};
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const SPICY_MOODS = ['steamy forbidden romance', 'seductive intrigue full of temptation', 'flirty, sexually charged comedy', 'slow burn that turns explicit', 'love triangle where everyone wants you',
  'rivals with undeniable sexual tension', 'a hot secret affair', 'a reverse harem of flirts'];
const brainNsfw = () => { try { return localStorage.getItem('ff_brainnsfw') === '1'; } catch { return false; } };
const setBrainNsfw = (v) => { try { localStorage.setItem('ff_brainnsfw', v ? '1' : '0'); } catch {} };
const surpriseSeed = () => `Surprise me with an original story. Seed — setting: ${pick(SURPRISE.setting)}; hook: ${pick(SURPRISE.hook)}; mood: ${pick(brainNsfw() ? SPICY_MOODS : SURPRISE.mood)}.`;
async function brainstorm({ more = false, surprise = false } = {}) {
  const typed = val('bidea').trim();
  const idea = surprise ? (more && S.brain?.seed) || surpriseSeed() : typed;
  if (idea.length < 8) return fail('Write a sentence or two about the story you want first — or tap 🎲 Surprise me.');
  const prev = S.brain;
  S.brain = { ...(prev || {}), busy: true, n: 0, used: false };
  S.error = ''; draw();
  try {
    const keep = more && prev?.result ? prev.result.characters.filter((c) => prev.picked?.includes(c.name)) : [];
    const res = await fetch('/api/brainstorm', { method: 'POST', headers: authHeaders(), body: JSON.stringify({
      idea, surprise, nsfw: brainNsfw(), count: Number(val('bcount')) || 6, genre: val('cgenre').trim(), protagonist: val('cname').trim(), keep }) });
    if (!res.ok) { const j = await res.json().catch(() => ({})); throw new Error((j.error || `Error ${res.status}`) + (j.detail ? ` — ${j.detail}` : '')); }
    const reader = res.body.getReader(), dec = new TextDecoder();
    let buf = '', result = null;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const line = buf.slice(0, i).trim(); buf = buf.slice(i + 2);
        if (!line.startsWith('data:')) continue;
        const ev = JSON.parse(line.slice(5));
        if (ev.type === 'progress') { S.brain.n = ev.characters; const el = document.getElementById('brainprog'); if (el) el.textContent = brainProgress(); }
        else if (ev.type === 'error') throw new Error(ev.error);
        else if (ev.type === 'done') result = ev.result;
      }
    }
    if (!result) throw new Error('No ideas came back — try again.');
    if (more && keep.length) result.characters = [...keep, ...result.characters.filter((c) => !keep.some((k) => k.name.toLowerCase() === c.name.toLowerCase()))];
    S.brain = { result, picked: result.characters.map((c) => c.name), opening: result.characters.slice(0, 2).map((c) => c.name), open: null, seed: surprise ? idea : null, nsfw: brainNsfw() };
  } catch (e) { S.brain = prev ? { ...prev, busy: false } : null; return fail(e); }
  draw();
  fleshOut(S.brain, idea);
}
// Step 2: each character's full profile (look, voice, feelings), a few at a time so no request runs long.
async function fleshOut(B, idea) {
  const r = B.result, todo = r.characters.filter((c) => !(c.imagePrompt && c.appearance) && !c.done);
  todo.forEach((c) => { c.pending = true; });
  B.details = todo.length; draw();
  const cast = r.characters.map((c) => ({ name: c.name, summary: `${c.role ? c.role + '. ' : ''}${c.text}`.slice(0, 160) }));
  const one = async (c) => {
    try {
      const res = await aiFetch('/api/profile', { method: 'POST', headers: authHeaders(), body: JSON.stringify({
        name: c.name, idea: `${c.role ? `Role: ${c.role}. ` : ''}${c.text}\nThe story: ${r.premise || idea}`, age: c.age || undefined,
        genre: r.genre || val('cgenre'), protagonist: val('cname') || r.protagonist.name, cast: cast.filter((x) => x.name !== c.name) }) });
      const j = await res.json().catch(() => ({}));
      if (res.ok) Object.assign(c, { text: j.summary || c.text, appearance: j.appearance || c.appearance, imagePrompt: j.imagePrompt || undefined, speech: j.speech || undefined, stats: j.stats || c.stats, ...(c.age ? {} : j.age ? { age: j.age } : {}) });
    } catch { /* keep the outline; they can fill it in later with ✦ Fill in the rest */ }
    c.pending = false; c.done = true; B.details--;
    if (S.brain === B) draw();
  };
  const queue = [...todo];
  while (queue.length) await one(queue.shift());
}
const brainProgress = () => S.brain?.n ? `✦ Outlining the cast… ${S.brain.n} so far` : '✦ Thinking up a storyline… (about 10–20 seconds)';
function useBrainstorm() {
  const B = S.brain, r = B.result;
  const set = (id, v, onlyIfEmpty) => { const el = document.getElementById(id); if (el && v && !(onlyIfEmpty && el.value.trim())) el.value = v; };
  set('cname', r.protagonist.name, true);
  if (r.protagonist.age) set('cage', String(r.protagonist.age), true);
  set('cgenre', r.genre, true);
  set('cappear', r.protagonist.appearance, true);
  set('cback', [r.protagonist.backstory, r.premise].filter(Boolean).join('\n\n'), true);
  set('cnote', r.authorsNote, true);
  const list = (S.casts ||= {}).new ||= [];
  for (const c of r.characters.filter((c) => B.picked.includes(c.name))) {
    const entry = { ...c, present: B.opening.includes(c.name) };
    delete entry.role; delete entry.pending; delete entry.done;
    const at = list.findIndex((x) => x.name.toLowerCase() === c.name.toLowerCase());
    if (at >= 0) list[at] = entry; else list.push(entry);
  }
  B.used = true;
  S.notice = `Filled in the story and added ${B.picked.length} character${B.picked.length === 1 ? '' : 's'} — change anything, then tap Create & begin.`;
  draw();
  document.getElementById('cname')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
}
// "Yes, build it": wait for every character's full profile, fill in the form, then create the story in one go.
async function buildAll() {
  const B = S.brain; if (!B?.result || B.building) return;
  B.building = true; draw();
  try {
    while (B.details > 0) await new Promise((r) => setTimeout(r, 400));
    if (S.brain !== B) return;
    useBrainstorm();
    if (!val('cname').trim()) { const el = document.getElementById('cname'); if (el) el.value = B.result.protagonist.name || 'You'; }
    if (traitSource() === 'pick' && !S.characters.length) setTraitSource('fit');
    S.notice = '✦ Building your story — characters, world, traits and the first chapter…';
    document.getElementById('createbtn')?.click();
  } finally { B.building = false; }
}
function ideaBox() {
  const B = S.brain, r = B?.result;
  const toggle = (arr, name) => { const i = arr.indexOf(name); if (i >= 0) arr.splice(i, 1); else arr.push(name); draw(); };
  return h('div', { class: 'ideabox' },
    h('h3', {}, '✦ Start from an idea'),
    h('textarea', { id: 'bidea', keep: true, rows: 3, placeholder: 'A few sentences about the story you want — e.g. “I’m a new TA at a college where three students are hiding a secret. One of them is my ex.”' }),
    h('label', { class: 'muted small block spicyopt' }, h('input', { type: 'checkbox', checked: brainNsfw(), onchange: (e) => { setBrainNsfw(e.target.checked); draw(); } }),
      ' 🔞 Adults-only & spicy — everyone 18+, built around attraction and intimate scenes; the story starts with Explicit and 🔞 pictures on'),
    h('label', { class: 'muted small block' }, 'How many characters ', h('select', { id: 'bcount', keep: true }, ...[3, 4, 5, 6, 8, 10].map((n) => h('option', { value: n, selected: n === 6 }, String(n))))),
    h('div', { class: 'row pair' },
      h('button', { class: 'half', disabled: !!B?.busy, onclick: () => brainstorm() }, B?.busy ? '✦ Thinking…' : r ? '↻ New ideas' : '✦ Use my idea'),
      h('button', { class: 'half ghost', disabled: !!B?.busy, title: 'No idea needed — get an original pitch', onclick: () => brainstorm({ surprise: true }) }, '🎲 Surprise me')),
    B?.busy ? h('p', { class: 'muted small', id: 'brainprog' }, brainProgress()) : null,
    r && !B.busy ? h('div', { class: 'brainresult' },
      h('h3', {}, r.title || 'Your story'), r.genre ? h('div', { class: 'muted small' }, r.genre) : null,
      r.premise ? h('p', {}, h('strong', {}, 'Synopsis: '), r.premise) : null,
      r.storyline.length ? h('details', { class: 'beats', open: true }, h('summary', {}, 'Storyline'), h('ol', {}, ...r.storyline.map((x) => h('li', {}, x)))) : null,
      r.opening ? h('p', { class: 'muted small' }, h('strong', {}, 'Opens: '), r.opening) : null,
      r.protagonist.name || r.protagonist.backstory ? h('p', { class: 'muted small' }, h('strong', {}, 'You: '), [r.protagonist.name, r.protagonist.backstory].filter(Boolean).join(' — ')) : null,
      h('h3', {}, 'Characters'),
      h('p', { class: 'muted small' }, 'Tick who to include. ', h('strong', {}, 'In scene'), ' = they’re there when the story starts.'),
      ...r.characters.map((c) => h('div', { class: `brainchar${B.picked.includes(c.name) ? '' : ' off'}` },
        h('div', { class: 'row' },
          h('label', { class: 'grow' }, h('input', { type: 'checkbox', checked: B.picked.includes(c.name), onchange: () => toggle(B.picked, c.name) }),
            ' ', h('strong', {}, c.name), c.age ? h('span', { class: 'muted small' }, ` · ${c.age}`) : null, c.role ? h('span', { class: 'muted small' }, ` · ${c.role}`) : null),
          h('label', { class: 'muted small' }, h('input', { type: 'checkbox', checked: B.opening.includes(c.name), disabled: !B.picked.includes(c.name), onchange: () => toggle(B.opening, c.name) }), ' In scene')),
        c.pending ? h('div', { class: 'muted small' }, '✦ writing their profile…') : null,
        h('div', { class: 'muted small' }, B.open === c.name ? c.text : `${c.text.slice(0, 140)}${c.text.length > 140 ? '…' : ''}`),
        B.open === c.name ? [c.appearance ? h('div', { class: 'small' }, '👤 ', c.appearance) : null, c.imagePrompt ? h('div', { class: 'muted small' }, '🎨 ', c.imagePrompt) : null, c.speech ? h('div', { class: 'muted small quote' }, c.speech) : null,
          h('div', { class: 'muted small' }, statsText(c.stats))] : null,
        h('button', { class: 'ghost small', onclick: () => { B.open = B.open === c.name ? null : c.name; draw(); } }, B.open === c.name ? 'Less' : 'More'))),
      h('div', { class: 'row' },
        h('button', { class: 'grow primary', disabled: B.building || S.busy || (!B.picked.length && !r.premise), onclick: buildAll },
          B.building ? (B.details > 0 ? `✦ Writing profiles… ${B.details} left` : '✦ Building…') : '✓ Yes — build this story'),
        h('button', { class: 'ghost', disabled: !!B.busy, onclick: () => brainstorm({ surprise: !!B.seed }) }, '✗ Pitch me another')),
      h('p', { class: 'muted small' }, 'Build writes everything — full character profiles, the story world and your traits — and starts the story. Or put it in the form first to tweak it:'),
      h('div', { class: 'row' },
        h('button', { class: 'grow ghost', disabled: (!B.picked.length && !r.premise) || B.details > 0, onclick: useBrainstorm },
          B.details > 0 ? `✦ Writing profiles… ${B.details} left` : B.used ? '✓ Used — use again' : '✓ Use this story'),
        h('button', { class: 'ghost', disabled: B.details > 0, title: 'Keep the ticked characters, get new ones and a new storyline', onclick: () => brainstorm({ more: true }) }, '↻ Keep ticked, more')),
      B.used ? h('p', { class: 'muted small' }, 'The storyline is saved as an always-on World entry so the narrator follows it — edit or switch it off any time in World.') : null) : null);
}

// ---------- add characters (new story, import, or an existing story) ----------
const statsText = (st) => Object.entries(st || {}).map(([k, v]) => `${k} ${v}`).join(', ');
function parseStats(t) {
  const out = {};
  for (const part of String(t || '').split(/[,;\n]+/)) {
    const m = part.match(/^\s*([\p{L}][\p{L} _-]{0,30}?)\s*[:= ]\s*(-?\d+)\s*$/u);
    if (m) out[m[1].trim().toLowerCase().replace(/\s+/g, '_')] = Math.max(0, Math.min(10, Number(m[2])));
  }
  return out;
}
const castEntry = (c) => ({ name: c.name, kind: 'character', text: c.text || `${c.name}.`,
  keys: [...new Set([c.name, ...c.name.split(/\s+/).filter((w) => w.length > 2)])], stats: c.stats && Object.keys(c.stats).length ? c.stats : { ...DEFAULT_NPC_STATS },
  ...(c.imagePrompt ? { imagePrompt: c.imagePrompt } : {}), ...(c.appearance ? { appearance: c.appearance } : {}), ...(c.speech ? { speech: c.speech } : {}), ...(c.age ? { age: c.age } : {}), enabled: true, alwaysOn: false });
const castEntries = (where) => (S.casts?.[where] || []).map((c) => ({ ...castEntry(c), present: c.present !== false }));
function castFromPaste(text) {
  let found = [], n;
  try { n = normalizeImport(text); found = n.lore.filter((l) => l.kind === 'character'); } catch { /* maybe a single character, below */ }
  if (!found.length) { // a single character object: { "name": …, "summary": … }
    const one = lenientParse(text);
    if (one && typeof one === 'object' && !Array.isArray(one) && (one.name || one.displayName)) {
      n = normalizeImport(JSON.stringify({ characters: [one] }));
      found = n.lore.filter((l) => l.kind === 'character');
    }
  }
  return found.map((l) => ({ name: l.name, text: l.text, imagePrompt: l.imagePrompt, speech: l.speech, stats: l.stats, age: l.age }));
}
function castBuilder(where, { onSave } = {}) {
  S.casts ||= {};
  const list = where === 'story' ? null : (S.casts[where] ||= []);
  const f = S.castForm?.where === where ? S.castForm : null;
  const rows = (list || []).map((c, i) => h('div', { class: 'castrow' },
    h('span', { class: 'avatar empty' }, c.name[0]),
    h('div', { class: 'grow' }, h('strong', {}, c.name), c.present === false ? h('span', { class: 'muted small' }, ' · joins later') : null, h('div', { class: 'muted small' }, `${(c.text || '').slice(0, 90)}${(c.text || '').length > 90 ? '…' : ''}`)),
    h('button', { class: 'ghost small', 'aria-label': `Edit ${c.name}`, onclick: () => { S.castForm = { where, edit: i, key: `${where}:${i}:${Date.now()}` }; draw(); } }, '✎'),
    h('button', { class: 'ghost small', 'aria-label': `Remove ${c.name}`, onclick: () => { list.splice(i, 1); if (S.castForm?.where === where) S.castForm = null; draw(); } }, '✕')));
  if (!f) return h('div', { class: 'castbuilder' }, ...rows,
    h('button', { class: 'ghost full', onclick: () => { S.castForm = { where, edit: null, key: `${where}:new:${Date.now()}` }; draw(); } }, '+ Add a character'));
  const cur = f.edit != null && list ? list[f.edit] || {} : (f.prefill || {});
  const k = f.key;
  const close = () => { S.castForm = null; draw(); };
  const save = async () => {
    const name = val('nc_name').trim().replace(/\s+/g, ' ').slice(0, 80);
    if (!name) return fail('Give the character a name.');
    const age = val('nc_age') === '' ? undefined : Math.max(1, Math.min(999, Math.round(Number(val('nc_age')))));
    const c = { name, age, text: val('nc_text').trim(), appearance: val('nc_appear').trim() || undefined, imagePrompt: val('nc_look').trim() || undefined, speech: val('nc_speech').trim() || undefined, stats: parseStats(val('nc_stats')) };
    try {
      if (where === 'story') {
        const intro = document.getElementById('nc_intro')?.checked;
        await onSave(c, document.getElementById('nc_here')?.checked || intro);
        if (f.fromFace) await dropFace(f.fromFace.msgId, f.fromFace.face).catch(() => {});
        if (intro) { S.castForm = null; S.sheet = null; S.error = ''; bringIn([c.name]); return; }
      } else if (f.edit != null) list[f.edit] = c;
      else if (list.some((x) => x.name.toLowerCase() === name.toLowerCase())) return fail(`${name} is already on the list.`);
      else list.push(c);
      S.error = ''; close();
    } catch (err) { fail(err); }
  };
  const fillIn = async (btn) => {
    const name = val('nc_name').trim();
    if (!name) return fail('Type a name first (and a rough idea of who they are, if you like).');
    btn.disabled = true; btn.textContent = '✦ Writing their profile…';
    try {
      const res = await aiFetch('/api/profile', { method: 'POST', headers: authHeaders(), body: JSON.stringify({
        name, idea: [val('nc_text').trim(), val('nc_appear').trim() && `Looks: ${val('nc_appear').trim()}`].filter(Boolean).join('\n'), age: val('nc_age') || undefined, look: val('nc_look').trim() || undefined,
        genre: S.char?.genre || val('cgenre') || val('impgenre'), protagonist: S.char?.name || val('cname') || val('impname'),
        cast: (S.char ? npcs() : list || []).map((c) => ({ name: c.name, summary: (c.text || '').slice(0, 160) })),
        recent: S.char ? S.messages.filter((m) => m.role === 'narrator').slice(-2).map((m) => m.text).join('\n\n') : '' }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error((j.error || `Error ${res.status}`) + (j.detail ? ` — ${j.detail}` : ''));
      const set = (id, v, onlyIfEmpty = false) => { const el = document.getElementById(id); if (el && v != null && v !== '' && !(onlyIfEmpty && el.value)) el.value = v; };
      set('nc_text', j.summary); set('nc_appear', j.appearance, true); set('nc_look', j.imagePrompt, true); set('nc_speech', j.speech); set('nc_stats', statsText(j.stats)); set('nc_age', j.age, true);
      S.error = ''; S.notice = 'Here’s a profile — change anything you like, then tap Add.'; syncToast();
    } catch (err) { fail(err); }
    btn.disabled = false; btn.textContent = '✦ Fill in the rest';
  };
  const fromPaste = async () => {
    try {
      const found = castFromPaste(val('nc_paste'));
      if (!found.length) return fail('No characters found in what you pasted.');
      if (where === 'story') { for (const c of found) await onSave(c, document.getElementById('nc_here')?.checked); }
      else for (const c of found) if (!list.some((x) => x.name.toLowerCase() === c.name.toLowerCase())) list.push(c);
      S.notice = `Added ${found.map((c) => c.name.split(/\s+/)[0]).join(', ')}.`; S.error = ''; close();
    } catch (err) { fail(err); }
  };
  return h('div', { class: 'castbuilder' }, ...rows,
    h('div', { class: 'subform castform' },
      h('div', { class: 'row' }, h('input', { id: 'nc_name', keep: k, class: 'grow', placeholder: f.prefill?.label ? `A name for ${f.prefill.label}` : 'Name (e.g. Mindy Knowles)', value: cur.name || '' }),
        h('input', { id: 'nc_age', keep: k, type: 'number', min: 1, max: 999, class: 'num', placeholder: 'Age', value: cur.age ?? '' })),
      h('textarea', { id: 'nc_text', keep: k, rows: 3, placeholder: 'Who they are — personality, history with you, what they want', value: cur.text && cur.text !== `${cur.name}.` ? cur.text : '' }),
      h('textarea', { id: 'nc_appear', keep: k, rows: 2, placeholder: 'What they look like — face, hair, build, how they dress (filled in for you if left empty)', value: cur.appearance || '' }),
      h('input', { id: 'nc_look', keep: k, placeholder: 'Their look, for pictures (e.g. 1girl, blonde ponytail, pink t-shirt)', value: cur.imagePrompt || '' }),
      h('textarea', { id: 'nc_speech', keep: k, rows: 2, placeholder: 'How they talk — a few sample lines (optional)', value: cur.speech || '' }),
      h('input', { id: 'nc_stats', keep: k, placeholder: 'Starting feelings (optional): trust 6, affection 4, hostility 1', value: statsText(cur.stats) }),
      h('button', { class: 'ghost small', onclick: (ev) => fillIn(ev.currentTarget) }, '✦ Fill in the rest'),
      h('p', { class: 'muted small' }, 'Type a name and a rough idea, then let the AI write their profile, look, stats and how they talk. You can edit everything.'),
      where === 'story' ? [
        h('label', { class: 'muted small block' }, h('input', { type: 'checkbox', id: 'nc_here', keep: k, checked: f.prefill ? f.prefill.here !== false : true }), 'They’re in the scene right now'),
        h('label', { class: 'muted small block' }, h('input', { type: 'checkbox', id: 'nc_intro', keep: k, checked: !!S.messages.length && !f.prefill }), '✦ Have the narrator bring them into the story now')] : null,
      h('details', { class: 'paste' }, h('summary', { class: 'muted small' }, '📋 Or paste characters (JSON or a block from a chat)'),
        h('textarea', { id: 'nc_paste', keep: k, rows: 4, placeholder: '{ "name": "…", "summary": "…", "image_prompt": "…", "stats": { "trust": 5 } }\n— or several: { "characters": { "Name": { … } } }' }),
        h('button', { class: 'ghost small', onclick: fromPaste }, 'Add from paste')),
      h('div', { class: 'row' }, h('button', { onclick: save }, f.edit != null ? 'Save' : 'Add'), h('button', { class: 'ghost', onclick: close }, 'Cancel'))));
}

function traitForm(onAdd) {
  const id = Math.random().toString(36).slice(2);
  const add = () => {
    const name = val(`tn${id}`).trim();
    if (!name) return;
    onAdd({
      name: name.slice(0, 40),
      description: val(`td${id}`).trim().slice(0, 200),
      keywords: val(`tk${id}`).split(',').map((s) => s.trim().toLowerCase()).filter(Boolean).slice(0, 20),
      value: Math.max(0, Math.min(20, parseInt(val(`tv${id}`), 10) || 10)),
    });
    ['tn', 'td', 'tk'].forEach((p) => { document.getElementById(p + id).value = ''; });
  };
  return h('div', { class: 'subform' },
    h('input', { id: `tn${id}`, placeholder: 'Trait name (e.g. Greed, Faith, Paranoia)' }),
    h('input', { id: `td${id}`, placeholder: 'What it means (optional)' }),
    h('input', { id: `tk${id}`, placeholder: 'Keywords that raise it, comma-separated (optional)' }),
    h('div', { class: 'row' },
      h('label', { class: 'muted' }, 'Start ', h('input', { id: `tv${id}`, type: 'number', min: 0, max: 20, value: 10, class: 'num' })),
      h('button', { class: 'ghost', onclick: add }, '+ Add trait')));
}

async function openCharacter(c) {
  S.importPreview = null;
  if (S.char?.id !== c.id && !S.keepIntro) S.pendingIntro = [];
  S.keepIntro = false;
  S.busy = true; S.unsaved = null; S.char = { ...c }; S.tab = 'story'; S.editing = null; S.error = ''; draw();
  setTimeout(() => { if (S.char?.id === c.id) hurryTexts(8000); }, 5000); // texts still waiting for an answer from last time
  if (!resumeAnimJobs.done) { resumeAnimJobs.done = true; setTimeout(resumeAnimJobs, 1500); }
  setTimeout(() => maybeLateText().catch(() => {}), 15000);
  try {
    const q = (t) => S.sb.from(t).select('*').eq('character_id', c.id).order('created_at');
    // these grow with the story, past what one request returns
    const every = (t, cols = '*') => loadAll((from, to) => S.sb.from(t).select(cols, { count: 'exact' }).eq('character_id', c.id).order('created_at').order('id').range(from, to));
    const [t, m, d, l, im] = await Promise.all([q('traits'), every('messages'), every('decisions'), q('lore_entries'), every('images', 'id,kind,message_id,created_at')]);
    for (const r of [t, l]) if (r.error) throw r.error;
    S.traits = t.data;
    S.char.backstory = await safeDecrypt(c.backstory_ct, c.backstory_iv);
    S.char.memory = await safeDecrypt(c.memory_ct, c.memory_iv);
    S.char.authorsNote = await safeDecrypt(c.authors_note_ct, c.authors_note_iv);
    S.char.appearance = await safeDecrypt(c.appearance_ct, c.appearance_iv);
    S.messages = await Promise.all(m.map(async (r) => ({ ...r, meta: r.roll || {}, text: r.role === 'narrator' ? cleanPassage(await safeDecrypt(r.ciphertext, r.iv)) : await safeDecrypt(r.ciphertext, r.iv) })));
    S.decisions = await Promise.all(d.map(async (r) => ({ ...r, summary: await safeDecrypt(r.summary_ct, r.summary_iv) })));
    S.lore = (await Promise.all(l.data.map(async (r) => ({ id: r.id, ...(await unseal(r.data_ct, r.data_iv)) })))).filter((x) => x.name !== undefined);
    S.images = im.map((r) => ({ id: r.id, kind: r.kind, message_id: r.message_id, url: null }));
    S.unsaved = await keptTurn(c.id); // a passage that couldn't be saved last time
    const first = [...S.images.filter((i) => i.kind === 'portrait'), ...S.images.filter((i) => i.kind === 'scene').slice(-4)];
    // the words come first; pictures fill in behind them (and one unreadable picture never stops the story opening)
    for (const p of first) ensureImage(p).then(() => { clearTimeout(lazyDraw); lazyDraw = setTimeout(draw, 60); }).catch(() => {});
  } catch (e) { S.char = null; return fail(e); }
  S.busy = false; S.scrollEnd = true; S.recap = null; draw();
  { const last = S.messages.filter((m) => m.role === 'narrator').at(-1); if (last && Date.now() - new Date(last.created_at).getTime() > 6 * 3600e3) recapNow().catch(() => {}); }
  loadMoment();
  fillAges().then((f) => { if (f.length) draw(); }).catch(() => {});
  setTimeout(() => backfillLooks().catch(() => {}), 1500);
  // natural voices already on this phone: warm them up quietly so the first read-aloud starts quickly
  try { if (settings.ttsEngine === 'kokoro' && localStorage.getItem('ff_kokoro_ok') === '1') setTimeout(() => kokoroReady().catch(() => {}), 4000); } catch {}
}

// ---------- game shell ----------
function drawGame() {
  const tabs = [['story', 'Story'], ['character', 'Character'], ['world', 'World'], ['journal', 'Journal']];
  render(h('div', { class: 'wrap' },
    h('header', { class: 'top compact' },
      h('button', { class: 'ghost small', 'aria-label': 'All stories', onclick: () => { stopReading(); S.moment = null; ambience(); document.body.classList.remove('inmoment'); S.char = null; S.selected = null; loadCharacters(); } }, '←'),
      h('h1', {}, S.char.name),
      refreshBtn(),
      h('button', { class: 'ghost small', 'aria-label': 'Settings', onclick: () => { S.sheet = 'settings'; draw(); } }, '⚙')),
    h('nav', { class: 'tabs' }, ...tabs.map(([k, label]) =>
      h('button', { class: S.tab === k ? 'on' : '', onclick: () => { if (k === 'story' && S.tab !== 'story') S.scrollEnd = true; S.tab = k; S.editing = null; S.selected = null; draw(); if (k === 'character' && (!S.anlas || Date.now() - S.anlas.at > 60000)) fetchAnlas(); } }, label))),
    errorBox(),
    { story: drawStory, character: drawCharacter, world: drawWorld, journal: drawJournal }[S.tab]()));
  if (S.tab === 'story' && !S.editing && S.scrollEnd) { S.scrollEnd = false; scrollToEnd(); }
}
const scrollToEnd = () => requestAnimationFrame(() => {
  const sc = document.getElementById('scroller');
  if (sc) sc.scrollTop = sc.scrollHeight; else window.scrollTo({ top: document.body.scrollHeight });
});
// Size the story screen to the *visible* viewport (iOS keyboard, Safari toolbars)
// iOS: when the keyboard opens, Safari shrinks the visible area AND scrolls the page. The story screen is pinned
// to the visible area (height + offset), so the text box always sits just above the keyboard.
let vvRaf = 0, lastW = window.innerWidth, rotTimers = [];
function syncViewport() {
  cancelAnimationFrame(vvRaf);
  vvRaf = requestAnimationFrame(() => {
    const vv = window.visualViewport;
    const root = document.documentElement.style;
    // Zoomed in (pinch, or iOS leaving the page zoomed after a rotation): size to the layout viewport, not the zoomed view.
    const zoomed = vv && vv.scale > 1.05;
    const hgt = !vv || zoomed ? window.innerHeight : vv.height;
    root.setProperty('--vvh', `${Math.round(Math.min(hgt, window.innerHeight || hgt))}px`);
    root.setProperty('--vvtop', `${Math.round(vv && !zoomed ? Math.max(0, vv.offsetTop) : 0)}px`);
    if (document.body.classList.contains('storymode') && (window.scrollX || window.scrollY) && !zoomed) window.scrollTo(0, 0);
    const sc = document.getElementById('scroller');
    if (sc && !S.live && sc.dataset.atEnd !== '0' && document.activeElement?.id === 'action') sc.scrollTop = sc.scrollHeight; // keep the latest line visible as the keyboard opens
    if (S.sheet?.type === 'phone') stickThread();
  });
}
// Rotation: phones report the new size late and in several steps (and iOS sometimes skips the last resize event),
// so measure again a few times until it settles, and ignore the scroll events the re-layout causes.
function onRotate() {
  S.readingAt = Date.now() + 1200;
  if (document.activeElement?.blur && !['action', 'phonemsg'].includes(document.activeElement.id)) document.activeElement.blur();
  rotTimers.forEach(clearTimeout);
  rotTimers = [0, 120, 300, 600, 1000, 1600].map((ms) => setTimeout(syncViewport, ms));
}
// while you type in the story's box, the body gets .typing (pure CSS, no redraw): the moment panel folds into a pill
document.addEventListener('focusin', (e) => { if (e.target?.id === 'action') document.body.classList.add('typing'); });
document.addEventListener('focusout', (e) => { if (e.target?.id === 'action') document.body.classList.remove('typing'); });
window.visualViewport?.addEventListener('resize', syncViewport);
window.visualViewport?.addEventListener('scroll', syncViewport);
window.addEventListener('resize', () => { if (window.innerWidth !== lastW) { lastW = window.innerWidth; onRotate(); } else syncViewport(); });
window.addEventListener('orientationchange', onRotate);
screen.orientation?.addEventListener?.('change', onRotate);
window.addEventListener('pageshow', onRotate);
syncViewport();

const traitBar = (t) => h('div', { class: 'tbar', title: `${t.name}: ${t.value} of 20` }, h('span', {}, t.name),
  h('div', { class: 'meter' }, h('div', { class: 'fill', style: `width:${(t.value / 20) * 100}%` })), h('b', {}, t.value));
function face(name, cls = 'avatar') {
  const url = name === S.char?.name ? currentPortrait()?.url : S.lore.find((l) => l.name === name)?.portrait;
  return url ? h('img', { class: cls, src: url, alt: '' }) : h('span', { class: `${cls} empty`, 'aria-hidden': 'true' }, String(name || '?')[0]);
}
function openCard(name) {
  if (name === S.char?.name) { S.sheet = null; S.tab = 'character'; draw(); return; }
  S.sheet = { type: 'npc', name }; draw();
}
// Changes grouped by who they happened to, each with that person's face: "🙂 You  Charisma +1   🙂 Bianca  hostility −1"
function changeChips(changes) {
  const entries = Object.entries(changes || {}).filter(([, v]) => v);
  if (!entries.length) return null;
  const groups = new Map();
  for (const [k, v] of entries) {
    const [who, stat] = k.includes(' · ') ? k.split(' · ') : [S.char.name, k];
    if (!groups.has(who)) groups.set(who, []);
    groups.get(who).push([stat, v]);
  }
  return h('div', { class: 'changes' }, ...[...groups].map(([who, list]) =>
    h('button', { class: 'cgroup', title: who, onclick: (ev) => { ev.stopPropagation(); openCard(who); } },
      face(who), h('span', { class: 'cname' }, who === S.char.name ? 'You' : who.split(/\s+/)[0]),
      ...list.map(([stat, v]) => h('span', { class: `chip ${v > 0 ? 'up' : 'down'}` }, `${stat.replace(/_/g, ' ')} ${v > 0 ? '+' : '−'}${Math.abs(v)}`)))));
}
const chipsFor = (changes) => Object.keys(changes || {}).length ? h('div', { class: 'chips' },
  ...Object.entries(changes).map(([n, v]) => h('span', { class: `chip ${v > 0 ? 'up' : 'down'}` }, `${n} ${v > 0 ? '+' : ''}${v}`))) : null;
const rollLine = (r) => r ? `🎲 ${r.surprise ? 'Fate steps in — ' : ''}${r.trait || 'Unskilled'} check: ${r.d20} ${r.modifier >= 0 ? '+' : '−'} ${Math.abs(r.modifier)} = ${r.total} vs DC ${r.dc} — ${r.outcome}` : '';
const outcomeClass = (o) => String(o || '').replace(/\s/g, '-');

// ---------- story ----------
const lastMsg = () => S.messages.at(-1);
const pendingRoll = () => { const m = lastMsg(); return m?.role === 'narrator' && m.meta?.rollRequest ? m.meta.rollRequest : null; };
const knownCharacters = () => {
  const order = (n) => (S.lore.find((l) => l.name === n)?.present ? 0 : 1);
  return knownCharactersRaw().sort((a, b) => order(a) - order(b) || a.localeCompare(b));
};
const knownCharactersRaw = () => {
  const names = new Set(S.lore.filter((l) => l.kind === 'character' && l.enabled !== false).map((l) => l.name));
  for (const m of S.messages) if (m.meta?.talkTo) names.add(m.meta.talkTo);
  return [...names].sort();
};

const avoidOpts = () => ({ god: settings.avoidGod, words: settings.avoidWords });
const scrub = (t) => scrubWords(t, avoidOpts());
function liveText(raw) {
  return dropTags(noThink(raw), { live: true }).replace(/[ \t]*\n\s*/g, '\n\n').trimStart().replace(/[\s\S]*/, (t) => scrub(t));
}

// ---- smooth streaming ----
// Text from the network arrives in bursts. We reveal it at a steady pace (catching up faster when far behind),
// and nudge the page only as far as needed to keep the newest line above the message box.
// If the reader scrolls up, we stop following until they come back down.
const nearBottom = () => {
  const sc = document.getElementById('scroller');
  return sc ? sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 120
    : window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 160;
};
// Scrolling while the narrator writes (NovelAI-style):
//  'anchor' — glide down only until the start of the new passage reaches the top of the screen, then stay put;
//  'end'    — the reader tapped "↓ Newest": follow the last line;
//  any touch / wheel / drag by the reader stops all automatic scrolling for this passage.
const Stream = { shown: 0, mode: 'anchor', user: false, raf: 0, waiters: [], below: false };
function followText() { /* kept for callers */ }
function onUserScroll() { if (S.live) syncJumpButton(); }
function userTookOver() {
  if (!S.live || Stream.user) return;
  Stream.user = true; Stream.mode = 'off'; syncJumpButton();
}
function syncJumpButton() {
  let b = document.getElementById('jumpdown');
  const sc = document.getElementById('scroller');
  const below = !!(S.live && sc && sc.scrollHeight - sc.clientHeight - sc.scrollTop > 60 && Stream.mode !== 'end');
  if (below) {
    if (!b) {
      b = h('button', { id: 'jumpdown', class: 'jumpdown', onclick: () => { Stream.user = false; Stream.mode = 'end'; syncJumpButton(); } }, '↓ Newest');
      b.style.bottom = `${(document.querySelector('.dock')?.offsetHeight || 120) + 12}px`;
      document.body.append(b);
    }
  } else b?.remove();
}
function anchorTop(sc) {
  const live = document.getElementById('liveseg');
  if (!live) return Infinity;
  const prev = live.previousElementSibling;
  const el = prev && prev.classList.contains('player') ? prev : live;
  return el.getBoundingClientRect().top - sc.getBoundingClientRect().top + sc.scrollTop - 10;
}
function keepInView(force) {
  const sc = document.getElementById('scroller');
  if (!sc || Stream.user || Stream.mode === 'off') return;
  const max = sc.scrollHeight - sc.clientHeight;
  const target = Stream.mode === 'end' ? max : Math.min(max, anchorTop(sc));
  const gap = target - sc.scrollTop;
  if (gap > 0.5) sc.scrollTop += force ? gap : Math.max(1, Math.ceil(gap * 0.25)); // glide, never jump; never scroll up
}
function watchReader(sc) {
  if (!sc || sc.dataset.watched) return;
  sc.dataset.watched = '1';
  for (const ev of ['touchstart', 'wheel', 'mousedown', 'keydown']) sc.addEventListener(ev, userTookOver, { passive: true });
}
function revealLoop() {
  Stream.raf = 0;
  if (!S.live) return;
  if (Stream.rawSeen !== S.live.raw) { Stream.rawSeen = S.live.raw; Stream.target = liveText(S.live.raw); Stream.st = liveScene(S.live.raw); }
  const st = Stream.st;
  if (st !== (Stream.scene ?? null)) { Stream.scene = st; document.getElementById('livehead')?.replaceChildren(...liveHead()); }
  const target = Stream.target;
  const backlog = target.length - Stream.shown;
  if (backlog > 0) {
    Stream.shown += Math.max(1, Math.ceil(backlog / 14)); // ~quarter second to catch up, never a jump
    const el = document.getElementById('live');
    if (el) {
      const next = target.slice(0, Stream.shown);
      let node = el.firstChild;
      if (!node || node.nodeType !== 3) { el.textContent = ''; node = el.appendChild(document.createTextNode('')); }
      if (next.startsWith(node.data)) node.appendData(next.slice(node.data.length)); else node.data = next;
    }
  } else if (backlog < 0) Stream.shown = target.length; // a marker was stripped
  keepInView(false);
  if ((Stream.shown & 15) === 0 || backlog <= 0) syncJumpButton();
  if (Stream.shown >= target.length && Stream.waiters.length) Stream.waiters.splice(0).forEach((f) => f());
  Stream.raf = requestAnimationFrame(revealLoop);
}
function startStream() {
  Stream.shown = 0; Stream.scene = null; Stream.mode = 'anchor'; Stream.user = false; Stream.waiters = [];
  watchReader(document.getElementById('scroller'));
  cancelAnimationFrame(Stream.raf); Stream.raf = requestAnimationFrame(revealLoop);
}
// resolves once everything received has been shown (capped so a slow device never blocks saving)
const revealFinished = () => new Promise((res) => { Stream.waiters.push(res); setTimeout(res, 1500); });
function stopStream() { cancelAnimationFrame(Stream.raf); Stream.raf = 0; Stream.waiters.splice(0).forEach((f) => f()); document.getElementById('jumpdown')?.remove(); }

function sceneBreak(title, first) {
  return h('div', { class: `scenebreak${first ? ' first' : ''}`, role: 'heading', 'aria-level': '2' }, h('span', { class: 'orn' }, '✦'), h('span', {}, title), h('span', { class: 'orn' }, '✦'));
}
const liveScene = (raw) => { const m = String(raw || '').match(/\[\[\s*SCENE\s*:\s*([^\]|]*)/i); return m && /\]\]|\|/.test(String(raw).slice(m.index)) ? m[1].trim() : null; };
function liveHead() {
  const t = liveScene(S.live?.raw);
  return [t ? sceneBreak(t) : null,S.live?.roll ? h('div', { class: `roll ${outcomeClass(S.live.roll.outcome)}`, id: 'liveroll' }, '🎲 Rolling…') : null,
    S.live?.event ? h('div', { class: `event${/^\p{Extended_Pictographic}/u.test(S.live.event) ? ' bonus' : ''}` }, evLabel(S.live.event)) : null].filter(Boolean);
}

function editorFor(m) {
  return [h('textarea', { id: 'edit', rows: Math.min(16, Math.max(3, Math.ceil(m.text.length / 45))), value: m.text }),
    h('div', { class: 'row' }, h('button', { onclick: () => saveEdit(m) }, 'Save'),
      h('button', { class: 'ghost', onclick: () => { S.editing = null; draw(); } }, 'Cancel'),
      h('button', { class: 'ghost danger', onclick: () => deleteMessage(m) }, 'Delete'))];
}

// Tap a passage to show its tools; the last passage gets a small ⋯ so they're easy to find.
function selectable(m, node) {
  node.addEventListener('click', (e) => {
    if (S.busy || S.editing || e.target.closest('button,textarea,input,a,select,figure')) return;
    S.selected = S.selected === m.id ? null : m.id; draw();
  });
  if (S.selected === m.id) node.classList.add('selected');
  if (m.id) node.dataset.mid = m.id;
  return node;
}
function passageTools(m, isLast, extra = []) {
  if (S.busy) return null;
  if (S.selected !== m.id) return isLast ? h('div', { class: 'tools' }, h('button', { class: 'tool more', 'aria-label': 'Passage options', onclick: () => { S.selected = m.id; draw(); } }, '⋯')) : null;
  return h('div', { class: 'tools open' }, ...extra,
    h('button', { class: 'tool', onclick: () => { S.editing = m.id; draw(); } }, '✎ Edit'),
    h('button', { class: 'tool', onclick: () => branchFrom(m) }, '⑂ Branch from here'),
    !isLast ? h('button', { class: 'tool', onclick: () => rewindTo(m) }, '⏮ Rewind to here') : null,
    isLast && m.role === 'narrator' ? h('button', { class: 'tool', onclick: () => retryLast() }, '↻ Retry') : null,
    isLast ? h('button', { class: 'tool', onclick: () => undoLast() }, '⌫ Undo') : null,
    isLast && redoTop() ? h('button', { class: 'tool', onclick: () => redoLast() }, '↷ Redo') : null);
}

// everything a finished passage shows, in one line of text: the same line means the same passage, so it's left alone
function passageKey(m, pics, dec, ctx) {
  const x = m.meta || {}, faces = dec || x.cast ? ctx.faces : 0;
  return JSON.stringify([m.text, x.kind, x.scene?.title, x.dream, x.dreamOf, x.roll, x.event, x.cancelled, x.selfies, x.selfieFrom, x.cast, dec?.trait_changes, faces, ctx.look,
    pics.length || x.selfieFrom ? !!S.painting : 0,
    pics.map((p) => [p.id, !!p.url, !!p.broken, S.picTools === p.id, ctx.veil && !(S.revealed || new Set()).has(p.id), clipState(p.id, ctx.anims, ctx.clipPrefs), !!animJobs[p.id], ctx.bubs[p.id] || 0]),
    (ctx.newFaces[m.id] || []).filter((f) => !ctx.names.has(String(f.name || '').toLowerCase()))]);
}
function drawStory() {
  const onScreen = document.getElementById('scroller'); // where the reader is, before anything changes
  if (onScreen) Page.keep = { top: onScreen.scrollTop, atEnd: onScreen.scrollTop + onScreen.clientHeight >= onScreen.scrollHeight - 40 };
  if (!Page.doc || Page.char !== S.char.id) { Page.doc = h('div', { class: 'doc' }); Page.char = S.char.id; Page.seen = new Map(); Page.keep = null; }
  const doc = { list: [], append(...n) { this.list.push(...n); } };
  const decs = new Map(S.decisions.map((d) => [d.message_id, d])), picsOf = new Map();
  for (const im of S.images) if (im.message_id) picsOf.set(im.message_id, [...(picsOf.get(im.message_id) || []), im]);
  const decisionFor = (id) => decs.get(id);
  const lastTold = S.messages.findLast ? S.messages.findLast((x) => x.role === 'narrator') : [...S.messages].reverse().find((x) => x.role === 'narrator');
  const firstTold = S.messages.findIndex((x) => x.role === 'narrator');
  const ctx = { faces: [currentPortrait()?.url, ...S.lore.map((l) => l.portrait)].map((u) => (u ? `${u.length}${u.slice(-12)}` : '')).join('|'),
    look: [settings.paragraphs, settings.avoidGod, settings.avoidWords, settings.bubbles, S.char.name].join('|'), veil: spice().art, anims: animIds(), clipPrefs: clipPrefs(), bubs: bubbleStore(),
    newFaces: chronicle()?.faces || {}, names: new Set(S.lore.map((l) => String(l.name).toLowerCase())) };
  const seen = new Map(), all = doc.append.bind(doc);
  S.messages.forEach((m, i) => {
    const isLast = i === S.messages.length - 1;
    // a finished passage nobody is touching: reuse it exactly as it stands
    const still = m.id && !isLast && m !== lastTold && S.editing !== m.id && S.selected !== m.id && S.paintingFor !== m.id;
    const mine = picsOf.get(m.id) || [], key = still ? `${i === firstTold}${passageKey(m, mine, decs.get(m.id), ctx)}` : null, hit = still && Page.seen.get(m.id);
    if (hit && hit.m === m && hit.key === key && hit.pics.length === mine.length && hit.pics.every((p, k) => p === mine[k])) { all(...hit.nodes); seen.set(m.id, hit); return; }
    const from = doc.list.length;
    drawPassage(m, i, isLast, mine);
    if (still) seen.set(m.id, { m, key, pics: mine, nodes: doc.list.slice(from) });
  });
  Page.seen = seen;
  function drawPassage(m, i, isLast, pics) {
    const editing = S.editing === m.id;
    if (m.role === 'player' && m.meta?.kind !== 'story') {
      doc.append(selectable(m, h('div', { class: 'seg player' },
        editing ? editorFor(m) : m.text,
        !editing ? passageTools(m, isLast) : null)));
      return;
    }
    if (m.meta?.kind === 'story') { // text the player wrote into the story
      doc.append(selectable(m, h('div', { class: 'seg narrator mine' },
        editing ? editorFor(m) : h('div', { class: 'prose' }, displayText(m.text, true)),
        !editing ? passageTools(m, isLast, [h('span', { class: 'muted small' }, '✍ your text')]) : null)));
      return;
    }
    const dec = decisionFor(m.id);
    if (m.meta?.scene?.title) doc.append(sceneBreak(m.meta.scene.title, i === 0 || i === firstTold));
    if (m.meta?.dream) doc.append(sceneBreak(m.meta.dreamOf ? `A dream of ${m.meta.dreamOf.split(/\s+/)[0]}` : 'A dream'));
    doc.append(selectable(m, h('div', { class: `seg narrator${m.meta?.dream ? ' dream' : ''}` },
      m.meta?.roll ? h('div', { class: `roll ${outcomeClass(m.meta.roll.outcome)}` }, rollLine(m.meta.roll),
        m.meta.roll.reason ? h('div', { class: 'muted small' }, m.meta.roll.reason) : null) : null,
      m.meta?.event ? h('div', { class: `event${/^\p{Extended_Pictographic}/u.test(m.meta.event) ? ' bonus' : ''}` }, evLabel(m.meta.event)) : null,
      editing ? editorFor(m) : h('div', { class: 'prose' }, displayText(named(m))),
      newFacesRow(m),
      // pictures go under the passage they show
      S.paintingFor === m.id ? h('div', { class: 'artph painting', role: 'status' }, h('span', { class: 'muted small' }, h('span', { class: 'spin' }, '🎨'), ' ', paintClock(true))) : null,
      ...pics.map((p) => !p.url ? lazyPic(p) : h('figure', { class: `artwrap${spice().art && !(S.revealed || new Set()).has(p.id) ? ' veiled' : ''}`,
        onclick: (ev) => { if (!ev.currentTarget.classList.contains('veiled')) return; ev.stopPropagation(); (S.revealed ||= new Set()).add(p.id); ev.currentTarget.classList.remove('veiled'); ev.currentTarget.querySelectorAll('video.moving').forEach(playClip); } },
        h('div', { class: 'artframe' },
          h('img', { class: 'art', src: p.url, decoding: 'async', style: p.ar ? `aspect-ratio:${p.ar}` : null, alt: m.meta?.selfies?.[p.id] ? `Selfie from ${m.meta.selfies[p.id]}` : 'Scene illustration',
            onclick: (ev) => {
              if (ev.currentTarget.closest('.veiled')) return;
              ev.stopPropagation();
              if (m.meta?.selfies?.[p.id]) { S.lightbox = { url: p.url, caption: `📸 ${m.meta.selfies[p.id]}` }; draw(); return; }
              S.picTools = S.picTools === p.id ? null : p.id; draw();
            } }),
          clipLayer(p),
          !m.meta?.selfies?.[p.id] ? bubbleLayer(m, p) : null,
          !m.meta?.selfies?.[p.id] ? h('button', { class: `picpill${S.picTools === p.id ? ' on' : ''}`, 'aria-label': 'Picture options', title: 'Picture options',
            onclick: (ev) => { ev.stopPropagation(); if (ev.currentTarget.closest('.veiled')) return; S.picTools = S.picTools === p.id ? null : p.id; draw(); } }, S.picTools === p.id ? '×' : '⋯') : null),
        m.meta?.selfies?.[p.id] ? h('figcaption', { class: 'muted small' }, `📸 Selfie from ${m.meta.selfies[p.id]}`) : null,
        // quiet action tray: appears on tap so artwork stays clean and cinematic
        !m.meta?.selfies?.[p.id] && (S.picTools === p.id || animJobs[p.id]) ? h('div', { class: 'pictools' },
          h('button', { class: 'tool', disabled: !!S.painting, title: 'Paint a new version of this picture',
            onclick: (ev) => { ev.stopPropagation(); S.picTools = null; pictureScene(m, { replaceId: p.id, quiet: true }); } }, S.paintingFor === m.id ? '⏳' : '↻'),
          h('button', { class: 'tool', disabled: !!S.painting, title: 'Say what to change — “make it night”, “she’s laughing”, “closer”',
            onclick: (ev) => { ev.stopPropagation(); S.picTools = null; openQuickPic('edit', m, p); } }, '✏️ Edit'),
          h('button', { class: 'tool', disabled: !!S.painting, title: 'Redraw this picture with another model',
            onclick: (ev) => { ev.stopPropagation(); if (ev.currentTarget.closest('.veiled')) return; S.picTools = null; openRedraw(m, p); } }, '🎨 Model'),
          h('button', { class: `tool${hasAnim(p.id) || animJobs[p.id] ? ' on' : ''}`, title: 'Bring this picture to life (WaveSpeedAI)',
            onclick: (ev) => { ev.stopPropagation(); if (ev.currentTarget.closest('.veiled')) return; S.picTools = null; openAnimate(m, p); } }, animJobs[p.id] ? '✨ Animating…' : hasAnim(p.id) ? '✨ Clip' : '✨ Animate'),
          hasAnim(p.id) ? h('button', { class: `tool${clipMoves(p.id) ? ' on' : ''}`, title: clipMoves(p.id) ? 'Show the still picture' : 'Play the clip here', 'aria-label': clipMoves(p.id) ? 'Show the still picture' : 'Play the clip here',
            onclick: (ev) => { ev.stopPropagation(); toggleClip(p.id); } }, clipMoves(p.id) ? '⏸' : '▶') : null,
          hasSpeech(m) ? h('button', { class: `tool${bubblesOff(p.id) ? '' : ' on'}`, title: 'Show or hide speech bubbles on this picture',
            onclick: (ev) => { ev.stopPropagation(); toggleBubbles(p.id); } }, '💬') : null,
          h('button', { class: 'tool', 'aria-label': 'Full size', title: 'Full size', onclick: (ev) => { ev.stopPropagation(); if (ev.currentTarget.closest('.veiled')) return; S.picTools = null; S.lightbox = { url: p.url, caption: 'Scene', ...(hasAnim(p.id) && clipMoves(p.id) ? { clip: p.id } : {}),
            actions: [['✏️ Quick edit', () => openQuickPic('edit', m, p)], ['✨ Animate', () => { S.lightbox = null; openAnimate(m, p); }], ['🎨 Another model', () => openRedraw(m, p)], ['✎ Adjust the shot', () => { S.lightbox = null; illustrate(m, p.id); }], ['🗑 Delete', () => { S.lightbox = null; deleteImage(p.id); }]] }; draw(); } }, '⤢')) : null,
        S.selected === m.id && !S.busy && !S.painting ? h('div', { class: 'tools' },
          h('button', { class: 'tool', onclick: () => { S.lightbox = { url: p.url, caption: 'Scene' }; draw(); } }, '⤢ View'),
          h('button', { class: 'tool', onclick: () => illustrate(m, p.id) }, '↻ Regenerate picture'),
          h('button', { class: 'tool', onclick: () => deleteImage(p.id) }, '🗑 Delete picture')) : null)),
      m.meta?.cancelled && !editing ? h('div', { class: 'muted small' }, '■ stopped early') : null,
      m.meta?.selfieFrom && !Object.values(m.meta.selfies || {}).includes(m.meta.selfieFrom) && !editing
        ? h('button', { class: 'selfiebtn', disabled: !!S.painting, onclick: (ev) => { ev.stopPropagation(); askSelfie(m.meta.selfieFrom, m); } },
          S.painting === `selfie:${m.meta.selfieFrom}` ? '📸 Taking it…' : `📸 See ${m.meta.selfieFrom.split(/\s+/)[0]}’s selfie`) : null,
      castLine(m.meta?.cast),
      m === lastTold && !S.live && !editing && npcs().length ? hereLine() : null,
      m === lastTold && !S.live && !editing ? placeLine() : null,
      m === lastTold && !S.live && !editing ? recapCard() : null,
      dec ? changeChips(dec.trait_changes) : null,
      !editing ? passageTools(m, isLast, [
        h('button', { class: 'tool', onclick: () => readAloud(named(m)) }, '🔊 Read'),
        h('button', { class: 'tool', disabled: !!S.painting, onclick: () => pictureScene(m) }, S.painting === 'scene' ? '📸 Picturing…' : '📸 Picture it'),
        h('button', { class: 'tool', disabled: !!S.painting, onclick: () => illustrate(m) }, '🎨 Plan a shot')]) : null)));
  }

  { const c = choicesBlock(); if (c) doc.append(c); }
  if (S.unsaved && !S.live) doc.append(...unsavedPassage(S.unsaved));
  if (S.live) {
    doc.append(h('div', { class: 'seg narrator', id: 'liveseg' },
      h('div', { id: 'livehead' }, ...liveHead()),
      h('div', { class: 'prose' }, h('span', { id: 'live' }, liveText(S.live.raw).slice(0, Stream.shown)), h('span', { class: 'cursor', 'aria-hidden': 'true' }, '▍'))));
  }

  { let at = Page.doc.firstChild; const want = new Set(doc.list);
    for (const c of [...Page.doc.childNodes]) if (!want.has(c)) { if (c === at) at = c.nextSibling; c.remove(); }
    for (const c of doc.list) { if (c === at) at = at.nextSibling; else Page.doc.insertBefore(c, at); } }

  const pr = pendingRoll();
  let composer;
  if (S.busy && S.live) {
    composer = h('div', { class: 'genbar' },
      h('span', { class: 'muted', id: 'genlabel' }, S.live.roll ? '🎲 The dice have spoken…' : '✦ The narrator is writing…'),
      h('button', { class: 'stop', onclick: cancelGeneration }, '■ Stop'));
  } else if (S.busy) {
    composer = h('div', { class: 'genbar' }, h('span', { class: 'muted' }, S.unsaved ? 'Saving…' : 'Working…'));
  } else if (S.unsaved) {
    composer = unsavedCard();
  } else if (!S.messages.length) {
    composer = h('div', {},
      (() => {
        const cast = openingCast();
        const first = (n) => n.split(/\s+/)[0];
        const label = !cast.length ? '✦ Begin the story'
          : `✦ Begin the story with ${cast.length <= 3 ? cast.map(first).join(', ') : `${cast.slice(0, 2).map(first).join(', ')} +${cast.length - 2}`}`;
        return h('button', { class: 'big', onclick: () => runTurn('begin') }, label);
      })(),
      h('p', { class: 'muted small center' }, '…or open it yourself: act, talk to someone, or write the first lines in Story mode.'),
      composerBox());
  } else if (pr) {
    composer = rollCard(pr);
  } else {
    composer = settings.vn && S.messages.length ? null : composerBox();
  }
  const fresh = (S.pendingIntro || []).filter((n) => S.lore.some((l) => l.name === n && !l.present));
  return h('section', { class: 'storyview' },
    storyBar(),
    fresh.length && !S.busy && S.messages.length ? h('div', { class: 'card intro' },
      h('div', {}, h('strong', {}, `New in your cast: `), fresh.join(', ')),
      h('p', { class: 'muted small' }, S.messages.length ? 'They won’t appear until the story brings them in.' : 'Start the story with them in it, or begin on your own and bring them in later.'),
      h('div', { class: 'row' },
        h('button', { onclick: () => bringIn(fresh) }, S.messages.length ? `✦ Bring ${fresh.length > 1 ? 'them' : fresh[0]} into the story` : '✦ Begin with them'),
        h('button', { class: 'ghost small', onclick: () => { S.pendingIntro = []; draw(); } }, 'Later'))) : null,
    h('div', { id: 'scroller', class: 'scroller', 'data-page': S.char.id, onpointerdown: maybeRead,
      onscroll: (e) => { e.currentTarget.dataset.atEnd = nearBottom() ? '1' : '0'; onUserScroll(); if (!S.live) maybeRead(e); } }),
    h('div', { class: 'dock' }, composer),
    settings.vn && S.messages.length ? vnView() : null);
}

// ---------- 🎬 visual-novel mode ----------
// The picture fills the screen; the passage plays out one line at a time in a box at the bottom, with a name plate
// and face for whoever is talking. Tap the right side for the next line, the left side to go back.
// At the end of the latest passage the box turns into the action bar.
// Split a passage into narration and quoted lines, and work out who says each line: a name tag after it
// ("…," Mindy says), "you say", a pronoun tag (→ the last person named), or a name in the sentence before it.
const VN_SAY = '(?:says?|said|asks?|asked|whispers?|whispered|murmurs?|murmured|mutters?|muttered|snaps?|snapped|laughs?|laughed|calls?|called|replies|replied|adds?|added|teases?|teased|purrs?|purred|breathes?|breathed|shouts?|shouted|yells?|yelled|grins?|grinned|smirks?|smirked|sighs?|sighed|hums?|hummed|admits?|admitted|insists?|insisted|answers?|answered|continues?|continued|offers?|offered|tells?|told|cries|cried|groans?|groaned|giggles?|giggled|scoffs?|scoffed|snorts?|snorted|hisses?|hissed|repeats?|repeated|blurts?|blurted|manages?|managed|counters?|countered|whines?|whined|demands?|demanded|pleads?|pleaded|chimes?|chimed|states?|stated|mouths?|mouthed)';
function vnSplit(text) {
  const people = npcs().map((l) => ({ name: l.name, words: [...new Set([l.name, ...String(l.name).split(/\s+/).filter((w) => w.length > 2), ...(l.keys || [])])].filter(Boolean) }));
  const esc = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const named = (str) => { // [{at, name}] in order
    const hits = [];
    for (const p of people) for (const w of p.words) { const re = new RegExp(`(^|[^\\p{L}])${esc(w)}(?=$|[^\\p{L}])`, 'giu'); let k; while ((k = re.exec(str))) hits.push({ at: k.index, name: p.name }); }
    return hits.sort((a, b) => a.at - b.at);
  };
  const out = []; let lastNamed = null;
  for (const para of String(text || '').split(/\n+/)) {
    const re = /[“"]([^”"]+)[”"]/g; let last = 0, k, speaker = null;
    while ((k = re.exec(para))) {
      const before = para.slice(last, k.index);
      if (before.trim()) { out.push([before]); const n = named(before).at(-1); if (n) lastNamed = n.name; }
      const after = para.slice(k.index + k[0].length, k.index + k[0].length + 90);
      const prevSentence = (para.slice(0, k.index).split(/(?<=[.!?…]["”’)]?)\s+/).filter((x) => x.trim()).at(-1)) || '';
      let who = null;
      for (const p of people) for (const w of p.words) if (!who && new RegExp(`^\\s*[,.!?—–-]*\\s*${esc(w)}\\s+(?:\\w+ly\\s+)?${VN_SAY}\\b`, 'iu').test(after)) who = p.name;
      if (!who && new RegExp(`^\\s*[,.!?—–-]*\\s*you\\s+(?:\\w+ly\\s+)?${VN_SAY}\\b`, 'i').test(after)) who = S.char?.name;
      if (!who && new RegExp(`^\\s*[,.!?—–-]*\\s*(?:she|he|they)\\s+(?:\\w+ly\\s+)?${VN_SAY}\\b`, 'i').test(after)) who = speaker || lastNamed;
      if (!who && prevSentence) { const n = named(prevSentence).at(-1); if (n) who = n.name; else if (/^\s*you\b/i.test(prevSentence) && !/^\s*you\s+(?:hear|see|notice|watch|catch|overhear)\b/i.test(prevSentence)) who = S.char?.name; }
      if (!who) who = speaker; // the same person keeps talking in this paragraph
      if (who && who !== S.char?.name) lastNamed = who;
      speaker = who;
      out.push([k[1].trim(), who || null]);
      last = k.index + k[0].length;
    }
    if (para.slice(last).trim()) { out.push([para.slice(last)]); const n = named(para.slice(last)).at(-1); if (n) lastNamed = n.name; }
  }
  return out;
}
function vnBeats(m) {
  if (!m) return [];
  m = { ...m, text: scrub(m.text) };
  if (m.role === 'player') {
    const t = String(m.text || '').replace(/^>\s*/, '');
    return [{ who: m.meta?.kind === 'story' ? null : S.char?.name, text: t, you: true }];
  }
  const out = [];
  const sentences = (t) => t.match(/[^.!?…]+(?:[.!?…]+["”’)]*|$)\s*/g) || [t];
  const narr = (t) => {
    const text = t.replace(/\s+/g, ' ').trim(); if (!text || !/[\p{L}\p{N}]/u.test(text)) return;
    const prev = out.at(-1);
    if (prev?.line && !prev.tag && text.length <= 60 && /^[a-z,—–-]/.test(text)) { prev.tag = text; return; } // "she whispers."
    let buf = '';
    for (const sn of sentences(text)) { if (buf && (buf + sn).length > 230) { out.push({ who: null, text: buf.trim() }); buf = ''; } buf += sn; }
    if (buf.trim()) out.push({ who: null, text: buf.trim() });
  };
  for (const [para, who] of vnSplit(m.text)) who === undefined ? narr(para) : out.push({ who, text: `“${para}”`, line: true });
  // consecutive lines from the same speaker with no narration between them share a box
  const merged = [];
  for (const b of out) {
    const p = merged.at(-1);
    if (p?.line && b.line && p.who === b.who && !p.tag && (p.text + b.text).length < 230) p.text = `${p.text.slice(0, -1)} ${b.text.slice(1)}`;
    else merged.push({ ...b });
  }
  return merged.length ? merged : [{ who: null, text: m.text || '…' }];
}
const vnList = () => S.messages.filter((m) => m.role === 'narrator' || (m.role === 'player' && m.text));
function vnState() {
  const list = vnList(), lastN = [...list].reverse().find((m) => m.role === 'narrator');
  const v = (S.vn ||= {});
  if (v.char !== S.char?.id) Object.assign(v, { char: S.char?.id, msgId: lastN?.id, beat: 0, seen: lastN?.id });
  // a new passage arrived → start it from its first line
  if (lastN && v.seen !== lastN.id && !S.live) Object.assign(v, { msgId: lastN.id, beat: 0, seen: lastN.id });
  let i = list.findIndex((m) => m.id === v.msgId);
  if (i < 0) { i = list.length - 1; v.msgId = list[i]?.id; v.beat = 0; }
  const beats = vnBeats(list[i]);
  v.beat = Math.max(0, Math.min(v.beat, beats.length - 1));
  return { v, list, i, m: list[i], beats };
}
function vnStep(dir) {
  const { v, list, i, beats } = vnState();
  if (dir > 0) {
    if (v.beat < beats.length - 1) v.beat++;
    else if (i < list.length - 1) { v.msgId = list[i + 1].id; v.beat = 0; }
    else return; // already at the end
  } else {
    if (v.beat > 0) v.beat--;
    else if (i > 0) { v.msgId = list[i - 1].id; v.beat = vnBeats(list[i - 1]).length - 1; }
  }
  draw();
}
// the picture for a passage: its own, or the most recent one before it
function vnPicture(i, list) {
  for (let k = i; k >= 0; k--) {
    const p = S.images.filter((x) => x.kind === 'scene' && x.message_id === list[k].id && !list[k].meta?.selfies?.[x.id]).at(-1);
    if (p) return { p, own: k === i };
  }
  return { p: null, own: false };
}
let vnHeld = {};
function vnPic(p) { if (vnHeld.url !== p.url) vnHeld = { url: p.url, img: h('img', { class: 'vnpic', src: p.url, alt: 'Scene' }), back: null }; return vnHeld.img; }
function vnBack(p) {
  vnPic(p);
  if (!vnHeld.back) {
    const c = h('canvas', { class: 'vnbg', width: 18, height: 32, 'aria-hidden': 'true' }), im = vnHeld.img;
    const paint = () => { try { c.getContext('2d').drawImage(im, 0, 0, 18, 32); } catch {} };
    if (im.complete && im.naturalWidth) paint(); else im.addEventListener('load', paint, { once: true });
    vnHeld.back = c;
  }
  return vnHeld.back;
}
function setVn(on) {
  settings.vn = on; if (on) S.vn = null; draw();
  requestAnimationFrame(() => document.querySelectorAll('video.moving:not(.vnpic)').forEach((v) => { if (on) restClip(v); else if (v.want) playClip(v); }));
}
function vnClip(p) { // the same picture, moving
  if (!hasAnim(p.id) || !clipMoves(p.id)) { vnHeld.clip = null; return null; }
  const key = `${p.id}:${clipVer[p.id] || 0}`; vnPic(p);
  if (vnHeld.clip?.key !== key) vnHeld.clip = { key, v: clipVideo(p.id, 'vnpic') };
  const v = vnHeld.clip.v; requestAnimationFrame(() => { if (v.isConnected && v.paused && !v.ended) playClip(v); }); // a redraw pauses it
  return v;
}
function vnView() {
  const { v, list, i, m, beats } = vnState();
  const b = beats[v.beat] || { text: '' };
  const atEnd = i === list.length - 1 && v.beat >= beats.length - 1;
  const { p, own } = vnPicture(i, list);
  if (p && !p.url && !p.broken && !imageLoads.has(p.id)) ensureImage(p).then(() => draw()).catch(() => {});
  const who = b.who && !b.you ? b.who : b.you && b.who ? b.who : null;
  const pr = pendingRoll();
  const tapZone = (ev) => {
    if (ev.target.closest('button, textarea, input, select, .vnbar')) return;
    const r = ev.currentTarget.getBoundingClientRect();
    vnStep(ev.clientX - r.left < r.width * 0.3 ? -1 : 1);
  };
  return h('div', { class: 'vn', onclick: tapZone },
    p?.url ? vnBack(p) : null,
    p?.url ? vnPic(p) : h('div', { class: 'vnpic vnempty' }, S.painting ? h('span', {}, '🎨 ', paintClock(true)) : ''),
    p?.url ? vnClip(p) : null,
    p?.url && vnHeld.clip ? clipSoundButton(vnHeld.clip.v.sounds ? 'vnsound has' : 'vnsound', vnHeld.clip.v.muted) : null,
    p?.url && hasAnim(p.id) ? h('button', { class: 'clipsound has vnhold', 'aria-label': clipMoves(p.id) ? 'Show the still picture' : 'Play the clip', onclick: () => toggleClip(p.id) }, clipMoves(p.id) ? '⏸' : '▶') : null,
    h('div', { class: 'vntop' },
      h('button', { class: 'vnbtn', 'aria-label': 'Leave visual-novel mode', onclick: () => { setVn(false); } }, '✕'),
      h('span', { class: 'vnpos' }, `${i + 1}/${list.length}`),
      S.painting ? h('span', { class: 'vnpos' }, '🎨 ', paintClock()) : null,
      !own && m?.role === 'narrator' && !S.painting && !S.busy ? h('button', { class: 'vnbtn', 'aria-label': 'Picture this moment', onclick: () => pictureScene(m, { quiet: true }) }, '📸') : null,
      !S.painting && !S.busy ? h('button', { class: 'vnbtn', 'aria-label': 'Describe a picture', onclick: () => openQuickPic('describe', m?.role === 'narrator' ? m : lastNarrator()) }, '🖼') : null,
      own && p?.url && !S.painting && !S.busy ? h('button', { class: 'vnbtn', 'aria-label': 'Edit this picture', onclick: () => openQuickPic('edit', list[i], p) }, '✏️') : null,
      own && p?.url && !S.painting && !S.busy ? h('button', { class: 'vnbtn', 'aria-label': 'Animate this picture', onclick: () => openAnimate(list[i], p) }, animJobs[p.id] ? '⏳' : '✨') : null,
      h('button', { class: 'vnbtn', 'aria-label': 'Read this line aloud', onclick: () => readAloud(b.text.replace(/^“|”$/g, '')) }, '🔊'),
      !S.busy && S.messages.length ? h('button', { class: 'vnbtn', 'aria-label': 'Undo', onclick: undoLast }, '↶') : null,
      redoTop() && !S.busy ? h('button', { class: 'vnbtn', 'aria-label': 'Redo', onclick: redoLast }, '↷') : null),
    h('div', { class: `vnbox${b.line ? ' talk' : ''}${b.you ? ' you' : ''}` },
      who ? h('div', { class: 'vnname' }, face(who), h('span', {}, who === S.char?.name ? `${who} (you)` : who.split(/\s+/)[0])) : null,
      h('div', { class: 'vnscroll' },
      h('div', { class: 'vntext', key: `${v.msgId}:${v.beat}` }, b.text, b.tag ? h('span', { class: 'vntag' }, ` ${b.tag}`) : null),
      S.live ? h('div', { class: 'vnbar' }, h('span', { class: 'muted' }, '✦ The narrator is writing…'), h('button', { class: 'ghost small', onclick: cancelGeneration }, '■ Stop'))
      : S.busy ? h('div', { class: 'vnbar' }, h('span', { class: 'muted' }, 'Working…'))
      : S.unsaved ? h('div', { class: 'vnbar' }, h('button', { onclick: () => { setVn(false); } }, 'A passage isn’t saved yet — see it'))
      : atEnd && pr ? h('div', { class: 'vnbar' }, h('button', { onclick: () => { setVn(false); } }, '🎲 A crucial moment — choose your move'))
      : atEnd ? h('div', { class: 'vnbar' },
          h('div', { class: 'vnmodes' }, ...[['do', 'Do'], ['say', 'Talk']].map(([k, l]) => h('button', { class: `chip pick${S.inputMode === k ? ' on' : ''}`, onclick: () => { S.draft = val('action'); S.inputMode = k; draw(); } }, l)),
            h('button', { class: 'chip pick', onclick: () => { S.draft = val('action'); openIdeas(); } }, '💡 Ideas'),
            S.talkTo ? h('span', { class: 'muted small' }, `with ${S.talkTo.split(/\s+/)[0]}`) : null),
          ideasPanel(),
          h('div', { class: 'row' },
            h('textarea', { id: 'action', rows: 1, value: S.draft || '', placeholder: S.inputMode === 'say' ? 'What do you say?' : 'What do you do?',
              oninput: (e) => { S.draft = e.target.value; },
              onkeydown: (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } } }),
            h('button', { onclick: send }, '➜'),
            h('button', { class: 'ghost', title: 'Continue the story', onclick: () => runTurn('continue') }, '⏵')))
      : h('div', { class: 'vnhint' }, v.beat < beats.length - 1 || i < list.length - 1 ? '▼' : ''))));
}

// ---- reading mode: fold the header, tabs and message box away while reading ----
function setReading(on) {
  if (S.reading === on && document.body.classList.contains('reading') === (on && S.tab === 'story')) return;
  const sc = document.getElementById('scroller');
  const atEnd = sc && sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 40;
  S.reading = on;
  S.readingAt = Date.now(); // the layout change fires scroll events — those aren't the reader
  document.body.classList.toggle('reading', on && S.tab === 'story');
  if (atEnd && !S.live) requestAnimationFrame(() => { const s2 = document.getElementById('scroller'); if (s2) s2.scrollTop = s2.scrollHeight; });
}
function expandComposer() {
  requestAnimationFrame(() => document.getElementById('action')?.focus({ preventScroll: true }));
}
// tapping or scrolling the story while not writing → back to reading
function maybeRead(e) {
  if (e?.type === 'scroll' && Date.now() - (S.readingAt || 0) < 600) return;
  if (S.reading === false && document.activeElement?.id !== 'talkto') setReading(true);
  if (S.tray && e?.type === 'pointerdown') { S.tray = false; draw(); }
}

// ---- crucial moment: pick an approach (or invent one), then roll ----
const modOf = (name) => { const t = S.traits.find((x) => x.name === name); return t ? Math.floor((t.value - 10) / 2) : 0; };
const fmtMod = (n) => `${n >= 0 ? '+' : '−'}${Math.abs(n)}`;
function rollCard(pr) {
  const options = pr.options?.length ? pr.options : [{ text: pr.reason || 'Face it head-on', trait: pr.trait, difficulty: pr.difficulty }];
  const go = (text, trait, difficulty) => runTurn('roll', { request: { trait, difficulty, reason: text }, approach: text });
  const guessTrait = (text) => {
    const t = String(text || '').toLowerCase();
    let best = null, score = 0;
    for (const tr of S.traits) {
      let sc = t.includes(tr.name.toLowerCase()) ? 2 : 0;
      for (const k of tr.keywords || []) if (k && t.includes(String(k).toLowerCase())) sc++;
      if (sc > score) { best = tr; score = sc; }
    }
    return best?.name || pr.trait;
  };
  const customTrait = S.customTrait || '';
  return h('div', { class: 'rollcard' },
    h('div', { class: 'small muted' }, '🎲 A crucial moment'),
    h('div', { class: 'rollreason' }, pr.reason || 'Fate hangs in the balance.'),
    h('div', { class: 'choices' }, ...options.map((o) => h('button', { class: 'choice', onclick: () => go(o.text, o.trait, o.difficulty) },
      h('span', { class: 'ctext' }, o.text),
      h('span', { class: 'cmeta' }, `${o.trait || 'Unskilled'} ${fmtMod(modOf(o.trait))} · ${o.difficulty}`)))),
    h('details', { class: 'tryelse', open: S.tryOpen || undefined, ontoggle: (e) => { S.tryOpen = e.target.open; } },
      h('summary', {}, '✍ Try something else…'),
      h('textarea', { id: 'customtry', rows: 2, value: S.customTry || '', placeholder: 'e.g. throw sand in their eyes and run',
        oninput: (e) => { S.customTry = e.target.value; const sel = document.getElementById('customtrait'); if (sel && !S.customTrait) sel.value = guessTrait(e.target.value); } }),
      h('div', { class: 'row' },
        h('select', { id: 'customtrait', onchange: (e) => { S.customTrait = e.target.value; } },
          ...S.traits.map((t) => h('option', { value: t.name, selected: t.name === (customTrait || guessTrait(S.customTry) ) }, `${t.name} (${fmtMod(modOf(t.name))})`))),
        h('span', { class: 'chip' }, pr.difficulty)),
      h('button', { class: 'big dice', onclick: () => {
        const text = val('customtry').trim();
        if (!text) return fail('Describe what you try first.');
        const trait = val('customtrait') || guessTrait(text);
        S.customTry = ''; S.customTrait = ''; S.tryOpen = false;
        go(text, trait, pr.difficulty);
      } }, '🎲 Try it')));
}

// The writing bar: one steady row that never changes size when you tap into it — ＋ (talk to someone, mode, tools),
// the mode (✋ Do / 💬 Talk / ✍ Story), the text box itself, undo, and ➤ send (➜ continue when the box is empty).
// Everything else lives in the ＋ tray, which opens only when you ask for it.
const MODES = [['do', '✋', 'Do'], ['say', '💬', 'Talk'], ['story', '✍', 'Story']];
const GROWS = !!window.CSS?.supports?.('field-sizing', 'content');
const autosize = (el) => { if (!el || (GROWS && (el.id === 'action' || el.id === 'phonemsg'))) return; el.style.height = 'auto'; el.style.height = `${Math.min(el.scrollHeight + 2, 140)}px`; };
const keepFocus = (e) => { if (document.activeElement?.id === 'action') e.preventDefault(); }; // tapping a bar button keeps the keyboard up
function syncSendBtn() {
  const b = document.getElementById('sendbtn'), has = !!(val('action') || '').trim();
  document.querySelector('.composer')?.classList.toggle('hastext', has);
  if (!b) return;
  if (b.dataset.has !== String(has)) { b.dataset.has = String(has); b.replaceChildren(icon(has ? 'send' : 'right')); }
  b.setAttribute('aria-label', has ? (S.inputMode === 'story' ? 'Add to the story' : 'Send') : 'Continue the story');
  b.classList.toggle('primary', has || !S.messages.length);
}
function sendOrContinue() {
  const has = !!(val('action') || '').trim();
  if (S.inputMode === 'story' && has) return addStoryText(true);
  send();
}
function composerTray() {
  const chars = knownCharacters(), first = (n) => n.split(/\s+/)[0];
  const away = (() => {
    const l = S.talkTo && S.inputMode !== 'story' ? npcs().find((x) => x.name.toLowerCase() === S.talkTo.toLowerCase()) : null;
    return l && !l.present ? h('div', { class: 'awayhint small' }, `${first(l.name)} isn’t in the scene — say you call, text or go to them, or `,
      h('button', { class: 'linkish', onclick: async () => { try { await setPresent([l.name], true); await saveHereSnapshot().catch(() => {}); S.notice = `${first(l.name)} is in the scene now.`; draw(); } catch (e) { fail(e); } } }, 'they’re actually here')) : null;
  })();
  const tile = (ic, label, onclick, { cls = '', disabled = false, badge = 0 } = {}) => h('button', { class: `tile ${cls}`, disabled, onclick: () => { S.draft = val('action'); S.tray = false; onclick(); } }, h('span', { class: 'ticon' }, ic), h('span', {}, label), badge ? h('i', { class: 'dotn' }, String(badge)) : null);
  return h('div', { class: 'tray' },
    h('div', { class: 'traymodes', role: 'group', 'aria-label': 'What the box does' }, ...MODES.map(([k, ic, label]) => h('button', { class: S.inputMode === k ? 'on' : '', 'aria-pressed': String(S.inputMode === k), onpointerdown: keepFocus,
      onclick: () => { S.draft = val('action'); S.inputMode = k; draw(); } }, `${ic} ${label}`))),
    S.inputMode !== 'story' && chars.length ? h('div', { class: 'withrow' },
      h('span', { class: 'muted small' }, S.inputMode === 'say' ? 'To' : 'With'),
      h('div', { class: 'withchips' }, ...chars.slice(0, 12).map((c) => {
        const l = S.lore.find((x) => x.name === c);
        return h('button', { class: `chip pick ${S.talkTo === c ? 'on' : ''} ${l && !l.present ? 'away' : ''}`, title: l?.present ? `${c} (in the scene)` : c, onpointerdown: keepFocus,
          onclick: () => { S.draft = val('action'); S.talkTo = S.talkTo === c ? '' : c; draw(); } }, face(c), first(c));
      }))) : null,
    S.inputMode === 'say' ? h('div', { class: 'row talkto' },
      h('input', { id: 'talkto', list: 'charlist', value: S.talkTo || '', placeholder: chars.length ? 'or type a name — empty = anyone nearby' : 'Who are you talking to? (empty = anyone nearby)',
        oninput: (e) => { S.talkTo = e.target.value.trim(); } }),
      h('datalist', { id: 'charlist' }, ...chars.map((c) => h('option', { value: c })))) : null,
    away,
    spicy() && !S.moment && S.messages.length ? h('div', { class: 'traymodes pace', role: 'group', 'aria-label': 'Pace' }, ...[['slow', 'Slow down'], ['linger', 'Linger'], ['skip', 'Skip'], ['fade', 'Fade out']]
      .map(([k, l]) => h('button', { onclick: () => { S.tray = false; runTurn('continue', { pace: k }); } }, l))) : null,
    h('div', { class: 'tiles' },
      S.messages.some((m) => m.role === 'narrator') ? tile('💡', 'Ideas', () => openIdeas(), { disabled: S.busy }) : null,
      S.messages.length ? tile(S.painting === 'scene' ? '⏳' : '📸', 'Picture', () => pictureScene(), { disabled: !!S.painting || S.busy }) : null,
      tile('🎨', 'Describe', () => openQuickPic('describe', lastNarrator()), { disabled: !!S.painting }),
      tile('💭', 'Dream', () => { S.sheet = { type: 'dream' }; draw(); }),
      spicy() && !S.moment && presentAdults().length ? tile('🔥', 'Moment', () => startMoment(presentAdults().map((l) => l.name), 'building', true)) : null,
      redoTop() ? tile('↷', 'Redo', () => redoLast()) : null,
      speaking ? tile('■', 'Stop voice', () => { stopReading(); draw(); }) : null),
    hasCharm() ? h('div', { class: 'muted small' }, '🍀 Lucky charm: +2 on your next roll') : null,
    S.inputMode === 'story' ? h('button', { class: 'ghost small', onclick: () => { S.tray = false; addStoryText(false); } }, 'Add my text without continuing') : null);
}
// 💡 Ideas: four things you could do next, each a different way to move this chapter along. Tapping one puts it in the
// box, so you can change it before you send it. Only what you already know goes in: never the plan's coming events.
const MOVE_LABEL = { goal: ['🎯', 'Go for the goal'], people: ['💬', 'Work with people'], risk: ['⚡', 'Take a risk'], side: ['🗺', 'Try another way'] };
// With 🔀 Choices on they appear by themselves at the end of each new passage, and one tap plays one (✏️ to change it first).
const ideaLists = new Map(); // passage id → its ideas, so undo brings the earlier ones back
const ideasNow = () => ideaLists.get(lastNarrator()?.id) || null;
const choicesInline = () => settings.choices && !settings.vn;
let ideaAbort = null;
async function openIdeas(more = false, auto = false) {
  const m = lastNarrator(); if (!m || S.busy) return;
  if (!auto) { S.tray = false; S.tab = 'story'; }
  if (pendingRoll()) { if (!auto) { S.notice = '🎲 The story is waiting for your choice first.'; draw(); } return; }
  const old = ideasNow(), show = () => { if (auto) S.holdScroll = true; else if (choicesInline() && !more) S.scrollEnd = true; draw(); };
  if (old && !more && (old.list?.length || old.busy)) { old.open = true; return show(); }
  if (old?.busy) return;
  const it = { open: true, busy: true, list: [], shown: old?.shown || [] }, stop = ideaAbort = new AbortController();
  let late = false; const timer = setTimeout(() => { late = true; stop.abort(); }, 90000); // never "thinking" forever
  ideaLists.set(m.id, it); while (ideaLists.size > 12) ideaLists.delete(ideaLists.keys().next().value);
  show();
  try {
    const ch = chronicle(), plan = settings.chapters ? ch?.plan : null, st = sceneState() || {}, fill = (t) => fillNames(t || '', S.char.name);
    const res = await fetch('/api/chapter', { method: 'POST', headers: authHeaders(), signal: stop.signal, body: JSON.stringify({ action: 'moves', protagonist: S.char.name, genre: S.char.genre, avoid: avoidOpts(),
      arc: ch?.arc || '', goal: fill(plan?.goal), done: (plan?.beats || []).filter((x) => x.done).map((x) => fill(x.text)), decisive: !!plan && (plan.rush || plan.beats.every((x) => x.done)) && !plan.climaxed,
      threads: st.threads || [], where: [st.place, st.time].filter(Boolean).join(', '), memory: fill(S.char.memory),
      spicy: spicy(), protagonistAge: youAge() || 18,
      cast: npcs().slice(0, 20).map((l) => ({ name: l.name, present: !!l.present, ...(l.age != null && l.age !== '' ? { age: Number(l.age) } : {}), about: fillNames(l.text, S.char.name, l.name).slice(0, 160),
        feelings: Object.entries(npcStats(l) || {}).slice(0, 5).map(([k, v]) => `${k} ${v}`).join(', ') })),
      recent: S.messages.filter((x) => x.text && !x.meta?.dream).slice(-5).map((x) => fill(x.text)).join('\n\n').slice(-3500), not: it.shown.slice(-12) }) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok || !j.moves?.length) throw new Error(j.error || `Error ${res.status}`);
    it.list = j.moves; it.shown = [...it.shown, ...j.moves.map((x) => x.text)];
  } catch (e) {
    if (stop.signal.aborted && !late) { if (ideaLists.get(m.id) === it) ideaLists.delete(m.id); return; } // you've already moved on
    console.error(e); it.err = late ? 'It took too long to answer.' : /^(Failed to fetch|Load failed|NetworkError)/i.test(e.message) ? 'The connection dropped.' : e.message;
  }
  clearTimeout(timer);
  it.busy = false; if (S.char && ideasNow() === it) { S.draft = val('action') || S.draft; S.holdScroll = true; draw(); } // whatever you're reading or typing stays put
}
// one tap plays it, exactly as if you'd typed and sent it; anything half-written in the box is left alone
async function playIdea(x) {
  if (S.busy || pendingRoll()) return;
  const typed = (val('action') || S.draft || '').trim(), talkTo = x.mode === 'say' ? x.with : undefined;
  S.draft = val('action') || S.draft;
  await runTurn('act', { input: formatInput(x.mode, x.text, x.with), talkTo, ...(typed ? {} : { rawDraft: x.text }) });
  if (!typed && !S.busy && S.draft === x.text) { S.inputMode = x.mode; if (talkTo) S.talkTo = talkTo; draw(); } // it didn't go through: it's in the box to try again
}
function useIdea(x) {
  const now = (val('action') || S.draft || '').trim(), it = ideasNow();
  if (now && !it?.shown.includes(now) && !confirm('Replace what you’ve typed?')) return;
  S.inputMode = x.mode; S.talkTo = x.mode === 'say' ? x.with : ''; S.draft = x.text; if (it && !settings.choices) it.open = false;
  S.holdScroll = true; if (settings.choices) setReading(false);
  draw(); const el = document.getElementById('action'); if (el) { el.value = x.text; autosize(el); } syncSendBtn();
  if (settings.choices) expandComposer(); // ✏️ means you want to type
}
function ideaRow(x) {
  const [ic, label] = MOVE_LABEL[x.kind] || MOVE_LABEL.side, play = settings.choices;
  const main = h('button', { class: 'idea', onclick: () => { play ? playIdea(x) : useIdea(x); } }, h('span', { class: 'idealabel athead' }, `${ic} ${label}${x.mode === 'say' ? ` · say to ${x.with.split(/\s+/)[0]}` : ''}`), h('span', { class: 'ideatext' }, x.mode === 'say' ? `“${x.text}”` : x.text));
  return play ? h('div', { class: 'idearow' }, main, h('button', { class: 'ideaedit', 'aria-label': `Change this first: ${x.text}`, title: 'Change it first', onclick: () => useIdea(x) }, icon('pencil'))) : main;
}
// 🔀 at the end of the newest passage, in the story itself
const inMoment = () => !!S.moment && !S.moment.min; // its panel offers its own steps; once it's put away, choices are back
function choicesBlock() {
  const m = lastNarrator(); if (!choicesInline() || !m || S.busy || S.unsaved || inMoment() || S.editing || pendingRoll()) return null;
  const it = ideasNow();
  return h('div', { class: 'movelist', role: 'group', 'aria-label': 'What do you do?', onpointerdown: (ev) => ev.stopPropagation() },
    !it ? h('button', { class: 'ghost small', onclick: () => { S.draft = val('action'); openIdeas(true, true); } }, '💡 Show choices')
      : [h('strong', { class: 'choicehead' }, 'What do you do?'),
        it.busy ? h('p', { class: 'muted small', role: 'status' }, 'Thinking of choices…') : null,
        it.err ? h('p', { class: 'muted small' }, `No choices this time: ${it.err.replace(/[.!]?$/, '.')} You can still write your own.`) : null,
        ...it.list.map(ideaRow),
        it.busy ? null : h('div', { class: 'row' }, h('button', { class: 'ghost small', onclick: () => { S.draft = val('action'); openIdeas(true, true); } }, it.list.length ? '↻ Other choices' : '↻ Try again'),
          h('button', { class: 'ghost small', onclick: () => { S.draft = val('action'); settings.choices = false; it.open = false; S.notice = 'Choices are off. Turn them back on in Settings.'; draw(); } }, 'Turn off'))]);
}
function ideasPanel() {
  if (choicesInline()) return null;
  const it = ideasNow(); if (!it?.open || S.busy) return null;
  const plan = settings.chapters ? chronicle()?.plan : null;
  return h('div', { class: 'ideas', role: 'group', 'aria-label': 'Ideas for what to do next' },
    h('div', { class: 'ideahead' }, h('div', { class: 'grow' }, h('strong', { class: 'athead' }, '💡 What could you do?'), plan?.goal ? h('div', { class: 'ideagoal' }, `Your goal: ${fillNames(plan.goal, S.char.name)}`) : null),
      h('button', { class: 'x', 'aria-label': 'Close the ideas', onclick: () => { S.draft = val('action'); it.open = false; draw(); } }, '×')),
    it.busy ? h('p', { class: 'muted small', role: 'status' }, 'Thinking of ways forward…') : null,
    it.err ? h('p', { class: 'err small', role: 'alert' }, `No ideas this time: ${it.err}`) : null,
    ...it.list.map(ideaRow),
    it.busy ? null : h('button', { class: 'ghost small', onclick: () => { S.draft = val('action'); openIdeas(true); } }, it.list.length ? '↻ Other ideas' : '↻ Try again'));
}
function composerBox() {
  const mode = MODES.find(([k]) => k === S.inputMode) || MODES[0];
  const draft = S.draft || '', to = S.talkTo ? S.talkTo.split(/\s+/)[0] : '';
  const placeholder = S.inputMode === 'say' ? (to ? `Say something to ${to}…` : 'Say something…')
    : S.inputMode === 'story' ? 'Write the next lines yourself…' : (to ? `What do you do with ${to}?` : 'What do you do?');
  const waiting = phoneUnreadAll() + unread();
  return h('div', { class: `composer${draft.trim() ? ' hastext' : ''}` },
    irisPopup(),
    momentPanel(),
    S.tray ? composerTray() : ideasPanel(),
    !S.tray && (to || S.inputMode !== 'do') ? h('div', { class: 'barctx small' }, S.inputMode === 'story' ? '✍ Writing the story yourself' : S.inputMode === 'say' ? `💬 Talking${to ? ` to ${to}` : ''}` : `✋ With ${to}`,
      h('button', { class: 'x', 'aria-label': 'Back to normal', onpointerdown: keepFocus, onclick: () => { S.draft = val('action'); S.talkTo = ''; S.inputMode = 'do'; draw(); } }, '×')) : null,
    h('div', { class: 'bar' },
      h('button', { class: `barbtn modepill${S.inputMode !== 'do' ? ' on' : ''}`, 'aria-label': `Mode: ${mode[2]} (tap to switch)`, title: `${mode[2]} — tap to switch mode`, onpointerdown: keepFocus,
        onclick: () => { S.draft = val('action'); const idx = MODES.findIndex(([k]) => k === S.inputMode); S.inputMode = MODES[(idx + 1) % MODES.length][0]; draw(); } }, mode[2]),
      h('textarea', { id: 'action', rows: 1, value: draft, placeholder, enterkeyhint: S.inputMode === 'story' ? 'enter' : 'send',
        oninput: (e) => { S.draft = e.target.value; autosize(e.target); syncSendBtn(); },
        onkeydown: (e) => { if (e.key === 'Enter' && !e.shiftKey && S.inputMode !== 'story') { e.preventDefault(); sendOrContinue(); } } }),
      npcs().length ? h('button', { class: `barbtn phonebtn${waiting ? ' hasbadge' : ''}`, 'aria-label': waiting ? `Phone, ${waiting} unread` : 'Phone', title: 'Phone & messages',
        onclick: () => { S.draft = val('action'); openPhone(); } }, icon('phone'), waiting ? h('i', { class: 'dotn' }, String(waiting)) : null) : null,
      h('button', { class: `barbtn subtle${S.tray ? ' on' : ''}`, 'aria-label': S.tray ? 'Close turn options' : 'Turn options (target, picture, ideas)', onpointerdown: keepFocus,
        onclick: () => { S.draft = val('action'); S.tray = !S.tray; draw(); } }, S.tray ? '×' : '＋'),
      S.messages.length ? h('button', { class: 'barbtn undo', 'aria-label': 'Undo', title: 'Undo the last step', onpointerdown: keepFocus, onclick: undoLast }, '↶') : null,
      h('button', { id: 'sendbtn', class: `barbtn${draft.trim() || !S.messages.length ? ' primary' : ''}`, 'aria-label': draft.trim() ? 'Send' : 'Continue the story', onpointerdown: keepFocus,
        onclick: sendOrContinue }, draft.trim() ? '➤' : '➜')));
}

// Your words stay yours: "I want her to stay" is kept exactly as written (the narrator turns it into "you" in the story).
// Only a bare action gets an "I" in front ("draw my sword" → "I draw my sword").
function formatInput(mode, raw, talkTo) {
  let s = raw.trim();
  if (mode === 'say') {
    const words = s.replace(/^["“]|["”]$/g, '');
    return talkTo ? `> I say to ${talkTo}, "${words}"` : `> I say, "${words}"`;
  }
  if (/^you\b/i.test(s)) s = s.replace(/^you\b/i, 'I'); // old habit: "you draw your sword"
  else if (!/^(I|I'm|I've|I'll|I'd|my|me|myself|let me|let's|we|our)\b/i.test(s) && !/^["“]/.test(s)) s = `I ${s[0].toLowerCase()}${s.slice(1)}`;
  if (!/[.!?…"”]$/.test(s)) s += '.';
  return `> ${s}`;
}
function send() {
  const raw = val('action');
  S.tray = false; document.getElementById('action')?.blur(); // after sending, the keyboard goes away so the reply has the whole screen
  if (!raw.trim()) return runTurn('continue');
  const talkTo = S.inputMode === 'say' ? (val('talkto').trim() || S.talkTo || '') : '';
  S.talkTo = talkTo || S.talkTo;
  S.draft = '';
  // typed on "Do", but it's something you say? Then it's said, word for word, to whoever you named, picked, or are alone with
  const typed = typedInput(S.inputMode, raw, { talkTo: talkTo || (S.inputMode === 'do' ? S.talkTo : ''), names: npcs().filter((e) => e.present).map((e) => e.name) });
  let input = typed.input;
  // Do + a chosen character: make sure the action names them, so it counts as an interaction
  if (S.inputMode === 'do' && S.talkTo && !typed.said) {
    const first = S.talkTo.split(/\s+/)[0].toLowerCase();
    if (!input.toLowerCase().includes(first)) input = `${input.replace(/[.!?…]$/, '')} (toward ${S.talkTo}).`;
  }
  runTurn('act', { input, talkTo: talkTo || (typed.said && typed.to) || undefined, rawDraft: raw });
}

// Player-written story text: saved straight into the story, optionally followed by the narrator.
async function addStoryText(thenContinue) {
  if (heldUp()) return;
  S.tray = false; document.getElementById('action')?.blur();
  const text = val('action').trim();
  if (!text) return thenContinue ? runTurn(S.messages.length ? 'continue' : 'begin') : null;
  try {
    const e = await encrypt(S.key, text);
    const meta = { mode: 'player', kind: 'story' };
    const { data, error } = await S.sb.from('messages')
      .insert({ character_id: S.char.id, role: 'player', ciphertext: e.ct, iv: e.iv, roll: meta }).select().single();
    if (error) throw error;
    S.messages.push({ ...data, meta, text });
    S.draft = ''; S.writeOpening = false;
    if (thenContinue) return runTurn('continue');
    draw();
  } catch (err) { fail(err); }
}

// Build chat history from stored messages (dice results become context lines).
function historyFrom(msgs) {
  const out = [];
  for (const m of msgs.slice(-HISTORY_LIMIT)) {
    if (m.role === 'player' && m.meta?.kind !== 'story') out.push({ role: 'user', text: m.text });
    else if (m.role === 'player') out.push({ role: 'assistant', text: m.text }); // the player's own prose is part of the story
    else {
      if (m.meta?.roll) out.push({ role: 'user', text: `[Dice: ${m.meta.roll.trait || 'unskilled'} check — ${m.meta.roll.outcome.toUpperCase()}] ${m.meta.roll.reason || ''}` });
      if (m.text) out.push({ role: 'assistant', text: m.meta?.dream ? `(The protagonist's dream — none of this really happened.)\n${named(m)}` : named(m) }); // with names back in, so the writer doesn't pick up the habit
    }
  }
  return out;
}

// Lorebook activation happens here in the browser, because entries are encrypted at rest.
function activeLore(msgs, input, talkTo, extra) {
  const scan = [...msgs.slice(-LORE_SCAN_MESSAGES).map((m) => m.text), input || '', talkTo || ''].join('\n').toLowerCase();
  const esc = (k) => k.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const hits = [];
  let size = 0;
  const ordered = [...S.lore].sort((a, b) => (b.present ? 1 : 0) - (a.present ? 1 : 0));
  for (const e of ordered) {
    if (e.enabled === false) continue;
    const keys = [...(e.keys || []), ...(e.kind === 'character' ? [e.name] : [])];
    const on = e.alwaysOn || e.present || (talkTo && e.name.toLowerCase() === talkTo.toLowerCase())
      || (extra || []).some((n) => n.toLowerCase() === e.name.toLowerCase())
      || keys.some((k) => k && new RegExp(`(^|[^\\p{L}])${esc(k)}`, 'u').test(scan));
    if (!on) continue;
    if (e.chronicle) { // the chapters always go along, however full the scene is (your own edits to the entry count too)
      hits.unshift({ name: e.name, story: true, text: fillNames(e.chapters?.length && e.text === chronicleText(e.chapters) ? storySoFar(e.chapters) : e.text, S.char.name, e.name) });
      continue;
    }
    if (size + e.text.length > LORE_MAX_CHARS) continue;
    size += e.text.length;
    hits.push({ name: e.kind && e.kind !== 'other' ? `${e.name} (${e.kind})` : e.name, text: fillNames(e.text, S.char.name, e.name),
      ...(e.kind === 'character' ? { npc: e.name, stats: npcStats(e), ...(e.age != null && e.age !== '' ? { age: Number(e.age) } : {}),
        ...(isAdult(e) ? { turnOns: e.turnOns, turnOffs: e.turnOffs, limits: e.limits, secret: !!e.secret } : {}), ...(e.outfit ? { outfit: e.outfit } : {}), ...(S.traits.length && e.traits ? { traits: npcTraits(e) } : {}),
        ...(Array.isArray(e.moments) && e.moments.length ? { moments: e.moments.slice(-8).map((m) => fillNames(m.text, S.char.name, e.name)) } : {}) }
        : e.stats ? { stats: e.stats } : {}),
      ...(e.speech ? { speech: fillNames(e.speech, S.char.name, e.name).slice(0, 1500) } : {}),
      ...(e.kind === 'character' && e.appearance ? { appearance: fillNames(e.appearance, S.char.name, e.name).slice(0, 800) } : {}),
      ...(e.present || (extra || []).includes(e.name) ? { present: true } : {}) });
  }
  return hits;
}

function cancelGeneration() {
  if (S.abort) S.abort.abort();
}

async function runTurn(mode, opts = {}) {
  if (S.busy || heldUp(opts.rawDraft)) return;
  const charId = S.char.id;
  if (mode === 'begin' && !opts.introduce) {
    const cast = openingCast();
    if (cast.length) opts = { ...opts, introduce: cast };
  }
  stopReading();
  ideaAbort?.abort(); ideaAbort = null; // choices still on their way are no longer needed
  S.error = ''; S.busy = true; S.editing = null;
  const input = opts.input || '';
  const playerText = mode === 'roll' && opts.approach ? formatInput('do', opts.approach) : input;
  // For a retry of an action, the player's message already exists and must not be in the history twice.
  const prior = opts.historyBefore ?? S.messages;
  let playerMsg = null;
  if ((mode === 'act' || (mode === 'roll' && opts.approach)) && !opts.existingPlayer) {
    playerMsg = { role: 'player', text: playerText, meta: { mode: 'player', kind: mode === 'roll' ? 'approach' : opts.talkTo ? 'talk' : 'act', talkTo: opts.talkTo }, pending: true };
    S.messages.push(playerMsg);
  }
  // nobody makes a move over the top of what you're doing with someone else
  const moving = mode !== 'dream' && mode !== 'begin' ? readyToMove() : null, mover = moving && (mode === 'continue' || (opts.talkTo ? opts.talkTo === moving.name : input.toLowerCase().includes(moving.name.split(/\s+/)[0].toLowerCase()))) ? moving : null;
  if (mover) { S.notice = `🌡️ ${mover.name.split(/\s+/)[0]} can’t hold back any longer…`; const { id, ...rest } = mover; persistLore({ id, ...rest, movedAt: narratorCount() }).catch(() => {}); }
  const romances = spicy() && mode !== 'dream' ? romanceRows([opts.talkTo, mover?.name]) : [];
  S.live = { raw: '', roll: null, event: null };
  S.abort = new AbortController();
  S.reading = true;
  draw();
  startStream();

  let start = null, done = null, cancelled = false;
  try {
    try {
      const res = await fetch('/api/turn', {
        method: 'POST', headers: authHeaders(), signal: S.abort.signal,
        body: JSON.stringify({
          writer: settings.writer, mode, input, request: opts.request, fixedRoll: opts.fixedRoll, talkTo: opts.talkTo,
          surpriseChance: settings.surprise, noSurprise: !!opts.noSurprise, facts: storyFacts(), naturalBreak: naturalBreak(), continuity: settings.continuity, avoid: avoidOpts(),
          ...(settings.chapters && chronicle()?.plan && mode !== 'dream' ? { chapterPlan: { ...chronicle().plan, arc: chronicle().arc || '' } } : {}),
          ...(mover ? { makeMove: mover.name } : {}),
          trackCast: settings.trackCast, cast: npcs().map((l) => ({ name: l.name, present: !!l.present || (opts.introduce || []).includes(l.name),
            sex: guessSex(l.imagePrompt, l.text), keys: (l.keys || []).filter((k) => k && k.toLowerCase() !== l.name.toLowerCase()).slice(0, 5), ...(sendOutfit(l.outfit) ? { outfit: l.outfit } : {}) })),
          ...('event' in opts ? { event: opts.event, ...(opts.eventDetail ? { eventDetail: opts.eventDetail } : {}) } : {}),
          character: { name: S.char.name, genre: S.char.genre, backstory: fillNames(S.char.backstory, S.char.name),
            memory: fillNames(S.char.memory, S.char.name), appearance: S.char.appearance, ...(youAge() ? { age: youAge() } : {}), ...(sendOutfit(youOutfit()) ? { outfit: youOutfit() } : {}) },
          authorsNote: fillNames(S.char.authorsNote, S.char.name),
          ...(mode !== 'dream' ? { castNote: castNote([opts.talkTo, ...(opts.introduce || [])]), sceneState: { ...(sceneState() || {}), ...worldNotes() } } : {}),
          traits: S.traits.map(({ name, value, description, keywords }) => ({ name, value, description, keywords })),
          lore: activeLore(prior, input, opts.talkTo, opts.introduce),
          introduce: opts.introduce,
          history: historyFrom(prior.filter((m) => !m.pending)),
          ...(S.char ? { spice: { heat: spice().heat } } : {}),
          ...(spicy() ? { initiativeChance: spice().initiative, initiative: npcs().filter((l) => desireOn(l) && (paceNow(l) === 'fast' ? sparkOf(l) >= 5 : sparkOf(l) >= 7 && (paceNow(l) === 'easy' || outOfTen(npcStats(l)?.trust ?? 5) >= 6)))
            .map((l) => ({ name: l.name, present: !!l.present, age: Number(l.age), pace: paceNow(l) })) } : {}),
          ...(mode !== 'dream' && romances.length ? { romance: romances } : {}), ...(spicy() && (S.moment || mover) && pastScenes().length ? { pastScenes: pastScenes() } : {}),
          ...(opts.pace ? { pace: opts.pace } : {}), length: settings.passageLength, paragraphs: settings.paragraphs, style: storyStyle(), ...(hasCharm() && (mode === 'act' || mode === 'roll') ? { luck: true } : {}), ...(opts.resume ? { resume: String(opts.resume).slice(-1500) } : {}), ...(mode === 'dream' ? { dreamOf: opts.dreamOf || '' } : {}),
          ...(S.moment && spicy() && mode !== 'dream' ? { moment: { with: S.moment.with, focus: S.moment.focus, mood: S.moment.mood, thoughts: !!S.moment.thoughts,
            stage: S.moment.stage, dice: S.moment.dice !== false, surprise: S.moment.surprise ?? 25, tried: S.moment.tried || [], used: S.moment.used || [],
            ...(opts.step ? { step: opts.step } : {}), ...(opts.into ? { into: opts.into } : {}), ...(opts.lead ? { lead: opts.lead } : {}) } } : {}),
        }),
      });
      if (!res.ok) { const j = await res.json().catch(() => ({})); throw new Error((j.error || `Error ${res.status}`) + (j.detail ? ` — ${j.detail}` : '')); }

      let buf = '';
      const reader = res.body.getReader(), dec = new TextDecoder();
      const onEvent = (ev) => {
        if (ev.type === 'start') {
          start = ev; S.live.roll = ev.roll; S.live.event = ev.event;
          if (ev.roll) showDice(ev.roll);
          if (ev.writerNote && !S.saidWriter) { S.saidWriter = true; S.notice = ev.writerNote; syncToast(); }
          document.getElementById('livehead')?.replaceChildren(...liveHead());
          const gl = document.getElementById('genlabel'); if (gl && ev.roll) gl.textContent = ev.roll.surprise ? '🎲 Fate steps in…' : '🎲 The dice have spoken…';
          if (ev.roll) animateDice(ev.roll);
        } else if (ev.type === 'text') {
          S.live.raw += ev.t; // the reveal loop paints it smoothly
        } else if (ev.type === 'judging') {
          const gl = document.getElementById('genlabel'); if (gl) gl.textContent = ev.what === 'cast' ? '👥 Updating the cast…' : '⚖ Weighing how this changed everyone…';
        } else if (ev.type === 'done') done = ev;
        else if (ev.type === 'error') throw new Error(ev.error);
      };
      for (;;) {
        const { value, done: end } = await reader.read();
        if (end) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const chunk = buf.slice(0, i); buf = buf.slice(i + 2);
          if (chunk.startsWith('data: ')) onEvent(JSON.parse(chunk.slice(6)));
        }
      }
    } catch (e) {
      if (e?.name !== 'AbortError' && !S.abort.signal.aborted) {
        // the connection dropped (e.g. the server's time limit) — keep what was written instead of failing
        if (!liveText(S.live.raw).trim()) throw e;
      } else cancelled = true;
    }
    if (!cancelled && !done && liveText(S.live.raw).trim()) {
      // cut off mid-passage: keep it up to the last full sentence, then carry on from there
      const kept = trimSentence(liveText(S.live.raw).trim());
      if (kept) done = { narrative: kept, rollRequest: null, traitChanges: {}, npcChanges: {}, cut: kept.split(/\s+/).length < 120, cast: { entered: [], left: [], fresh: [] } };
    }

    if (cancelled) {
      const partial = liveText(S.live.raw).trim();
      // Nothing written and no dice rolled: throw the turn away and give the player their words back.
      if (!partial && !start?.roll) {
        S.messages = S.messages.filter((m) => !m.pending);
        if (opts.rawDraft) S.draft = opts.rawDraft;
        stopStream();
        S.live = null; S.busy = false; S.abort = null;
        S.notice = 'Generation stopped.';
        return draw();
      }
      // Keep what was written (and any dice result, so stopping can't be used to dodge a roll).
      done = { narrative: partial, rollRequest: null, traitChanges: {} };
    }
    if (!cancelled) await revealFinished();
    if (!done) throw new Error('The narrator was cut off. Try ↻ Retry.');
    done.narrative = cleanPassage(done.narrative || ''); // whichever server wrote it
    if (!done.narrative && !done.rollRequest && !start?.roll) throw new Error('The narrator returned nothing. Try again.');

    // From here on the passage exists: it's kept on this device until the database has it.
    const { introduce, talkTo, dreamOf, pace, resumed, rawDraft } = opts;
    const turn = { charId, mode, input, opts: { introduce, talkTo, dreamOf, pace, resumed, rawDraft }, start, done, cancelled, romances: romances.filter((r) => r.echoN != null).map(({ name, echoN }) => ({ name, echoN })), promises: S.promiseSnap || [],
      narrId: crypto.randomUUID(), decisionId: crypto.randomUUID(), ...(playerMsg ? { playerId: crypto.randomUUID(), playerText, playerMeta: playerMsg.meta } : {}) };
    await keepTurn(turn);
    return await saveTurn(turn, playerMsg);
  } catch (e) {
    S.messages = S.messages.filter((m) => !m.pending);
    S.abort = null;
    stopStream();
    if (opts.rawDraft) S.draft = opts.rawDraft;
    fail(e);
  }
}

// ---------- a finished passage that isn't saved yet ----------
// It's kept on this device (encrypted, like everything else) from the moment it's written until the database has it. If
// saving fails, the passage stays on screen with "Try saving again", also after closing the app. The ids are chosen before
// the first try, so trying again never saves anything twice.
const unsavedKey = (id) => `ff_unsaved_${id}`;
async function keepTurn(turn) {
  try { localStorage.setItem(unsavedKey(turn.charId), JSON.stringify(await sealed(turn))); turn.kept = true; } catch { turn.kept = false; } // (no room: it's still on screen)
}
async function keptTurn(charId) {
  try {
    const e = JSON.parse(localStorage.getItem(unsavedKey(charId)) || 'null'), turn = e && await unseal(e.data_ct, e.data_iv);
    return turn?.narrId && turn.charId === charId ? { ...turn, kept: true } : null;
  } catch { return null; }
}
const forgetTurn = (charId) => { try { localStorage.removeItem(unsavedKey(charId)); } catch {} };
function heldUp(draft) { // nothing new until the waiting passage is saved or discarded, so the story stays in order
  if (!S.unsaved) return false;
  if (draft) S.draft = draft;
  S.notice = 'The last passage isn’t saved yet. Save or discard it first.'; draw();
  return true;
}
const isSaved = (id) => S.messages.some((m) => m.id === id);
function unsavedPassage(t) {
  return [t.playerId && !isSaved(t.playerId) ? h('div', { class: 'seg player' }, t.playerText) : null,
    isSaved(t.narrId) ? null : h('div', { class: 'seg narrator', id: 'unsavedseg' },
      t.start?.roll ? h('div', { class: `roll ${outcomeClass(t.start.roll.outcome)}` }, rollLine(t.start.roll)) : null,
      h('div', { class: 'prose' }, displayText(t.done.narrative)))].filter(Boolean);
}
const unsavedCard = () => h('div', { class: 'card intro', id: 'unsavedcard', role: 'status' },
  h('strong', {}, 'This passage isn’t saved yet'),
  h('p', { class: 'muted small' }, S.unsaved.kept ? 'It’s kept safe on this device. Try again when you’re back online.' : 'Keep the app open and try again when you’re back online.'),
  h('div', { class: 'row' }, h('button', { onclick: saveUnsaved }, 'Try saving again'), h('button', { class: 'ghost small', onclick: discardUnsaved }, 'Discard')));
async function saveUnsaved() {
  if (!S.unsaved || S.busy) return;
  S.busy = true; S.error = ''; draw();
  await saveTurn(S.unsaved);
}
window.addEventListener('online', () => { saveUnsaved(); });
async function discardUnsaved() {
  const t = S.unsaved;
  if (!t || S.busy || !confirm('Discard this passage? It can’t be brought back.')) return;
  // a try whose answer got lost may have saved it after all
  for (const id of [t.narrId, t.playerId]) if (id && !isSaved(id)) await S.sb.from('messages').delete().eq('id', id).then(() => {}, () => {});
  forgetTurn(t.charId); S.unsaved = null;
  if (t.opts.rawDraft && !isSaved(t.playerId)) S.draft = t.opts.rawDraft;
  draw();
}

async function saveTurn(turn, playerMsg = null) {
  const { charId, mode, input, opts, start, done, cancelled } = turn;
  const away = () => S.char?.id !== charId;
  let narr = null, meta = null;
  try {
    if (away()) throw new Error('left the story'); // it's kept, and waits there for when the story is opened again
    // 1. save player's message
    if (turn.playerId && !isSaved(turn.playerId)) {
      const e = await encrypt(S.key, turn.playerText);
      const data = await insertOnce(S.sb, 'messages', { id: turn.playerId, character_id: charId, role: 'player', ciphertext: e.ct, iv: e.iv, roll: turn.playerMeta });
      if (away()) throw new Error('left the story');
      const saved = { ...data, text: turn.playerText, meta: data.roll, pending: false };
      if (playerMsg) Object.assign(playerMsg, saved); else S.messages.push(saved);
    }
    // 2. save the passage
    meta = { mode, ...(mode !== 'dream' ? { before: await sealSnap(snapScene()) } : {}), ...(opts.introduce?.length ? { introduce: opts.introduce } : {}), roll: start?.roll || null, sig: start?.sig || null, event: (start?.event && !/^\p{Extended_Pictographic}/u.test(start.event) && done?.cast?.surprise) || start?.event || null, ...(start?.eventDetail ? { eventDetail: start.eventDetail } : {}),
      rollRequest: done.rollRequest || null, ...(cancelled ? { cancelled: true } : {}), ...(opts.talkTo ? { talkTo: opts.talkTo } : {}),
      ...(done.scene?.title ? { scene: { title: String(done.scene.title).slice(0, 80) } } : {}),
      ...(mode === 'dream' ? { dream: true, dreamOf: opts.dreamOf || null } : {}), ...(opts.pace ? { pace: opts.pace } : {}) };
    if (selfieWanted(input) && !cancelled) {
      const from = opts.talkTo || (done.involved?.length === 1 ? done.involved[0] : null);
      if (from && S.lore.some((l) => l.name === from)) meta.selfieFrom = from;
    }
    narr = S.messages.find((m) => m.id === turn.narrId) || null;
    if (narr) narr.meta = meta;
    else {
      const en = await encrypt(S.key, done.narrative);
      const nm = await insertOnce(S.sb, 'messages', { id: turn.narrId, character_id: charId, role: 'narrator', ciphertext: en.ct, iv: en.iv, roll: meta });
      if (away()) throw new Error('left the story');
      narr = { ...nm, meta, text: done.narrative };
      S.messages.push(narr);
    }
  } catch (e) {
    S.messages = S.messages.filter((m) => !m.pending);
    stopStream();
    S.live = null; S.abort = null; S.busy = false;
    if (away()) return draw();
    console.error(e);
    S.unsaved = turn; S.scrollEnd = true;
    S.error = `Couldn’t save the passage: ${e?.message || e}`;
    return draw();
  }
  // the passage is safe; what follows is what it changed
  forgetTurn(charId); S.unsaved = null;
  try {
    const presentBefore = new Set(npcs().filter((l) => l.present).map((l) => l.name));
    if (done.continuity?.length) S.notice = `🧩 Continuity fixed: ${done.continuity.join('; ')}`;
    // whoever you brought in joins first, so an exit in this same passage still sends them away.
    // (Talking to someone doesn't bring them: if they're away, the story shows a call, a text — or that they aren't there.)
    if (!done.scene) await setPresent((opts.introduce || []).filter((n) => !(done.cast?.left || []).includes(n)), true);
    const offer = [];
    if (done.cast && settings.newChars === 'ask' && done.cast.fresh?.length) { offer.push(...done.cast.fresh.map((f) => ({ ...f, kind: 'named' }))); done.cast = { ...done.cast, fresh: [] }; }
    offer.push(...(done.cast?.extras || []).map((x) => ({ ...x, kind: 'extra' })));
    if (offer.length && narr?.id) await setNewFaces(narr.id, offer).catch(() => {});
    const added = await applyCast(done.cast);
    await syncStoryTexts(done.cast?.texts || []).catch(() => {});
    if (mode !== 'dream' && !cancelled) await settlePromises(done.cast?.promisesDone || [], turn.promises || []).catch(() => {});
    if (S.talkTo && (done.cast?.left || []).some((n) => n.toLowerCase() === S.talkTo.toLowerCase())) {
      if (!S.notice) S.notice = `${S.talkTo.split(/\s+/)[0]} left the scene — you’re not talking to them any more.`;
      S.talkTo = '';
    }
    if (added.length) await fillAges().catch(() => {});
    const momentWas = S.moment ? { with: [...S.moment.with], n0: S.moment.n0 } : null;
    if (S.moment && start?.event) S.moment.used = [...(S.moment.used || []), start.event].slice(-12);
    if (mode !== 'dream') momentFromTurn(done);
    const momentOver = momentWas && !S.moment ? momentWas : null;
    rewardsFrom(start, done);
    if (mode !== 'dream') await chapterProgress(done.cast, narr?.id).catch(() => {});
    if (mode !== 'dream') setTimeout(() => whileWriting().then(() => runOffscreen({ later: true, force: !!done.scene && narratorCount() - (chronicle()?.offAt || 0) >= 2 })).catch(() => {}), 6000); // the others keep living
    if (mode !== 'dream' && npcs().some(unrated)) setTimeout(() => whileWriting().then(() => rateNpcTraits()).catch(() => {}), 4000); // newcomers get your traits
    if (mode !== 'dream') setTimeout(() => whileWriting().then(() => deepenCast()).catch(() => {}), 9000); // 🧠 and, one at a time, a personality
    if (mode !== 'dream' && !done.cut) setTimeout(() => maybeChapter().catch(() => {}), 2500);
    if (mode !== 'dream' && !cancelled) autoPicture(narr, done);
    if (mode !== 'dream') { applyWearing(done.cast?.wearing || {}); if (!done.cast) trackUndress(done.narrative, { ...(done.outfits || {}) }); }
    if (mode !== 'dream' && done.cast?.state) await applySceneState(done.cast.state).catch(() => {});
    for (const [n, outfit] of Object.entries(done.outfits || {})) { // the narrator changed someone's clothes
      if (n.toLowerCase() === S.char.name.toLowerCase() || /^(you|yourself|the protagonist)$/i.test(n)) { setYouOutfit(outfit); continue; }
      const e = S.lore.find((l) => l.kind === 'character' && l.name.toLowerCase() === n.toLowerCase());
      if (e && outfit && e.outfit !== outfit) { const { id, ...rest } = e; await persistLore({ id, ...rest, outfit }); }
    }
    // the scene log records what actually changed, not what the bookkeeper guessed
    {
      const presentAfter = new Set(npcs().filter((l) => l.present).map((l) => l.name));
      const cast = { entered: [...presentAfter].filter((n) => !presentBefore.has(n) && !added.includes(n)),
        left: [...presentBefore].filter((n) => !presentAfter.has(n)), added };
      if (cast.entered.length || cast.left.length || cast.added.length) meta.cast = cast;
      meta.here = [...presentAfter]; // snapshot: undo/retry/rewind restore exactly this
      const { error } = await S.sb.from('messages').update({ roll: meta }).eq('id', narr.id);
      if (error) throw error;
    }

    // 3. decisions: player actions and dice rolls shape the traits
    // (a Continue passage can change how characters feel too — recorded the same way, so Undo and "How things changed" see it)
    const contChanges = mode === 'continue' && (Object.keys(done.npcChanges || {}).length > 0 || Object.keys(done.npcTraitChanges || {}).length > 0);
    if (mode === 'act' || mode === 'roll' || contChanges) {
      const npcFlat = {};
      for (const [npc, st] of Object.entries(done.npcChanges || {})) for (const [k, v] of Object.entries(st)) npcFlat[`${npc} · ${k}`] = v;
      // only people who were actually in the scene (here now, or here earlier in this passage before leaving)
      const wasHere = new Set([...npcs().filter((e) => e.present).map((e) => e.name), ...(done.cast?.left || []), ...(opts.talkTo ? [opts.talkTo] : [])]);
      for (const [npc, st] of Object.entries(done.npcTraitChanges || {})) if (wasHere.has(npc)) for (const [k, v] of Object.entries(st)) npcFlat[`${npc}${NPC_TRAIT_KEY}${k}`] = v;
      const applied = await applyTraitChanges({ ...(done.traitChanges || {}), ...npcFlat }, +1);
      const r = meta.roll;
      const summary = mode === 'roll' ? (r?.reason || 'Crucial roll') : contChanges ? '(the story continued)' : input;
      const es = await encrypt(S.key, summary);
      const dd = await insertOnce(S.sb, 'decisions', {
        id: turn.decisionId, character_id: S.char.id, message_id: narr.id, summary_ct: es.ct, summary_iv: es.iv,
        d20: r?.d20 ?? null, modifier: r?.modifier ?? null, dc: r?.dc ?? null, total: r?.total ?? null,
        outcome: r?.outcome ?? (contChanges ? 'continue' : opts.talkTo ? 'conversation' : 'action'), trait_used: r?.trait ?? null, random_event: meta.event, trait_changes: applied,
      });
      S.decisions.push({ ...dd, summary });
      if (!contChanges) {
        S.char.turn_count += 1;
        await S.sb.from('characters').update({ turn_count: S.char.turn_count, updated_at: new Date().toISOString() }).eq('id', S.char.id);
      }
    }
    if (spicy() && mode !== 'dream' && mode !== 'begin') { // 💞 what this passage did between you
      for (const r of turn.romances || []) if (r.echoN != null && !cancelled) { const e = npcs().find((x) => x.name === r.name); if (e) { const { id, ...rest } = e; await persistLore({ id, ...rest, echoes: (e.echoes || []).map((x) => (x.n === r.echoN && x.done == null ? { ...x, done: narratorCount() } : x)) }).catch(() => {}); } }
      await coolDown(narratorCount(), done.npcChanges || {}, momentOver).catch(() => {});
      const now = narratorCount(), felt = (n) => Object.entries(done.npcChanges?.[n] || {}).reduce((a, [k, v]) => a + (/^(?:attraction|affection|trust)$/i.test(k) ? Math.abs(v) : 0), 0);
      const who = momentOver ? momentOver.with : S.moment || cancelled ? [] : npcs().filter((e) => desireOn(e) && romantic(e) && felt(e.name) >= 2 && now - (e.bondAt ?? -99) >= 4).map((e) => e.name);
      if (who.length) setTimeout(() => weighRomance(who, narr, momentOver ? { n: now, from: momentOver.n0 || now - 2, moment: true } : { n: now, from: now - 1 }).catch(() => {}), 3500);
    }
    if (added.length) {
      S.notice = added.length === 1 ? `New character: ${added[0]} — tap their face under the passage to see their card.` : `New characters: ${added.join(', ')}.`;
      if (settings.paintNew) for (const n of added) { const e = S.lore.find((l) => l.name === n); if (e?.imagePrompt) paintNpc(e, { auto: true }); }
    }
    if (opts.introduce?.length) S.pendingIntro = (S.pendingIntro || []).filter((n) => !opts.introduce.includes(n));
    stopStream();
    S.live = null; S.busy = false; S.abort = null; S.selected = null; S.scrollEnd = false; S.holdScroll = true; // stay exactly where the reader is
    if (!cancelled && mode !== 'begin' && S.decisions.length && S.decisions.length % 25 === 0)
      S.notice = 'Long story! World → Memory → “Update from story” keeps the narrator consistent.';
    if (cancelled) S.notice = 'Stopped — kept what was written. Use ↻ Retry or ➜ Continue.';
    draw();
    if (!cancelled && !done.cut && mode !== 'begin' && mode !== 'dream') companionAfterTurn(mode, done);
    if (!cancelled && mode !== 'begin' && mode !== 'dream') {
      queueAfterScene(meta.cast?.left || [], done);
      hurryTexts(); // time has passed in the story: whoever owed you a text gets to it
      setTimeout(() => whileWriting().then(() => maybeEventText()).catch(() => {}), 9000 + Math.random() * 14000);
    }
    if (settings.choices && mode !== 'dream' && !cancelled && !done.cut && !inMoment() && S.char?.id === charId) openIdeas(false, true); // 🔀 on their own; nothing waits for them
    if ((settings.autoRead || S.moment?.read) && done.narrative && !cancelled && !done.cut) readAloud(done.narrative);
    // ran out of room or time: carry straight on from where it stopped (up to twice)
    if (done.cut && !cancelled && !opts.resumed) {
      S.notice = '✍ Still writing…';
      return runTurn('continue', { resume: done.narrative, resumed: (opts.resumed || 0) + 1, event: null });
    }
  } catch (e) {
    S.abort = null;
    stopStream();
    fail(new Error(`The passage is saved, but not everything it changed could be: ${e?.message || e}`));
  }
}

function animateDice(roll) {
  let n = 0;
  const tick = () => {
    const el = document.getElementById('liveroll');
    if (!el) return;
    if (n++ < 14) { el.textContent = `🎲 ${1 + Math.floor(Math.random() * 20)}…`; setTimeout(tick, 60); }
    else el.textContent = rollLine(roll);
  };
  tick();
}

async function applyTraitChanges(changes, sign) {
  const applied = {};
  const npcEdits = new Map();
  for (const [key, delta] of Object.entries(changes)) {
    if (!key.includes(' · ')) continue;
    const [npc, rawStat] = key.split(' · ');
    const e = S.lore.find((l) => l.name === npc) || S.lore.find((l) => l.name.toLowerCase() === String(npc).trim().toLowerCase());
    if (!e) continue;
    const base = npcEdits.get(e) || (npcStats(e) ? { ...npcStats(e) } : null);
    const stat = base && Object.keys(base).find((k) => k.toLowerCase().replace(/[\s_-]+/g, ' ') === String(rawStat).trim().toLowerCase().replace(/[\s_-]+/g, ' '));
    if (!stat) continue;
    const cur = base[stat], next = Math.max(0, Math.min(statMax(cur), cur + sign * delta));
    if (next === cur) continue;
    applied[`${e.name} · ${stat}`] = next - cur;
    npcEdits.set(e, { ...base, [stat]: next });
  }
  for (const [e, stats] of npcEdits) { const { id, ...rest } = e; await persistLore({ id, ...rest, stats }); }
  const traitEdits = new Map();
  for (const [key, delta] of Object.entries(changes)) {
    if (!key.includes(NPC_TRAIT_KEY)) continue;
    const [npc, tname] = key.split(NPC_TRAIT_KEY);
    const e = S.lore.find((l) => l.name === npc); if (!e) continue;
    const cur = traitEdits.get(e) || npcTraits(e), t = Object.keys(cur).find((k) => k.toLowerCase() === String(tname).toLowerCase());
    if (!t) continue;
    const next = Math.max(0, Math.min(20, cur[t] + sign * delta));
    if (next === cur[t]) continue;
    applied[`${e.name}${NPC_TRAIT_KEY}${t}`] = next - cur[t];
    traitEdits.set(e, { ...cur, [t]: next });
  }
  for (const [e, traits] of traitEdits) { const { id, ...rest } = e; await persistLore({ id, ...rest, traits }); }
  for (const [name, delta] of Object.entries(changes)) {
    if (name.includes(' · ') || name.includes(NPC_TRAIT_KEY)) continue;
    const t = S.traits.find((x) => x.name === name) || S.traits.find((x) => x.name.toLowerCase() === String(name).trim().toLowerCase());
    if (!t) continue;
    const next = Math.max(0, Math.min(20, t.value + sign * delta));
    if (next === t.value) continue;
    applied[t.name] = next - t.value;
    const { error } = await S.sb.from('traits').update({ value: next }).eq('id', t.id);
    if (error) throw error;
    t.value = next;
  }
  return applied;
}

// Remove the last passage (reverting its trait changes) — used by Undo and Retry.
// Put the scene back to how it was after the latest remaining passage (exact snapshot when there is one).
async function restorePresence(beforeIdx) {
  const prev = S.messages.slice(0, beforeIdx).reverse().find((x) => x.role === 'narrator');
  if (!Array.isArray(prev?.meta?.here)) return false; // older passage without a snapshot
  const want = new Set(prev.meta.here);
  await setPresent(npcs().filter((l) => !want.has(l.name)).map((l) => l.name), false);
  await setPresent([...want], true);
  return true;
}
// Undo / delete / retry of a passage rewinds the chapter with it: events and a climax that passage brought about are
// un-ticked, and if the chapter closed on that passage it opens again (its summary and timeline moments go, its plan returns).
async function rewindChapter(msgId) {
  const ch = chronicle(); if (!ch) return;
  const chapters = ch.chapters || [], last = chapters.at(-1);
  const untick = (plan) => plan ? { ...plan, climaxed: plan.climaxBy === msgId ? false : plan.climaxed, climaxBy: plan.climaxBy === msgId ? undefined : plan.climaxBy, ...(plan.rushBy === msgId ? { rush: false, rushBy: undefined } : {}),
    beats: (plan.beats || []).map((b) => (b.by === msgId ? { ...b, done: false, by: undefined } : b)) } : plan;
  if (last && last.upto === msgId) {
    const rest = chapters.slice(0, -1);
    for (const e of npcs()) if ((e.moments || []).some((x) => x.ch === last.n && x.src !== 'text')) { const { id, ...r } = e; await persistLore({ id, ...r, moments: e.moments.filter((x) => x.ch !== last.n || x.src === 'text') }).catch(() => {}); }
    for (const e of npcs()) { const p = shrinkPersona(e.persona, last.n); if (p !== e.persona) { const { id, ...r } = e; await persistLore({ id, ...r, persona: p }).catch(() => {}); } } // who they were before it
    await persistLore({ ...ch, chapters: rest, text: chronicleText(rest), plan: untick(last.plan) || null, ...(ch.points || last.settled?.points ? { points: untickPoints(last.settled?.points ? [...last.settled.points, ...openPoints(ch.points).filter((p) => p.mine && !last.settled.points.some((x) => x.id === p.id))] : ch.points, last.n) } : {}), ...(last.settled ? { arc: last.settled.arc, arcSince: last.settled.arcSince, pointsFor: last.settled.pointsFor, arcs: (ch.arcs || []).slice(0, -1) } : {}) }); // the main goal it settled is open again too
    S.notice = `📖 Chapter ${last.n} is open again (it ended on the passage you undid).`;
    return;
  }
  const plan = untick(ch.plan);
  if (plan && JSON.stringify(plan) !== JSON.stringify(ch.plan)) await persistLore({ ...ch, plan });
}
// The phones go back with the story: texts sent after a passage that's gone, what they changed, and answers still on their way.
let phoneAge = 0; // goes up with every rewind, so a reply to a text that no longer exists is thrown away
async function rewindPhones(keep, { retold = false } = {}) {
  if (!retold) {
    phoneAge++;
    for (const [k, c] of Chats) if (k.startsWith(`${S.char.id}|`)) { clearTimeout(c.timer); Chats.delete(k); }
    try { if (Number(localStorage.getItem(evtKey()) ?? -99) > keep) localStorage.setItem(evtKey(), String(keep)); } catch {}
  }
  if (!retold && S.moment && (S.moment.n0 || 0) > keep) endMoment(); // it hasn't begun yet
  const chapter = (chronicle()?.chapters || []).length + 1, changes = {}; let texts = 0;
  for (const e of npcs()) {
    const r = rewindPerson(e, keep, { retold, chapter }); if (!r) continue;
    texts += r.texts; for (const [k, v] of Object.entries(r.changes)) changes[k] = (changes[k] || 0) + v;
    await persistLore({ ...r.entry, id: e.id });
  }
  if (!retold) { const r = rewindInbox(chronicle(), keep); if (r) { texts += r.texts; await persistLore(r.entry); } }
  if (Object.keys(changes).length) await applyTraitChanges(changes, -1);
  if (!retold) for (const e of npcs()) if ((e.texts || []).some((x) => x.from === 'you' && x.seen === false)) answerSoon(e.name, 4000); // sent before that point and still waiting
  return texts;
}
const textsAfter = (keep) => npcs().reduce((n, e) => n + (e.texts || []).filter((m) => m.from !== 'sys' && (m.n ?? 0) > keep).length, 0) + inbox().filter((m) => (m.at ?? 0) > keep && (m.kind === 'text' || m.kind === 'call')).length;
async function removeNarrator(m, { retold = false } = {}) {
  await rewindChapter(m.id).catch(() => {});
  { // which passage this is, counted the way the phones count
    const said = S.messages.filter((x) => x.role === 'narrator' && !x.pending), at = said.indexOf(m) + 1;
    if (at && at === said.length) S.textsGone = await rewindPhones(at - 1, { retold });
    else if (at) for (const e of [...npcs(), chronicle()].filter(Boolean)) { const next = closeGap(e, at); if (next) await persistLore(next); }
  }
  if (m.meta?.before && S.messages.filter((x) => x.role === 'narrator').at(-1)?.id === m.id) await restoreScene(m.meta.before).catch(() => {});
  const idx = S.messages.indexOf(m);
  // new characters this passage created are removed; everyone else goes back to where they were
  const c = m.meta?.cast;
  await revertCast({ added: c?.added || [] });
  if (!(await restorePresence(idx))) await revertCast({ entered: c?.entered || [], left: c?.left || [] });
  const dec = S.decisions.find((d) => d.message_id === m.id);
  if (dec) {
    await applyTraitChanges(dec.trait_changes || {}, -1);
    await S.sb.from('decisions').delete().eq('id', dec.id);
    S.decisions = S.decisions.filter((d) => d.id !== dec.id);
    S.char.turn_count = Math.max(0, S.char.turn_count - 1);
    await S.sb.from('characters').update({ turn_count: S.char.turn_count }).eq('id', S.char.id);
  }
  const { error } = await S.sb.from('messages').delete().eq('id', m.id);
  if (error) throw error;
  S.messages = S.messages.filter((x) => x.id !== m.id);
  S.images = S.images.filter((x) => x.message_id !== m.id);
}

async function deleteMessage(m) {
  if (!m || S.busy || heldUp()) return;
  if (m !== lastMsg() && !confirm('Delete this part of the story?')) return;
  try {
    if (m.role === 'narrator') await removeNarrator(m);
    else {
      const { error } = await S.sb.from('messages').delete().eq('id', m.id);
      if (error) throw error;
      S.messages = S.messages.filter((x) => x.id !== m.id);
    }
    S.editing = null;
    draw();
  } catch (e) { fail(e); }
}
// ↷ Redo: before each Undo, the exact stored rows it will touch are copied (still encrypted). Redo puts them back
// as they were — the passage, its picture, trait and feelings changes, who's here, scene and chapter progress.
// Only valid until something new is added to the story.
const stripUid = ({ user_id, ...r }) => r;
async function captureRedo(m) {
  const cid = S.char.id, q = (t) => S.sb.from(t).select('*').eq('character_id', cid);
  const [ch, lore, traits, msg, dec, img] = await Promise.all([
    S.sb.from('characters').select('*').eq('id', cid).single(), q('lore_entries'), q('traits'),
    S.sb.from('messages').select('*').eq('id', m.id).single(), S.sb.from('decisions').select('*').eq('message_id', m.id),
    S.sb.from('images').select('*').eq('message_id', m.id)]);
  for (const r of [ch, lore, traits, msg, dec, img]) if (r.error) throw r.error;
  return { charId: cid, character: ch.data, lore: lore.data.map(stripUid), traits: traits.data.map(stripUid),
    message: stripUid(msg.data), decisions: dec.data.map(stripUid), images: img.data.map(stripUid) };
}
const redoTop = () => { const r = S.redo?.at(-1); return r && r.charId === S.char?.id && r.after === (lastMsg()?.id || null) ? r : null; };
async function redoLast() {
  const r = redoTop(); if (!r || S.busy || heldUp()) return;
  S.busy = true; phoneAge++; draw(); // the phones come back as they were, too
  for (const c of Chats.values()) clearTimeout(c.timer); Chats.clear();
  try {
    const { id, user_id, created_at, updated_at, ...ch } = r.character;
    const steps = [
      () => S.sb.from('characters').update(ch).eq('id', id),
      () => S.sb.from('lore_entries').upsert(r.lore, { onConflict: 'id' }),
      () => S.sb.from('traits').upsert(r.traits, { onConflict: 'id' }),
      () => S.sb.from('messages').insert(r.message),
      () => r.decisions.length && S.sb.from('decisions').insert(r.decisions),
      () => r.images.length && S.sb.from('images').insert(r.images)];
    for (const f of steps) { const res = await f(); if (res?.error) throw res.error; }
    S.redo.pop();
    if (r.draft != null && S.draft === r.draft) S.draft = '';
    S.busy = false;
    await openCharacter({ ...r.character });
    S.notice = 'Redone.'; draw();
  } catch (e) { S.busy = false; fail(e); }
}
// Undo the last step: a passage goes (and its stat, trait and scene changes are reversed); your own action comes back to the text box.
async function undoLast() {
  const m = lastMsg();
  if (!m || S.busy || heldUp()) return;
  stopReading();
  const mine = m.role === 'player' && m.meta?.kind !== 'story' ? m.text : null;
  const snap = await captureRedo(m).catch(() => null);
  await deleteMessage(m);
  if (snap && !S.messages.includes(m)) {
    if (!redoTop()) S.redo = [];
    S.redo.push({ ...snap, after: lastMsg()?.id || null, draft: mine != null ? null : undefined });
    if (S.redo.length > 10) S.redo.shift();
  }
  if (mine != null && !S.messages.includes(m)) {
    const said = mine.match(/^>\s*(?:You|I) say(?: to [^,]+)?,\s*"([\s\S]*)"\s*$/i);
    S.draft = said ? said[1] : mine.replace(/^>\s*/, '');
    if (m.meta?.talkTo) S.talkTo = m.meta.talkTo;
    S.inputMode = m.meta?.kind === 'talk' ? 'say' : 'do';
  }
  if (snap && S.redo?.at(-1)) S.redo.at(-1).draft = mine != null ? S.draft : null;
  const gone = m.role === 'narrator' && !S.messages.includes(m) ? S.textsGone || 0 : 0;
  S.notice = mine != null ? 'Undone — your words are back in the box. ↷ Redo brings it all back.' : `Undone${gone ? `, with the ${gone === 1 ? 'text' : `${gone} texts`} sent after it` : ''}. ↷ Redo brings it back.`;
  draw();
  if (mine != null) expandComposer();
}

async function retryLast() {
  const m = lastMsg();
  if (!m || m.role !== 'narrator' || S.busy || heldUp()) return;
  const meta = m.meta || {};
  try {
    await removeNarrator(m, { retold: true }); // the same moment told again: your chats since then stay
    if (meta.mode === 'act') {
      const player = lastMsg();
      if (player?.role !== 'player') return runTurn('continue');
      if (player.meta?.kind === 'story') return runTurn('continue', { event: meta.event, eventDetail: meta.eventDetail });
      return runTurn('act', { input: player.text, existingPlayer: true, historyBefore: S.messages.slice(0, -1),
        event: meta.event, eventDetail: meta.eventDetail, talkTo: player.meta?.talkTo || undefined,
        // same dice if this action was rolled; no fresh surprise roll if it wasn't
        ...(meta.roll ? { fixedRoll: { roll: meta.roll, sig: meta.sig } } : { noSurprise: true }) });
    }
    if (meta.mode === 'roll') {
      // same dice, new words — the signed roll stops retries from becoming rerolls
      return runTurn('roll', { fixedRoll: { roll: meta.roll, sig: meta.sig }, request: { trait: meta.roll?.trait, reason: meta.roll?.reason }, event: meta.event });
    }
    return runTurn(meta.mode === 'begin' ? 'begin' : 'continue', { event: meta.event, eventDetail: meta.eventDetail, introduce: meta.introduce });
  } catch (e) { fail(e); }
}

async function saveEdit(m) {
  const text = val('edit');
  try {
    const e = await encrypt(S.key, text);
    const { error } = await S.sb.from('messages').update({ ciphertext: e.ct, iv: e.iv }).eq('id', m.id);
    if (error) throw error;
    m.text = text; S.editing = null; draw();
  } catch (e) { fail(e); }
}

// ---------- pictures: your saved look, image API, the shot planner ----------
const lookKey = () => `ff_ptags_${S.char?.id}`;
const savedLook = () => { try { return localStorage.getItem(lookKey()) || ''; } catch { return ''; } };
const setLook = (v, fill = '') => { try { v ? localStorage.setItem(lookKey(), v) : localStorage.removeItem(lookKey()); fill ? localStorage.setItem(`${lookKey()}_fill`, fill) : localStorage.removeItem(`${lookKey()}_fill`); } catch {} };
const lookFill = () => { try { return localStorage.getItem(`${lookKey()}_fill`) || ''; } catch { return ''; } }; // the part of it that wasn't in your words
// ---------- 👗 Wardrobe: what everyone has on right now (pictures draw exactly this) ----------
const CLOTH_RE = /\b(shirt|t-shirt|blouse|top|crop top|tank top|camisole|sweater|hoodie|cardigan|jacket|coat|blazer|vest|uniform|serafuku|tie|necktie|dress|gown|sundress|skirt|miniskirt|pants|trousers|jeans|shorts|leggings|tights|pantyhose|stockings|thighhighs|socks|shoes|boots|sneakers|heels|sandals|robe|kimono|apron|armor|armour|cloak|cape|scarf|gloves|hat|cap|bra|panties|underwear|lingerie|bikini|swimsuit|pajamas|nightgown|towel)s?\b/i;
const usualClothes = (e) => String(e?.imagePrompt || '').split(',').map((x) => x.trim()).filter((x) => CLOTH_RE.test(x)).join(', ');
function applyWearing(wearing) {
  for (const [who, tags] of Object.entries(wearing || {})) {
    if (who === '__you__') { if (!UNDRESSED.test(tags) || youAdult()) setYouOutfit(tags); continue; }
    const e = S.lore.find((l) => l.name === who);
    if (!e || (UNDRESSED.test(tags) && !isAdult(e)) || e.outfit === tags) continue;
    const { id, ...rest } = e; e.outfit = tags;
    persistLore({ id, ...rest, outfit: tags }).catch(() => {});
  }
}
function placeRow() {
  const sc = sceneArt();
  return h('div', { class: 'wardrow' },
    h('div', { class: 'row' }, h('strong', { class: 'grow' }, '📍 The place'), h('span', { class: 'muted small' }, sc.locked ? '🔒 kept' : sc.setting ? 'follows the story' : 'not set yet')),
    h('input', { value: sc.setting || '', placeholder: 'set by the next picture — or type it (e.g. bedroom, night, fairy lights, white sheets)',
      onchange: (ev) => { const v = ev.target.value.trim(); setSceneArt(v ? { ...sc, setting: v, seed: sc.seed ?? newSeed() } : {}); draw(); } }),
    h('div', { class: 'chips' },
      h('button', { class: `chip pick ${sc.locked ? 'on' : ''}`, disabled: !sc.setting, onclick: () => { setSceneArt({ ...sc, locked: !sc.locked }); draw(); } }, sc.locked ? '🔒 Kept in every picture' : '🔓 Keep this place'),
      h('button', { class: 'chip pick', onclick: () => { setSceneArt({}); draw(); } }, '↻ New place next picture')),
    h('p', { class: 'muted small' }, 'Pictures in the same place reuse its room, props and look. It changes when the story moves on — unless you keep it.'));
}
// 📍 The Scene panel: everything about the scene in one place — where and when, who's here, what each of them is wearing and
// doing, and what's still unresolved. It updates after every passage; anything you change here is what the narrator and
// the pictures use next.
function wardrobeSheet() {
  const here = npcs().filter((l) => l.present), others = npcs().filter((l) => !l.present);
  const st = sceneState() || {};
  const saveState = async (patch) => { try { await setSceneState({ ...(sceneState() || {}), ...patch }); draw(); } catch (err) { fail(err); } };
  const setDoing = (who, v) => { const doing = { ...((sceneState() || {}).doing || {}) }; if (v) doing[who] = v; else delete doing[who]; saveState({ doing }); };
  const row = (name, current, usual, adult, save, doingKey) => h('div', { class: 'wardrow' },
    h('div', { class: 'row' }, h('strong', { class: 'grow' }, name), current ? h('span', { class: 'muted small' }, UNDRESSED.test(current) ? '🔥' : '👕') : h('span', { class: 'muted small' }, 'usual clothes')),
    doingKey ? h('input', { value: st.doing?.[doingKey] || '', placeholder: 'doing / holding (e.g. sitting on the bed, holding a wine glass)', onchange: (ev) => setDoing(doingKey, ev.target.value.trim()) }) : null,
    settings.wardrobe ? h('input', { value: current || '', placeholder: usual ? `wearing — usual: ${usual}` : 'wearing (tags, e.g. red sundress, sandals)', onchange: (ev) => save(ev.target.value.trim()) }) : null,
    settings.wardrobe ? h('div', { class: 'chips' },
      ...(adult ? [['nude', 'Nude'], ['underwear only', 'Underwear'], ['topless', 'Topless'], ['bottomless', 'Bottomless'], ['towel', 'Towel']] : []).map(([v, l]) => h('button', { class: `chip pick ${current === v ? 'on' : ''}`, onclick: () => save(v) }, l)),
      h('button', { class: 'chip pick', onclick: () => save('') }, '↺ Usual clothes')) : null);
  const saveNpc = (e) => async (v) => { const { id, ...rest } = e; try { await persistLore({ id, ...rest, outfit: v || undefined }); e.outfit = v || undefined; draw(); } catch (err) { fail(err); } };
  const field = (k, label, ph) => h('label', { class: 'scenefield' }, h('span', { class: 'muted small' }, label),
    h('input', { value: st[k] || '', placeholder: ph, onchange: (ev) => saveState({ [k]: ev.target.value.trim() || undefined }) }));
  return sheet('📍 Scene',
    h('p', { class: 'muted small' }, 'Where things stand right now. It updates after every passage, the narrator continues from exactly this, and pictures draw it. Change anything — Undo rolls it back with the passage.'),
    field('place', 'Where', 'e.g. Mindy’s dorm room'), field('time', 'When', 'e.g. late night'), field('mood', 'Mood', 'e.g. tense, flirty'),
    h('h3', {}, 'Who’s here'),
    row(`You (${S.char.name})`, youOutfit(), '', youAdult(), (v) => { setYouOutfit(v); draw(); }, '__you__'),
    ...here.map((e) => row(e.name, e.outfit, usualClothes(e), isAdult(e), saveNpc(e), e.name)),
    here.length ? null : h('p', { class: 'muted small' }, 'Nobody else is here.'),
    h('h3', {}, 'Still unresolved'),
    h('textarea', { rows: 3, value: (st.threads || []).join('\n'), placeholder: 'One per line: promises, questions, dangers still hanging…',
      onchange: (ev) => saveState({ threads: ev.target.value.split(/\n+/).map((x) => x.trim()).filter(Boolean).slice(0, 5) }) }),
    h('h3', {}, 'In pictures'),
    placeRow(),
    h('label', { class: 'muted small block' }, h('input', { type: 'checkbox', checked: settings.wardrobe, onchange: (ev) => { settings.wardrobe = ev.target.checked; draw(); } }), ' Track clothing and draw exactly what everyone has on'),
    settings.wardrobe ? h('button', { class: 'chip pick', onclick: () => {
      setYouOutfit('');
      for (const e of npcs()) if (e.outfit) { const { id, ...rest } = e; e.outfit = undefined; persistLore({ id, ...rest, outfit: undefined }).catch(() => {}); }
      S.notice = 'Everyone is back in their usual clothes.'; syncToast(); draw();
    } }, '👕 Everyone back in usual clothes') : null,
    others.length && settings.wardrobe ? h('details', {}, h('summary', { class: 'muted small' }, `Clothes of people not here (${others.length})`), ...others.map((e) => row(e.name, e.outfit, usualClothes(e), isAdult(e), saveNpc(e)))) : null,
    h('button', { class: 'big', onclick: () => { S.sheet = null; draw(); } }, 'Done'));
}

// Who is (un)dressed: read from the passage itself, so a character who got naked stays naked in pictures until they dress again.
const UNDRESS_CUE = /\b((?:is|are|was|were|stands?|stood|lies|lay|lying|sits?|sat|completely|fully|now|stark) (?:naked|nude)|undress(?:es|ed|ing)? (?:her|him|them|you|herself|himself|themselves|yourself)?|strip(?:s|ped|ping)? (?:off|down|naked)|bare[- ]naked|takes? off (?:all )?(?:her|his|their|your) clothes|took off (?:all )?(?:her|his|their|your) clothes|slips? out of (?:her|his|their|your) (?:clothes|dress|robe|towel)|slipped out of (?:her|his|their|your) (?:clothes|dress|robe|towel)|wearing nothing|nothing but (?:a|the) (?:sheet|towel|blanket)|(?:her|his|your|their) clothes (?:fall|fell|pool|pooled|lie|lay) (?:to|on) the floor)\b/i;
const DRESS_CUE = /\b(gets? dressed|got dressed|getting dressed|dress(?:es|ed)? (?:herself|himself|themselves|yourself)|pulls? (?:on|her|his|their|your) (?:clothes|dress|shirt|jeans|pants|robe|hoodie)|pulled (?:on|her|his|their|your) (?:clothes|dress|shirt|jeans|pants|robe|hoodie)|puts? (?:her|his|their|your) clothes (?:back )?on|put (?:her|his|their|your) clothes (?:back )?on|clothes back on|redress\w*|buttons? (?:up )?(?:her|his|their|your) (?:shirt|blouse))\b/i;
function trackUndress(text, tagged = {}) {
  if (!text || !S.char) return;
  const sentences = String(text).replace(/[“"][^”"]*[”"]/g, ' ').split(/(?<=[.!?…])\s+/); // ignore dialogue
  const here = npcs().filter((l) => l.present);
  const already = new Set(Object.keys(tagged).map((n) => n.toLowerCase()));
  let lastNamed = [];
  for (const sent of sentences) {
    const named = here.filter((l) => [l.name, l.name.split(/\s+/)[0], ...(l.keys || [])].some((k) => k && k.length > 2 && new RegExp(`\\b${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(sent)));
    const both = /\b(you both|both of you|the two of you|together|each other)\b/i.test(sent);
    const you = /^\s*(you|your)\b/i.test(sent) || /\byou (?:strip|undress|slip|take|get|pull|put|button)/i.test(sent) || both;
    const who = named.length ? named : /\b(she|her|he|his|him|they|their)\b/i.test(sent) ? lastNamed : [];
    if (named.length) lastNamed = named;
    const undress = UNDRESS_CUE.test(sent), dress = DRESS_CUE.test(sent);
    if (!undress && !dress) continue;
    const set = dress ? '' : 'nude';
    for (const e of (both ? here : who)) {
      if (already.has(e.name.toLowerCase()) || (set && !isAdult(e)) || (e.outfit || '') === set) continue;
      const { id, ...rest } = e; e.outfit = set || undefined;
      persistLore({ id, ...rest, outfit: set || undefined }).catch(() => {});
    }
    if (you && (set ? youAdult() : true) && !already.has(S.char.name.toLowerCase())) setYouOutfit(set);
  }
}
// outfits that mean "out of their clothes" — the picture takes the clothes off their usual look instead
const UNDRESSED = /\b(nude|naked|undressed|unclothed|topless|shirtless|bottomless|underwear|lingerie|panties|bra|towel|sheet|blanket|nothing)\b/i;
const youOutfit = () => { try { return localStorage.getItem(`ff_poutfit_${S.char?.id}`) || ''; } catch { return ''; } };
const setYouOutfit = (v) => { try { v ? localStorage.setItem(`ff_poutfit_${S.char?.id}`, v) : localStorage.removeItem(`ff_poutfit_${S.char?.id}`); } catch {} };
// after a picture: if explicit was expected but someone in it has no confirmed adult age, say who
function explainSfw(j) {
  if (j?.heldBack === 'pictures-off') S.notice = '🔞 Explicit pictures are off for this story, so anyone undressed is shown under the covers. Turn them on in Settings → ✦ Story & AI → 🔞 Explicit pictures.';
  else if (j?.heldBack === 'not-spicy') S.notice = '🔞 This story isn’t set to romance & heat, so everyone stays dressed in pictures.';
  if (j?.notAdult?.length) S.notice = `🔞 Kept everyone dressed: ${j.notAdult.join(', ')} ${j.notAdult.length === 1 ? 'has' : 'have'} no age of 18+ on their card (tap their face → Age). Explicit pictures need everyone shown to be a confirmed adult.`;
}
// 📍 The place in pictures: remembered per story, so pictures in the same place keep the same room, props and look
// (and the same seed). It moves on when the story does; locking it keeps it no matter what.
const sceneKey = () => `ff_scene_${S.char?.id || 'none'}`;
function sceneArt() { try { return JSON.parse(localStorage.getItem(sceneKey()) || 'null') || {}; } catch { return {}; } }
function setSceneArt(v) { try { localStorage.setItem(sceneKey(), JSON.stringify(v)); } catch {} }
const newSeed = () => Math.floor(Math.random() * 4294967000);
function rememberPlace(plan) {
  if (!plan?.setting) return;
  const sc = sceneArt();
  if (sc.locked) return;
  setSceneArt(!sc.setting || plan.moved ? { setting: plan.setting, seed: newSeed() } : { ...sc, setting: plan.setting, seed: sc.seed ?? newSeed() });
}
// the answer comes with word of what it's waiting for along the way
async function readSteps(res, onStep) {
  const reader = res.body.getReader(), dec = new TextDecoder(); let buf = '', out = null;
  const eat = (line) => { if (!line.startsWith('data:')) return; try { const o = JSON.parse(line.slice(5)); if (o.done) out = o; else if (o.step) onStep(o.step); } catch { /* half a line */ } };
  for (;;) { const { value, done } = await reader.read(); if (done) break; buf += dec.decode(value, { stream: true }); let k; while ((k = buf.indexOf('\n')) >= 0) { eat(buf.slice(0, k).trim()); buf = buf.slice(k + 1); } }
  eat(buf.trim());
  return out || { status: 502, body: { error: 'The connection dropped before the picture was planned. Try again.' } };
}
async function imageApi(body, onStep = null) {
  const sp = S.char ? spice() : {};
  const extra = { nsfw: !!(sp.art && sp.heat === 'explicit' && youAdult()), spicy: !!(S.char && spicy()), protagonist: S.char?.name,
    ...(S.moment && spicy() ? { intimate: true, stage: S.moment.stage } : {}), ...(youAge() ? { protagonistAge: youAge() } : {}), ...(youAdult() && youFigure() ? { figure: youFigure() } : {}),
    ages: Object.fromEntries(npcs().filter((l) => l.age != null && l.age !== '').map((l) => [l.name, Number(l.age)])) };
  if (body.kind !== 'portrait' && ['plan', 'render', 'build'].includes(body.action || 'render') && S.char) { const sc = sceneArt(); if (sc.setting || sc.seed != null) extra.scene = sc; if (sceneState()) extra.sceneState = sceneState(); }
  const res = await fetch('/api/image', { method: 'POST', headers: { ...authHeaders(), ...(onStep ? { accept: 'text/event-stream' } : {}) },
    body: JSON.stringify({ model: imageModelNow(), artStyle: settings.artStyle, when: 'asked', ...(['plan', 'revise'].includes(body.action) && settings.planning === 'quick' ? { quick: true } : {}), ...extra, ...body }) }); // 'auto' when nobody tapped for it: it waits its turn
  const live = onStep && /event-stream/.test(res.headers.get('content-type') || '') ? await readSteps(res, onStep) : null, status = live ? live.status : res.status;
  const j = live ? live.body || {} : await res.json().catch(() => ({}));
  if (!(status >= 200 && status < 300)) throw new Error((j.error || `Error ${status}`) + (j.detail ? ` — ${j.detail}` : ''));
  if (j.plan && body.kind !== 'portrait' && !body.pov) rememberPlace(j.plan);
  if (body.action === 'render') { afterRender(j); if (!body.pov) explainSfw(j); }
  return j;
}
// Even with the wardrobe off, being out of their clothes always reaches the picture (the wardrobe setting is about outfits, not nudity).
const sendOutfit = (o) => (o && (settings.wardrobe || UNDRESSED.test(o)) ? o : undefined);
const heroInfo = () => ({ name: S.char.name, genre: S.char.genre, appearance: S.char.appearance, backstory: S.char.backstory, ...(sendOutfit(youOutfit()) ? { outfit: youOutfit() } : {}) });
const castPayload = (names) => npcs().filter((n) => !names || names.includes(n.name))
  .map((n) => ({ name: n.name, outfit: sendOutfit(n.outfit), imagePrompt: n.imagePrompt || '',
    text: n.imagePrompt ? '' : fillNames(n.text, S.char.name, n.name).slice(0, 400),
    ...(isAdult(n) ? { figure: n.figure || undefined, about: fillNames(n.text, S.char.name, n.name).slice(0, 600) } : {}) }));
// ---------- selfies: a character sends you a picture of themselves, in the current scene, in their current mood ----------
const NO_PHONES = /fantasy|medieval|middle ages|historical|victorian|regency|ancient|roman|viking|western|pirate|samurai|feudal|1[0-8]\d\ds/i;
function selfieMood(e) {
  const st = e?.stats || {};
  const get = (re) => { const k = Object.keys(st).find((x) => re.test(x)); return k == null ? null : st[k] / statMax(st[k]); };
  const hostile = get(/hostil|anger|hate/i) ?? 0.2, warm = Math.max(get(/affection|love|fond|attract|obsess|devot/i) ?? 0, get(/trust/i) ?? 0.5);
  if (hostile >= 0.6) return { expression: 'annoyed, rolling eyes, frown', pose: 'half-hearted', tone: 'reluctant' };
  if (warm >= 0.75 && isAdult(e) && S.char && spice().art && spice().heat === 'explicit')
    return { expression: 'seductive smile, blush, half-closed eyes, parted lips', pose: 'seductive pose, leaning toward camera', tone: 'flirty, suggestive' };
  if (warm >= 0.75) return { expression: 'flirty smile, wink, blush', pose: 'peace sign, leaning toward camera', tone: 'flirty' };
  if (warm >= 0.5) return { expression: 'happy, bright smile', pose: 'peace sign', tone: 'friendly' };
  return { expression: 'slight smile', pose: '', tone: 'polite' };
}
async function askSelfie(name, msg = null) {
  const e = S.lore.find((l) => l.name === name);
  if (!e) return;
  const at = msg || [...S.messages].reverse().find((m) => m.role === 'narrator' && m.id);
  if (!at) return fail('Start the story first — a selfie needs a scene to be taken in.');
  if (S.painting) return;
  startPaint(`selfie:${name}`); S.sheet = null; S.notice = `📸 Asking ${name.split(/\s+/)[0]} for a selfie…`; draw();
  try {
    const phones = !NO_PHONES.test(`${S.char.genre || ''} ${S.char.backstory || ''}`.slice(0, 600));
    const mood = selfieMood(e);
    let plan;
    try {
      plan = (await imageApi({ action: 'plan', moment: `${name} takes a ${mood.tone} selfie to send to ${S.char.name}, right where they are now`,
        text: at.text || '', character: heroInfo(), cast: castPayload([name]), only: [name] }, paintStep)).plan;
    } catch { plan = null; }
    plan = {
      moment: `${name}'s selfie`, setting: plan?.setting || 'indoors', lighting: plan?.lighting || 'soft lighting', mood: plan?.mood || '',
      camera: phones ? 'selfie, pov, upper body, from above, looking at viewer, close-up' : 'upper body, looking at viewer, close-up, portrait',
      natural: `${name} ${phones ? 'takes a selfie with a phone' : 'poses for a quick portrait'}, looking straight at the viewer.`,
      people: [{ name, position: 'center', pose: [phones ? 'holding phone, arm up, selfie' : '', mood.pose].filter(Boolean).join(', '),
        expression: mood.expression, action: null }],
    };
    paintNow();
    const j = await imageApi({ action: 'render', kind: 'scene', plan, character: heroInfo(), cast: castPayload([name]) });
    const saved = await saveImage('scene', at.id, j.image);
    picSpots(saved?.id, j.characters, j.plan?.lines, { plan: j.plan, seed: j.seed });
    at.meta = { ...(at.meta || {}), selfies: { ...(at.meta?.selfies || {}), [saved.id]: name } };
    await S.sb.from('messages').update({ roll: at.meta }).eq('id', at.id);
    endPaint(); S.notice = null;
    S.lightbox = { url: saved.url, caption: `📸 ${name}` };
    draw();
  } catch (err) { endPaint(); S.notice = null; fail(err); }
}
const selfieWanted = (text) => /\b(selfie|selfies|pic|pics|photo|photos|picture of (you|yourself)|send me a picture)\b/i.test(String(text || ''));

// Your appearance as image tags — made once from Appearance, then reused so you look the same in every picture.
async function ensureLook(when = 'asked') {
  let look = savedLook();
  if (!look) { look = (await imageApi({ action: 'tags', when, character: heroInfo() })).tags || ''; if (look) setLook(look); }
  return look;
}
// Before a main picture is painted: settle what the look leaves open (hair length, eye colour, freckles…). The picture is drawn
// from it and it's kept with the look, so story pictures from then on show the person in the main picture.
async function settleFor(name, look, fill, about, when = 'asked') {
  const base = withoutFill(look, fill);
  try { const j = await imageApi({ action: 'look', when, kind: 'portrait', look: base, before: fill || '', character: { name, genre: S.char.genre, appearance: String(about || '').slice(0, 1200) } }, paintStep); if (j.look) return { look: j.look, fill: j.fill || '' }; } catch {}
  return { look, fill: fill || '' }; // couldn't ask: as it was
}
// Pictures load on demand: a story opens with just the list of its pictures, and each one is fetched and decrypted
// when it scrolls near the screen (or something needs it). Opening a long, picture-heavy story stays quick and cheap.
const imageLoads = new Map();
function ensureImage(p) {
  if (!p || p.url) return Promise.resolve(p?.url);
  if (p.broken) return Promise.reject(new Error('This picture can’t be opened.'));
  if (!imageLoads.has(p.id)) imageLoads.set(p.id, (async () => {
    const { data, error } = await S.sb.from('images').select('data_ct,data_iv').eq('id', p.id).single();
    if (error) throw error;
    p.url = await openPicture(data.data_ct, data.data_iv);
    // unreadable (e.g. saved under another passphrase): remember that, so nothing keeps retrying it in a loop
    if (!p.url) { p.broken = true; throw new Error('This picture can’t be opened.'); }
    await shapeOf(p);
    return p.url;
  })().finally(() => imageLoads.delete(p.id)));
  return imageLoads.get(p.id);
}
let lazyDraw = null;
const imgObserver = 'IntersectionObserver' in window ? new IntersectionObserver((entries) => {
  for (const en of entries) {
    if (!en.isIntersecting) continue;
    imgObserver.unobserve(en.target);
    const p = S.images.find((i) => i.id === en.target.dataset.img);
    ensureImage(p).then(() => { clearTimeout(lazyDraw); lazyDraw = setTimeout(draw, 60); }).catch(() => { en.target.textContent = 'Picture unavailable'; });
  }
}, { rootMargin: '1200px 0px' }) : null;
// read the picture's proportions (and decode it) before it goes on the page
async function shapeOf(p) {
  try { const im = new Image(); im.src = srcOf(p.url); await Promise.race([im.decode(), new Promise((r) => setTimeout(r, 2500))]); if (im.naturalWidth) p.ar = `${im.naturalWidth}/${im.naturalHeight}`; } catch {}
}
function lazyPic(p, cls = 'artph') {
  const el = h('div', { class: cls, 'data-img': p.id }, h('span', { class: 'muted small' }, '🖼 Loading picture…'));
  if (imgObserver) imgObserver.observe(el); else ensureImage(p).then(() => draw()).catch(() => {});
  return el;
}
async function saveImage(kind, messageId, dataUrl, replaceId) {
  const url = await toJpegDataUrl(dataUrl);
  const { data, error } = await S.sb.from('images').insert({ character_id: S.char.id, message_id: messageId ?? null, kind, ...(await sealPicture(url)) }).select().single();
  if (error) throw error;
  S.images.push({ id: data.id, kind, message_id: data.message_id, url });
  const stale = kind === 'portrait' ? S.images.filter((i) => i.kind === 'portrait' && i.id !== data.id).map((i) => i.id) : replaceId ? [replaceId] : [];
  if (stale.length) { await S.sb.from('images').delete().in('id', stale); S.images = S.images.filter((i) => !stale.includes(i.id)); }
  return { id: data.id, url };
}

// --- the picture sheet: Moment → Shot plan → Picture ---
const sentencesOf = (text) => String(text || '').replace(/\s+/g, ' ').split(/(?<=[.!?…]["”’]?)\s+(?=[“"A-Z])/).map((s) => s.trim()).filter((s) => s.length > 12).slice(0, 24);
function openShot(message, { replaceId } = {}) {
  S.sheet = { type: 'shot', messageId: message?.id ?? null, step: 'moment', moment: '', plan: null, result: null, replaceId: replaceId || null,
    pick: new Set([S.char.name, ...npcs().filter((n) => n.present).map((n) => n.name)]), desc: '' };
  draw();
}
const shotMsg = () => S.messages.find((m) => m.id === S.sheet?.messageId) || null;
const sheetBusy = (label) => { S.sheet.busy = label; draw(); };

async function planIt() {
  const sh = S.sheet, msg = shotMsg();
  const only = msg ? null : [...sh.pick];
  sh.desc = val('shotdesc') || sh.desc;
  if (!msg && !sh.desc.trim()) return fail('Describe what’s happening first.');
  sheetBusy('Planning the shot…');
  try {
    const { plan } = await imageApi({ action: 'plan', moment: msg ? sh.moment : sh.desc, text: msg?.text || '', character: heroInfo(),
      cast: castPayload(only), only });
    if (!plan.people.length && only?.length) plan.people = only.map((n, i) => ({ name: n, position: ['left', 'right', 'center', 'far left', 'far right'][i] || 'center', pose: '', expression: '', action: null }));
    S.sheet.plan = plan; S.sheet.step = 'plan';
  } catch (e) { S.error = e.message; }
  if (S.sheet) S.sheet.busy = null; draw();
}

// 🔞 tags the player can pick (the server only accepts these, and only for adults with explicit pictures on)
const SEX_TAGS = {"acts":["sex","vaginal","anal","penetration","implied sex","after sex","kissing","french kiss","deep kiss","tongue","groping","breast grab","ass grab","fingering","handjob","fellatio","deepthroat","cunnilingus","paizuri","69","facesitting","tribadism","scissoring","masturbation","mutual masturbation","grinding","licking","nipple licking","neck kiss","hickey","cum","cum in pussy","cum on body","cum on breasts","creampie","orgasm","squirting","ejaculation","penis in vagina","cowgirl sex","missionary sex","doggystyle sex","pronebone sex","imminent penetration","imminent vaginal","thigh sex","footjob","buttjob","breast sucking","nipple tweak","breast press","ear licking","kissing neck","hug","grabbing another's breast","hand on another's ass","oral","licking penis","testicle sucking","cooperative fellatio","double handjob"],"positions":["missionary","cowgirl position","reverse cowgirl position","doggystyle","sex from behind","prone bone","spooning","standing sex","against wall","suspended congress","lotus position","mating press","girl on top","boy on top","straddling","lying on person","on back","on stomach","all fours","kneeling","legs up","spread legs","leg lock","sitting on lap","bent over","face-to-face","pov","sit astride","upside-down","bend down","lying","wide spread legs","wide spread knees","leg grab","reverse suspended congress","full nelson","amazon position","upright straddle","reverse upright straddle","piledriver (sex)","folded","top-down bottom-up","standing split","leg up","legs over head","on side","sitting on person","reverse spooning","squatting cowgirl position","reverse standing position","standing missionary","symmetrical docking","head between thighs","carrying","against glass","on desk","on table","on couch","in shower","bathtub","leg wrap","arms around neck","hands on another's hips","holding another's wrist","pinned","face down ass up"],"details":["sweat","heavy breathing","blush","ahegao","rolling eyes","tongue out","open mouth","moaning","trembling","saliva","saliva trail","motion lines","steam","torn clothes","clothes pull","skirt lift","shirt lift","panties aside","clothed sex","bedroom","on bed","messy sheets","pillow grab","sheet grab","hand on another's hip","holding hands","interlocked fingers","nipples","pussy","penis","erection","uncensored","motion lines","motion blur","bouncing breasts","jiggle","trembling legs","arched back","toes curling","cum drip","sweating","excited","sexual","heart-shaped pupils","light smile","beautiful body","midriff","bed","pillow","head on pillow","see-through","messy hair","disheveled hair","hyperrealistic lighting","ass","thighs","looking back","looking up","looking down","looking at another","squatting","smug","seductive smile","wet","water drop","tears","drooling","half-closed eyes","parted lips","biting lip","covering mouth","hand on own chest","clenched teeth","fucked silly","after vaginal","pussy juice","condom","lingerie","stockings","garter straps","nude","completely nude","topless","bottomless","undressing","couch","desk","shower","window","night","dim lighting","candlelight"],"camera":["dynamic angle","full body","upper body","cowboy shot","close-up","from above","from below","from side","from behind","pov","dutch angle","extreme light and shadow","game cg"]};
// one-tap combinations, built from the example prompts in the guides
const SEX_PRESETS = {"Cowgirl":{"act":"sex, penis in vagina","position":"cowgirl position, girl on top, straddling","details":"sweating, excited"},"Missionary":{"act":"sex, penis in vagina","position":"missionary, on back, spread legs","details":"bed, pillow, head on pillow, sweating"},"From behind":{"act":"sex, penis in vagina","position":"doggystyle, sex from behind, bent over","details":"sweating, heavy breathing"},"Prone bone":{"act":"sex","position":"prone bone, lying, on stomach","details":"bed, head on pillow, sheet grab"},"Spooning":{"act":"sex","position":"spooning, lying","details":"on bed, messy sheets, blush"},"Against the wall":{"act":"sex","position":"standing sex, against wall, leg grab","details":"sweating, open mouth"},"Making out":{"act":"french kiss, groping","position":"face-to-face","details":"blush, heavy breathing, saliva trail"},"Afterglow":{"act":"after sex","position":"lying, on back","details":"on bed, messy sheets, sweat, light smile"},"Reverse cowgirl":{"act":"sex, penis in vagina","position":"reverse cowgirl position, girl on top, straddling","details":"ass, arched back, sweating, looking back"},"Squatting cowgirl":{"act":"sex, penis in vagina","position":"squatting cowgirl position, girl on top, spread legs","details":"bouncing breasts, motion lines, sweating"},"Lotus":{"act":"sex","position":"lotus position, sitting on person, face-to-face, leg wrap, arms around neck","details":"hug, blush, heavy breathing"},"Mating press":{"act":"sex, penis in vagina","position":"mating press, on back, legs up, boy on top","details":"sweat, toes curling, sheet grab"},"Legs on shoulders":{"act":"sex","position":"missionary, leg up, legs over head, on back","details":"bed, sweating, open mouth"},"Full nelson":{"act":"sex","position":"full nelson, standing sex, spread legs","details":"trembling, sweating, open mouth"},"Carried":{"act":"sex","position":"suspended congress, carrying, leg wrap, arms around neck","details":"against wall, sweating, heavy breathing"},"Standing from behind":{"act":"sex, penis in vagina","position":"standing sex, sex from behind, bent over, hands on another's hips","details":"against wall, arched back, sweating"},"Bent over desk":{"act":"sex","position":"sex from behind, bent over, on desk","details":"clothed sex, skirt lift, sweating"},"Face down":{"act":"sex","position":"top-down bottom-up, face down ass up, sex from behind","details":"pillow grab, arched back, sweating"},"On the side":{"act":"sex","position":"on side, spooning, leg up","details":"on bed, messy sheets, heavy breathing"},"Standing split":{"act":"sex","position":"standing split, standing sex, leg up, leg grab","details":"sweating, open mouth"},"Amazon":{"act":"sex","position":"amazon position, girl on top, squatting","details":"sweating, smug, looking down"},"Upright straddle":{"act":"sex","position":"upright straddle, sitting on lap, face-to-face, straddling","details":"hug, kissing, blush"},"In the shower":{"act":"sex","position":"standing sex, in shower, sex from behind, against glass","details":"wet, steam, water drop, sweating"},"Riding on the couch":{"act":"sex","position":"straddling, girl on top, sitting on person, on couch","details":"clothed sex, blush, heavy breathing"},"Oral":{"act":"fellatio, oral","position":"kneeling, pov","details":"saliva, blush, looking up"},"Oral (her)":{"act":"cunnilingus","position":"head between thighs, spread legs, on back","details":"trembling, arched back, sheet grab"},"Sixty-nine":{"act":"69, oral","position":"lying on person","details":"on bed, sweating"},"Thigh sex":{"act":"thigh sex, grinding","position":"lying, on side","details":"thighs, blush, heavy breathing"},"Teasing":{"act":"imminent penetration, grinding","position":"straddling, girl on top","details":"blush, seductive smile, looking at another"},"Pinned to the bed":{"act":"french kiss, groping","position":"pinned, on back, holding another's wrist, boy on top","details":"blush, heavy breathing, messy hair"}};
const DRESS = [['dressed', 'Dressed'], ['partly', 'Partly undressed'], ['underwear', 'Underwear'], ['topless', 'Topless'], ['bottomless', 'Bottomless'], ['towel', 'Towel'], ['nude', 'Nude'], ['covered', 'Under the covers']];
const DRESS_RANK = { dressed: 0, partly: 1, underwear: 2, topless: 3, bottomless: 3, towel: 4, covered: 4, nude: 5 };
const isAdultName = (n) => n === S.char?.name ? youAdult() : isAdult(S.lore.find((l) => l.name === n));
const explicitPics = () => { const sp = spice(); return !!(sp.art && sp.heat === 'explicit' && youAdult()); };
// "why is my picture safe-for-work?" — say so, with the switch right there
function nsfwPicsNote() {
  if (!S.char || !spicy() || explicitPics()) return null;
  const sp = spice();
  return h('div', { class: 'nsfwnote small' },
    sp.heat !== 'explicit' ? '🔞 Pictures stay non-explicit at this heat level. ' : '🔞 Explicit pictures are off for this story. ',
    h('button', { class: 'chip pick', onclick: () => { setSpice({ heat: 'explicit', art: true }); S.notice = '🔞 Explicit pictures on (adults only).'; draw(); } },
      sp.heat !== 'explicit' ? 'Switch to Explicit with 🔞 pictures' : 'Turn on 🔞 pictures'));
}
const tagList = (t) => String(t || '').split(',').map((x) => x.trim()).filter(Boolean);
function toggleSexTag(group, tag) {
  readPlanForm();
  const p = S.sheet.plan, sx = p.sex ||= { act: '', position: '', details: '' };
  const key = SEX_KEY[group];
  const list = tagList(sx[key]);
  sx[key] = (list.includes(tag) ? list.filter((x) => x !== tag) : [...list, tag]).join(', ');
  if (!sx.act && !sx.position && !sx.details && !sx.camera) delete p.sex;
  draw();
}
const SEX_KEY = { acts: 'act', positions: 'position', details: 'details', camera: 'camera' };
function applyPreset(name) {
  readPlanForm();
  const p = S.sheet.plan, pr = SEX_PRESETS[name];
  delete p.summary; for (const x of p.people) delete x.does; p.natural = ''; p.moment = '';
  p.sex = { act: pr.act, position: pr.position, details: pr.details, ...(p.sex?.camera ? { camera: p.sex.camera } : {}) };
  for (const x of p.people) if (!x.dress || x.dress === 'dressed') x.dress = name === 'Making out' ? 'partly' : 'nude';
  draw();
}

function readPlanForm() {
  const p = S.sheet.plan, before = JSON.stringify(p);
  readPlanFields(p);
  // the description was written for the old plan: V5 follows sentences closely, so it goes by the fields you changed
  if (JSON.stringify(p) !== before) { delete p.summary; for (const x of p.people) delete x.does; }
}
function readPlanFields(p) {
  const g = (id) => document.getElementById(id)?.value ?? '';
  for (const k of ['moment', 'setting', 'camera', 'lighting', 'mood', 'natural']) if (document.getElementById(`sp_${k}`)) p[k] = g(`sp_${k}`);
  if (document.getElementById('sp_extra')) p.extra = g('sp_extra');
  p.people.forEach((x, i) => {
    x.position = g(`pp_pos_${i}`) || x.position; x.pose = g(`pp_pose_${i}`); x.expression = g(`pp_expr_${i}`);
    if (document.getElementById(`pp_dress_${i}`)) { x.dress = g(`pp_dress_${i}`) || x.dress; x.clothing = g(`pp_cloth_${i}`); }
    const tag = g(`pp_act_${i}`).trim();
    x.action = tag ? { tag, role: g(`pp_role_${i}`) || 'mutual' } : null;
  });
}

async function renderShot(variation) {
  const sh = S.sheet, msg = shotMsg();
  if (!variation) readPlanForm();
  sheetBusy('Painting… (about 15–30 seconds)');
  try {
    const plan = sh.plan;
    const names = plan.people.map((p) => p.name);
    const heroIn = names.includes(S.char.name);
    const look = heroIn ? await ensureLook() : '';
    const edited = sh.step === 'prompt' && sh.edited ? sh.edited : null;
    const j = await imageApi({ action: 'render', kind: 'scene', plan, character: heroInfo(), cast: castPayload(names.filter((n) => n !== S.char.name)),
      looks: heroIn ? { [S.char.name]: look } : {}, ...(await refsFor(names)), ...(edited ? { edited } : {}) });
    const saved = await saveImage('scene', msg?.id, j.image, sh.result?.imageId || sh.replaceId);
    picSpots(saved?.id, j.characters, j.plan?.lines, { plan: j.plan, seed: j.seed });
    achieve('picture');
    S.sheet.result = { imageId: saved.id, url: saved.url, who: j.who, model: j.model, prompt: j.prompt, characters: j.characters };
    S.sheet.replaceId = null;
    S.sheet.step = 'result';
  } catch (e) { S.error = e.message; }
  if (S.sheet) S.sheet.busy = null; draw();
}

function shotSheet() {
  const sh = S.sheet, msg = shotMsg();
  const busy = sh.busy ? h('div', { class: 'shotbusy' }, h('span', { class: 'spin' }, '🎨'), sh.busy) : null;
  if (sh.step === 'moment') {
    const lines = msg ? sentencesOf(msg.text) : [];
    return sheet('Picture: choose the moment', busy,
      msg ? [
        h('p', { class: 'muted small' }, 'Tap the line to draw — or let it pick the most visual beat.'),
        h('button', { class: `moment ${!sh.moment ? 'on' : ''}`, onclick: () => { sh.moment = ''; draw(); } }, '✦ Let it choose the best moment'),
        ...lines.map((l) => h('button', { class: `moment ${sh.moment === l ? 'on' : ''}`, onclick: () => { sh.moment = l; draw(); } }, l)),
      ] : [
        h('p', { class: 'muted small' }, 'Who’s in it?'),
        h('div', { class: 'chips' }, ...[S.char.name, ...npcs().map((n) => n.name)].map((n) => h('button', { class: `chip pick ${sh.pick.has(n) ? 'on' : ''}`,
          onclick: () => { sh.desc = val('shotdesc'); sh.pick.has(n) ? sh.pick.delete(n) : sh.pick.add(n); draw(); } }, face(n), n === S.char.name ? `${n.split(/\s+/)[0]} (you)` : n.split(/\s+/)[0]))),
        h('textarea', { id: 'shotdesc', rows: 3, value: sh.desc, placeholder: 'What’s happening? e.g. Mindy feeds Jake ice cream while Bianca rolls her eyes' }),
      ],
      h('button', { class: 'big', disabled: !!sh.busy, onclick: planIt }, 'Plan the shot →'));
  }
  if (sh.step === 'prompt') {
    const ed = sh.edited;
    return sheet('Picture: the exact prompt', busy,
      h('p', { class: 'muted small' }, 'This is exactly what goes to NovelAI. Edit any tag; tags are separated by commas. People who aren’t confirmed adults are always drawn clothed, whatever is typed.'),
      h('label', { class: 'muted small' }, 'Scene (base prompt)'), h('textarea', { id: 'ep_base', rows: 6, class: 'mono', value: ed.base }),
      ...ed.characters.map((c, i) => [h('label', { class: 'muted small' }, `${c.name}${c.name === S.char.name ? ' (you)' : ''}`),
        h('textarea', { id: `ep_char_${i}`, rows: 3, class: 'mono', value: c.caption })]),
      h('div', { class: 'row' },
        h('button', { class: 'ghost', disabled: !!sh.busy, onclick: () => { sh.step = 'plan'; sh.edited = null; draw(); } }, '← The shot'),
        h('button', { class: 'big grow', disabled: !!sh.busy, onclick: () => { readEdited(); renderShot(false); } }, '🎨 Paint with this prompt')));
  }
  if (sh.step === 'plan') {
    const p = sh.plan;
    const pos = ['far left', 'left', 'center', 'right', 'far right'];
    const addable = [S.char.name, ...npcs().map((n) => n.name)].filter((n) => !p.people.some((x) => x.name === n));
    return sheet('Picture: the shot', busy, nsfwPicsNote(),
      p.summary ? h('details', { class: 'shotmore', open: true }, h('summary', {}, 'What the artist sees'), h('p', { class: 'small' }, p.summary)) : null,
      h('label', { class: 'muted small' }, 'Moment'), h('textarea', { id: 'sp_moment', rows: 2, value: p.moment }),
      h('h3', {}, `Who’s in it (${p.people.length})`),
      ...p.people.map((x, i) => h('div', { class: 'personrow' },
        h('div', { class: 'row' }, face(x.name), h('strong', { class: 'grow' }, x.name === S.char.name ? `${x.name} (you)` : x.name),
          h('select', { id: `pp_pos_${i}`, class: 'kind' }, ...pos.map((v) => h('option', { value: v, selected: x.position === v }, v))),
          h('button', { class: 'x', 'aria-label': `Remove ${x.name}`, onclick: () => { readPlanForm(); p.people.splice(i, 1); draw(); } }, '×')),
        h('input', { id: `pp_pose_${i}`, value: x.pose || '', placeholder: 'pose (e.g. leaning forward, arms crossed)' }),
        h('input', { id: `pp_expr_${i}`, value: x.expression || '', placeholder: 'expression (e.g. angry, blushing)' }),
        spicy() && isAdultName(x.name) ? h('div', { class: 'row' },
          h('select', { id: `pp_dress_${i}`, class: 'kind', title: 'State of dress' }, ...DRESS.map(([v, l]) => h('option', { value: v, selected: (x.dress || 'dressed') === v }, l))),
          h('input', { id: `pp_cloth_${i}`, class: 'grow', value: x.clothing || '', placeholder: 'what they still wear (e.g. open shirt, stockings)' })) : null,
        h('div', { class: 'row' },
          h('input', { id: `pp_act_${i}`, class: 'grow', value: x.action?.tag || '', placeholder: 'shared action (e.g. hug, holding hands)' }),
          h('select', { id: `pp_role_${i}`, class: 'kind', title: 'Who does the action' },
            ...[['source', 'does it'], ['target', 'receives it'], ['mutual', 'both']].map(([v, l]) => h('option', { value: v, selected: (x.action?.role || 'mutual') === v }, l)))))),
      addable.length && p.people.length < 4 ? h('select', { class: 'addperson', onchange: (e) => { if (!e.target.value) return; readPlanForm();
        p.people.push({ name: e.target.value, position: 'center', pose: '', expression: '', action: null }); draw(); } },
        h('option', { value: '' }, '+ Add someone'), ...addable.map((n) => h('option', { value: n }, n))) : null,
      explicitPics() && p.people.length && p.people.every((x) => isAdultName(x.name)) ? h('details', { class: 'shotmore sextags', open: !!p.sex },
        h('summary', {}, `🔞 Explicit tags${p.sex ? ` · ${[p.sex.act, p.sex.position, p.sex.details, p.sex.camera].filter(Boolean).join(', ')}` : ''}`),
        h('div', { class: 'muted small' }, 'Quick presets (from the guides) — tap one, then fine-tune below'),
        h('div', { class: 'chips' }, ...Object.keys(SEX_PRESETS).map((n) => h('button', { class: 'chip pick preset', onclick: () => applyPreset(n) }, n)),
          p.sex ? h('button', { class: 'chip pick', onclick: () => { readPlanForm(); delete p.sex; draw(); } }, '✕ Clear') : null),
        ...[['acts', 'What’s happening'], ['positions', 'Position'], ['details', 'Details & expressions'], ['camera', 'Camera']].map(([g, label]) => {
          const on = tagList(p.sex?.[SEX_KEY[g]]);
          return [h('div', { class: 'muted small' }, label), h('div', { class: 'chips' }, ...SEX_TAGS[g].map((t) => h('button', { class: `chip pick ${on.includes(t) ? 'on' : ''}`, onclick: () => toggleSexTag(g, t) }, t)))];
        })) : null,
      h('label', { class: 'muted small' }, 'Extra tags (added to the prompt)'), h('input', { id: 'sp_extra', value: p.extra || '', placeholder: 'e.g. rain, candlelight, from above, close-up' }),
      h('details', { class: 'shotmore' }, h('summary', {}, 'Scene, camera & lighting'),
        h('label', { class: 'muted small' }, 'Setting'), h('input', { id: 'sp_setting', value: p.setting }),
        h('label', { class: 'muted small' }, 'Camera'), h('input', { id: 'sp_camera', value: p.camera }),
        h('label', { class: 'muted small' }, 'Lighting'), h('input', { id: 'sp_lighting', value: p.lighting }),
        h('label', { class: 'muted small' }, 'Mood'), h('input', { id: 'sp_mood', value: p.mood }),
        h('label', { class: 'muted small' }, 'In plain words'), h('textarea', { id: 'sp_natural', rows: 2, value: p.natural })),
      h('div', { class: 'row' },
        h('button', { class: 'ghost', disabled: !!sh.busy, onclick: () => { readPlanForm(); sh.step = 'moment'; draw(); } }, '← Moment'),
        h('button', { class: 'ghost', disabled: !!sh.busy, onclick: () => buildPrompt() }, '✎ Edit full prompt'),
        h('button', { class: 'big grow', disabled: !!sh.busy, onclick: () => renderShot(false) }, sh.result ? '🎨 Repaint' : '🎨 Paint it')),
      h('p', { class: 'muted small' }, settings.imageModel === 'v5' ? 'Model: V5' : 'Model: V4.5'));
  }
  const r = sh.result;
  return sheet('Picture', busy,
    h('img', { class: 'art', src: r.url, alt: 'Generated scene', onclick: () => { S.lightbox = { url: r.url, caption: (r.who || []).join(', ') || 'Scene' }; draw(); } }),
    r.who?.length ? h('div', { class: 'chips' }, ...r.who.map((n) => h('span', { class: 'chip' }, face(n), n))) : null,
    h('div', { class: 'row' },
      h('button', { class: 'ghost', disabled: !!sh.busy, onclick: () => renderShot(true) }, '↻ Variation'),
      h('button', { class: 'ghost', disabled: !!sh.busy, onclick: () => { sh.step = 'plan'; draw(); } }, '✎ Edit the shot'),
      h('button', { onclick: () => { S.sheet = null; draw(); } }, '✓ Keep')),
    h('details', { class: 'shotmore' }, h('summary', {}, 'Prompt sent'), h('p', { class: 'muted small mono' }, r.prompt || ''),
      r.characters?.length ? r.characters.map((c) => h('p', { class: 'muted small mono' }, `${c.name}: ${c.caption}`)) : null,
      h('button', { class: 'ghost small', disabled: !!sh.busy, onclick: () => { sh.edited = { base: r.prompt || '', characters: (r.characters || []).map((c) => ({ ...c })) }; sh.step = 'prompt'; draw(); } }, '✎ Edit this prompt and repaint')));
}

// Ask the server to build the prompt from the shot (no painting), so it can be edited by hand.
async function buildPrompt() {
  readPlanForm();
  const sh = S.sheet, plan = sh.plan, names = plan.people.map((p) => p.name), heroIn = names.includes(S.char.name);
  sheetBusy('Building the prompt…');
  try {
    const look = heroIn ? await ensureLook() : '';
    const j = await imageApi({ action: 'build', kind: 'scene', plan, character: heroInfo(), cast: castPayload(names.filter((n) => n !== S.char.name)), looks: heroIn ? { [S.char.name]: look } : {} });
    sh.edited = { base: j.prompt || '', characters: j.characters || [] };
    sh.step = 'prompt';
  } catch (e) { S.error = e.message; }
  if (S.sheet) S.sheet.busy = null; draw();
}
function readEdited() {
  const ed = S.sheet.edited; if (!ed) return;
  ed.base = document.getElementById('ep_base')?.value ?? ed.base;
  ed.characters.forEach((c, i) => { c.caption = document.getElementById(`ep_char_${i}`)?.value ?? c.caption; });
}

// ---------- art ----------
async function loadImg(dataUrl) { const img = new Image(); img.src = dataUrl; await img.decode(); return img; }
async function toJpegDataUrl(dataUrl, maxW = 1024) {
  const img = await loadImg(dataUrl);
  const scale = Math.min(1, maxW / img.width);
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  const webp = c.toDataURL('image/webp', 0.82);
  return webp.startsWith('data:image/webp') ? webp : c.toDataURL('image/jpeg', 0.82);
}
// Pictures are stored as encrypted bytes ("b1:<type>:<ciphertext>"); older ones as an encrypted text copy (still readable).
async function sealPicture(dataUrl) {
  const m = String(dataUrl).match(/^data:([^;]+);base64,(.*)$/);
  if (!m) { const e = await encrypt(S.key, dataUrl); return { data_ct: e.ct, data_iv: e.iv }; }
  const e = await encryptBytes(S.key, fromB64(m[2]));
  return { data_ct: `b1:${m[1]}:${e.ct}`, data_iv: e.iv };
}
async function openPicture(ct, iv) {
  if (!String(ct || '').startsWith('b1:')) return safeDecrypt(ct, iv);
  const [, mime, body] = String(ct).match(/^b1:([^:]+):(.*)$/s) || [];
  try { return `data:${mime};base64,${toB64(await decryptBytes(S.key, body, iv))}`; } catch { return null; }
}
// V5's free pictures on Opus come out of a limit that refills over a week. When it's used up V5 would start costing Anlas,
// so V4.5 (always free at this size) draws until there's room again.
const imageModelNow = () => (settings.imageModel === 'v5' && S.anlas?.v5 && (S.anlas.v5.over || S.anlas.v5.percent <= 0) && Date.now() - S.anlas.at < 3600000 ? 'v45' : settings.imageModel);
// The portraits to send with a picture, so faces and outfits stay the same (5 Anlas each).
async function refsFor(names, model = imageModelNow()) {
  const mode = settings.refMode, v5 = model === 'v5';
  if (mode === 'off' || Date.now() < (S.refRest || 0) || !(names.length === 1 || (mode === 'all' && v5 && names.length === 2))) return {};
  const out = [];
  for (const n of names) {
    const url = n === S.char.name ? currentPortrait()?.url : npcs().find((x) => x.name === n)?.portrait;
    if (url) { const image = await referenceFrom(url, model).catch(() => null); if (image) out.push({ name: n, image }); }
  }
  return out.length ? { references: out, refEveryone: mode === 'all' } : {};
}
// NovelAI said no to a reference (usually: not enough Anlas): say it once and leave references out for half an hour
function afterRender(j) {
  if (j?.referenceNote) { S.refRest = Date.now() + 1800000; S.notice = 'NovelAI didn’t take the portrait reference (often: not enough Anlas), so this picture was drawn without it.'; }
  if (/^V5 unavailable/.test(j?.modelNote || '')) S.notice = j.modelNote;
  S.sinceAnlas = (S.sinceAnlas || 0) + 1;
  if (!S.anlas || j?.usedReference || j?.modelNote || S.sinceAnlas >= ((S.anlas?.v5?.percent ?? 100) < 15 ? 1 : 10)) { // nearly out of free V5: check every time, so it never slips into paid pictures
    S.sinceAnlas = 0; fetchAnlas(); }
}
// V5: cut to one of its own sizes. V4.5: 1024x1536 / 1536x1024 / 1472x1472, padded with black.
async function referenceFrom(dataUrl, model = imageModelNow()) {
  const img = await loadImg(dataUrl);
  const r = img.width / img.height;
  if (model === 'v5') {
    const [W, H] = r < 0.83 ? [832, 1216] : r > 1.2 ? [1216, 832] : [1024, 1024];
    const s = Math.max(W / img.width, H / img.height), w = img.width * s, hh = img.height * s;
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    c.getContext('2d').drawImage(img, (W - w) / 2, (H - hh) / 2, w, hh);
    return c.toDataURL('image/png').split(',')[1];
  }
  const [W, H] = r < 0.83 ? [1024, 1536] : r > 1.2 ? [1536, 1024] : [1472, 1472];
  const s = Math.min(W / img.width, H / img.height);
  const w = Math.round(img.width * s), hh = Math.round(img.height * s);
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
  g.drawImage(img, Math.round((W - w) / 2), Math.round((H - hh) / 2), w, hh);
  return c.toDataURL('image/png').split(',')[1];
}
const currentPortrait = () => [...S.images].reverse().find((i) => i.kind === 'portrait');

function sceneCast(text) {
  const t = String(text || '').toLowerCase();
  return npcs().filter((n) => n.present || [n.name, ...(n.keys || [])].some((k) => k && t.includes(String(k).toLowerCase())))
    .slice(0, 6).map((n) => ({ name: n.name, imagePrompt: n.imagePrompt || '', text: n.imagePrompt ? '' : fillNames(n.text, S.char.name, n.name).slice(0, 400) }));
}
async function generateImage(kind, message, { replaceId, only, description } = {}) {
  const was = kind === 'portrait' ? await ensureLook() : '', settled = was ? await settleFor(S.char.name, was, lookFill(), S.char.appearance) : null;
  paintNow();
  const res = await fetch('/api/image', {
    method: 'POST', headers: authHeaders(),
    body: JSON.stringify({ kind, when: 'asked', text: message?.text || '', model: imageModelNow(), artStyle: settings.artStyle,
      looks: settled ? { [S.char.name]: settled.look } : undefined,
      ...(kind === 'portrait' ? { protagonist: S.char.name, ...(youAge() ? { protagonistAge: youAge() } : {}), ...(youAdult() && youFigure() ? { figure: youFigure() } : {}) } : {}), // the same as story pictures send
      cast: only ? npcs().filter((n) => only.includes(n.name)).map((n) => ({ name: n.name, imagePrompt: n.imagePrompt || '', text: n.imagePrompt ? '' : fillNames(n.text, S.char.name, n.name).slice(0, 400) }))
        : sceneCast(message?.text),
      only, description,
      ...(kind === 'scene' ? await refsFor(only?.length === 1 ? only : []) : {}),
      character: { name: S.char.name, genre: S.char.genre, appearance: S.char.appearance, backstory: S.char.backstory } }),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((j.error || `Error ${res.status}`) + (j.detail ? ` — ${j.detail}` : ''));
  const url = await toJpegDataUrl(j.image);
  const { data, error } = await S.sb.from('images').insert({
    character_id: S.char.id, message_id: message?.id ?? null, kind, ...(await sealPicture(url)),
  }).select().single();
  if (error) throw error;
  S.images.push({ id: data.id, kind, message_id: data.message_id, url });
  if (settled && savedLook() === was) setLook(settled.look, settled.fill); // story pictures follow the new portrait
  // A regenerated portrait replaces the old one; a regenerated scene replaces that scene.
  const stale = kind === 'portrait' ? S.images.filter((i) => i.kind === 'portrait' && i.id !== data.id).map((i) => i.id)
    : replaceId ? [replaceId] : [];
  if (stale.length) {
    await S.sb.from('images').delete().in('id', stale);
    S.images = S.images.filter((i) => !stale.includes(i.id));
  }
  afterRender(j);
  if (j.usedReference) fetchAnlas().then(() => { if (S.anlas && !S.anlas.error) { S.notice = `Picture done. Anlas left: ${S.anlas.anlas.toLocaleString()}`; syncToast(); } });
  return j;
}

// What a picture is waiting for: its turn in the text AI's queue, NovelAI being busy, the shot being planned, or the painting
// itself, with the seconds. Ticks in place, without redrawing the page.
let paintLog = null, paintTimer = 0;
const PAINT_SAYS = { wait: ['Waiting…', 'Waiting its turn…'], busy: ['NovelAI is busy…', 'NovelAI is busy, trying again…'], plan: ['Planning…', 'Planning the shot…'], paint: ['Painting…', 'Painting the picture…'] };
function startPaint(what, forId = null) { S.painting = what; S.paintingFor = forId; paintLog = { step: 'plan', at: Date.now(), spent: { wait: 0, plan: 0 } }; clearInterval(paintTimer); paintTimer = setInterval(tickPaint, 1000); }
function paintStep(step) { // from here on it's this one; what the last one took is kept
  const p = paintLog; if (!p || !PAINT_SAYS[step] || p.step === step || p.step === 'paint') return;
  p.spent[p.step === 'plan' ? 'plan' : 'wait'] += Date.now() - p.at; p.step = step; p.at = Date.now(); tickPaint();
}
const paintNow = () => paintStep('paint');
function endPaint() { S.painting = null; S.paintingFor = null; paintLog = null; clearInterval(paintTimer); }
const paintParts = (long) => { const p = paintLog; if (!p) return ['🎨', '']; const secs = (ms) => Math.max(0, Math.round(ms / 1000)), { wait, plan } = p.spent;
  const was = long ? [secs(wait) > 1 && p.step !== 'wait' && p.step !== 'busy' ? ` · waited ${secs(wait)}s` : '', secs(plan) > 1 && p.step === 'paint' ? ` · planned in ${secs(plan)}s` : ''].join('') : '';
  return [PAINT_SAYS[p.step][long ? 1 : 0], ` ${secs(Date.now() - p.at)}s${was}`]; };
// (the seconds are hidden from screen readers: only the change of step is read out)
function paintClock(long = false) { const [step, secs] = paintParts(long); return h('span', { class: `paintclock${long ? ' long' : ''}` }, h('span', {}, step), h('span', { 'aria-hidden': 'true' }, secs)); }
function tickPaint() { if (paintLog) for (const el of document.querySelectorAll('.paintclock')) { const [step, secs] = paintParts(el.classList.contains('long')); if (el.children[0].textContent !== step) el.children[0].textContent = step; el.children[1].textContent = secs; } }

async function paint(kind, message, opts) {
  if (S.busy || S.painting) return;
  startPaint(kind); S.notice = kind === 'portrait' ? '🎨 Painting your portrait… (about 15–30 seconds)' : '🎨 Painting the scene… (about 15–30 seconds)';
  draw();
  try { await generateImage(kind, message, opts); S.notice = ''; }
  catch (e) { S.notice = ''; S.error = e.message; }
  endPaint(); draw();
}
const illustrate = (m, replaceId) => openShot(m, { replaceId });

// ---------- one tap: picture the scene as it is right now ----------
// A character's look as picture tags (worked out once from their description, then kept on their card).
async function ensureNpcLook(e, when = 'asked') {
  if (e.imagePrompt) return e.imagePrompt;
  const t = (await imageApi({ action: 'tags', when, character: { name: e.name, genre: S.char.genre, appearance: fillNames([e.appearance, e.text].filter(Boolean).join('\n'), S.char.name, e.name).slice(0, 1200) } })).tags || '';
  if (t) { e.imagePrompt = t; const { id, ...rest } = e; persistLore({ id, ...rest }).catch(() => {}); }
  return t;
}
const lastNarrator = () => [...S.messages].reverse().find((m) => m.role === 'narrator' && m.id);
async function pictureScene(msg = lastNarrator(), { plan: givenPlan = null, replaceId = null, quiet = false, auto = false } = {}) {
  if (!msg) return quiet ? null : fail('Start the story first — then there’s a scene to picture.');
  if (S.painting) return;
  const when = auto ? 'auto' : 'asked';
  startPaint('scene', msg.id); if (!quiet) { S.lightbox = null; S.notice = givenPlan ? '📸 Another take…' : '📸 Picturing the scene… (about 20–40 seconds)'; } draw();
  try {
    const idx = S.messages.indexOf(msg);
    // who's in it: you plus whoever was in the scene at that passage
    const hereNames = Array.isArray(msg.meta?.here) && msg !== lastNarrator() ? msg.meta.here : npcs().filter((l) => l.present).map((l) => l.name);
    const here = npcs().filter((l) => hereNames.includes(l.name));
    await Promise.all([ensureLook(when), ...here.map((e) => ensureNpcLook(e, when).catch(() => ''))]);
    let plan = givenPlan;
    if (!plan) {
      const prev = S.messages.slice(0, idx).reverse().find((m) => m.role === 'narrator' && !m.meta?.dream);
      const prevAct = idx > 0 && S.messages[idx - 1]?.role === 'player' ? S.messages[idx - 1].text : '';
      const title = S.messages.slice(0, idx + 1).reverse().find((m) => m.meta?.scene?.title)?.meta.scene.title;
      const body = fillNames(msg.text || '', S.char.name);
      const text = [title ? `Scene: ${title}` : '', prev ? `Just before: …${fillNames(prev.text || '', S.char.name).slice(-800)}` : '', prevAct ? `Action right before this: ${fillNames(prevAct, S.char.name).slice(0, 320)}` : '', `Now:\n${body.length > 3200 ? '…' + body.slice(-3200) : body}`].filter(Boolean).join('\n\n');
      const all = [S.char.name, ...here.map((l) => l.name)];
      // who's around is a hint, not an order: the planner leaves out anyone who walked off or is only mentioned
      const heroLook = await ensureLook().catch(() => '');
      ({ plan } = await imageApi({ action: 'plan', when, moment: 'the exact visual moment "Now" ends on — literal posture, hand placement, held props, furniture, lighting and expressions described in the text', text,
        character: heroInfo(), cast: castPayload(here.map((l) => l.name)), present: all, looks: heroLook ? { [S.char.name]: heroLook } : {} }, paintStep));
      if (!plan.people.length) plan.people = all.slice(0, 4).map((n, i) => ({ name: n, position: ['center', 'left', 'right', 'far left'][i], pose: '', expression: '', action: null }));
    }
    const names = plan.people.map((p) => p.name);
    const heroIn = names.includes(S.char.name);
    const look = heroIn ? await ensureLook() : '';
    paintNow();
    const j = await imageApi({ action: 'render', when, kind: 'scene', plan, character: heroInfo(), cast: castPayload(names.filter((n) => n !== S.char.name)),
      looks: heroIn ? { [S.char.name]: look } : {}, ...(await refsFor(names)) });
    const saved = await saveImage('scene', msg.id, j.image, replaceId);
    picSpots(saved?.id, j.characters, j.plan?.lines, { plan: j.plan, seed: j.seed });
    achieve('picture');
    endPaint();
    if (quiet) { draw(); return; } // automatic picture: it just appears under its passage
    S.notice = null;
    S.lightbox = { url: saved.url, caption: plan.moment || (j.who || []).join(', ') || 'This scene',
      actions: [['✏️ Quick edit', () => { S.lightbox = null; openQuickPic('edit', msg, { id: saved.id, url: saved.url }); }], ['✨ Animate', () => { S.lightbox = null; openAnimate(msg, { id: saved.id, url: saved.url }); }], ['↻ Another take', () => pictureScene(msg, { plan, replaceId: saved.id })], ['🎨 Another model', () => openRedraw(msg, saved)],
        ['✎ Adjust', () => { S.lightbox = null; openShot(msg, { replaceId: saved.id }); S.sheet.plan = plan; S.sheet.step = 'plan'; draw(); }]] };
  } catch (e) { endPaint(); if (quiet) { draw(); return; } S.notice = null; fail(e); return; }
  draw();
}
// Safety net for phone reading: a paragraph that still came back as a wall of text (5+ sentences) is shown
// split at natural sentence breaks — never inside a quote. The stored passage is untouched.
function splitSentences(p) {
  const out = []; let buf = '', q = 0;
  const re = /[^.!?…]*(?:[.!?…]+["”’)\]]*(?:\s+|$)|$)/g; let m;
  while (re.lastIndex < p.length && (m = re.exec(p)) && m[0]) {
    buf += m[0]; q += (m[0].match(/["“”]/g) || []).length;
    if (q % 2 === 0 && /[.!?…]["”’)\]]*(?:\s+|$)/.test(m[0])) { out.push(buf); buf = ''; }
  }
  if (buf.trim()) out.push(buf);
  return out;
}
// a passage saved before names were put back: “Where were you?” demanded → Chloe demanded, when it's clear who it was
function named(m) {
  if (!m?.text || m.role === 'player' || !namelessTags(m.text).length) return m?.text;
  const has = (n) => new RegExp(`(?<![\\p{L}])${n.split(/\s+/)[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}])`, 'u').test(m.text);
  const people = npcs().map((l) => l.name).filter(has), before = S.messages[S.messages.indexOf(m) - 1];
  return nameSpeakers(m.text, { people, present: people, said: before?.role === 'player' ? before.text : '' });
}
function displayText(text, own = false) {
  text = own ? scrub(text) : tidyProse(scrub(text));
  if (own || settings.paragraphs !== 'short') return text;
  return String(text || '').split(/\n/).map((para) => {
    const ss = splitSentences(para);
    if (ss.length < 5 && (para.length < 420 || ss.length < 2)) return para;
    const chunks = []; let cur = [];
    for (const x of ss) {
      // a new speaker's line starts its own paragraph
      const quote = /^\s*["“]/.test(x);
      const prevTalk = cur.length && /["“”]/.test(cur.at(-1));
      // break before a new line of dialogue (not between two lines of the same speech), or after 3 sentences
      if (cur.length && ((cur.length >= 3 && !(quote && prevTalk)) || (cur.length >= 2 && !quote && !prevTalk && cur.join('').length + x.length > 340) || (quote && !prevTalk && cur.length >= 2) || cur.length >= 5)) {
        // "Bianca snorts." right before her line belongs with it
        const beat = quote && cur.length >= 2 && !/["“”]/.test(cur.at(-1)) && cur.at(-1).trim().length < 80 ? cur.pop() : null;
        chunks.push(cur.join('').trim()); cur = beat ? [beat] : [];
      }
      cur.push(x);
    }
    if (cur.length) { if (cur.length === 1 && chunks.length && cur[0].length < 60 && !/^\s*["“]/.test(cur[0])) chunks.push(cur.join('').trim()); else chunks.push(cur.join('').trim()); }
    return chunks.join('\n\n');
  }).join('\n');
}

// ---------- 🖼 Describe a picture / ✏️ Quick edit ----------
// One box, no steps: type what you want to see (or what to change) and it paints. Everything you don't mention —
// the place, who's around, what they're wearing — comes from the story as it stands.
const QUICK_EDITS = ['make it night', 'closer shot', 'from a different angle', 'everyone smiling', 'more blush', 'add rain', 'from behind', 'wider shot, show the room'];
const QUICK_IDEAS = ['the two of us on the rooftop at sunset', 'a selfie of everyone together', 'her laughing at my joke, close-up', 'us walking home in the rain under one umbrella'];
function openQuickPic(mode, msg, pic) {
  S.lightbox = null;
  S.sheet = { type: 'quickpic', mode, msgId: msg?.id ?? null, imgId: pic?.id ?? null, text: '', same: true, tags: { act: [], position: [], details: [], camera: [], dress: '', dressWho: [] }, preset: null };
  draw(); setTimeout(() => document.getElementById('qp_text')?.focus(), 50);
}
function quickPicSheet() {
  const sh = S.sheet, edit = sh.mode === 'edit';
  const pic = edit ? S.images.find((i) => i.id === sh.imgId) : null;
  const picked = () => ['act', 'position', 'details', 'camera'].some((k) => sh.tags[k].length) || !!sh.tags.dress;
  const go = () => { const t = val('qp_text').trim(); if (!t && !picked()) return fail(edit ? 'Say what to change.' : 'Describe the picture first.'); const { msgId, imgId, same } = sh; const tags = picked() ? sh.tags : null; S.sheet = null; draw();
    const m = S.messages.find((x) => x.id === msgId) || null;
    const say = t || (edit ? 'use the chosen pose and tags' : 'the chosen pose');
    edit ? quickEdit(m, S.images.find((i) => i.id === imgId), say, same, tags) : quickPicture(m, say, tags); };
  // tap-to-add tags: camera for everyone; poses and intimate tags only with 🔞 pictures on (adults only)
  const keepText = () => { sh.text = val('qp_text'); };
  const tagChip = (k, t) => h('button', { class: `chip pick${sh.tags[k].includes(t) ? ' on' : ''}`, onclick: () => { keepText(); const l = sh.tags[k]; sh.tags[k] = l.includes(t) ? l.filter((x) => x !== t) : [...l, t]; sh.preset = null; draw(); } }, t);
  const CAMS = ['close-up', 'upper body', 'cowboy shot', 'full body', 'from above', 'from below', 'from side', 'from behind', 'pov', 'dutch angle', 'dynamic angle'];
  // who could be in it (adults only can be undressed): you, whoever's here, anyone the text names
  const dressable = [...new Set([S.char?.name, ...npcs().filter((l) => l.present).map((l) => l.name), ...namedIn(sh.text || '').map((l) => l.name)])].filter((n) => n && isAdultName(n));
  const spicyTags = explicitPics() ? [
    h('div', { class: 'muted small' }, '👙 Dress'),
    h('div', { class: 'chips' }, ...[['', 'As the story says'], ['underwear', 'Underwear'], ['topless', 'Topless'], ['bottomless', 'Bottomless'], ['towel', 'Towel'], ['nude', 'Nude'], ['covered', 'Under the sheets']]
      .map(([v, l]) => h('button', { class: `chip pick${sh.tags.dress === v ? ' on' : ''}`, onclick: () => { keepText(); sh.tags.dress = v; draw(); } }, l))),
    sh.tags.dress && dressable.length > 1 ? h('div', { class: 'chips' }, h('span', { class: 'muted small' }, 'Who:'),
      h('button', { class: `chip pick${!sh.tags.dressWho.length ? ' on' : ''}`, onclick: () => { keepText(); sh.tags.dressWho = []; draw(); } }, 'Everyone in it'),
      ...dressable.map((n) => h('button', { class: `chip pick${sh.tags.dressWho.includes(n) ? ' on' : ''}`, onclick: () => { keepText(); const w = sh.tags.dressWho; sh.tags.dressWho = w.includes(n) ? w.filter((x) => x !== n) : [...w, n]; draw(); } },
        n === S.char?.name ? 'You' : n.split(/\s+/)[0]))) : null,
    h('div', { class: 'muted small' }, '🔞 Poses (one tap fills in the tags)'),
    h('div', { class: 'chips' }, ...Object.keys(SEX_PRESETS).map((n) => h('button', { class: `chip pick preset${sh.preset === n ? ' on' : ''}`, onclick: () => {
      keepText(); const pr = SEX_PRESETS[n]; const sp = (x) => tagList(x);
      sh.tags = { ...sh.tags, act: sp(pr.act), position: sp(pr.position), details: sp(pr.details) }; sh.preset = n; draw(); } }, n))),
    ...[['act', 'acts', 'Acts'], ['position', 'positions', 'Positions'], ['details', 'details', 'Details']].map(([k, g, label]) =>
      fold(`qp_${k}`, 'qptags', `${label}${sh.tags[k].length ? ` (${sh.tags[k].length})` : ''}`, false, h('div', { class: 'chips' }, ...SEX_TAGS[g].filter((t, i, a) => a.indexOf(t) === i).map((t) => tagChip(k, t)))))] : [];
  const chip = (t) => h('button', { class: 'chip pick', onclick: () => { const el = document.getElementById('qp_text'); el.value = el.value.trim() ? `${el.value.trim()}, ${t}` : t; el.focus(); } }, t);
  return sheet(edit ? '✏️ Edit this picture' : '🖼 Describe a picture',
    pic?.url ? h('img', { class: 'qpthumb', src: pic.url, alt: 'The picture being edited' }) : null,
    h('p', { class: 'muted small' }, edit ? 'Say what to change. Everything else stays as it is.' : 'Say what you want to see. The place, who’s around and what they’re wearing come from the story unless you say otherwise.'),
    h('textarea', { id: 'qp_text', rows: 3, value: sh.text || '', placeholder: edit ? 'e.g. make her smile, it’s raining now' : 'e.g. Mindy and me sharing an umbrella at the bus stop',
      onkeydown: (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); go(); } } }),
    h('div', { class: 'chips' }, ...(edit ? QUICK_EDITS : QUICK_IDEAS).map(chip)),
    fold('qp_tags', 'more qpall', `🏷 Tags${picked() ? ` — ${['act', 'position', 'details', 'camera'].reduce((n, k) => n + sh.tags[k].length, 0) + (sh.tags.dress ? 1 : 0)} chosen` : ''}`, picked(),
      h('div', { class: 'muted small' }, '🎥 Camera'), h('div', { class: 'chips' }, ...CAMS.map((t) => tagChip('camera', t))),
      ...spicyTags,
      !explicitPics() && spicy() ? nsfwPicsNote() : null,
      picked() ? h('button', { class: 'ghost small', onclick: () => { keepText(); sh.tags = { act: [], position: [], details: [], camera: [], dress: '', dressWho: [] }; sh.preset = null; draw(); } }, 'Clear tags') : null),
    edit ? h('label', { class: 'muted small block' }, h('input', { type: 'checkbox', checked: sh.same, onchange: (e) => { sh.same = e.target.checked; } }),
      ' Keep the same layout (only the change is different)') : null,
    h('button', { class: 'big', onclick: go }, edit ? '🎨 Repaint with the change' : '🎨 Paint it'));
}
// people the request names, matched by name, first name or nickname
function namedIn(text) {
  const low = ` ${String(text).toLowerCase()} `;
  return npcs().filter((l) => [l.name, l.name.split(/\s+/)[0], ...(l.keys || [])].some((w) => w && w.length > 1 && new RegExp(`[^\\p{L}]${w.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[^\\p{L}]`, 'u').test(low)));
}
// chosen tags go straight into the shot plan (the server still only allows intimate tags for confirmed adults)
// what the chosen tags say about who's undressed, in words the shot planner can follow
function tagsHint(tags) {
  if (!tags) return '';
  const who = (tags.dressWho || []).map((n) => (n === S.char?.name ? `${n} (the protagonist)` : n));
  const label = DRESS.find(([v]) => v === tags.dress)?.[1];
  const list = ['act', 'position', 'details', 'camera'].flatMap((k) => tags[k] || []);
  return [label ? `State of dress the player chose: ${label.toLowerCase()} — ${who.length ? who.join(', ') : 'everyone in the picture (adults)'}.` : '',
    list.length ? `Tags the player chose (use them): ${list.join(', ')}.` : ''].filter(Boolean).join(' ');
}
// chosen tags go straight into the shot plan (the server still only allows intimate tags for confirmed adults)
function withTags(plan, tags) {
  if (!tags) return plan;
  const p = { ...plan, people: plan.people.map((x) => ({ ...x })) };
  const act = tags.act || [], position = tags.position || [], details = tags.details || [];
  if (tags.camera?.length) p.camera = tags.camera.join(', ');
  const all = [...act, ...position, ...details];
  if (all.length) p.sex = { act: act.join(', '), position: position.join(', '), details: details.join(', '), ...(tags.camera?.length ? { camera: tags.camera.join(', ') } : {}) };
  // the state of dress: chosen outright, else read from the tags ("nude", "topless"…), else implied by a sex act or position
  const fromTags = all.some((t) => /\b(?:completely nude|nude|naked)\b/.test(t)) ? 'nude' : all.some((t) => /\btopless\b/.test(t)) ? 'topless'
    : all.some((t) => /\bbottomless\b/.test(t)) ? 'bottomless' : all.some((t) => /\b(?:lingerie|underwear|panties|bra)\b/.test(t)) ? 'underwear' : '';
  const sexual = position.length > 0 || act.some((t) => !/\b(?:kiss\w*|grop\w*|hug|grab\w*|neck|ear|breast press|hand on|french kiss)\b/.test(t));
  const want = tags.dress || fromTags || (sexual ? 'nude' : act.length ? 'partly' : '');
  if (!want) return p;
  const who = tags.dressWho?.length ? tags.dressWho : null;
  // someone the player picked but the planner left out still gets drawn
  if (who) for (const n of who) if (!p.people.some((x) => x.name === n) && p.people.length < 4) p.people.push({ name: n, position: 'center', pose: '', expression: '', action: null });
  for (const x of p.people) {
    if (!isAdultName(x.name) || (who && !who.includes(x.name))) continue;
    if (tags.dress || (DRESS_RANK[want] ?? 0) > (DRESS_RANK[x.dress || 'dressed'] ?? 0)) x.dress = want;
  }
  return p;
}
async function renderPlan(msg, plan, { replaceId = null, seed, model } = {}) {
  const names = plan.people.map((p) => p.name);
  const heroIn = names.includes(S.char.name);
  const look = heroIn ? await ensureLook() : '';
  await Promise.all(npcs().filter((l) => names.includes(l.name)).map((e) => ensureNpcLook(e).catch(() => '')));
  paintNow();
  const j = await imageApi({ action: 'render', kind: 'scene', plan, character: heroInfo(), cast: castPayload(names.filter((n) => n !== S.char.name)),
    looks: heroIn ? { [S.char.name]: look } : {}, ...(await refsFor(names, model)), ...(model ? { model } : {}), ...(Number.isInteger(seed) ? { seed } : {}) });
  const saved = await saveImage('scene', msg?.id ?? null, j.image, replaceId);
  picSpots(saved?.id, j.characters, j.plan?.lines, { plan: j.plan, seed: j.seed });
  achieve('picture');
  if (j.notAdult?.length) S.notice = `🔞 Kept clothed: ${j.notAdult.join(', ')} — no confirmed adult age on their card.`;
  return { saved, j };
}
async function quickPicture(msg, desc, tags = null, { after } = {}) {
  if (S.painting) return fail('A picture is already being painted — one moment.');
  startPaint('scene', msg?.id); S.notice = '🖼 Painting your picture… (about 20–40 seconds)'; draw();
  try {
    const here = [...new Set([...npcs().filter((l) => l.present), ...namedIn(desc)])];
    await Promise.all([ensureLook(), ...here.map((e) => ensureNpcLook(e).catch(() => ''))]);
    const heroLook = await ensureLook().catch(() => '');
    const text = msg ? `Where the story is now:\n${msg.text.length > 1500 ? '…' + msg.text.slice(-1500) : msg.text}` : '';
    const { plan } = await imageApi({ action: 'plan', text, character: heroInfo(), cast: castPayload(here.map((l) => l.name)),
      moment: `The player asked for this picture — draw exactly this (it may differ from the passage; use the passage only for what isn't said: the place, clothes, who's around): ${desc}${tags ? ` ${tagsHint(tags)}` : ''}`,
      present: [S.char.name, ...here.map((l) => l.name)], looks: heroLook ? { [S.char.name]: heroLook } : {} }, paintStep);
    if (!plan.people.length) plan.people = [{ name: S.char.name, position: 'center', pose: '', expression: '', action: null }];
    const { saved } = await renderPlan(msg, withTags(plan, tags));
    endPaint(); S.notice = null;
    if (after) { after(saved); draw(); return saved; }
    S.lightbox = { url: saved.url, caption: desc, actions: [['✏️ Quick edit', () => openQuickPic('edit', msg, saved)], ['✨ Animate', () => { S.lightbox = null; openAnimate(msg, saved); }], ['↻ Another take', () => quickPicture(msg, desc, tags)]] };
  } catch (e) { endPaint(); S.notice = null; fail(e); return; }
  draw();
}
async function quickEdit(msg, pic, instruction, same = true, tags = null) {
  if (!pic) return fail('That picture isn’t here any more.');
  if (S.painting) return fail('A picture is already being painted — one moment.');
  startPaint('scene', msg?.id); S.notice = '✏️ Repainting with your change…'; draw();
  const memo = bubbleStore()[pic.id] || {};
  try {
    let plan = memo.plan;
    const cast = [...new Set([...npcs().filter((l) => l.present), ...npcs().filter((l) => plan?.people?.some((p) => p.name === l.name)), ...namedIn(instruction)])];
    const heroLook = await ensureLook().catch(() => '');
    const looks = heroLook ? { [S.char.name]: heroLook } : {};
    if (!plan) { // an older picture: plan the moment again first, then change it
      ({ plan } = await imageApi({ action: 'plan', text: msg?.text ? (msg.text.length > 1700 ? '…' + msg.text.slice(-1700) : msg.text) : '', character: heroInfo(), cast: castPayload(cast.map((l) => l.name)),
        moment: 'the moment the passage ends on', present: [S.char.name, ...npcs().filter((l) => l.present).map((l) => l.name)], looks }, paintStep));
    }
    const tagsOnly = !!tags && instruction === 'use the chosen pose and tags';
    const { plan: changed } = tagsOnly ? { plan } : await imageApi({ action: 'revise', plan, instruction: tags ? `${instruction}. ${tagsHint(tags)}` : instruction, character: heroInfo(), cast: castPayload(cast.map((l) => l.name)), looks }, paintStep);
    const old = { url: pic.url, memo };
    const { saved } = await renderPlan(msg, withTags(changed, tags), { replaceId: pic.id, seed: same && Number.isInteger(memo.seed) ? memo.seed : undefined });
    if (memo.plan?.agreedFor) { const all = bubbleStore(); if (all[saved.id]) { all[saved.id].plan = { ...(all[saved.id].plan || changed), agreedFor: memo.plan.agreedFor }; bubbleSave(all); } } // still only for the person they agreed to
    endPaint(); S.notice = null;
    S.lightbox = { url: saved.url, caption: `✏️ ${instruction}`, actions: [
      ['✏️ Edit more', () => openQuickPic('edit', msg, saved)],
      ['↶ Undo edit', async () => {
        S.lightbox = null; draw();
        try {
          const back = await saveImage('scene', msg?.id ?? null, old.url, saved.id);
          const all = bubbleStore(); all[back.id] = { ...old.memo, lay: undefined }; bubbleSave(all);
          S.notice = 'Back to the previous picture.'; draw();
        } catch (e) { fail(e); }
      }]] };
  } catch (e) { endPaint(); S.notice = null; fail(e); return; }
  draw();
}

// 🎨 The same picture from another model: NovelAI paints it again from its shot plan; WaveSpeed's work from the picture itself.
const openRedraw = (msg, pic) => { S.lightbox = null; S.sheet = { type: 'redraw', mid: msg?.id ?? null, pid: pic.id, model: (() => { try { const k = localStorage.getItem('ff_redraw'); return PAINT_MODELS[k] ? k : ''; } catch { return ''; } })() || (settings.imageModel === 'v5' ? 'v45' : 'v5') }; if (!S.anlas) fetchAnlas(); draw(); };
const v5Spent = () => !!(S.anlas?.v5 && (S.anlas.v5.over || S.anlas.v5.percent <= 0));
function redrawSheet() {
  const sh = S.sheet, pic = S.images.find((i) => i.id === sh.pid), dressed = dressedPic(pic);
  if (!dressed && !PAINT_MODELS[sh.model].nai) sh.model = 'v5';
  const m = PAINT_MODELS[sh.model], cost = (k) => (PAINT_MODELS[k].nai ? (k === 'v5' && v5Spent() ? 'free part used up' : 'free on Opus') : `about ${usd(PAINT_MODELS[k].price)}`);
  return sheet('🎨 Redraw with another model',
    pic?.url ? h('div', { class: 'animstage' }, h('img', { src: pic.url, alt: '' })) : null,
    h('label', { class: 'animrow' }, h('span', { class: 'muted small' }, 'Model'),
      h('select', { id: 'paintmodel', onchange: (e) => { sh.model = e.target.value; try { localStorage.setItem('ff_redraw', sh.model); } catch {} draw(); } },
        ...Object.keys(PAINT_MODELS).filter((k) => dressed || PAINT_MODELS[k].nai).map((k) => h('option', { value: k, selected: sh.model === k }, `${PAINT_MODELS[k].label} · ${cost(k)}`)))),
    h('p', { class: 'muted small' }, m.nai ? `Painted again from the same shot: same people, pose and place, a new picture.${sh.model === 'v5' && v5Spent() ? ' This week’s free V5 pictures are used up, so this one would cost Anlas.' : ''}`
      : 'WaveSpeed paints over this picture, so people and pose stay close to it. The picture is sent there, and it’s charged to your WaveSpeed account.'),
    dressed ? null : h('p', { class: 'muted small' }, 'WaveSpeed’s models are only for pictures where everyone is dressed (their rules).'),
    h('button', { class: 'full', disabled: !!S.painting || !pic?.url, onclick: () => { const msg = S.messages.find((x) => x.id === sh.mid) || null; S.sheet = null; redrawWith(msg, pic, sh.model); } }, `🎨 Redraw · ${cost(sh.model)}`));
}
async function redrawWith(msg, pic, model) {
  if (S.painting) return fail('A picture is already being painted — one moment.');
  const m = PAINT_MODELS[model], memo = bubbleStore()[pic.id] || {}, old = { url: pic.url, memo }, charId = S.char.id;
  startPaint('scene', msg?.id); S.notice = `🎨 Redrawing with ${m.label}… (about 20–60 seconds)`; draw();
  try {
    let saved;
    if (m.nai) {
      let plan = memo.plan;
      if (!plan) { // an older picture: work out the shot first
        const here = npcs().filter((l) => (Array.isArray(msg?.meta?.here) ? msg.meta.here.includes(l.name) : l.present)), look = await ensureLook().catch(() => '');
        ({ plan } = await imageApi({ action: 'plan', text: msg?.text ? fillNames(msg.text, S.char.name).slice(-1700) : '', moment: 'the moment the passage ends on', character: heroInfo(), cast: castPayload(here.map((l) => l.name)), present: [S.char.name, ...here.map((l) => l.name)], looks: look ? { [S.char.name]: look } : {} }, paintStep));
        if (!plan.people.length) plan.people = [{ name: S.char.name, position: 'center', pose: '', expression: '', action: null }];
      }
      ({ saved } = await renderPlan(msg, plan, { replaceId: pic.id, seed: newSeed(), model }));
    } else {
      if (!dressedPic(pic)) throw new Error('WaveSpeed’s models are only for pictures where everyone is dressed.');
      const img = await loadImg(pic.url), names = namesIn(pic), c = document.createElement('canvas'); c.width = img.width; c.height = img.height; c.getContext('2d').drawImage(img, 0, 0);
      paintNow();
      const { id } = await animApi({ action: 'repaint', model, image: c.toDataURL('image/jpeg', 0.93), width: img.width, height: img.height, dressed: true, adults: names.length > 0 && names.every(isAdultName),
        about: [memo.plan?.setting, memo.plan?.lighting, memo.plan?.mood].filter(Boolean).join(', ') });
      const url = await waveResult(id); animApi({ action: 'forget', ids: [id] }).catch(() => {}); // it's ours now: no copy needed there
      if (S.char?.id !== charId) { endPaint(); S.notice = 'You left the story before the new picture was ready, so the old one stays.'; draw(); return; }
      saved = await saveImage('scene', msg?.id ?? null, url, pic.id);
      const all = bubbleStore(); all[saved.id] = { ...memo, lay: undefined }; bubbleSave(all); // same people, same places, same lines
    }
    endPaint(); S.notice = null;
    S.lightbox = { url: saved.url, caption: `🎨 ${m.label}`, actions: [
      ['↶ Back to the old one', async () => { S.lightbox = null; draw(); try { const back = await saveImage('scene', msg?.id ?? null, old.url, saved.id); const all = bubbleStore(); all[back.id] = { ...old.memo, lay: undefined }; bubbleSave(all); S.notice = 'Back to the previous picture.'; draw(); } catch (e) { fail(e); } }],
      ['🎨 Another model', () => { openRedraw(msg, saved); }], ['✨ Animate', () => { S.lightbox = null; openAnimate(msg, saved); }]] };
  } catch (e) { endPaint(); S.notice = null; fail(e); return; }
  draw();
}
// wait for a WaveSpeed picture and bring it here
async function waveResult(id) {
  for (const t0 = Date.now(); Date.now() - t0 < 5 * 60000;) {
    await new Promise((r) => setTimeout(r, 2500));
    const r = await animApi({ action: 'poll', id }).catch(() => ({ status: 'processing' }));
    if (r.status === 'failed') throw new Error(r.error || 'WaveSpeed couldn’t make this picture.');
    if (r.status !== 'completed' || !r.url) continue;
    let blob; try { const res = await fetch(r.url); if (!res.ok) throw 0; blob = await res.blob(); }
    catch { const res = await fetch('/api/animate', { method: 'POST', headers: authHeaders(), body: JSON.stringify({ action: 'fetch', url: r.url }) }); if (!res.ok) throw new Error('The picture was made but couldn’t be downloaded.'); blob = await res.blob(); }
    return new Promise((ok, no) => { const f = new FileReader(); f.onload = () => ok(String(f.result).replace(/^data:[^;,]*/, `data:${/image/.test(blob.type) ? blob.type : 'image/jpeg'}`)); f.onerror = () => no(new Error('The picture couldn’t be read.')); f.readAsDataURL(blob); });
  }
  throw new Error('WaveSpeed took too long. Try again.');
}

// 💬 Speech bubbles: the last lines spoken in the passage, drawn over the picture next to whoever said them.
// They're page text laid over the image (the picture itself stays clean), so they're always readable and easy to hide.
function bubbleStore() { try { return JSON.parse(localStorage.getItem('ff_bub') || '{}'); } catch { return {}; } }
function bubbleSave(all) { try { const k = Object.keys(all); for (const x of k.slice(0, Math.max(0, k.length - 400))) delete all[x]; localStorage.setItem('ff_bub', JSON.stringify(all)); } catch {} }
// Who is in the picture (and where they were asked to stand), plus the lines the picture planner says were spoken —
// it read the passage and named each speaker from the people in the picture, which beats guessing from "she says".
function picSpots(id, chars, lines, more = {}) {
  if (!id) return;
  const all = bubbleStore(), spots = {};
  for (const c of chars || []) if (c?.name) spots[c.name] = Number.isFinite(c.x) ? c.x : 0.5;
  const prev = all[id] || {};
  // the shot plan and seed are kept on this device so ✏️ Quick edit can change just one thing and keep the rest
  all[id] = { ...prev, spots, lines: Array.isArray(lines) ? lines.slice(-2) : undefined, lay: undefined,
    ...(more.plan ? { plan: more.plan } : {}), ...(Number.isInteger(more.seed) ? { seed: more.seed } : {}) };
  bubbleSave(all);
}
function bubblesOff(id) { return !settings.bubbles || !!bubbleStore()[id]?.off; }
function toggleBubbles(id) {
  bubbleDom.delete(id);
  if (!settings.bubbles) { settings.bubbles = true; const all = bubbleStore(); if (all[id]) delete all[id].off; bubbleSave(all); return draw(); }
  const all = bubbleStore(); all[id] = { ...(all[id] || {}), off: !all[id]?.off }; bubbleSave(all); draw();
}
function shortLine(t, max = 90) {
  let s = String(t).trim().replace(/[,;:—–-]+$/, '…');
  if (s.length > max) s = s.slice(0, max).replace(/\s+\S*$/, '') + '…';
  return s;
}
// What kind of line it is, from how it's said: shouts get a spiky burst, whispers a dashed outline, the rest a plain oval.
function lineKind(text, full) {
  const at = full.indexOf(text), after = at >= 0 ? full.slice(at + text.length, at + text.length + 70) : '';
  if (/^\s*[,.]?\s*(?:\S+\s+){0,3}(?:think|thinks|thought|wonder|wonders|wondered)\b/i.test(after)) return 'thought';
  if (/\b(whisper|murmur|breath|mutter|hush|softly|quietly|under (?:his|her|their|your) breath)/i.test(after)) return 'whisper';
  if (/\b(gasp|moan|sob|stammer|stutter|tremble|trembling|shaky|shaking|pant|whimper|choke|squeak)/i.test(after) || /\b(\w)-\1\w*/i.test(text)) return 'shaky';
  if (/!\s*["”]?\s*$/.test(text) && (/!!|[A-Z]{4,}/.test(text) || /\b(shout|yell|scream|roar|bark|snap|cry out|cries out|bellow|shriek)/i.test(after))) return 'shout';
  if (/\b(shout|yell|scream|roar|bellow|shriek)/i.test(after)) return 'shout';
  return 'talk';
}
function bubblesFor(m, p) {
  if (bubblesOff(p.id)) return [];
  const rec = bubbleStore()[p.id] || {}, spots = rec.spots && Object.keys(rec.spots).length ? rec.spots : null;
  const xOf = (who, i, n) => spots?.[who] ?? (n === 1 ? 0.5 : i === 0 ? 0.3 : 0.7);
  const out = (lines) => lines.map((l, i) => ({ who: l.who, text: shortLine(l.text, 80), kind: l.kind, x: xOf(l.who, i, lines.length) }));
  // 1) the planner's lines (exact speakers)
  if (Array.isArray(rec.lines)) return out(rec.lines.map((l) => ({ who: l.who, text: l.text, kind: l.how || lineKind(l.text, m.text) })));
  // 2) older pictures: guess from the passage, matching names loosely (first names, "you")
  const segs = segmentSpeech(named(m), npcs().map((l) => ({ name: l.name, keys: l.keys })), S.char?.name).filter((g) => g.who && g.text.trim().length > 1);
  if (!segs.length) return [];
  const inPic = (w) => {
    const name = w === '__you__' ? S.char?.name : w;
    if (!spots) return name;
    if (name in spots) return name;
    const first = String(name || '').split(/\s+/)[0].toLowerCase();
    return Object.keys(spots).find((k) => k.split(/\s+/)[0].toLowerCase() === first) || null;
  };
  const lines = [];
  for (const g of segs) {
    const who = inPic(g.who); if (!who) continue;
    const prev = lines.at(-1), t = g.text.trim();
    if (prev && prev.who === who) { prev.text += ' ' + t; prev.last = t; } else lines.push({ who, text: t, last: t });
  }
  return out(lines.slice(-2).map((l) => ({ ...l, kind: lineKind(l.last, m.text) })));
}
// Bubbles are built once per picture and kept between screen refreshes (rebuilding them on every redraw made them blink out).
const bubbleDom = new Map();
function bubbleLayer(m, p) {
  const bs = bubblesFor(m, p);
  if (!bs.length) return null;
  const key = `${String(p.url || '').length}:${String(p.url || '').slice(-24)}|` + bs.map((b) => `${b.who}:${b.kind}:${b.text}`).join('|');
  const hit = bubbleDom.get(p.id);
  if (hit?.key === key) return hit.wrap;
  const stored = bubbleStore()[p.id]?.lay;
  const wrap = h('div', { class: 'sbubs', title: 'Drag a bubble to move it' });
  bubbleDom.set(p.id, { key, wrap });
  if (bubbleDom.size > 60) bubbleDom.delete(bubbleDom.keys().next().value);
  const keep = (lay, manual) => { const all = bubbleStore(); all[p.id] = { ...(all[p.id] || {}), lay: { key, items: lay, manual: !!manual } }; bubbleSave(all); };
  const people = Object.entries(bubbleStore()[p.id]?.spots || {}).map(([name, x]) => ({ name, x }));
  requestAnimationFrame(() => {
    const img = wrap.parentElement?.querySelector('img.art');
    if (img) mountBubbles(wrap, img, bs, { people, saved: stored?.key === key ? stored.items : null, manual: !!stored?.manual, onLayout: (l) => keep(l), onMove: (l) => keep(l, true) });
  });
  return wrap;
}
const hasSpeech = (m) => /["“”]/.test(m.text || '');

// Automatic pictures (Settings → Auto-picture): after a passage, paint it in the background.
function autoPicture(msg, done) {
  const mode = settings.autoPicture;
  if (mode !== 'off' && !done?.dream) setTimeout(() => paintMissingFace().catch(() => {}), 60000); // after this passage's own picture
  if (mode === 'off' || !msg?.id || done?.cut || done?.dream) return;
  const narr = S.messages.filter((m) => m.role === 'narrator').length;
  const big = !!(done?.scene || S.moment || done?.moment || /^[🍀🎁✨💌🌟🪄]/u.test(String(done?.event || '')));
  if (mode === 'smart' && !(big || narr % 3 === 0)) return;
  setTimeout(() => { if (!S.painting && S.messages.includes(msg)) pictureScene(msg, { quiet: true, auto: true }).catch(() => {}); }, 400);
}
const makePortrait = () => paint('portrait', null);
async function deleteImage(id) {
  if (!confirm('Delete this picture?')) return;
  const { error } = await S.sb.from('images').delete().eq('id', id);
  if (error) return fail(error);
  S.images = S.images.filter((i) => i.id !== id); draw();
}

// ---------- read aloud: a voice per character ----------
// Three engines: NovelAI (streamed; unlimited with a subscription), natural voices that run on this device
// (Kokoro — downloaded once, free, offline), or the phone's built-in voices. Dialogue is read in the speaker's voice.
let speaking = false, speakToken = 0;

// One audio player for everything. iPhones only play sound a tap started, so the first tap anywhere "unlocks"
// this player; after that it can keep reading on its own (auto-read after a passage, the next sentence…).
let player = null, unlocked = false, silentUrl = null;
function audioPlayer() {
  if (!player) { player = new Audio(); player.preload = 'auto'; player.setAttribute('playsinline', ''); player.setAttribute('webkit-playsinline', ''); }
  return player;
}
// Web Audio plays the pieces back to back with no gaps; it has to be woken by a tap once.
let actx = null;
function audioCtx() {
  if (!actx) { const C = window.AudioContext || window.webkitAudioContext; if (!C) return null; try { actx = new C(); } catch { return null; } }
  return actx;
}
// Your own music: the app leaves the phone's sound alone until it actually has something to say. With "keep my
// music playing" on, voices mix over your music (ambient); otherwise they take over only while reading, then hand back.
function audioMode(active) {
  try { if (navigator.audioSession) navigator.audioSession.type = settings.musicMix ? 'ambient' : active ? 'playback' : 'auto'; } catch {}
}
audioMode(false);
const wantsSound = () => settings.autoRead || !!S.moment?.read || !!S.moment?.ambient;
function unlockAudio(ev) {
  // only wake the audio when sound is on its way (auto-read, the moment's voice/ambience) or the tap is a read-aloud button
  if (ev !== true && !wantsSound()) return; // unlockAudio(true) = a read-aloud tap
  audioMode(true);
  try { const c = audioCtx(); if (c && c.state !== 'running') { c.resume().catch(() => {}); const b = c.createBuffer(1, 1, 22050), n = c.createBufferSource(); n.buffer = b; n.connect(c.destination); n.start(0); } } catch {}
  if (unlocked || speaking) return;
  const p = audioPlayer();
  try {
    silentUrl ||= URL.createObjectURL(new Blob([wav16(new Float32Array(2400), 24000)], { type: 'audio/wav' }));
    p.src = silentUrl;
    const r = p.play();
    if (r?.then) r.then(() => { unlocked = true; if (!speaking) p.pause(); }).catch(() => {});
  } catch {}
  try { // the phone's own voices need one tap-started utterance too
    if (window.speechSynthesis && !window.speechSynthesis.speaking) { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; window.speechSynthesis.speak(u); }
  } catch {}
  idleAudio();
}
// when nothing is playing, let go of the speaker so your music comes back
let idleTimer = null;
function idleAudio() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    if (speaking || amb) return;
    try { if (player && !player.paused) player.pause(); if (player) { player.removeAttribute('src'); player.load(); } } catch {}
    try { if (actx && actx.state === 'running') actx.suspend().catch(() => {}); } catch {}
    audioMode(false);
  }, 1500);
}
for (const ev of ['touchend', 'click', 'keydown']) document.addEventListener(ev, unlockAudio, { capture: true, passive: true });
function playUrl(url, token) {
  return new Promise((resolve, reject) => {
    const p = audioPlayer();
    const finish = (err) => { p.onended = p.onerror = p.onpause = null; err ? reject(err) : resolve(); };
    p.onended = () => finish();
    p.onerror = () => finish(new Error('This audio could not be played'));
    p.onpause = () => { if (token !== speakToken) finish(); };
    p.src = url;
    const r = p.play();
    if (r?.catch) r.catch((e) => finish(e?.name === 'NotAllowedError' ? new Error('Your phone blocked sound that wasn’t started by a tap — tap 🔊 to read aloud.') : e));
  });
}

// --- phone voices ---
function deviceVoices() {
  try { return (window.speechSynthesis?.getVoices() || []).filter((v) => /^en/i.test(v.lang)); } catch { return []; }
}
try { window.speechSynthesis?.addEventListener?.('voiceschanged', () => { if (S.sheet) draw(); }); } catch {}
function deviceVoiceFor(key, sex) {
  const all = deviceVoices();
  if (!all.length) return null;
  const named = all.find((v) => v.name === key);
  if (named) return named;
  const pref = (v) => (sex === 'f' ? /\bfemale\b|samantha|karen|moira|tessa|victoria|zira|serena|fiona|ava|allison|susan|kate|martha|nicky|catherine/i.test(v.name)
    : sex === 'm' ? /(?<!fe)\bmale\b|daniel|alex|fred|tom|aaron|arthur|gordon|oliver|rishi|david|mark|evan|nathan|reed/i.test(v.name) : true);
  const pool = all.filter(pref).length ? all.filter(pref) : all;
  let h = 0; for (const c of String(key)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return pool[h % pool.length];
}
function speakDevice(text, voice, token) {
  return new Promise((resolve, reject) => {
    if (!window.speechSynthesis) return reject(new Error('This browser has no built-in voices.'));
    const u = new SpeechSynthesisUtterance(text);
    if (voice) { u.voice = voice; u.lang = voice.lang; }
    u.rate = 1; u.onend = () => resolve(); u.onerror = (e) => (e.error === 'interrupted' || e.error === 'canceled' || token !== speakToken ? resolve() : reject(new Error(`Voice error: ${e.error}`)));
    window.speechSynthesis.speak(u);
  });
}

// --- natural voices on this device (Kokoro) ---
let kWorker = null, kSeq = 0;
const kWait = new Map();
function kokoroWorker() {
  if (!kWorker) {
    kWorker = new Worker('/kokoro-worker.js', { type: 'module' });
    kWorker.onmessage = ({ data }) => {
      if (data.type === 'progress') { S.kokoro = { ...(S.kokoro || {}), state: 'loading', pct: Math.round((100 * data.loaded) / data.total) }; syncKokoro(); return; }
      const w = kWait.get(data.id); if (!w) return; kWait.delete(data.id);
      data.type === 'error' ? w.reject(new Error(data.error)) : w.resolve(data);
    };
    kWorker.onerror = (e) => { for (const w of kWait.values()) w.reject(new Error(e.message || 'The voice engine stopped')); kWait.clear(); kWorker = null; };
  }
  return kWorker;
}
const kCall = (msg) => new Promise((resolve, reject) => { const id = ++kSeq; kWait.set(id, { resolve, reject }); kokoroWorker().postMessage({ ...msg, id }); });
async function kokoroReady() {
  if (S.kokoro?.state === 'ready') return;
  S.kokoro = { ...(S.kokoro || {}), state: 'loading', pct: S.kokoro?.pct || 0, error: '' }; syncKokoro();
  try { await kCall({ op: 'load' }); S.kokoro = { state: 'ready', pct: 100 }; try { localStorage.setItem('ff_kokoro_ok', '1'); } catch {} }
  catch (e) { S.kokoro = { state: 'error', error: e.message }; throw e; }
  finally { syncKokoro(); }
}
// 🔊 Voice clips are made once and kept: replaying a line or a voice message is instant, even after reopening the app.
// In memory for this visit, and in the browser's cache on this device (the clips are only stored here, never uploaded).
const voiceMem = new Map();
async function voiceKeyHash(parts) {
  const data = new TextEncoder().encode(JSON.stringify(parts));
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', data))].slice(0, 16).map((b) => b.toString(16).padStart(2, '0')).join('');
}
async function cachedVoice(parts, make) {
  const key = await voiceKeyHash(parts);
  if (voiceMem.has(key)) { const b = voiceMem.get(key); voiceMem.delete(key); voiceMem.set(key, b); return b; }
  const url = `/__voice/${key}`;
  let cache = null;
  try { cache = await caches.open('ff-voice-v1'); const hit = await cache.match(url); if (hit) { const b = await hit.blob(); remember(key, b); return b; } } catch {}
  const blob = await make();
  remember(key, blob);
  if (cache) cache.put(url, new Response(blob, { headers: { 'content-type': blob.type || 'audio/wav' } })).catch(() => {});
  return blob;
  function remember(k, b) { voiceMem.set(k, b); while (voiceMem.size > 80) voiceMem.delete(voiceMem.keys().next().value); }
}
async function kokoroBlob(text, voice, speed = 1) {
  await kokoroReady();
  const { buf } = await kCall({ op: 'speak', text, voice, speed });
  return new Blob([buf], { type: 'audio/wav' });
}
async function kokoroUrl(text, voice, speed = 1) { return URL.createObjectURL(await kokoroBlob(text, voice, speed)); }
function kokoroStatus() {
  const k = S.kokoro || {}, cached = (() => { try { return localStorage.getItem('ff_kokoro_ok') === '1'; } catch { return false; } })();
  if (k.state === 'loading') return h('div', { class: 'kstatus' }, h('div', { class: 'kbar' }, h('i', { style: `width:${k.pct || 2}%` })),
    h('span', { class: 'muted small' }, `Getting the natural voices ready… ${k.pct ? `${k.pct}%` : ''}`));
  if (k.state === 'ready') return h('p', { class: 'muted small' }, '✓ Natural voices are ready on this device.');
  return h('div', { class: 'kstatus' },
    k.state === 'error' ? h('p', { class: 'muted small' }, `⚠ ${k.error}`) : null,
    h('button', { class: 'ghost', onclick: () => kokoroReady().catch(() => {}) },
      cached ? '▶ Load natural voices' : '⬇ Download natural voices (about 90 MB, once)'));
}
function syncKokoro() { const el = document.getElementById('kokorostatus'); if (el) el.replaceChildren(kokoroStatus()); }

// --- who sounds like what ---
const pvKey = () => `ff_pvoice_${S.char?.id}`, pkKey = () => `ff_pkvoice_${S.char?.id}`, pdKey = () => `ff_pdvoice_${S.char?.id}`;
// Your voice's speed and pitch (per story); everyone else follows the overall reading speed.
const youTune = () => { try { return JSON.parse(localStorage.getItem(`ff_ptune_${S.char?.id}`)) || {}; } catch { return {}; } };
const setYouTune = (t) => { try { localStorage.setItem(`ff_ptune_${S.char?.id}`, JSON.stringify({ ...youTune(), ...t })); } catch {} };
const protagonistDevice = () => { try { return localStorage.getItem(pdKey()) || ''; } catch { return ''; } };
const tuneOf = (who) => { const t = who === '__you__' ? youTune() : {}; return { speed: (t.speed || 1) * settings.readSpeed, pitch: t.pitch || 1 }; };
function protagonistVoice() {
  try { const v = localStorage.getItem(pvKey()); if (v) return v; } catch {}
  const v = pickSeed(S.char?.name || 'you', guessSex(S.char?.appearance, S.char?.backstory), [settings.voice, ...npcs().map((l) => l.voice).filter(Boolean)]);
  try { localStorage.setItem(pvKey(), v); } catch {}
  return v;
}
function protagonistKokoro() {
  try { const v = localStorage.getItem(pkKey()); if (v) return v; } catch {}
  const v = pickKokoro(S.char?.name || 'you', guessSex(S.char?.appearance, S.char?.backstory), [settings.kokoroNarrator, ...npcs().map((l) => l.kvoice).filter(Boolean)]);
  try { localStorage.setItem(pkKey(), v); } catch {}
  return v;
}
// A character's voices: chosen once (distinct from everyone else's), then remembered in their encrypted profile.
function npcVoice(e) {
  if (e.voice) return e.voice;
  const taken = [settings.voice, protagonistVoice(), ...npcs().map((l) => l.voice).filter(Boolean)];
  e.voice = pickSeed(e.name, guessSex(e.imagePrompt, e.text), taken);
  const { id, ...rest } = e;
  persistLore({ id, ...rest }).catch(() => {});
  return e.voice;
}
function npcKokoro(e) {
  if (e.kvoice) return e.kvoice;
  const taken = [settings.kokoroNarrator, protagonistKokoro(), ...npcs().map((l) => l.kvoice).filter(Boolean)];
  e.kvoice = pickKokoro(e.name, guessSex(e.imagePrompt, e.text), taken);
  const { id, ...rest } = e;
  persistLore({ id, ...rest }).catch(() => {});
  return e.kvoice;
}
function voiceKey(who) {
  if (!who) return { seed: settings.voice, kokoro: settings.kokoroNarrator, device: settings.deviceNarrator || 'narrator', sex: 'n', label: 'Narrator' };
  if (who === '__you__') return { seed: protagonistVoice(), kokoro: protagonistKokoro(), device: protagonistDevice() || `you:${S.char?.name}`, sex: guessSex(S.char?.appearance), label: 'You' };
  const e = S.lore.find((l) => l.name === who);
  if (!e) return voiceKey(null);
  return { seed: npcVoice(e), kokoro: npcKokoro(e), device: e.deviceVoice || `npc:${e.name}`, sex: guessSex(e.imagePrompt, e.text), label: e.name };
}

async function fetchVoiceBlob(text, seed) {
  const res = await fetch('/api/tts', { method: 'POST', headers: authHeaders(), body: JSON.stringify({ text, voice: seed || settings.voice }) });
  if (!res.ok) { const j = await res.json().catch(() => ({})); throw new Error((j.error || `Voice error ${res.status}`) + (j.detail ? ` — ${j.detail}` : '')); }
  return res.blob();
}
async function fetchVoice(text, seed) { return URL.createObjectURL(await fetchVoiceBlob(text, seed)); }

// Cut the dead air off the start and end of a clip (voices pad each clip with silence), keeping a breath.
function trimSilence(buf, ctx) {
  const data = buf.getChannelData(0), rate = buf.sampleRate, thr = 0.012, keep = Math.round(rate * 0.04);
  let a = 0, b = data.length - 1;
  while (a < b && Math.abs(data[a]) < thr) a++;
  while (b > a && Math.abs(data[b]) < thr) b--;
  a = Math.max(0, a - keep); b = Math.min(data.length - 1, b + keep * 2);
  if (b - a < rate * 0.05 || (a < rate * 0.02 && data.length - b < rate * 0.02)) return buf;
  const out = ctx.createBuffer(buf.numberOfChannels, b - a + 1, rate);
  for (let ch = 0; ch < buf.numberOfChannels; ch++) out.copyToChannel(buf.getChannelData(ch).subarray(a, b + 1), ch);
  return out;
}

function nowSpeaking(who, waiting = false) {
  let pill = document.getElementById('speaking');
  if (!speaking) { pill?.remove(); return; }
  if (!pill) {
    pill = h('div', { id: 'speaking', class: 'speaking' });
    document.body.append(pill);
  }
  const k = voiceKey(who);
  pill.replaceChildren(
    waiting ? h('span', { class: 'avatar empty' }, '⏳') : who && who !== '__you__' ? face(who) : who === '__you__' ? face(S.char.name) : h('span', { class: 'avatar empty' }, '🔊'),
    h('span', {}, waiting ? 'Preparing the voice…' : `${k.label}`),
    h('button', { class: 'x', 'aria-label': 'Stop reading', onclick: () => { stopReading(); draw(); } }, '■'));
}

let playing = []; // scheduled Web Audio pieces (so Stop can silence them)
async function readAloud(text, { only } = {}) {
  stopReading();
  unlockAudio(true); // still inside the tap, so the phone allows sound
  const token = ++speakToken;
  speaking = true; clearTimeout(idleTimer); audioMode(true);
  try { if (actx && actx.state === 'suspended') actx.resume().catch(() => {}); } catch {}
  const segs = only ? [{ text, who: only === 'narrator' ? null : only }]
    : settings.castVoices ? segmentSpeech(text, npcs().map((l) => ({ name: l.name, keys: l.keys })), S.char?.name) : [{ text, who: null }];
  let engine = settings.ttsEngine;
  const voiceId = (who) => engine === 'kokoro' ? voiceKey(who).kokoro : voiceKey(who).seed;
  // Kokoro reads at most ~500 phonemes at a time; the very first piece is kept short so reading starts sooner
  const plan = speechPlan(segs, (who) => JSON.stringify([who, voiceId(who)]), engine === 'kokoro' ? 320 : 900);
  if (!only && plan[0] && plan[0].text.length > 170) { // (a single character's message is made ahead and cached whole)
    const m = plan[0].text.slice(40).match(/[.!?…]["”’)]*\s/);
    if (m) { const at = 40 + m.index + m[0].length; plan.splice(0, 1, { ...plan[0], text: plan[0].text.slice(0, at).trim() }, { ...plan[0], text: plan[0].text.slice(at).trim() }); }
  }
  const onDevice = (from) => new Promise((resolve) => {
    // hand every piece to the phone at once: it reads them back to back with no waiting in between
    const synth = window.speechSynthesis;
    if (!synth) { S.error = 'This browser has no built-in voices.'; return resolve(); }
    const left = plan.slice(from);
    if (!left.length) return resolve();
    left.forEach((p, j) => {
      const k = voiceKey(p.who), t = tuneOf(p.who), u = new SpeechSynthesisUtterance(p.text), v = deviceVoiceFor(k.device, k.sex);
      if (v) { u.voice = v; u.lang = v.lang; }
      u.rate = Math.max(0.5, Math.min(2, t.speed)); u.pitch = Math.max(0.5, Math.min(2, t.pitch));
      u.onstart = () => { if (token === speakToken) nowSpeaking(p.who); };
      u.onend = u.onerror = () => { if (j === left.length - 1) resolve(); };
      synth.speak(u);
    });
    const check = setInterval(() => { if (token !== speakToken) { clearInterval(check); resolve(); } }, 300);
  });
  const blobOf = (p) => engine === 'kokoro'
    ? cachedVoice(['kokoro', voiceId(p.who), tuneOf(p.who).speed, p.text], () => kokoroBlob(p.text, voiceId(p.who), tuneOf(p.who).speed))
    : cachedVoice(['nai', voiceId(p.who), p.text], () => fetchVoiceBlob(p.text, voiceId(p.who)));
  try {
    if (engine === 'device') await onDevice(0);
    else {
      nowSpeaking(plan[0]?.who, true);
      // get several pieces ready ahead, so switching speakers never waits on a fresh clip
      const AHEAD = engine === 'kokoro' ? 4 : 3, jobs = [];
      const want = (i) => { if (i < plan.length && !jobs[i]) { jobs[i] = blobOf(plan[i]); jobs[i].catch(() => {}); } };
      for (let i = 0; i < AHEAD; i++) want(i);
      const ctx = audioCtx();
      if (ctx && ctx.state !== 'running') await ctx.resume().catch(() => {});
      let at = 0; // when the last scheduled piece ends (audio clock)
      for (let i = 0; i < plan.length && token === speakToken; i++) {
        let blob;
        try { blob = await jobs[i]; }
        catch (err) { // this engine is unavailable → carry on with the phone's voices
          S.notice = `${engine === 'kokoro' ? 'Natural voices' : 'NovelAI voice'} unavailable (${err.message.slice(0, 90)}) — using your phone’s voices.`; syncToast();
          await waitUntil(ctx, at, token);
          engine = 'device';
          await onDevice(i);
          break;
        }
        for (let j = i + 1; j <= i + AHEAD; j++) want(j);
        if (token !== speakToken) break;
        let buffer = null;
        if (ctx && ctx.state === 'running') { try { buffer = trimSilence(await ctx.decodeAudioData(await blob.arrayBuffer()), ctx); } catch { buffer = null; } }
        if (!buffer) { // no Web Audio here: play it the old way
          await waitUntil(ctx, at, token); at = 0;
          const url = URL.createObjectURL(blob);
          nowSpeaking(plan[i].who);
          try { await playUrl(url, token); } finally { URL.revokeObjectURL(url); }
          continue;
        }
        // a short, even pause: a breath within one voice, a beat when the speaker changes
        const gap = i === 0 ? 0 : plan[i].who === plan[i - 1].who ? 0.14 : 0.3;
        const when = Math.max(ctx.currentTime + 0.03, at + gap);
        const src = ctx.createBufferSource(), g = ctx.createGain();
        src.buffer = buffer; src.connect(g); g.connect(ctx.destination);
        g.gain.setValueAtTime(0, when); g.gain.linearRampToValueAtTime(1, when + 0.012);
        const end = when + buffer.duration;
        g.gain.setValueAtTime(1, Math.max(when + 0.012, end - 0.015)); g.gain.linearRampToValueAtTime(0, end);
        src.start(when);
        const who = plan[i].who, timer = setTimeout(() => { if (token === speakToken) nowSpeaking(who); }, Math.max(0, (when - ctx.currentTime) * 1000));
        playing.push({ src, timer });
        src.onended = () => { playing = playing.filter((x) => x.src !== src); };
        at = end;
        // don't run far ahead of the audio: wait while more than ~2 pieces are queued up
        while (token === speakToken && playing.length > 2) await new Promise((r) => setTimeout(r, 120));
      }
      await waitUntil(ctx, at, token);
    }
  } catch (e) { if (token === speakToken) { S.error = e.message; } }
  if (token === speakToken) { speaking = false; nowSpeaking(null); draw(); idleAudio(); }
}
// wait until the audio clock reaches `at` (or Stop is pressed)
async function waitUntil(ctx, at, token) {
  while (ctx && at && token === speakToken && ctx.currentTime < at) await new Promise((r) => setTimeout(r, Math.min(250, Math.max(20, (at - ctx.currentTime) * 1000))));
}
function stopReading() {
  speakToken++;
  if (!speaking) return;
  speaking = false;
  try { player?.pause(); } catch {}
  for (const { src, timer } of playing) { clearTimeout(timer); try { src.stop(); } catch {} }
  playing = [];
  try { window.speechSynthesis?.cancel(); } catch {}
  idleAudio();
  nowSpeaking(null);
}

// Your own voice: which voice, how fast, how high — used whenever the story quotes you.
function yourVoiceEditor() {
  const eng = settings.ttsEngine, t = youTune();
  const value = eng === 'kokoro' ? protagonistKokoro() : eng === 'device' ? protagonistDevice() : protagonistVoice();
  const key = eng === 'kokoro' ? pkKey() : eng === 'device' ? pdKey() : pvKey();
  const slider = (label, k, min, max, note) => h('label', { class: 'muted small block tune' }, `${label} `,
    h('input', { type: 'range', min, max, step: 0.05, value: t[k] || 1, oninput: (ev) => { ev.target.nextSibling.textContent = `${Number(ev.target.value).toFixed(2)}×`; },
      onchange: (ev) => setYouTune({ [k]: Number(ev.target.value) }) }),
    h('span', {}, `${(t[k] || 1).toFixed(2)}×`), note ? h('span', {}, ` ${note}`) : null);
  return h('div', { class: 'yourvoice' },
    voicePicker({ id: 'pvoice', value, sexHint: guessSex(S.char.appearance, S.char.backstory),
      onPick: (v) => { try { v ? localStorage.setItem(key, v) : localStorage.removeItem(key); } catch {} },
      test: () => readAloud(sampleLine({ name: S.char.name, speech: S.char.speech }) || '“This is how I sound. Shall we get going?”', { only: '__you__' }) }),
    eng === 'novelai' ? h('p', { class: 'muted small' }, 'Type any name as a seed to get a new voice (e.g. Hana, Marcus), or blend two: seedmix:Hana+Marcus.') : null,
    eng !== 'novelai' ? slider('Speed', 'speed', 0.7, 1.4) : h('p', { class: 'muted small' }, 'Speed and pitch can be changed with the Natural or Phone voices.'),
    eng === 'device' ? slider('Pitch', 'pitch', 0.6, 1.5) : null);
}

// voice controls shared by Settings and character cards
function voicePicker({ id, value, onPick, test, sexHint }) {
  const testBtn = h('button', { class: 'ghost small', onclick: test }, '🔊 Test');
  if (settings.ttsEngine === 'device') {
    const all = deviceVoices();
    return h('div', { class: 'row voicerow' },
      all.length ? h('select', { id, onchange: (e) => onPick(e.target.value) },
        h('option', { value: '' }, 'Automatic'),
        ...all.map((v) => h('option', { value: v.name, selected: v.name === value }, `${v.name} (${v.lang})`)))
        : h('span', { class: 'muted small' }, 'No phone voices found yet — try again in a moment.'),
      testBtn);
  }
  if (settings.ttsEngine === 'kokoro') {
    const order = sexHint === 'm' ? ['m', 'f'] : ['f', 'm'];
    return h('div', { class: 'row voicerow' },
      h('select', { id, onchange: (e) => onPick(e.target.value) },
        ...order.map((sx) => h('optgroup', { label: sx === 'f' ? 'Female voices' : 'Male voices' },
          ...KOKORO[sx].map((v) => h('option', { value: v, selected: v === value }, kokoroLabel(v)))))),
      testBtn);
  }
  const pool = [...(sexHint === 'm' ? SEED_POOLS.m : sexHint === 'f' ? SEED_POOLS.f : []), ...SEED_POOLS.n, ...SEED_POOLS.f, ...SEED_POOLS.m];
  return h('div', { class: 'row voicerow' },
    h('input', { id, list: `${id}_list`, value: value || '', placeholder: 'Voice seed, e.g. Maria', onchange: (e) => onPick(e.target.value.trim()) }),
    h('datalist', { id: `${id}_list` }, ...[...new Set(pool)].map((v) => h('option', { value: v }))),
    testBtn);
}

// ---------- traits that fit the story ----------
async function suggestTraits(body) {
  const res = await aiFetch('/api/traits', { method: 'POST', headers: authHeaders(), body: JSON.stringify(body) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((j.error || `Error ${res.status}`) + (j.detail ? ` — ${j.detail}` : ''));
  return j.traits;
}
function storyEvidence() {
  const label = (m) => m.role === 'narrator' || m.meta?.kind === 'story' ? m.text : `[${S.char.name}${m.meta?.talkTo ? ` → ${m.meta.talkTo}` : ''}] ${m.text}`;
  const narr = S.messages.filter((m) => m.role === 'narrator' && m.text);
  const asked = new Map();
  for (const m of S.messages) {
    const r = m.meta?.rollRequest || m.meta?.roll;
    const t = r?.trait; if (!t) continue;
    const e = asked.get(t) || { trait: t, count: 0, reason: r.reason || '' };
    e.count++; if (!e.reason && r.reason) e.reason = r.reason; asked.set(t, e);
  }
  return {
    opening: narr.slice(0, 2).map((m) => m.text),
    actions: S.messages.filter((m) => m.role === 'player' && m.meta?.kind !== 'story' && m.text).map((m) => `${m.meta?.talkTo ? `(to ${m.meta.talkTo}) ` : ''}${m.text}`),
    asked: [...asked.values()].sort((a, b) => b.count - a.count),
    decisions: S.decisions.map((d) => d.summary).filter(Boolean),
    recent: S.messages.slice(-10).map(label),
  };
}
const splitNames = (txt) => [...new Set(String(txt || '').split(/[\n,;]+/).map((n) => n.replace(/^[\s\-*•\d.)]+/, '').trim()).filter(Boolean)
  .map((n) => n.slice(0, 24).replace(/\b\p{L}/gu, (c) => c.toUpperCase())))];
async function addTraitsFitted(btn) {
  const names = splitNames(val('bulktraits'));
  if (!names.length) return fail('Type the trait names, one per line or separated by commas.');
  S.bulkTraits = val('bulktraits');
  if (btn) { btn.disabled = true; btn.textContent = '✦ Fitting them to your story…'; }
  let traits;
  try {
    traits = await suggestTraits({
      name: S.char.name, genre: S.char.genre, backstory: S.char.backstory, appearance: S.char.appearance, memory: S.char.memory,
      current: S.traits.map(({ name, value, description }) => ({ name, value, description })),
      cast: npcs().map((l) => ({ name: l.name, summary: fillNames(l.text, S.char.name, l.name).slice(0, 220) })),
      names, ...storyEvidence(),
    });
  } catch (e) { // still let you add them, just without the filled-in details
    traits = names.map((n) => ({ name: n, description: '', keywords: [n.toLowerCase()], value: 10, from: S.traits.find((x) => x.name.toLowerCase() === n.toLowerCase())?.name || null }));
    S.error = `Couldn't fill in the details (${e.message}) — you can type them yourself below.`;
  }
  for (const t of traits) { const old = t.from && S.traits.find((x) => x.name === t.from); t.keep = true; if (old) t.value = old.value; }
  const mapped = new Set(traits.map((t) => t.from).filter(Boolean));
  // adding, not replacing: your other traits stay ticked
  S.traitProposal = { adding: true, traits, drop: S.traits.filter((t) => !mapped.has(t.name)).map((t) => ({ name: t.name, value: t.value, keep: true })) };
  draw();
}
async function proposeFit(btn) {
  const focus = (document.getElementById('fitfocus')?.value ?? S.fitFocus ?? '').trim();
  S.fitFocus = focus;
  if (btn) { btn.disabled = true; btn.textContent = '✦ Reading your story…'; }
  try {
    const traits = await suggestTraits({
      name: S.char.name, genre: S.char.genre, backstory: S.char.backstory, appearance: S.char.appearance, memory: S.char.memory,
      current: S.traits.map(({ name, value, description }) => ({ name, value, description })),
      cast: npcs().map((l) => ({ name: l.name, summary: fillNames(l.text, S.char.name, l.name).slice(0, 220) })),
      focus, ...storyEvidence(),
    });
    // carried-over traits keep the value you've earned
    for (const t of traits) { const old = t.from && S.traits.find((x) => x.name === t.from); t.keep = true; if (old) t.value = old.value; }
    const mapped = new Set(traits.map((t) => t.from).filter(Boolean));
    S.traitProposal = { traits, drop: S.traits.filter((t) => !mapped.has(t.name)).map((t) => ({ name: t.name, value: t.value, keep: false })) };
  } catch (e) { S.error = e.message; }
  draw();
}
function readProposal() {
  const P = S.traitProposal;
  P.traits.forEach((t, i) => {
    const g = (k) => document.getElementById(`tp_${k}_${i}`);
    t.keep = g('keep')?.checked ?? t.keep;
    t.name = (g('name')?.value || t.name).trim().slice(0, 24);
    t.value = Math.max(0, Math.min(20, parseInt(g('value')?.value, 10) || t.value));
    t.description = g('desc')?.value ?? t.description;
    t.keywords = (g('kw')?.value ?? t.keywords.join(', ')).split(',').map((k) => k.trim().toLowerCase()).filter(Boolean).slice(0, 12);
  });
  P.drop.forEach((d, i) => { d.keep = document.getElementById(`td_keep_${i}`)?.checked ?? d.keep; });
}
async function applyFit() {
  readProposal();
  const P = S.traitProposal;
  const chosen = P.traits.filter((t) => t.keep && t.name);
  const names = chosen.map((t) => t.name.toLowerCase());
  if (new Set(names).size !== names.length) return fail('Two traits have the same name.');
  S.busy = true; draw();
  try {
    const renames = {};
    for (const t of chosen) {
      const old = t.from && S.traits.find((x) => x.name === t.from);
      const row = { name: t.name, description: t.description, keywords: t.keywords, value: t.value, is_custom: true };
      if (old) {
        const { error } = await S.sb.from('traits').update(row).eq('id', old.id);
        if (error) throw error;
        if (old.name !== t.name) renames[old.name] = t.name;
        Object.assign(old, row);
      } else {
        const clash = S.traits.find((x) => x.name.toLowerCase() === t.name.toLowerCase());
        if (clash) { const { error } = await S.sb.from('traits').update(row).eq('id', clash.id); if (error) throw error; Object.assign(clash, row); continue; }
        const { data, error } = await S.sb.from('traits').insert({ ...row, character_id: S.char.id }).select().single();
        if (error) throw error;
        S.traits.push(data); (P.addedNow ||= []).push(data);
      }
    }
    // traits that weren't carried over and weren't kept are removed
    const keepNames = new Set([...chosen.map((t) => t.name), ...P.drop.filter((d) => d.keep).map((d) => d.name)]);
    for (const t of [...S.traits]) {
      if (keepNames.has(t.name)) continue;
      const { error } = await S.sb.from('traits').delete().eq('id', t.id);
      if (error) throw error;
      S.traits = S.traits.filter((x) => x.id !== t.id);
    }
    // history follows renamed traits, so charts and Undo keep working
    if (Object.keys(renames).length) {
      for (const d of S.decisions) {
        const tc = d.trait_changes || {};
        if (!Object.keys(tc).some((k) => renames[k])) continue;
        const next = Object.fromEntries(Object.entries(tc).map(([k, v]) => [renames[k] || k, v]));
        const { error } = await S.sb.from('decisions').update({ trait_changes: next }).eq('id', d.id);
        if (error) throw error;
        d.trait_changes = next;
      }
    }
    if (P.adding) S.bulkTraits = '';
    S.traitProposal = null; S.busy = false;
    spreadTraits(P.addedNow); P.addedNow = null;
    S.notice = `Traits updated: ${S.traits.map((t) => t.name).join(', ')}.`;
    draw();
  } catch (e) { fail(e); }
}
function fitCard() {
  const P = S.traitProposal;
  if (!P) return null;
  return h('div', { class: 'fitcard' },
    h('h3', {}, P.adding ? 'New traits' : 'Proposed traits'),
    h('p', { class: 'muted small' }, 'Edit anything. Traits that replace an old one keep the value you earned, and their history moves with them.'),
    ...P.traits.map((t, i) => h('div', { class: 'fitrow' },
      h('div', { class: 'row' },
        h('input', { type: 'checkbox', id: `tp_keep_${i}`, checked: t.keep }),
        h('input', { id: `tp_name_${i}`, class: 'grow', value: t.name }),
        h('input', { id: `tp_value_${i}`, class: 'num', type: 'number', min: 0, max: 20, value: t.value }),
        h('span', { class: 'muted small' }, '/20')),
      t.covers ? h('div', { class: 'muted small' }, `For: ${t.covers}`) : null,
      t.from ? h('div', { class: 'muted small' }, t.from === t.name ? '✓ kept' : `↺ replaces ${t.from} (keeps its ${S.traits.find((x) => x.name === t.from)?.value ?? ''})`) : h('div', { class: 'muted small' }, '✦ new'),
      h('input', { id: `tp_desc_${i}`, value: t.description, placeholder: 'What it means' }),
      h('input', { id: `tp_kw_${i}`, value: t.keywords.join(', '), placeholder: 'Keywords' }))),
    P.drop.length ? [h('div', { class: 'muted small' }, P.adding ? 'Your other traits — untick any you want removed:' : 'Not carried over — removed unless you keep them:'),
      ...P.drop.map((d, i) => h('label', { class: 'muted small block' }, h('input', { type: 'checkbox', id: `td_keep_${i}`, checked: d.keep }), `Keep ${d.name} (${d.value})`))] : null,
    P.adding ? null : h('input', { id: 'fitfocus', value: S.fitFocus || '', placeholder: 'Steer it (optional): e.g. “more about seduction and lying”' }),
    h('div', { class: 'row' },
      h('button', { disabled: S.busy, onclick: applyFit }, P.adding ? 'Add them' : 'Apply'),
      h('button', { class: 'ghost', disabled: S.busy, onclick: (e) => P.adding ? addTraitsFitted(e.currentTarget) : proposeFit(e.currentTarget) }, '↻ Try again'),
      h('button', { class: 'ghost', onclick: () => { S.traitProposal = null; draw(); } }, 'Cancel')));
}

// ---------- character tab ----------
function drawCharacter() {
  const portrait = [...S.images].reverse().find((i) => i.kind === 'portrait');
  const adjust = async (t, delta) => {
    const next = Math.max(0, Math.min(20, t.value + delta));
    const { error } = await S.sb.from('traits').update({ value: next }).eq('id', t.id);
    if (error) return fail(error); t.value = next; draw();
  };
  const saveProfile = async () => {
    try {
      const ap = await encrypt(S.key, val('appear')), bs = await encrypt(S.key, val('back'));
      const { error } = await S.sb.from('characters').update({
        appearance_ct: ap.ct, appearance_iv: ap.iv, backstory_ct: bs.ct, backstory_iv: bs.iv, genre: val('genre').trim() || S.char.genre,
      }).eq('id', S.char.id);
      if (error) throw error;
      const appearanceChanged = (S.char.appearance || '') !== val('appear');
      if (appearanceChanged) setLook('');
      S.char.appearance = val('appear'); S.char.backstory = val('back'); S.char.genre = val('genre').trim() || S.char.genre;
      S.notice = appearanceChanged && currentPortrait() ? 'Saved. Tap ↻ Regenerate portrait to redraw yourself with the new appearance.' : 'Saved (encrypted).';
      draw();
    } catch (e) { fail(e); }
  };

  return h('section', {},
    h('div', { class: 'card' }, h('h2', {}, 'Portrait'),
      portrait ? h('img', { class: 'art portrait', src: portrait.url, alt: `${S.char.name} portrait`, onclick: () => { S.lightbox = { url: portrait.url, caption: `${S.char.name} — portrait` }; draw(); } }) : h('p', { class: 'muted' }, 'No portrait yet.'),
      h('p', { class: 'muted small' }, S.char.appearance ? 'Drawn from your Appearance below. You also appear this way in scene pictures.' : 'Tip: describe your Appearance below first — portraits and scene pictures are drawn from it.'),
      h('button', { class: 'ghost', disabled: !!S.painting, onclick: makePortrait }, S.painting === 'portrait' ? paintClock() : portrait ? '↻ Regenerate portrait' : '🎨 Generate portrait'),
      h('p', { class: 'muted small' }, settings.refMode === 'off' ? 'Scene pictures don’t use portraits as references (Settings → Pictures).' : 'Scene pictures use this portrait to keep your face and outfit the same.'),
      anlasLine()),
    h('div', { class: 'card' }, h('h2', {}, 'Profile'),
      h('div', { class: 'row' },
        h('div', { class: 'grow' }, h('label', { class: 'muted small' }, 'Genre / setting'), h('input', { id: 'genre', value: S.char.genre })),
        h('div', {}, h('label', { class: 'muted small' }, 'Age'), h('input', { id: 'youage', type: 'number', min: 1, max: 999, class: 'num', value: youAge() ?? '', placeholder: '—',
          onchange: (ev) => { setYouAge(ev.target.value); S.notice = youAge() ? `Saved: you’re ${youAge()}.` : 'Age cleared.'; draw(); } }))),
      h('label', { class: 'muted small' }, 'Appearance'), h('textarea', { id: 'appear', rows: 3, value: S.char.appearance || '' }),
      figureRow(youFigure(), (v) => { setYouFigure(v); S.notice = v ? `👙 Pictures will draw ${v}.` : '👙 Figure follows the description.'; draw(); }, youAdult()),
      h('label', { class: 'muted small' }, 'Backstory'), h('textarea', { id: 'back', rows: 4, value: S.char.backstory || '' }),
      h('button', { class: 'ghost', onclick: saveProfile }, 'Save profile'),
      h('label', { class: 'muted small' }, 'Your look in pictures (image tags — reused every time so you stay consistent)'),
      h('textarea', { id: 'looktags', rows: 3, value: savedLook(), placeholder: 'Made automatically from your Appearance the first time you’re drawn' }),
      h('div', { class: 'row' },
        h('button', { class: 'ghost small', onclick: () => { setLook(val('looktags').trim()); S.notice = 'Look saved.'; draw(); } }, 'Save look'),
        h('button', { class: 'ghost small', onclick: async (ev) => { ev.currentTarget.disabled = true; setLook(''); try { await ensureLook(); S.notice = 'Look rebuilt from your Appearance.'; } catch (e) { S.error = e.message; } draw(); } }, '↻ Rebuild from Appearance'))),
    chronicleCard(),
    h('div', { class: 'card' }, h('h2', {}, 'Your voice'),
      h('p', { class: 'muted small' }, 'Used when “🔊 Read” reaches your lines. Each voice type keeps its own choice.'),
      segmented(settings.ttsEngine, [['novelai', 'NovelAI'], ['kokoro', 'Natural (free)'], ['device', 'Phone']], (v) => { settings.ttsEngine = v; draw(); }),
      settings.ttsEngine === 'kokoro' ? h('div', { id: 'kokorostatus' }, kokoroStatus()) : null,
      yourVoiceEditor()),
    h('div', { class: 'card' }, h('h2', {}, 'Traits'),
      h('p', { class: 'muted small' }, 'Your traits run 0–20 (10 is average) and move up or down with your choices, at most ±2 a turn. The trait you roll with adds (value − 10) ÷ 2 to the d20. Characters’ stats use a 0–10 scale.'),
      S.traitProposal ? fitCard() : [
        h('input', { id: 'fitfocus', value: S.fitFocus || '', placeholder: 'Steer it (optional): what should your traits be about?' }),
        h('button', { class: 'ghost full', disabled: S.busy, onclick: (e) => proposeFit(e.currentTarget) }, '✦ Fit traits to this story')],
      ...S.traits.map((t) => h('div', { class: 'traitrow' }, traitBar(t),
        h('div', { class: 'muted small' }, t.description || '—', t.keywords?.length ? ` · keywords: ${t.keywords.join(', ')}` : ''),
        h('div', { class: 'row' },
          h('button', { class: 'ghost small', onclick: () => adjust(t, -1) }, '−1'),
          h('button', { class: 'ghost small', onclick: () => adjust(t, +1) }, '+1'),
          h('button', { class: 'ghost small danger', onclick: async () => {
            if (!confirm(`Remove ${t.name}?`)) return;
            const { error } = await S.sb.from('traits').delete().eq('id', t.id);
            if (error) return fail(error); S.traits = S.traits.filter((x) => x.id !== t.id); draw();
          } }, 'Remove')))),
      S.traitProposal ? null : [
        h('h3', {}, 'Add several traits'),
        h('textarea', { id: 'bulktraits', rows: 4, value: S.bulkTraits || '', placeholder: 'One per line or comma-separated, e.g.\nCharm\nConfidence\nJealousy' }),
        h('button', { class: 'ghost full', disabled: S.busy, onclick: (e) => addTraitsFitted(e.currentTarget) }, '✦ Add & fit them to my story'),
        h('p', { class: 'muted small' }, 'Descriptions, keywords and starting values are filled in from your story; you can edit them before adding.')],
      S.traitProposal ? null : (npcs().length ? [h('h3', {}, 'Everyone in this story'),
        h('button', { class: 'ghost full', disabled: rating, onclick: () => rateNpcTraits(npcs(), { manual: true }) }, rating ? '✦ Rating…' : `⇶ Give all these traits to everyone in this story (${npcs().length})`),
        h('p', { class: 'muted small' }, 'Each character gets every trait above, rated from who they are (a schemer gets high Cunning, a gentle soul high Compassion); after that their traits change with what they do. New characters get them automatically. Values they already have are kept.')] : null),
      S.traitProposal ? null : shareTraitsRow(),
      S.traitProposal ? null : copyTraitsRow(),
      h('h3', {}, 'Add a trait'),
      traitForm(async (t) => {
        if (S.traits.some((x) => x.name.toLowerCase() === t.name.toLowerCase())) return fail('That trait already exists.');
        const { data, error } = await S.sb.from('traits').insert({ ...t, character_id: S.char.id, is_custom: true }).select().single();
        if (error) return fail(error); S.traits.push(data); spreadTraits([data]); draw();
      })),
    castPanel());
}

// ---------- lorebook storage ----------
// Changes show at once and are saved in the order they were made, each save writing the newest version. Two things touching
// the same person at the same moment (you sending a text while theirs arrives) can't undo each other.
const saveLine = new Map();
async function persistLore(entry) {
  const { id, ...data } = entry;
  if (id) {
    const now = S.lore.find((l) => l.id === id);
    if (now && now !== entry) { for (const k of Object.keys(now)) if (k !== 'id' && !(k in data)) delete now[k]; Object.assign(now, data); }
    const run = (saveLine.get(id) || Promise.resolve()).then(async () => {
      const { id: _, ...full } = now || { id, ...data };
      const { error } = await S.sb.from('lore_entries').update({ ...(await sealed(full)), updated_at: new Date().toISOString() }).eq('id', id);
      if (error) throw error;
    });
    const tail = run.catch(() => {}); saveLine.set(id, tail);
    tail.then(() => { if (saveLine.get(id) === tail) saveLine.delete(id); });
    await run;
    return id;
  }
  const { data: row, error } = await S.sb.from('lore_entries').insert({ character_id: S.char.id, ...(await sealed(data)) }).select().single();
  if (error) throw error;
  S.lore.push({ id: row.id, ...data });
  return row.id;
}
async function saveLore(entry) {
  try { await persistLore(entry); S.notice = `“${entry.name}” saved.`; draw(); } catch (e) { fail(e); }
}
const npcs = () => S.lore.filter((l) => l.kind === 'character' && l.enabled !== false);
// who an opening scene should include: characters in the scene or waiting to enter, else the whole cast
const openingCast = () => {
  const c = [...new Set([...npcs().filter((l) => l.present).map((l) => l.name), ...(S.pendingIntro || [])])];
  return (c.length ? c : npcs().map((l) => l.name)).slice(0, 6);
};
async function setPresent(names, on) {
  for (const name of new Set(names)) {
    const e = S.lore.find((l) => l.kind === 'character' && l.name.toLowerCase() === String(name).toLowerCase());
    if (!e || !!e.present === on) continue;
    const { id, ...rest } = e;
    await persistLore({ id, ...rest, present: on || undefined });
  }
}
// Apply the bookkeeper's cast update: create new characters, then move people in and out of the scene.
async function applyCast(c) {
  if (!c) return [];
  const made = [];
  for (const f of c.fresh || []) {
    if (S.lore.some((l) => l.name.toLowerCase() === f.name.toLowerCase())) continue;
    await persistLore({ name: f.name, kind: 'character', text: f.summary, appearance: f.appearance || undefined, keys: f.keys, stats: f.stats, imagePrompt: f.imagePrompt || undefined, speech: f.voice || undefined,
      present: f.present !== false || undefined, enabled: true, alwaysOn: false, auto: true, firstSeen: new Date().toISOString() });
    made.push(f.name);
    if (!f.appearance) { const e = S.lore.find((l) => l.name === f.name); if (e) describeLook(e).catch(() => {}); }
  }
  await setPresent(c.entered || [], true);
  await setPresent(c.left || [], false);
  return made;
}
async function revertCast(c) {
  if (!c) return;
  await setPresent(c.entered || [], false);
  await setPresent(c.left || [], true);
  for (const name of c.added || []) {
    const e = S.lore.find((l) => l.name === name && l.auto);
    if (!e) continue;
    const { error } = await S.sb.from('lore_entries').delete().eq('id', e.id);
    if (error) throw error;
    S.lore = S.lore.filter((l) => l.id !== e.id);
  }
}
function hereLine() {
  const here = npcs().filter((l) => l.present);
  return h('button', { class: 'hereline', 'aria-label': 'Who is in the scene — tap to fix', onclick: (ev) => { ev.stopPropagation(); S.sheet = { type: 'who' }; draw(); } },
    h('span', { class: 'muted small' }, 'In the scene:'), ...here.slice(0, 6).map((l) => face(l.name)),
    h('span', { class: 'small' }, here.length ? here.map((l) => l.name.split(/\s+/)[0]).join(', ') : 'just you'), h('span', { class: 'muted small' }, '✎'));
}
// 📍 where and when, above the story: tap to open the Scene panel
function placeLine() {
  const st = sceneState();
  if (!st || !(st.place || st.time)) return null;
  return h('button', { class: 'hereline placeline', 'aria-label': 'The scene — tap to see or fix it', onclick: (ev) => { ev.stopPropagation(); S.sheet = { type: 'wardrobe' }; draw(); } },
    h('span', { class: 'small' }, `📍 ${[st.place, st.time].filter(Boolean).join(' · ')}`), (st.threads || []).length ? h('span', { class: 'muted small' }, `· ${st.threads.length} open`) : null, h('span', { class: 'muted small' }, '✎'));
}
function castLine(c) {
  if (!c) return null;
  const item = (name, sym, label, cls) => h('button', { class: `castev ${cls}`, onclick: (ev) => { ev.stopPropagation(); openCard(name); } },
    face(name), h('span', {}, `${sym} ${name.split(/\s+/)[0]} ${label}`));
  const parts = [
    ...(c.added || []).map((n) => item(n, '✦', 'is new', 'new')),
    ...(c.entered || []).filter((n) => !(c.added || []).includes(n)).map((n) => item(n, '→', 'enters', 'in')),
    ...(c.left || []).map((n) => item(n, '←', 'leaves', 'out')),
  ];
  return parts.length ? h('div', { class: 'castline' }, ...parts) : null;
}
function sceneHistory(name) {
  const ev = [];
  S.messages.forEach((m, i) => {
    const c = m.meta?.cast;
    if (!c) return;
    if ((c.added || []).includes(name)) ev.push([i, 'first appeared']);
    else if ((c.entered || []).includes(name)) ev.push([i, 'entered']);
    if ((c.left || []).includes(name)) ev.push([i, 'left']);
  });
  return ev;
}

function bringIn(names) {
  S.tab = 'story';
  runTurn(S.messages.length ? 'continue' : 'begin', { introduce: names });
}
const statMax = (v) => (v > 10 ? 100 : 10);
// characters without stats get a starting relationship the first time they're involved
const DEFAULT_NPC_STATS = { trust: 5, affection: 5, hostility: 2 };
// ---------- romance & heat (per story, adults only) ----------
const SPICE_STATS = { attraction: 3, tension: 0, dominance: 5 };
const isAdult = (e) => Number(e?.age) >= 18;
// your own age, per story (empty = adult, as before)
const youAge = (id = S.char?.id) => { try { return Number(localStorage.getItem(`ff_page_${id}`)) || null; } catch { return null; } };
const setYouAge = (v, id = S.char?.id) => { try { Number(v) ? localStorage.setItem(`ff_page_${id}`, String(Math.round(Number(v)))) : localStorage.removeItem(`ff_page_${id}`); } catch {} };
const youAdult = () => !youAge() || youAge() >= 18;
// 👙 Figure (chest size) for pictures — adults only. Empty = follow the description.
const FIGURE_OPTS = [['', 'From description'], ['flat chest', 'Flat'], ['small breasts', 'Small'], ['medium breasts', 'Medium'], ['large breasts', 'Large'], ['huge breasts', 'Huge']];
const youFigure = (id = S.char?.id) => { try { return localStorage.getItem(`ff_fig_${id}`) || ''; } catch { return ''; } };
const setYouFigure = (v, id = S.char?.id) => { try { v ? localStorage.setItem(`ff_fig_${id}`, v) : localStorage.removeItem(`ff_fig_${id}`); } catch {} };
function figureRow(current, onPick, adult) {
  if (!adult) return h('p', { class: 'muted small' }, '👙 Figure: set an age of 18 or over to choose one.');
  return h('div', { class: 'figrow' }, h('div', { class: 'muted small' }, '👙 Figure in pictures'),
    h('div', { class: 'chips' }, ...FIGURE_OPTS.map(([v, l]) => h('button', { class: `chip pick${(current || '') === v ? ' on' : ''}`, onclick: () => onPick(v) }, l))));
}
// No age entered? Read it from their description ("21-year-old", "aged 24", "adult woman") and save it on their card.
function inferAge(text = '') {
  const t = String(text);
  const m = t.match(/\b(\d{1,2})\s*[-\s]?\s*(?:years?|yrs?|yo)[-\s]*old\b/i) || t.match(/\b(\d{1,2})[-\s]year[-\s]old\b/i)
    || t.match(/\baged?\s*[:=]?\s*(\d{1,2})\b/i) || t.match(/\b(\d{1,2})\s*(?:y\/o|yo)\b/i);
  if (m) { const n = Number(m[1]); return n >= 1 && n <= 99 ? n : null; }
  if (/\b(?:child|kid|girl of|boy of|teen(?:age|ager)?|minor|loli|shota|underage)\b/i.test(t) && !/\badult\b/i.test(t)) return null;
  if (/\badult (?:woman|man|female|male)\b|\bmature (?:female|male|woman|man)\b/i.test(t)) return 18;
  return null;
}
async function fillAges() {
  const found = [];
  for (const e of npcs().filter((l) => (l.age == null || l.age === '') && l.id)) {
    const age = inferAge([e.text, e.appearance, e.imagePrompt].filter(Boolean).join(' '));
    if (!age) continue;
    const { id, ...rest } = e;
    try { await persistLore({ id, ...rest, age }); e.age = age; found.push(`${e.name.split(/\s+/)[0]} ${age}`); } catch {}
  }
  return found;
}
function spice() {
  try { return { heat: 'fade', art: false, initiative: 15, ...JSON.parse(localStorage.getItem(`ff_spice_${S.char?.id}`) || '{}') }; }
  catch { return { heat: 'fade', art: false, initiative: 15 }; }
}
function setSpice(patch) { try { localStorage.setItem(`ff_spice_${S.char?.id}`, JSON.stringify({ ...spice(), ...patch })); } catch {} }
const spicy = () => !!S.char && spice().heat !== 'fade' && youAdult();
// how strongly a character wants you: attraction / tension, or a strong affection / love / obsession stat
function sparkOf(e) {
  const st = npcStats(e) || {};
  let best = Math.max(st.attraction ?? 0, st.tension ?? 0);
  for (const [k, v] of Object.entries(st)) if (/affection|love|obsess|desire|lust|crush/i.test(k) && Number(v) >= 8) best = Math.max(best, Number(v));
  return best;
}
// a character's stats, plus attraction / tension / dominance once romance is on (adults only)
function npcStats(e) {
  const base = e.stats && Object.keys(e.stats).length ? e.stats : (e.kind === 'character' ? DEFAULT_NPC_STATS : null);
  if (!base) return null;
  return spicy() && isAdult(e) ? { ...SPICE_STATS, ...base } : base;
}

// Who romance can include, at a glance — with a box to fill in any missing age.
function adultCheck() {
  if (!S.char) return null;
  const chars = npcs();
  const yes = chars.filter(isAdult), unknown = chars.filter((e) => e.age == null || e.age === ''), minors = chars.filter((e) => e.age != null && e.age !== '' && !isAdult(e));
  const ageBox = (e) => h('input', { type: 'number', min: 1, max: 999, class: 'num', placeholder: 'Age', value: '',
    onchange: async (ev) => { const v = Number(ev.target.value); if (!v) return; const { id, ...rest } = e; try { await persistLore({ id, ...rest, age: v }); e.age = v; draw(); } catch (err) { fail(err); } } });
  return h('div', { class: 'adultcheck' },
    h('div', { class: 'small' }, youAdult() ? `✓ You: ${youAge() ? `${youAge()}` : 'adult (no age set — add it on the Character tab)'}` : `✕ You are ${youAge()} — romance is off for this story.`),
    yes.length ? h('div', { class: 'small' }, `✓ Adults: ${yes.map((e) => `${e.name.split(/\s+/)[0]} ${e.age}`).join(', ')}`) : h('div', { class: 'small' }, '⚠ No character has an age of 18+ yet, so nobody can be part of an intimate scene.'),
    minors.length ? h('div', { class: 'small muted' }, `Not included (under 18): ${minors.map((e) => e.name.split(/\s+/)[0]).join(', ')}`) : null,
    ...unknown.map((e) => h('div', { class: 'row small' }, h('span', { class: 'grow' }, `⚠ ${e.name} — no age, so not included`), ageBox(e))));
}

// The last complete sentence of a passage that was cut off.
function trimSentence(text) {
  let t = String(text || '').replace(/\[\[[^\]]*$/, '').trimEnd();
  const m = [...t.matchAll(/[.!?…]["”’)*_]*(?=\s|$)/g)].pop();
  if (m && m.index + m[0].length > t.length * 0.4) t = t.slice(0, m.index + m[0].length);
  return t;
}

// ---------- narrator style (per story) ----------
const STYLES = [['default', 'Default'], ['slowburn', 'Slow-burn romance'], ['drama', 'Character drama'], ['cozy', 'Cozy'], ['comedy', 'Comedy'],
  ['epic', 'Epic adventure'], ['noir', 'Noir'], ['horror', 'Horror'], ['gritty', 'Gritty realism'], ['steamy', 'Steamy romance']];
const storyStyle = () => { try { return localStorage.getItem(`ff_style_${S.char?.id}`) || 'default'; } catch { return 'default'; } };
const setStoryStyle = (v) => { try { localStorage.setItem(`ff_style_${S.char?.id}`, v); } catch {} };

// ---------- the Chronicle: a long story closes a chapter every so often, so nothing important is ever forgotten ----------
const CHAPTER_EVERY = 20; // passages
const chronicle = () => S.lore.find((l) => l.chronicle);
const chronicleText = (chapters) => ['The story so far, chapter by chapter (always true; build on it):',
  ...chapters.slice(0, -12).map((c) => `${c.n}. ${c.title}`),
  ...chapters.slice(-12).map((c) => `${c.n}. ${c.title} — ${c.summary}`)].join('\n');
function sinceLastChapter() {
  const ch = chronicle(), last = ch?.chapters?.at(-1), upto = last?.upto;
  let start = upto ? S.messages.findIndex((m) => m.id === upto) + 1 : 0;
  if (upto && start === 0) { // that passage is gone: start after the chapter's closing time instead of counting the whole story
    const at = Number(last.at) || 0, i = S.messages.findIndex((m) => new Date(m.created_at).getTime() > at);
    start = i < 0 ? S.messages.length : i;
  }
  return S.messages.slice(Math.max(0, start)).filter((m) => !m.pending && m.id);
}
let chapterBusy = false, planBusy = false;
const CHAPTER_MAX = 30; // a planned chapter that never reaches its climax still closes eventually
// After each passage: tick off the planned events that happened; the chapter closes once its mini-climax plays out.
async function chapterProgress(cast, msgId = null) {
  const ch = chronicle(), plan = ch?.plan;
  if (!settings.chapters || !plan) return;
  const done = new Set(cast?.beatsDone || []);
  let changed = false;
  const beats = plan.beats.map((b, i) => (done.has(i) && !b.done ? ((changed = true), { ...b, done: true, by: msgId }) : b));
  const left = beats.filter((b) => !b.done).length;
  const climaxed = !!cast?.climax && (left <= 1 || !!plan.rush); // the decisive moment came (allowing one event to have been skipped over)
  const stall = changed || climaxed ? 0 : (plan.stall || 0) + 1; // passages in a row where nothing planned happened
  // it has been re-plotted once and still nothing planned happens, or it has simply run long: the climax comes forward.
  // Never in the middle of a Moment, and a chapter you just had planned again gets its full length.
  const replotted = (plan.replans || 0) >= 1, ran = sinceLastChapter().filter((m) => m.role === 'narrator').length - (plan.from || 0);
  const rush = !plan.rush && !climaxed && left > 0 && !inMoment() && ((replotted && stall >= DRIFT_AFTER) || ran >= CHAPTER_LONG);
  await persistLore({ ...ch, plan: { ...plan, beats, stall, ...(climaxed ? { climaxed: true, climaxBy: msgId } : {}), ...(rush ? { rush: true, rushBy: msgId } : {}) } });
  if (rush) { S.notice = '🗺 The chapter is heading for its climax.'; return; }
  if (changed && !climaxed) { const n = beats.length - left; S.notice = `🗺 The chapter moves on (${n} of ${beats.length})…`; }
  // the story went its own way: re-plot the rest of the chapter around what actually happened (not back to the old plan)
  if (stall >= DRIFT_AFTER && !climaxed && !plan.rush && !replotted) setTimeout(() => planNextChapter({ mid: true }).catch(() => {}), 800);
}
const DRIFT_AFTER = 5, CHAPTER_LONG = 20;
async function maybeChapter() {
  if (chapterBusy || !S.char) return;
  const msgs = sinceLastChapter(), n = msgs.filter((m) => m.role === 'narrator').length;
  const plan = settings.chapters ? chronicle()?.plan : null;
  if (settings.chapters && !plan && !planBusy && n >= 1) { await whileWriting(); return planNextChapter(); }
  const due = plan ? plan.climaxed || n >= CHAPTER_MAX : n >= CHAPTER_EVERY;
  if (!due) return;
  await whileWriting();
  await writeChapter();
}
// Plan the next chapter as a mini-arc that grows out of how the last one ended.
async function planNextChapter({ manual = false, wish = null, mid = false } = {}) {
  if (planBusy || !S.char) return;
  planBusy = true; if (manual) { S.notice = wish ? '🗺 Writing the plan around what you asked for…' : '🗺 Planning the chapter…'; draw(); }
  const charId = S.char.id;
  try {
    const ch = chronicle(), chapters = ch?.chapters || [];
    // a wish saved earlier "for the next chapter" is used (and used up) when that chapter is planned
    const fromNext = !mid && wish == null && !!ch?.nextWish;
    wish = mid ? '' : String(wish ?? ch?.nextWish ?? '').trim();
    const recent = S.messages.filter((m) => m.role === 'narrator' && m.text).slice(-4).map((m) => fillNames(m.text, S.char.name));
    const cur = mid ? ch?.plan : null;
    if (mid && !cur) return;
    // what was planned vs what really happened: the last chapter's plan (or this one's, when re-plotting mid-chapter)
    const prevPlan = cur || chapters.at(-1)?.plan;
    const previous = prevPlan ? { mid, ...(mid && prevPlan.point ? { point: prevPlan.point } : {}), shape: prevPlan.shape || '', finale: !!prevPlan.finale, title: prevPlan.title, goal: prevPlan.goal, climax: prevPlan.climax, climaxed: !!prevPlan.climaxed,
      beats: (prevPlan.beats || []).map((x) => ({ text: fillNames(x.text, S.char.name), done: !!x.done })) } : null;
    const number = mid ? cur.n : chapters.length + 1, since = goalSince(ch?.arcSince, number), over = ch?.arcs?.at(-1), settled = over && over.to === number - 1 ? over.goal : '';
    const deepest = new Set(npcs().slice(0, 20).filter(hasPersona).sort((a, b) => !!b.present - !!a.present || (b.moments?.length || 0) - (a.moments?.length || 0)).slice(0, 8).map((e) => e.name));
    const res = await aiFetch('/api/chapter', { method: 'POST', headers: authHeaders(), body: JSON.stringify({
      action: 'plan', number, goalAge: ch?.arc ? number - since + 1 : 0, settled, used: usedSoFar(chapters), kinds: chapters.slice(-6).map((c) => c.plan?.shape || ''), notKind: mid ? '' : ch?.plan?.shape || '', protagonist: S.char.name, genre: S.char.genre,
      ...(previous ? { previous } : {}), threads: ch?.threads || [], points: openPoints(ch?.points).map(({ id, text, mine }) => ({ id, text, ...(mine ? { mine } : {}) })), sincePoint: sincePoint(ch?.points, number, since),
      premise: fillNames(S.char.backstory, S.char.name), memory: fillNames(S.char.memory, S.char.name), arc: ch?.arc || '',
      chapters: chapters.map((c) => ({ n: c.n, title: c.title, summary: c.summary })), lastOutcome: chapters.at(-1)?.summary || '',
      cast: npcs().slice(0, 20).map((l) => ({ name: l.name, summary: fillNames(l.text, S.char.name, l.name).slice(0, 200), ...(desireOn(l) && bondLine(l) ? { bond: bondLine(l) } : {}), ...(deepest.has(l.name) ? { depth: [personaText(l, { brief: true }), l.persona.hides && !l.persona.out ? `Hides: ${fillNames(l.persona.hides, S.char.name, l.name)}` : ''].filter(Boolean).join(' ') } : {}) })), recent,
      ...(wish ? { wish, racy: spicy() } : {}) }) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(j.error || `Error ${res.status}`);
    if (S.char?.id !== charId) return;
    const { arc, threads, swap, ...fresh } = j.plan;
    const base = chronicle() || ch || { name: 'Chronicle', kind: 'other', keys: [], enabled: true, alwaysOn: true, chronicle: true, chapters: [], text: chronicleText([]) };
    const { nextWish, ...rest } = base;
    // mid-chapter: what already happened stays, the new beats carry on from there
    const plan = mid && base.plan ? { ...fresh, n: base.plan.n, title: base.plan.title, from: base.plan.from || 0, shape: base.plan.shape, finale: base.plan.finale, reach: base.plan.reach || fresh.reach, beats: [...base.plan.beats.filter((x) => x.done), ...fresh.beats].slice(0, 6), stall: 0, replans: (base.plan.replans || 0) + 1 } : { ...fresh, from: sinceLastChapter().filter((m) => m.role === 'narrator').length };
    // a goal in new words is still the same goal; only a really different one starts its count again
    const turned = !!arc && !plan.finale && !(base.arc && sameGoal(arc, base.arc));
    await persistLore({ ...rest, plan, arc: turned ? arc : base.arc || '', arcSince: turned ? number : since, ...(threads ? { threads } : {}), ...(nextWish && !fromNext && !mid ? { nextWish } : {}),
      ...(rest.points ? { points: turned && base.arc ? rest.points.filter((p) => p.done || p.mine) : swapPoint(rest.points, swap) } : {}), ...(turned ? { pointsFor: false } : {}) }); // a new main goal gets its own turning points
    if (!chronicle()?.pointsFor) setTimeout(() => findPoints().catch(() => {}), 1200);
    if (mid) S.notice = '🗺 The story took its own turn — the rest of this chapter now builds on what really happened.';
    else if (wish) { S.peekPlan = true; S.chWish = ''; } // you asked for it, so it's written out for you
    if (!mid) S.notice = wish ? `🗺 Chapter ${plan.n}: “${plan.title}” is planned around what you asked for.`
      : plan.finale ? `🏁 Chapter ${plan.n}: “${plan.title}” will settle the story’s main goal.` : `🗺 Chapter ${plan.n}: “${plan.title}” is planned.`;
  } catch (e) { if (manual) S.error = `Couldn’t plan the chapter: ${e.message}`; }
  finally { planBusy = false; }
  draw();
}
// 🧭 Work out the turning points on the way to the main goal (once per main goal; again when you ask).
let pointsBusy = false;
async function findPoints({ manual = false } = {}) {
  const ch = chronicle(), charId = S.char?.id; if (pointsBusy || !ch?.arc || !charId || !settings.chapters) return;
  const keep = (ch.points || []).filter((p) => p.done || p.mine), number = (ch.chapters || []).length + 1;
  const room = Math.max(manual ? 1 : 0, Math.min(POINTS_WANTED, FINALE_AGE - (number - goalSince(ch.arcSince, number) + 1))), want = Math.max(0, room - openPoints(keep).length); // no more than fit before the finale
  if (!want) { if (manual) { S.notice = 'Your own already fill the chapters up to the finale. Remove one to make room.'; draw(); } else await persistLore({ ...ch, pointsFor: true }); return; }
  pointsBusy = true; if (manual) draw();
  try {
    const sl = parseStoryline(storylineOf());
    const res = await aiFetch('/api/chapter', { method: 'POST', headers: authHeaders(), body: JSON.stringify({ action: 'points', want, protagonist: S.char.name, genre: S.char.genre, arc: ch.arc, threads: ch.threads || [],
      premise: fillNames(S.char.backstory, S.char.name), memory: fillNames(S.char.memory, S.char.name), storyline: (sl?.beats || []).map((x) => fillNames(x, S.char.name)), points: (manual ? ch.points || [] : keep).map(({ text, done }) => ({ text, done: !!done })),
      chapters: (ch.chapters || []).map((c) => ({ n: c.n, title: c.title, summary: c.summary })),
      cast: npcs().slice(0, 16).map((l) => ({ name: l.name, summary: fillNames(l.text, S.char.name, l.name).slice(0, 200), ...(hasPersona(l) ? { depth: [personaText(l, { brief: true }), l.persona.hides && !l.persona.out ? `Hides: ${fillNames(l.persona.hides, S.char.name, l.name)}` : ''].filter(Boolean).join(' ') } : {}) })) }) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(j.error || `Error ${res.status}`);
    const now = chronicle(); if (S.char?.id !== charId || !now || now.arc !== ch.arc) return; // the story moved on meanwhile
    await persistLore({ ...now, points: [...(now.points || []).filter((p) => p.done || p.mine), ...j.points.map((t) => newPoint(t))], pointsFor: true });
    if (manual) S.notice = '🧭 New turning points. The next chapters will work toward them.';
  } catch (e) { if (manual) S.error = `Couldn’t find turning points: ${e.message}`; }
  finally { pointsBusy = false; }
  draw();
}
function pointsFold(ch) {
  const pts = ch?.points || [], done = pts.filter((p) => p.done), open = pts.filter((p) => !p.done), peek = !!S.peekPoints;
  if (!ch?.arc && !pts.length) return null;
  const save = (points) => persistLore({ ...chronicle(), points, pointsFor: true }).then(draw).catch(fail);
  const add = () => { const t = (S.newPoint || '').trim(); if (t.length < 4) return; S.newPoint = ''; const box = document.getElementById('newpoint'); if (box) box.value = ''; save([...(chronicle()?.points || []), newPoint(t, { mine: true })]); };
  const edit = (p, x) => save((chronicle()?.points || []).map((q) => (q.id === p.id ? { ...q, ...x } : q)));
  return fold('chpoints', 'more', `🧭 Turning points${pts.length ? ` · ${done.length} of ${pts.length} happened` : ''}`, false,
    h('p', { class: 'muted small' }, 'Big moments on the way to the main goal. Chapters work toward them, in whatever order fits. If your choices make one impossible, it’s swapped for another.'),
    done.length ? h('ul', { class: 'points' }, ...done.map((p) => h('li', { class: 'done' }, h('div', { class: 'small' }, '✓ ', p.how || p.text, p.n ? h('span', { class: 'muted' }, ` (chapter ${p.n})`) : null),
      h('button', { class: 'ghost small', title: 'This hasn’t happened yet', 'aria-label': `Mark as not happened yet: ${p.how || p.text}`, onclick: () => edit(p, { done: false, n: undefined, how: undefined }) }, '↩')))) : null,
    !open.length ? null : peek ? h('ul', { class: 'points' }, ...open.map((p) => h('li', {},
      h('textarea', { rows: 3, maxlength: 220, 'aria-label': 'Turning point', value: p.text, onchange: (e) => { const t = e.target.value.trim(); if (t && t !== p.text) edit(p, { text: t, mine: true }); } }),
      h('button', { class: 'ghost small', title: 'It has happened', 'aria-label': 'Mark as happened', onclick: () => edit(p, { done: true, n: (ch.chapters || []).length + 1 }) }, '○'),
      h('button', { class: 'ghost small', title: 'Remove', 'aria-label': 'Remove this turning point', onclick: () => save((chronicle()?.points || []).filter((q) => q.id !== p.id)) }, '×'))))
      : h('p', { class: 'small' }, `${open.length} still to come.`),
    h('div', { class: 'row' },
      open.length ? h('button', { class: 'ghost small', onclick: () => { S.peekPoints = !peek; draw(); } }, peek ? '🙈 Hide what’s ahead' : '👁 Show what’s ahead (spoilers)') : null,
      ch?.arc && settings.chapters ? h('button', { class: 'ghost small', disabled: pointsBusy, onclick: () => { if (!open.some((p) => !p.mine) || confirm('Replace the ones still to come? Your own stay.')) findPoints({ manual: true }); } }, pointsBusy ? '🧭 Thinking…' : open.length ? '↻ Suggest others' : '✨ Suggest some') : null),
    h('div', { class: 'pointadd' }, h('input', { id: 'newpoint', maxlength: 220, value: S.newPoint || '', oninput: (e) => { S.newPoint = e.target.value; }, placeholder: 'Add your own, e.g. Mira finds the letters', 'aria-label': 'Add your own turning point', onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } } }), h('button', { class: 'small', onclick: add }, 'Add')));
}
async function writeChapter({ manual = false } = {}) {
  if (chapterBusy) return;
  const charId = S.char.id, msgs = sinceLastChapter();
  if (!msgs.some((m) => m.role === 'narrator')) { if (manual) S.notice = 'Nothing new since the last chapter.'; return draw(); }
  chapterBusy = true; if (manual) { S.notice = '📖 Writing the chapter…'; draw(); }
  try {
    const ch = chronicle(), chapters = ch?.chapters || [];
    const passages = msgs.map((m) => m.role === 'narrator' ? fillNames(m.text, S.char.name) : `> ${S.char.name}: ${String(m.text).replace(/^>\s*/, '')}`);
    const res = await aiFetch('/api/chapter', { method: 'POST', headers: authHeaders(), body: JSON.stringify({
      passages, number: chapters.length + 1, previous: chapters.at(-1)?.summary || '', protagonist: S.char.name, cast: npcs().map((l) => l.name), ...(settings.chapters ? { points: openPoints(ch?.points).map(({ id, text }) => ({ id, text })) } : {}) }) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(j.error || `Error ${res.status}`);
    if (S.char?.id !== charId) return;
    // undone while the chapter was being written? then it isn't over yet
    if (!S.messages.some((m) => m.id === msgs.at(-1).id) || (!manual && settings.chapters && chronicle()?.plan && !chronicle().plan.climaxed && sinceLastChapter().filter((m) => m.role === 'narrator').length < CHAPTER_MAX)) return;
    const settles = !!(ch?.plan?.finale && ch.plan.climaxed && ch.arc); // 🏁 the main goal was won or lost: the next chapter finds a new one
    const before = chronicle()?.points, points = before && tickPoints(before, j.reached, chapters.length + 1), hit = points?.filter((p, i) => p.done && !before[i].done) || []; // 🧭 big moments that came
    const next = [...chapters, { n: chapters.length + 1, title: ch?.plan?.title || j.title, summary: j.summary, upto: msgs.at(-1).id, at: Date.now(), ...(sceneState()?.place ? { place: String(sceneState().place).slice(0, 80) } : {}),
      ...(settles ? { settled: { arc: ch.arc, arcSince: ch.arcSince || 0, ...(points ? { points, pointsFor: true } : {}) } } : {}), ...(ch?.plan ? { goal: ch.plan.goal, plan: ch.plan } : {}) }];
    const entry = { ...(ch || { name: 'Chronicle', kind: 'other', keys: [], enabled: true, alwaysOn: true, chronicle: true }), chapters: next, text: chronicleText(next), plan: null, ...(points ? { points: settles ? openPoints(points).filter((p) => p.mine) : points, pointsFor: settles ? false : chronicle()?.pointsFor } : {}),
      ...(settles ? { arc: '', arcSince: 0, arcs: [...(ch.arcs || []), { goal: ch.arc, from: goalSince(ch.arcSince, next.length), to: next.length }].slice(-20) } : {}) };
    await persistLore(entry);
    // key moments go onto each character's timeline
    for (const m of j.moments || []) {
      const e = S.lore.find((l) => l.name === m.name);
      if (!e) continue;
      const { id, ...rest } = e;
      const moments = [...(e.moments || []), { ch: next.length, text: m.text }].slice(-16);
      await persistLore({ id, ...rest, moments }).catch(() => {});
    }
    S.notice = settles ? `🏁 Chapter ${next.length}: “${next.at(-1).title}” settled the main goal. A new one grows out of how it ended.` : `📖 Chapter ${next.length}: “${next.at(-1).title}” added to the Chronicle.${hit.length ? ` 🧭 A turning point: ${hit[0].how || hit[0].text}` : ''}`;
    achieve('chapter');
    setTimeout(() => growCast(next.length, next.at(-1), j.moments || []).catch(() => {}), 2500); // 🧠 big moments leave a mark
    autoMemory(); // in the background: Memory catches up with the chapter that just closed
    if (settings.chapters) setTimeout(() => planNextChapter().catch(() => {}), 500); // therefore… the next chapter grows out of this one
    setTimeout(() => companionSpeak('chapter', '', { chapter: next.length }), 1500); // ✦ Judgement Day
  } catch (e) { if (manual) S.error = `Couldn’t write the chapter: ${e.message}`; }
  finally { chapterBusy = false; }
  draw();
}
// 🗺 This chapter: its goal is always shown; the planned events and the climax only if you choose to peek.
function chapterPlanCard() {
  const ch = chronicle(), plan = ch?.plan;
  const toggle = h('label', { class: 'muted small block' }, h('input', { type: 'checkbox', checked: settings.chapters, onchange: (e) => { settings.chapters = e.target.checked; draw(); if (e.target.checked && !chronicle()?.plan) planNextChapter({ manual: true }); } }),
    'Planned chapters: each chapter is a mini-arc — a goal, a few events that build on each other, and a climax that leads into the next chapter');
  if (!settings.chapters) return h('div', { class: 'chplan' }, wishBox(), toggle);
  if (!plan) return h('div', { class: 'chplan' }, wishBox(),
    h('button', { class: 'ghost small', disabled: planBusy, onclick: () => planNextChapter({ manual: true, wish: '' }) }, planBusy ? '🗺 Planning…' : '🎲 Surprise me — plan it without a note'), pointsFold(ch), toggle);
  const doneN = plan.beats.filter((b) => b.done).length, peek = !!S.peekPlan;
  const save = (beats) => persistLore({ ...ch, plan: { ...plan, beats } }).then(draw).catch(fail);
  return h('div', { class: 'chplan' },
    h('h3', {}, `🗺 Chapter ${plan.n}: ${plan.title}`),
    plan.goal ? h('p', { class: 'small' }, h('strong', {}, 'Your goal: '), plan.goal) : null,
    ch.arc ? h('p', { class: 'muted small' }, h('strong', {}, 'The story’s main goal: '), ch.arc) : null,
    plan.finale && !plan.climaxed ? h('p', { class: 'small' }, '🏁 This chapter decides the main goal, for good. Not ready? Write “keep the main goal going” under Change what happens.') : null,
    plan.rush && !plan.climaxed ? h('p', { class: 'muted small' }, 'This chapter ran long, so its climax is coming up.') : null,
    plan.wish ? h('p', { class: 'muted small' }, h('strong', {}, 'You asked for: '), plan.wish) : null,
    h('div', { class: 'chprog', 'aria-label': `${doneN} of ${plan.beats.length} events` }, ...plan.beats.map((b) => h('span', { class: b.done ? 'on' : '' })),
      h('span', { class: `climax${plan.climaxed ? ' on' : ''}`, title: 'Climax' })),
    h('button', { class: 'ghost small', onclick: () => { S.peekPlan = !peek; draw(); } }, peek ? '🙈 Hide the plan' : '👁 Peek at the plan (spoilers)'),
    peek ? h('ol', { class: 'beats' }, ...plan.beats.map((b, i) => h('li', { class: b.done ? 'done' : '' },
      h('textarea', { rows: 2, value: b.text, onchange: (e) => save(plan.beats.map((x, k) => (k === i ? { ...x, text: e.target.value.trim() || x.text } : x))) }),
      h('button', { class: 'ghost small', title: b.done ? 'Mark as not happened yet' : 'Mark as happened', onclick: () => save(plan.beats.map((x, k) => (k === i ? { ...x, done: !x.done } : x))) }, b.done ? '✓' : '○')))) : null,
    peek && CHAPTER_KINDS[plan.shape] ? h('p', { class: 'muted small' }, h('strong', {}, 'Kind of chapter: '), CHAPTER_KINDS[plan.shape].label) : null,
    peek && plan.stakes ? h('p', { class: 'muted small' }, h('strong', {}, 'If it fails: '), plan.stakes) : null,
    peek ? h('p', { class: 'small' }, h('strong', {}, 'Climax: '), plan.climax) : null,
    peek && ch.points?.some((p) => p.id === plan.point) ? h('p', { class: 'muted small' }, h('strong', {}, plan.reach ? '🧭 Turning point: ' : '🧭 Leads up to: '), ch.points.find((p) => p.id === plan.point).text) : null,
    h('div', { class: 'row' },
      h('button', { class: 'ghost small', disabled: planBusy, onclick: () => { if (confirm('Throw this plan away and plan the chapter again?')) planNextChapter({ manual: true }); } }, planBusy ? '🗺 Planning…' : '↻ Re-plan'),
      h('button', { class: 'ghost small', disabled: chapterBusy, onclick: () => writeChapter({ manual: true }) }, '✍ End this chapter now')),
    fold('chwish', 'more', '✍ Change what happens', !!(S.chWish || '').trim(), wishBox()),
    pointsFold(ch),
    toggle);
}
// ✍ What do you want from this chapter? A quick note, and the plan is written around it.
const WISH_IDEAS = [['💞', 'More romance'], ['⚔', 'A fight'], ['🌀', 'A twist I won’t see coming'], ['🕵', 'A mystery to solve'], ['☕', 'Slow and cozy'],
  ['😂', 'Something funny'], ['💔', 'Drama between characters'], ['🗺', 'Somewhere new'], ['👤', 'Bring someone back']];
function wishBox() {
  const ch = chronicle(), plan = ch?.plan, wish = S.chWish ?? '';
  const ideas = [...WISH_IDEAS, ...(spicy() ? [['🔥', 'Turn up the heat']] : [])];
  const add = (t) => { const cur = (S.chWish || '').trim(); S.chWish = cur ? (cur.toLowerCase().includes(t.toLowerCase()) ? cur : `${cur.replace(/[.,;]$/, '')}, ${t.toLowerCase()}`) : t; draw(); setTimeout(() => document.querySelector('.wishbox textarea')?.focus(), 30); };
  const go = (next) => async () => {
    const w = (S.chWish || '').trim(); if (!w) return;
    if (next) { try { await persistLore({ ...ch, nextWish: w }); S.chWish = ''; S.notice = '⏭ Saved — the next chapter will be planned around it.'; draw(); } catch (e) { fail(e); } return; }
    if (plan && plan.beats.some((b) => b.done) && !confirm('Some of this chapter has already happened. Rewrite the rest of its plan around this?')) return;
    if (!settings.chapters) settings.chapters = true;
    planNextChapter({ manual: true, wish: w });
  };
  return h('div', { class: 'wishbox' },
    h('label', { class: 'small block' }, h('strong', {}, '✍ What do you want from this chapter?'),
      h('textarea', { rows: 2, maxlength: 600, value: wish, placeholder: 'e.g. Mira finally admits she lied, a storm traps us at the inn, end on a cliffhanger',
        oninput: (e) => { S.chWish = e.target.value; }, onchange: (e) => { S.chWish = e.target.value; draw(); } })),
    h('div', { class: 'wishideas' }, ...ideas.map(([i, t]) => h('button', { class: 'chip', type: 'button', onclick: () => add(t) }, `${i} ${t}`))),
    h('div', { class: 'row' },
      h('button', { class: plan ? 'ghost' : '', disabled: planBusy || !wish.trim(), onclick: go(false) },
        planBusy ? '🗺 Writing the plan…' : plan ? '🗺 Rewrite this chapter’s plan' : '🗺 Write the plan'),
      plan ? h('button', { class: 'ghost', disabled: !wish.trim(), onclick: go(true) }, '⏭ Save for the next chapter') : null),
    ch?.nextWish ? h('p', { class: 'muted small' }, h('strong', {}, 'Next chapter: '), ch.nextWish, ' ',
      h('button', { class: 'x', 'aria-label': 'Forget the wish for the next chapter', onclick: async () => { const { nextWish, ...rest } = ch; try { await persistLore(rest); draw(); } catch (e) { fail(e); } } }, '×')) : null);
}
function chapterSheet() {
  return sheet('🗺 This chapter',
    lastNarrator() && settings.chapters && chronicle()?.plan ? h('button', { class: 'full', disabled: S.busy, onclick: () => { S.sheet = null; setReading(false); openIdeas(); } }, '💡 What could I do next?') : null, chapterPlanCard(),
    S.messages.length ? h('button', { class: 'ghost full', onclick: () => { S.sheet = null; setReading(false); S.tab = 'character'; draw(); } }, '📖 The whole Chronicle') : null);
}
function chronicleCard() {
  const ch = chronicle(), chapters = ch?.chapters || [];
  const left = sinceLastChapter().filter((m) => m.role === 'narrator').length;
  return h('div', { class: 'card' }, h('h2', {}, '📖 Chronicle'),
    h('button', { class: 'ghost small', disabled: !!S.recap?.loading, onclick: () => { S.tab = 'story'; S.scrollEnd = true; recapNow({ manual: true }); } }, S.recap?.loading ? '📜 Writing…' : '📜 Previously on… (recap)'),
    h('button', { class: 'ghost small', disabled: offBusy, onclick: () => runOffscreen({ force: true }) }, offBusy ? '🌙 The world moves…' : '🌙 What are the others up to?'),
    npcs().length ? h('button', { class: 'ghost small', onclick: () => openPhone() }, phoneUnreadAll() ? `📱 ${phoneUnreadAll()} new` : '📱 Phone') : null,
    inbox().some((m) => m.kind === 'rumor' || m.kind === 'arrive') ? h('button', { class: 'ghost small', onclick: openInbox }, '🗣 News') : null,
    chapterPlanCard(),
    h('p', { class: 'muted small' }, settings.chapters
      ? `A chapter closes when its climax plays out (or after ${CHAPTER_MAX} passages): its summary is never forgotten, its key moments go on each character's timeline, and the next chapter is planned from how it ended. ${left} passage${left === 1 ? '' : 's'} in this chapter.`
      : `Every ${CHAPTER_EVERY} passages the story closes a chapter: a short summary the narrator never forgets, and key moments added to each character's timeline. ${left} passage${left === 1 ? '' : 's'} since the last chapter.`),
    ch?.arcs?.length ? h('p', { class: 'muted small' }, h('strong', {}, '🏁 Main goals settled: '), ch.arcs.map((a) => `${a.goal.replace(/\.$/, '')} (chapter ${a.to})`).join('; ')) : null,
    ...chapters.slice().reverse().map((c) => h('details', { class: 'chapter' },
      h('summary', {}, h('strong', {}, `${c.n}. ${c.title}`)),
      h('p', { class: 'small' }, c.summary),
      h('button', { class: 'ghost small', onclick: async () => {
        const rest = chapters.filter((x) => x !== c).map((x, i) => ({ ...x, n: i + 1 }));
        try { await persistLore({ ...ch, chapters: rest, text: chronicleText(rest), ...withoutChapter(ch, c.n) });
          const down = (n) => (n > c.n ? n - 1 : n === c.n ? 0 : n);
          for (const e of npcs()) if (e.persona?.grown?.length || e.persona?.outAt) { const { id, ...r } = e; await persistLore({ id, ...r, persona: { ...e.persona, grown: (e.persona.grown || []).map((g) => ({ ...g, ch: down(g.ch) })), ...(e.persona.outAt ? { outAt: down(e.persona.outAt) } : {}) } }).catch(() => {}); }
          draw(); } catch (e) { fail(e); }
      } }, '✕ Remove this chapter'))),
    settings.chapters ? null : h('button', { class: 'ghost', disabled: chapterBusy || !left, onclick: () => writeChapter({ manual: true }) }, chapterBusy ? '📖 Writing…' : '✍ Close a chapter now'));
}
function momentsList(e) {
  const ms = e.moments || [];
  if (!ms.length) return h('p', { class: 'muted small' }, 'Key moments between you appear here as the story’s chapters close.');
  return h('ol', { class: 'timeline' }, ...ms.map((m, i) => h('li', {}, h('span', { class: 'muted small' }, `Ch. ${m.ch} `), m.text,
    h('button', { class: 'x', 'aria-label': 'Remove this moment', onclick: async () => {
      const { id, ...rest } = e; const moments = ms.filter((_, k) => k !== i);
      try { await persistLore({ id, ...rest, moments }); e.moments = moments; draw(); } catch (err) { fail(err); }
    } }, '×'))));
}

// ---------- small bonuses, easter eggs & achievements ----------
const evLabel = (e) => /^\p{Extended_Pictographic}/u.test(e) ? e : `⚡ ${e}`;
const charmKey = () => `ff_charm_${S.char?.id}`;
const hasCharm = () => { try { return localStorage.getItem(charmKey()) === '1'; } catch { return false; } };
const setCharm = (on) => { try { on ? localStorage.setItem(charmKey(), '1') : localStorage.removeItem(charmKey()); } catch {} };
const ACHIEVEMENTS = {
  first: ['📖', 'Once upon a time', 'Played your first passage'], p50: ['📜', 'Storyteller', '50 passages in one story'], p100: ['🏛', 'Chronicler', '100 passages in one story'],
  p250: ['👑', 'Living legend', '250 passages in one story'], nat20: ['🎯', 'Natural 20', 'Rolled a critical success'], nat1: ['💀', 'Natural 1', 'Rolled a critical failure (and lived)'],
  charm: ['🍀', 'Lucky', 'Found a lucky charm'], egg: ['🥚', 'Curious mind', 'Found a hidden easter egg'], moment: ['🔥', 'In the moment', 'Shared an intimate moment'],
  picture: ['🖼', 'Picture perfect', 'Pictured a scene'], chapter: ['📖', 'A new chapter', 'Closed a chapter of your story'], dream: ['💭', 'Dreamer', 'Had a dream'], twenty3: ['🎰', 'Hot streak', 'Two critical successes in a row'],
};
const earned = () => { try { return JSON.parse(localStorage.getItem('ff_ach') || '{}'); } catch { return {}; } };
function achieve(id) {
  const a = ACHIEVEMENTS[id], got = earned();
  if (!a || got[id]) return;
  got[id] = Date.now();
  try { localStorage.setItem('ff_ach', JSON.stringify(got)); } catch {}
  // one at a time: each waits for the previous one to finish
  const wait = Math.max(0, achQueueEnd - Date.now());
  achQueueEnd = Date.now() + wait + 2800;
  // a quiet one-liner at the bottom, never on top of a notice
  const pop = () => {
    if (document.getElementById('toast')?.classList.contains('show')) { achQueueEnd = Math.max(achQueueEnd, Date.now() + 1500); return setTimeout(pop, 1500); }
    const el = h('div', { class: 'achpop', role: 'status', title: a[2] }, h('span', { class: 'achicon' }, '🏆'), h('span', {}, h('span', { class: 'muted' }, 'Achievement · '), h('strong', {}, a[1])));
    document.body.append(el);
    requestAnimationFrame(() => el.classList.add('show'));
    setTimeout(() => { el.classList.remove('show'); setTimeout(() => el.remove(), 400); }, 2400);
  };
  setTimeout(pop, wait);
}
let achQueueEnd = 0;
function celebrate(kind) { // confetti for a natural 20, a shake for a natural 1
  const box = document.createElement('div');
  box.className = kind === 'nat20' ? 'confetti' : 'shake-flash';
  if (kind === 'nat20') for (let i = 0; i < 36; i++) {
    const p = document.createElement('i');
    p.style.left = `${Math.random() * 100}%`; p.style.animationDelay = `${Math.random() * 0.4}s`;
    p.style.background = ['#ffd166', '#ef476f', '#06d6a0', '#118ab2', '#f78c6b'][i % 5]; p.style.transform = `rotate(${Math.random() * 360}deg)`;
    box.append(p);
  }
  document.body.append(box);
  if (kind === 'nat1') document.body.classList.add('shake');
  setTimeout(() => { box.remove(); document.body.classList.remove('shake'); }, 1800);
}
let lastCrit = false;
function rewardsFrom(start, done) {
  const r = start?.reward || done?.reward || {};
  if (r.luck) { setCharm(true); achieve('charm'); S.notice = '🍀 Lucky charm: +2 on your next roll.'; }
  if (done?.usedLuck) { setCharm(false); S.notice = '🍀 Your lucky charm added +2 to that roll.'; }
  if (start?.event && /^\p{Extended_Pictographic}/u.test(start.event) && !r.luck && !r.trait && !r.npc && !/^[🍀🎁✨💌🌟]/u.test(start.event)) achieve('egg');
  const roll = start?.roll;
  if (roll?.d20 === 20) { celebrate('nat20'); achieve('nat20'); if (lastCrit) achieve('twenty3'); lastCrit = true; }
  else if (roll) { lastCrit = false; if (roll.d20 === 1) { celebrate('nat1'); achieve('nat1'); } }
  if (S.moment) achieve('moment');
  if (done?.dream) achieve('dream');
  const n = S.messages.filter((m) => m.role === 'narrator').length;
  achieve('first');
  if (n >= 50) achieve('p50'); if (n >= 100) achieve('p100'); if (n >= 250) achieve('p250');
}
function achievementsList() {
  const got = earned();
  return h('div', { class: 'achlist' }, ...Object.entries(ACHIEVEMENTS).map(([id, [, title, text]]) =>
    h('div', { class: `ach ${got[id] ? 'got' : ''}` }, h('span', { class: 'achicon' }, got[id] ? '🏆' : '🔒'), h('div', {}, h('strong', {}, got[id] ? title : '???'), h('div', { class: 'muted small' }, got[id] ? text : 'Keep playing…')))));
}

// ---------- "In the moment": opens by itself when an intimate scene is under way (adults only) ----------
const presentAdults = () => npcs().filter((l) => l.present && isAdult(l));
// 🌡️ desire (0-100): their tension (the spark that builds with flirting, teasing, outfits…) plus some of their attraction
const desireOf = (e) => { const st = npcStats(e) || {}; return Math.round(Math.max(0, Math.min(100, (Number(st.tension) || 0) * 7 + (Number(st.attraction) || 0) * 3))); };
const desireOn = (e) => spicy() && youAdult() && isAdult(e);
const heatLabel = (d) => d >= 90 ? 'can’t hold back' : d >= 70 ? 'burning' : d >= 50 ? 'heated' : d >= 30 ? 'warming' : 'cool';
// someone whose desire has peaked makes a move (not more than once every 8 passages each)
function readyToMove() {
  if (S.moment || !spicy() || !youAdult()) return null;
  return presentAdults().filter((e) => readyFor({ pace: paceNow(e), desire: desireOf(e), trust: outOfTen(npcStats(e)?.trust ?? 5), stage: stageOf(e), since: narratorCount() - (e.movedAt ?? -99) })).sort((a, b) => desireOf(b) - desireOf(a))[0] || null;
}
const MOMENT_STAGES = [['building', 'Building'], ['heated', 'Heated'], ['peak', 'Peak'], ['afterglow', 'Afterglow']];
const INTIMATE_CUES = /\b(kiss(?:es|ed|ing)?|moan(?:s|ed|ing)?|gasp(?:s|ed)?|undress\w*|unbutton\w*|naked|bare (?:skin|chest|shoulders)|her breasts?|his chest|thighs?|straddl\w*|arch(?:es|ed)? (?:her|his|your) back|between (?:her|his|your) legs|thrust\w*|climax\w*|pleasure|desire|aroused|bed(?:room)?|sheets|lips (?:find|on|against)|trail(?:s|ed)? kisses)\b/gi;
function momentKey() { return `ff_moment_${S.char?.id}`; }
function saveMoment() { try { S.moment ? localStorage.setItem(momentKey(), JSON.stringify(S.moment)) : localStorage.removeItem(momentKey()); } catch {} }
function loadMoment() { try { S.moment = JSON.parse(localStorage.getItem(momentKey()) || 'null'); } catch { S.moment = null; } if (S.moment && !spicy()) S.moment = null; document.body.classList.toggle('inmoment', !!S.moment); }
// ---------- 💞 how fast each person moves, where you two stand, what it leaves behind (adults only) ----------
const outOfTen = (v) => { const x = Number(v) || 0; return x > 10 ? x / 10 : x; };
const autoPace = (e) => naturalPace({ text: [e.text, e.note, e.persona?.core, e.persona?.ease, e.persona?.flaw, e.persona?.clash].filter(Boolean).join(' '), traits: S.traits.length && e.traits ? npcTraits(e) : {}, dominance: outOfTen(npcStats(e)?.dominance ?? 5) });
const paceOf = (e) => (PACES[e.pace] ? e.pace : autoPace(e)); // yours, or worked out from who they are
const paceNow = (e) => paceWith(paceOf(e), { trust: outOfTen(npcStats(e)?.trust ?? 5), stage: stageOf(e) }); // with you, today
const romantic = (e) => { const st = npcStats(e) || {}; return stageOf(e) !== 'none' || openEchoes(e).length > 0 || (Number(st.attraction) || 0) >= 4 || (Number(st.tension) || 0) >= 3 || outOfTen(st.affection) >= 7 || paceOf(e) === 'fast'; };
function romanceRows(extra = []) {
  const n = narratorCount(), names = new Set([...extra.filter(Boolean), ...(S.moment?.with || [])]); let aired = false;
  return npcs().filter((e) => desireOn(e) && (e.present || names.has(e.name)) && romantic(e)).sort((a, b) => names.has(b.name) - names.has(a.name) || desireOf(b) - desireOf(a)).slice(0, 4).map((e) => {
    const st = npcStats(e) || {}, pace = paceNow(e), stage = stageOf(e), p = e.persona || {}, echo = aired ? null : dueEcho(e, n); if (echo) aired = true; // one consequence at a time
    const beat = burnBeat({ name: e.name, pace, stage, attraction: outOfTen(st.attraction), tension: outOfTen(st.tension), n, moment: !!S.moment });
    return { name: e.name, pace, stage, ...(e.secret ? { secret: true } : {}), why: e.bond?.log?.at(-1)?.why || '', self: fillNames([p.close, p.clash, p.fear && `Afraid of: ${p.fear}`].filter(Boolean).join(' '), S.char.name, e.name), ...(beat ? { beat } : {}), ...(echo ? { echo: fillNames(echo.what, S.char.name, e.name), echoN: echo.n } : {}) };
  });
}
const pastScenes = () => npcs().filter(isAdult).flatMap((e) => (e.scenes || []).map((s) => ({ ...s, name: e.name }))).sort((a, b) => a.n - b.n).slice(-6);
// For their texts and the chapter plans: where you two stand, in a line or two.
function bondLine(e, { full = false } = {}) {
  const s = stageOf(e), air = openEchoes(e).map((x) => fillNames(x.what, S.char.name, e.name)), why = e.bond?.log?.at(-1)?.why;
  return [s !== 'none' ? `${stageLabel(e)}.${full ? ` ${STAGES[s].how}` : ''}${why ? ` Latest: ${why}.` : ''}` : '', full ? `Their pace: ${PACES[paceNow(e)].how}` : '', air.length ? `Still unresolved: ${air.join(' ')}` : ''].filter(Boolean).join(' ');
}
// After a passage: desire cools when nothing feeds it, stays under what has been earned, and comes down after a moment.
async function coolDown(n, moved = {}, ended = null) {
  for (const { name } of npcs().filter(desireOn)) {
    const e = npcs().find((x) => x.name === name), st = e && npcStats(e); if (!st || !(Number(st.tension) > 0)) continue;
    const over = !!ended?.with.includes(name); if (S.moment?.with?.includes(name)) continue;
    const didMove = Object.entries(moved[name] || {}).some(([k, v]) => k.toLowerCase() === 'tension' && v);
    const d = settle({ tension: Number(st.tension), trust: Number(st.trust ?? 5), pace: paceNow(e), stage: stageOf(e), n, heatAt: e.heatAt, moved: didMove, present: !!e.present, ended: over });
    if (!d && !didMove && e.heatAt != null) continue;
    const { id, ...rest } = e;
    await persistLore({ id, ...rest, heatAt: n, ...(d ? { stats: { ...st, tension: Number(st.tension) + d }, ebbs: [...(e.ebbs || []), { n, d }].slice(-40) } : {}) });
  }
}
// Something real happened with someone: where do you two stand now, and what will come of it?
const verdictBusy = new Set();
async function weighRomance(names, narr, { n, from, moment = false } = {}) {
  const charId = S.char.id, age = phoneAge, still = () => S.char?.id === charId && age === phoneAge && S.messages.includes(narr);
  for (const name of names.slice(0, 2)) {
    await whileWriting(); if (!still()) return;
    const e = npcs().find((x) => x.name === name); if (!e || !desireOn(e) || verdictBusy.has(name)) continue;
    verdictBusy.add(name);
    try {
      const said = S.messages.filter((m) => m.role === 'narrator' && !m.pending && !m.meta?.dream), upto = said.indexOf(narr) + 1;
      const res = await aiFetch('/api/profile', { method: 'POST', headers: authHeaders(), body: JSON.stringify({ action: 'romance', moment, protagonist: S.char.name, protagonistAge: youAge() || null, stage: stageOf(e), secret: !!e.secret, pace: paceNow(e),
        character: { name, age: Number(e.age), about: fillNames(e.text || '', S.char.name, name), depth: hasPersona(e) ? personaText(e, { brief: true }) : '' },
        feelings: Object.entries(npcStats(e) || {}).map(([k, v]) => `${k.replace(/_/g, ' ')} ${outOfTen(v)}`).join(', '), open: openEchoes(e).map((x) => fillNames(x.what, S.char.name, name)), others: npcs().filter((x) => x.name !== name).map((x) => x.name),
        passages: said.slice(Math.max(0, Math.min(upto - 1, (from || upto) - 1)), upto).slice(-6).map((m) => fillNames(m.text, S.char.name)) }) });
      const j = await res.json().catch(() => ({})); if (!res.ok || !still()) continue;
      const cur = npcs().find((x) => x.name === name); if (!cur || !desireOn(cur)) continue;
      const next = applyVerdict(cur, j, n); await persistLore(next);
      if (stageOf(next) !== stageOf(cur)) S.notice = `💞 ${name.split(/\s+/)[0]} and you: ${stageLabel(next)}${j.why ? ` (${j.why})` : ''}.`;
    } catch (err) { console.error(err); } finally { verdictBusy.delete(name); }
  }
  if (S.char?.id === charId) draw();
}
function romanceSection(e) {
  const first = e.name.split(/\s+/)[0], stage = stageOf(e), natural = autoPace(e), now = paceNow(e), log = e.bond?.log || [], air = openEchoes(e);
  const keep = async (patch) => { const cur = npcs().find((x) => x.id === e.id); if (!cur) return; const { id, ...rest } = cur; try { await persistLore({ id, ...rest, ...patch }); draw(); } catch (err) { fail(err); } };
  return [h('h3', {}, '💞 You two'),
    h('div', { class: 'row bondrow' },
      h('label', { class: 'small' }, 'Where you stand', h('select', { id: 'npcstage', onchange: (ev) => { const n = narratorCount(), to = ev.target.value; keep({ bond: { ...(e.bond || {}), stage: to, log: [...log, { n, from: stage, to, why: '' }].slice(-20) } }); } },
        ...STAGE_KEYS.map((k) => h('option', { value: k, selected: k === stage }, STAGES[k].label)))),
      h('label', { class: 'small' }, `${first}’s pace`, h('select', { id: 'npcpace', onchange: (ev) => keep({ pace: ev.target.value || undefined }) },
        h('option', { value: '', selected: !PACES[e.pace] }, `By personality (${PACES[natural].label.toLowerCase()})`), ...PACE_KEYS.map((k) => h('option', { value: k, selected: e.pace === k }, PACES[k].label))))),
    now !== paceOf(e) ? h('p', { class: 'muted small' }, `With you, right now: ${PACES[now].label.toLowerCase()}. Trust and where you stand change that.`) : null,
    air.length ? h('p', { class: 'small' }, h('strong', {}, 'Still in the air: '), air.map((x) => `${ECHOES[x.kind]}: ${fillNames(x.what, S.char.name, e.name)}`).join(' ')) : null,
    log.length ? h('details', { class: 'small' }, h('summary', {}, 'How it got here'), h('ul', { class: 'muted' }, ...[...log].reverse().map((x) => h('li', {}, `${STAGES[x.to]?.label || x.to}${x.why ? `: ${x.why}` : x.from !== x.to ? ' (you set this)' : ''}.`)))) : null];
}
function startMoment(names, stage = 'heated', manual = false) {
  const adults = names.map((n) => S.lore.find((l) => l.name === n)).filter((l) => l && isAdult(l)).map((l) => l.name);
  if (!adults.length || !spicy()) return;
  const was = S.moment;
  S.moment = { focus: null, mood: null, thoughts: false, read: false, ambient: false, n0: Math.max(1, narratorCount()), ...(was || {}), with: adults, stage, min: was?.min && !manual ? was.min : false };
  if (!was) S.notice = `🔥 In the moment with ${adults.map((n) => n.split(/\s+/)[0]).join(' & ')} — steer it from the panel below the story.`;
  document.body.classList.add('inmoment');
  saveMoment(); ambience(); draw();
}
function endMoment() { S.moment = null; saveMoment(); ambience(); document.body.classList.remove('inmoment'); draw(); }
function momentFromTurn(done) {
  if (!spicy()) return;
  const m = done.moment;
  if (m?.end) { if (S.moment) { endMoment(); S.notice = 'The moment has passed.'; } return; }
  const acts = Array.isArray(done.actions) ? done.actions : [];
  if (S.moment) { S.moment.tried = [...(S.moment.tried || []), ...acts].slice(-14); S.moment.actions = acts; saveMoment(); }
  if (m?.with?.length) {
    if (S.moment?.dismissed && S.moment.with.join() === m.with.join()) { S.moment.stage = m.stage; saveMoment(); return; }
    startMoment(m.with, m.stage);
    if (S.moment) { S.moment.tried = [...new Set([...(S.moment.tried || []), ...acts])].slice(-14); S.moment.actions = acts; saveMoment(); draw(); }
    return;
  }
  if (S.moment || spice().heat !== 'explicit') return;
  // the narrator forgot its marker: notice an intimate scene from the passage itself
  const text = done.narrative || '', cues = new Set((text.match(INTIMATE_CUES) || []).map((w) => w.toLowerCase()));
  const who = presentAdults().filter((l) => [l.name, l.name.split(/\s+/)[0], ...(l.keys || [])].some((k) => k && new RegExp(`\\b${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(text)));
  if (cues.size >= 4 && who.length) startMoment(who.map((l) => l.name), 'heated');
}
// soft ambience: a warm pad and a heartbeat that quickens with the moment
let amb = null;
function ambience() {
  const want = S.moment?.ambient ? S.moment.stage : null;
  const ctx = want ? audioCtx() : actx;
  if (!want) { if (amb) { const a = amb; amb = null; try { a.master.gain.linearRampToValueAtTime(0, ctx.currentTime + 1.5); setTimeout(() => { a.stop(); idleAudio(); }, 1700); } catch {} } return; }
  if (!ctx) return;
  clearTimeout(idleTimer); audioMode(true);
  if (ctx.state !== 'running') ctx.resume().catch(() => {});
  const bpm = { building: 66, heated: 86, peak: 108, afterglow: 56 }[want] || 72;
  if (!amb) {
    const master = ctx.createGain(); master.gain.value = 0; master.connect(ctx.destination);
    master.gain.linearRampToValueAtTime(0.16, ctx.currentTime + 3);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 700; lp.connect(master);
    const oscs = [110, 164.8, 220.5].map((f, i) => { const o = ctx.createOscillator(), g = ctx.createGain(); o.type = i ? 'sine' : 'triangle'; o.frequency.value = f; o.detune.value = (i - 1) * 6; g.gain.value = i ? 0.25 : 0.35; o.connect(g); g.connect(lp); o.start(); return o; });
    const lfo = ctx.createOscillator(), lfoG = ctx.createGain(); lfo.frequency.value = 0.07; lfoG.gain.value = 260; lfo.connect(lfoG); lfoG.connect(lp.frequency); lfo.start();
    let timer = null;
    const beat = () => {
      if (!amb) return;
      const t = ctx.currentTime;
      for (const [off, vol] of [[0, 0.9], [0.22, 0.55]]) {
        const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'sine'; o.frequency.setValueAtTime(58, t + off); o.frequency.exponentialRampToValueAtTime(38, t + off + 0.18);
        g.gain.setValueAtTime(0, t + off); g.gain.linearRampToValueAtTime(vol, t + off + 0.015); g.gain.exponentialRampToValueAtTime(0.001, t + off + 0.22);
        o.connect(g); g.connect(master); o.start(t + off); o.stop(t + off + 0.25);
      }
      timer = setTimeout(beat, 60000 / amb.bpm);
    };
    amb = { master, bpm, stop: () => { clearTimeout(timer); [...oscs, lfo].forEach((o) => { try { o.stop(); } catch {} }); try { master.disconnect(); } catch {} } };
    beat();
  }
  amb.bpm = bpm;
}
// 🛏 a position from the picker: the story moves into it, and (if you like) a picture of it is painted right after
async function tryPose(name) {
  const M = S.moment, pr = SEX_PRESETS[name]; if (!M || !pr) return;
  const who = M.with.map((n) => n.split(/\s+/)[0]).join(' & ');
  const line = /^(making out|teasing|afterglow|pinned to the bed)$/i.test(name) ? `${name} — I let it happen` : `I guide us into a new position: ${name.toLowerCase()}`;
  await runTurn('act', { input: formatInput('do', line), rawDraft: line });
  if (!S.moment || M.posePic === false || !explicitPics() || S.painting) return;
  const split = (t) => String(t || '').split(/,\s*/).filter(Boolean);
  quickPicture(lastNarrator(), `${who} with ${S.char.name}: ${name}`, { act: split(pr.act), position: split(pr.position), details: split(pr.details), dressWho: M.with.slice(0, 3) });
}
function momentPanel() {
  const M = S.moment;
  if (!M || !spicy()) return null;
  const set = (patch) => { Object.assign(M, patch); saveMoment(); ambience(); draw(); };
  const first = (n) => n.split(/\s+/)[0];
  const names = M.with.map(first).join(' & ');
  if (M.min) return h('button', { class: 'momentpill', onclick: () => set({ min: false, dismissed: false }) }, `🔥 In the moment with ${names} · ${MOMENT_STAGES.find(([k]) => k === M.stage)?.[1] || ''}`);
  const chips = (cur, key, list) => h('div', { class: 'chips' }, ...list.map(([k, l]) => h('button', { class: `chip pick ${cur === k ? 'on' : ''}`, onclick: () => set({ [key]: cur === k ? null : k }) }, l)));
  const step = (k, l) => h('button', { class: 'chip pick', disabled: S.busy || !!S.live, onclick: () => runTurn('continue', k === 'fade' ? { pace: 'fade' } : { step: k }) }, l);
  const partners = M.with.map((n) => S.lore.find((l) => l.name === n)).filter(Boolean);
  const busy = S.busy || !!S.live;
  const doIt = (a) => runTurn('act', { input: formatInput('do', a), rawDraft: a });
  const editIt = (a) => { S.inputMode = 'do'; S.draft = a; expandComposer(); draw(); setTimeout(() => { const el = document.getElementById('action'); if (el) { el.value = a; el.focus(); } }, 50); };
  const SURPRISE = [[0, 'Off'], [25, 'Some'], [45, 'Lots']];
  const surprise = M.surprise ?? 25;
  // while you're writing, the panel folds into a pill so the story stays visible
  const pill = h('button', { class: 'momentpill writing', onclick: () => document.activeElement?.blur() }, `🔥 In the moment with ${names} · ${MOMENT_STAGES.find(([k]) => k === M.stage)?.[1] || ''} — tap to show`);
  return [pill, h('div', { class: 'moment' },
    h('div', { class: 'row momenthead' },
      h('strong', { class: 'grow' }, `🔥 In the moment with ${names}`),
      h('button', { class: 'ghost small', title: 'Make small', onclick: () => set({ min: true }) }, '–'),
      h('button', { class: 'ghost small', title: 'Close this panel', onclick: () => { set({ min: true, dismissed: true }); } }, '✕')),
    nsfwPicsNote(),
    h('div', { class: 'stages' }, ...MOMENT_STAGES.map(([k, l], i) => {
      const at = MOMENT_STAGES.findIndex(([x]) => x === M.stage);
      return h('span', { class: `stage ${i < at ? 'past' : i === at ? 'now' : ''}` }, l);
    })),
    M.actions?.length ? [h('div', { class: 'muted small' }, `Try${M.dice !== false ? ' — 🎲 bold moves are rolled' : ''}`),
      h('div', { class: 'tryrow' }, ...M.actions.map((a) => h('div', { class: 'try' },
        h('button', { class: 'chip pick trygo', disabled: busy, onclick: () => doIt(a) }, a),
        h('button', { class: 'chip pick tryedit', disabled: busy, title: 'Change it first', 'aria-label': `Edit: ${a}`, onclick: () => editIt(a) }, '✎'))))] : null,
    h('div', { class: 'chips' },
      ...M.with.map((n) => h('button', { class: 'chip pick', disabled: busy, onclick: () => { S.inputMode = 'say'; S.talkTo = n; S.draft = ''; expandComposer(); draw();
        setTimeout(() => document.getElementById('action')?.focus(), 50); } }, `💬 Say to ${first(n)}`)),
      h('button', { class: 'chip pick', disabled: busy, onclick: () => { S.inputMode = 'do'; S.draft = ''; expandComposer(); draw(); setTimeout(() => document.getElementById('action')?.focus(), 50); } }, '✋ Do something else')),
    h('div', { class: 'chips' }, step('build', '🐢 Build slowly'), step('next', '➜ Go further'), step('peak', '🔥 To the peak'), step('checkin', '💬 Check in'),
      step('afterglow', '🌙 Afterglow'), step('fade', '🌑 Fade out'), step('end', '⏹ End it'),
      h('button', { class: 'chip pick', disabled: busy || !!S.painting, onclick: () => pictureScene() }, S.painting === 'scene' ? '📸 Picturing…' : '📸 Picture this'),
      h('button', { class: 'chip pick', onclick: () => { S.sheet = { type: 'wardrobe' }; draw(); } }, '📍 Scene')),
    h('div', { class: 'chips' },
      ...partners.map((e) => h('button', { class: 'chip pick', disabled: busy, title: `${first(e.name)} decides what happens next`, onclick: () => runTurn('continue', { lead: e.name }) }, `👑 Let ${first(e.name)} lead`)),
      spice().heat === 'explicit' ? h('button', { class: `chip pick ${M.poses ? 'on' : ''}`, onclick: () => set({ poses: !M.poses }) }, M.poses ? '🛏 Positions ▴' : '🛏 Positions') : null),
    M.poses && spice().heat === 'explicit' ? h('div', { class: 'poses' },
      h('div', { class: 'chips' }, ...Object.keys(SEX_PRESETS).map((n) => h('button', { class: 'chip pick', disabled: busy, onclick: () => tryPose(n) }, n))),
      explicitPics() ? h('label', { class: 'muted small' }, h('input', { type: 'checkbox', checked: M.posePic !== false, onchange: (e) => set({ posePic: e.target.checked }) }), ' 📸 Paint a picture of each one') : null) : null,
    h('button', { class: 'ghost small steer', onclick: () => set({ more: !M.more }) },
      M.more ? 'Hide ▴' : `🎚 Steer it${[M.focus, M.mood, M.thoughts && 'thoughts', M.ambient && 'ambience'].filter(Boolean).length ? ` · ${[M.focus, M.mood, M.thoughts && 'thoughts', M.ambient && 'ambience'].filter(Boolean).join(', ')}` : ''} ▾`),
    !M.more ? null : [...partners.map((e) => {
      const st = npcStats(e) || {};
      const bar = (label, v) => h('span', { class: 'mbar' }, `${label} `, h('i', {}, h('b', { style: `width:${Math.max(0, Math.min(10, Number(v) || 0)) * 10}%` })), ` ${v ?? '–'}`);
      const ons = String(e.turnOns || '').split(/[,;\n]+/).map((x) => x.trim()).filter(Boolean).slice(0, 6);
      return h('div', { class: 'partner' },
        h('div', { class: 'row' }, face(e.name), h('strong', {}, first(e.name))),
        h('div', { class: 'mbars' }, bar('Desire', Math.round(desireOf(e) / 10)), bar('Attraction', st.attraction), bar('Tension', st.tension), bar('Leads', st.dominance)),
        ons.length ? h('div', { class: 'chips' }, h('span', { class: 'muted small' }, 'Into: '),
          ...ons.map((o) => h('button', { class: 'chip pick', disabled: S.busy || !!S.live, title: `Bring in: ${o}`, onclick: () => runTurn('continue', { into: o }) }, o))) : null);
    }),
    h('div', { class: 'muted small' }, 'Focus on'),
    chips(M.focus, 'focus', [['touch', '👐 Touch'], ['sound', '👂 Sounds'], ['sight', '👀 Sight'], ['scent', '🌹 Scent & taste'], ['words', '💬 Words'], ['feelings', '💗 Feelings']]),
    h('div', { class: 'muted small' }, 'Mood'),
    chips(M.mood, 'mood', [['tender', 'Tender'], ['playful', 'Playful'], ['passionate', 'Passionate'], ['lead', 'You lead'], ['follow', `${first(M.with[0])} leads`]]),
    h('div', { class: 'chips' },
      h('button', { class: `chip pick ${M.thoughts ? 'on' : ''}`, onclick: () => set({ thoughts: !M.thoughts }) }, `💭 Hear ${first(M.with[0])}’s thoughts`),
      h('button', { class: `chip pick ${M.ambient ? 'on' : ''}`, onclick: () => set({ ambient: !M.ambient }) }, '🎧 Ambience'),
      h('button', { class: `chip pick ${M.read ? 'on' : ''}`, onclick: () => set({ read: !M.read }) }, '🔊 Read aloud'),
      h('button', { class: `chip pick ${M.dice !== false ? 'on' : ''}`, title: 'Bold moves get a d20 roll with your traits — how they react is up to the dice', onclick: () => set({ dice: M.dice === false }) }, '🎲 Dice on bold moves')),
    h('div', { class: 'row small' }, h('span', { class: 'muted' }, '⚡ Surprises in the moment '),
      ...SURPRISE.map(([v, l]) => h('button', { class: `chip pick ${surprise === v ? 'on' : ''}`, onclick: () => set({ surprise: v }) }, l))),
    h('p', { class: 'muted small' }, 'Your focus and mood apply to everything you write while the moment lasts. Type an action or a line below as usual.')])];
}

async function saveDesire(e) {
  const { id, ...rest } = e;
  const g = (k) => (val(k).trim().slice(0, 500) || undefined);
  try { await persistLore({ id, ...rest, turnOns: g('npcons'), turnOffs: g('npcoffs'), limits: g('npclimits'), secret: document.getElementById('npcsecret')?.checked || undefined }); }
  catch (err) { fail(err); }
}
// ---------- how a character talks ----------
const sampleLine = (e) => (e.speech || '').split(/\n+/).map((l) => l.trim()).filter(Boolean)[0]
  || fillNames(e.text, S.char.name, e.name).split(/(?<=[.!?])\s/)[0] || `Hello. I'm ${e.name}.`;
async function saveSpeech(e) {
  const el = document.getElementById('npcspeech');
  if (!el) return;
  const speech = el.value.trim().slice(0, 1500);
  if ((e.speech || '') === speech) return;
  const { id, ...rest } = e;
  try { await persistLore({ id, ...rest, speech: speech || undefined }); if (!speech) delete e.speech; } catch (err) { fail(err); }
}
async function suggestLines(e, btn) {
  if (btn) { btn.disabled = true; btn.textContent = '✦ Writing…'; }
  try {
    const res = await aiFetch('/api/lines', { method: 'POST', headers: authHeaders(), body: JSON.stringify({
      name: e.name, summary: fillNames(e.text, S.char.name, e.name).slice(0, 1500), stats: e.stats || {}, genre: S.char.genre, protagonist: S.char.name,
      heard: S.messages.filter((m) => m.role === 'narrator' && m.text.includes(e.name.split(/\s+/)[0])).slice(-4).map((m) => m.text.slice(0, 1200)) }) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error((j.error || `Error ${res.status}`) + (j.detail ? ` — ${j.detail}` : ''));
    const el = document.getElementById('npcspeech');
    if (el) { el.value = j.lines; await saveSpeech(e); }
    S.notice = 'Here’s how they might talk — edit it any way you like.';
  } catch (err) { fail(err); }
  draw();
}

async function paintNpc(e, { quiet = false, auto = quiet } = {}) {
  if (S.painting) return;
  const when = auto ? 'auto' : 'asked'; // a newcomer's first portrait isn't one you're waiting for
  startPaint(`npc:${e.id}`); if (!quiet) { S.notice = `🎨 Painting ${e.name}… (about 15–30 seconds)`; draw(); }
  try {
    const was = await ensureNpcLook(e, when).catch(() => ''), settled = was ? await settleFor(e.name, was, e.lookFill, fillNames([e.appearance, e.text].filter(Boolean).join('\n'), S.char.name, e.name), when) : null, prompt = settled?.look || '';
    paintNow();
    const res = await fetch('/api/image', { method: 'POST', headers: authHeaders(), body: JSON.stringify({
      kind: 'portrait', when, prompt: prompt || undefined, text: e.text, model: imageModelNow(), artStyle: settings.artStyle,
      ...(isAdult(e) ? { figure: e.figure || undefined, ages: { [e.name]: Number(e.age) } } : {}),
      character: { name: e.name, genre: S.char.genre, appearance: prompt || (e.appearance || e.text).slice(0, 600), backstory: '' } }) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error((j.error || `Error ${res.status}`) + (j.detail ? ` — ${j.detail}` : ''));
    const { id, ...rest } = S.lore.find((l) => l.id === e.id);
    await persistLore({ id, ...rest, portrait: await toJpegDataUrl(j.image, 640), ...(settled && rest.imagePrompt === was ? { imagePrompt: settled.look, lookFill: settled.fill || undefined } : {}) }); // story pictures follow the new portrait
    if (!quiet) S.notice = '';
  } catch (err) { if (!quiet) { S.notice = ''; S.error = err.message; } }
  endPaint(); draw();
}
// Someone in the scene without a portrait gets one quietly, one per passage: it's their face in the app and what keeps
// them looking the same in pictures.
async function paintMissingFace() {
  if (!settings.paintNew || S.painting || S.busy) return;
  const e = npcs().find((x) => x.present && !x.portrait && x.imagePrompt && !(S.faceTried ||= new Set()).has(x.id));
  if (!e) return;
  S.faceTried.add(e.id); await paintNpc(e, { quiet: true });
}

// ---------- the scene record ----------
// One record of where things stand, shared by the narrator, the pictures and the Scene panel: place, time, mood, what each
// person present is doing, the open threads (kept in the Chronicle entry) — plus who is present and what everyone wears
// (kept with each character). Every passage saves a snapshot of all of it first, so Undo and Retry roll the scene back too.
const sceneState = () => chronicle()?.state || null;
// 📌 Facts: canon the narrator must never contradict (kept, encrypted, in the Chronicle)
const storyFacts = () => (chronicle()?.facts || []).filter(Boolean);
async function setFacts(list) {
  const ch = chronicle() || { name: 'Chronicle', kind: 'other', keys: [], enabled: true, alwaysOn: true, chronicle: true, chapters: [], text: chronicleText([]) };
  await persistLore({ ...ch, facts: list.map((f) => String(f).trim().slice(0, 200)).filter(Boolean).slice(0, 25) });
}
// a quiet moment: the last passage didn't end mid-conversation (or the scene just changed)
function naturalBreak() {
  const last = [...S.messages].reverse().find((m) => m.role === 'narrator');
  if (!last) return true;
  if (last.meta?.scene) return true;
  const tail = String(last.text || '').trim().split(/\n+/).filter(Boolean).at(-1) || '';
  return !/["“”]/.test(tail) && !S.talkTo;
}
async function setSceneState(next) {
  const ch = chronicle() || { name: 'Chronicle', kind: 'other', keys: [], enabled: true, alwaysOn: true, chronicle: true, chapters: [], text: chronicleText([]) };
  await persistLore({ ...ch, state: next });
}
function snapScene() {
  return { state: sceneState(), present: npcs().filter((e) => e.present).map((e) => e.name),
    outfits: Object.fromEntries(npcs().filter((e) => e.outfit).map((e) => [e.name, e.outfit])), you: youOutfit() || '' };
}
// the snapshot rides along with the passage, encrypted with your key like everything else you write
async function sealSnap(snap) { try { const e = await encrypt(S.key, JSON.stringify(snap)); return { ct: e.ct, iv: e.iv }; } catch { return null; } }
async function openSnap(sealed) { try { return sealed?.ct ? JSON.parse(await decrypt(S.key, sealed.ct, sealed.iv)) : null; } catch { return null; } }
async function restoreScene(sealed) {
  const snap = await openSnap(sealed);
  if (!snap) return;
  const here = new Set(snap.present || []);
  for (const e of npcs()) {
    const present = here.has(e.name), outfit = snap.outfits?.[e.name];
    if (!!e.present !== present || (e.outfit || undefined) !== (outfit || undefined)) { const { id, ...rest } = e; await persistLore({ id, ...rest, present, outfit: outfit || undefined }).catch(() => {}); }
  }
  if ((youOutfit() || '') !== (snap.you || '')) setYouOutfit(snap.you || '');
  await setSceneState(snap.state || null).catch(() => {});
}
const samePlace = (a, b) => String(a || '').toLowerCase().replace(/[^a-z]+/g, ' ').trim() === String(b || '').toLowerCase().replace(/[^a-z]+/g, ' ').trim();
async function applySceneState(update) {
  if (!update) return;
  const prev = sceneState() || {};
  const next = { ...prev, ...update };
  if (!update.doing) delete next.doing; // nobody listed as doing anything = nothing carried over from before
  // a new place: pictures start from fresh scenery too (unless you locked the place)
  if (update.place && prev.place && !samePlace(update.place, prev.place) && !sceneArt().locked) setSceneArt({});
  await setSceneState(next);
}

// ---------- the world moves while you're elsewhere ----------
// Every few passages, characters who aren't with you take a step toward their own goals (stored with each of them).
// Sometimes one reaches out: the message lands in the 📱 inbox, and the narrator knows about it.
const OFFSCREEN_EVERY = 4, CONTACT_GAP = 6;
const narratorCount = () => S.messages.filter((m) => m.role === 'narrator' && !m.pending).length;
const settingsOffscreen = () => { try { return localStorage.getItem('ff_offscreen') !== 'off'; } catch { return true; } };
let offBusy = false;
function offscreenPicks() {
  const plan = chronicle()?.plan, planText = plan ? JSON.stringify(plan).toLowerCase() : '';
  const score = (e) => { const st = npcStats(e) || {}; return Math.max(Number(st.attraction) || 0, Number(st.affection) || 0, Number(st.hostility) || 0) + (e.moments?.length ? 3 : 0) + (planText.includes(e.name.split(/\s+/)[0].toLowerCase()) ? 4 : 0) + (e.agenda ? 1 : 0); };
  return npcs().filter((e) => !e.present).sort((a, b) => score(b) - score(a)).slice(0, 4);
}
async function runOffscreen({ force = false, later = false } = {}) { // later: nobody asked, so pictures and texts go first
  if (offBusy || !S.char || (!force && !settingsOffscreen())) return;
  const ch = chronicle() || {}, n = narratorCount();
  if (!force && n - (ch.offAt || 0) < OFFSCREEN_EVERY) return;
  const picks = offscreenPicks(); if (!picks.length) { if (force) { S.notice = 'Everyone is here with you — nobody is off living their own life right now.'; draw(); } return; }
  offBusy = true; const charId = S.char.id, age = phoneAge;
  try {
    const noContact = !force && n - (ch.contactAt || -99) < CONTACT_GAP;
    const st = sceneState() || {};
    const res = await aiFetch('/api/chapter', { method: 'POST', headers: authHeaders(), body: JSON.stringify({ action: 'offscreen', later, protagonist: S.char.name, genre: S.char.genre,
      chapterGoal: ch.plan?.goal || '', where: [st.place, st.time].filter(Boolean).join(', '), noContact,
      chapters: (ch.chapters || []).slice(-3).map((c) => `${c.title}: ${c.summary}`).join('\n'),
      recent: S.messages.filter((m) => m.role === 'narrator' && m.text).slice(-2).map((m) => fillNames(m.text, S.char.name)).join('\n\n'),
      characters: picks.map((e) => ({ name: e.name, about: firstSentences(fillNames(e.text, S.char.name, e.name), 3), agenda: e.agenda || '', textStyle: e.textStyle || '', ...(hasPersona(e) ? { depth: personaText(e) } : {}),
        feelings: Object.entries(npcStats(e) || {}).filter(([, v]) => v >= 7 || v <= 2).map(([k, v]) => `${v >= 7 ? 'high' : 'little'} ${k.replace(/_/g, ' ')}`).join(', '),
        lately: (e.offlog || []).map((x) => x.did) })) }) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(j.error || `Error ${res.status}`);
    if (S.char?.id !== charId || age !== phoneAge) return;
    for (const p of j.people || []) {
      const e = npcs().find((x) => x.name === p.name); if (!e || e.present) continue;
      const { id, ...rest } = e;
      await persistLore({ id, ...rest, agenda: p.agenda || e.agenda, offlog: [...(e.offlog || []), { did: p.did, at: n, was: e.agenda || '' }].slice(-5) }).catch(() => {});
    }
    const base = chronicle() || { name: 'Chronicle', kind: 'other', keys: [], enabled: true, alwaysOn: true, chronicle: true, chapters: [], text: chronicleText([]) };
    const patch = { offAt: n };
    if (j.contact && !(j.contact.kind === 'text' && npcs().some((e) => e.name === j.contact.from && theirTurnTaken(e)))) {
      const msg = { id: `${Date.now()}`, from: j.contact.from, kind: j.contact.kind, text: j.contact.text, at: n, read: false };
      patch.inbox = [...(base.inbox || []), msg].slice(-20); patch.contactAt = n;
      S.notice = `${INBOX_ICON[msg.kind]} ${msg.kind === 'rumor' ? 'You hear something about' : msg.kind === 'arrive' ? 'On the way:' : 'From'} ${msg.from}: “${msg.text.slice(0, 90)}${msg.text.length > 90 ? '…' : ''}”`;
    }
    await persistLore({ ...base, ...patch });
  } catch (err) { if (force) S.error = `Couldn’t move the world forward: ${err.message}`; }
  finally { offBusy = false; draw(); }
}
const INBOX_ICON = { text: '📱', call: '📞', rumor: '🗣', arrive: '🚶' };
const inbox = () => chronicle()?.inbox || [];
const unread = () => inbox().filter((m) => !m.read).length;
// what the narrator is told: recent off-screen steps of people who aren't here, and what reached you lately
function worldNotes() {
  const n = narratorCount();
  const meanwhile = npcs().filter((e) => !e.present).flatMap((e) => (e.offlog || []).filter((x) => n - (x.at || 0) <= 12).map((x) => ({ at: x.at || 0, t: `${e.name}: ${fillNames(x.did, S.char.name, e.name)}` })))
    .sort((a, b) => a.at - b.at).slice(-6).map((x) => x.t);
  const got = inbox().filter((m) => n - (m.at || 0) <= 8).slice(-4).map((m) => `${m.kind === 'text' ? `a text from ${m.from}` : m.kind === 'call' ? `a call from ${m.from}` : m.kind === 'rumor' ? `word about ${m.from}` : `${m.from} is on the way here`}: "${fillNames(m.text, S.char.name, m.from)}"`);
  // 📱 recent texting (both sides), so the story remembers what was said
  for (const e of npcs()) {
    const recent = cleanThread(e.texts || [], e.name).filter((m) => m.from !== 'sys' && !m.unsent && n - (m.n ?? -99) <= 12).slice(-6);
    if (recent.length) got.push(`texting with ${e.name}: ${recent.map((m) => `${m.from === 'you' ? 'you' : e.name.split(/\s+/)[0]}: ${m.photo ? `[sent a photo: ${m.photo}]` : m.voice ? `[voice message] "${fillNames(m.voice, S.char.name, e.name)}"` : `"${fillNames(m.text, S.char.name, e.name)}"`}`).join(' · ')}`);
  }
  S.promiseSnap = openPromises(); // the numbering the bookkeeper answers with
  const promises = S.promiseSnap.map((p, k) => ({ i: k + 1, who: p.who, what: p.what, when: p.when, ago: p.ago }));
  return { ...(meanwhile.length ? { meanwhile } : {}), ...(got.length ? { inbox: got.slice(-6) } : {}), ...(promises.length ? { promises } : {}) };
}
// ---------- 📌 promises made by text ----------
// Plans you make in a chat ("meet me at the pier at 9") are kept on the character. The narrator is told about the open ones
// and holds you to them; the bookkeeper says when one is kept or broken. Keeping your word warms them; breaking it costs
// trust — and if they're not with you, they'll text you about being stood up.
const PROMISE_TTL = 20;
function openPromises() {
  const n = narratorCount();
  return npcs().flatMap((e) => (e.plans || []).filter((p) => p.status === 'open' && n - (p.n ?? n) <= PROMISE_TTL)
    .map((p) => ({ who: e.name, id: p.id, what: fillNames(p.what, S.char.name, e.name), when: p.when || '', ago: Math.max(0, n - (p.n ?? n)) }))).slice(-6);
}
const sameIdea = (a, b) => { const w = (x) => new Set(String(x).toLowerCase().match(/[a-z0-9']{3,}/g) || []); const A = w(a), B = w(b); const both = [...A].filter((x) => B.has(x)).length; return both >= Math.max(2, Math.min(A.size, B.size) * 0.6); };
async function addPlan(e, plan, n, add) {
  const cur = npcs().find((x) => x.name === e.name); if (!cur) return;
  const open = (cur.plans || []).filter((p) => p.status === 'open');
  const old = open.find((p) => sameIdea(p.what, plan.what));
  const plans = old ? (cur.plans || []).map((p) => (p === old ? { ...p, what: plan.what, when: plan.when || p.when || '', n, ...(p.n === n ? {} : { was: { what: p.what, when: p.when || '', n: p.n, ...(p.was ? { was: p.was } : {}) } }) } : p)) // a plan that changed
    : [...(cur.plans || []).filter((p) => p.status === 'open' || n - (p.settled ?? p.n ?? 0) <= 30), { id: Date.now(), what: plan.what, when: plan.when || '', n, status: 'open' }].slice(-8);
  { const { id, ...rest } = cur; await persistLore({ id, ...rest, plans }); }
  await add({ from: 'sys', text: `📌 ${old ? 'Plan changed' : 'Plan'}: ${fillNames(plan.what, S.char.name, e.name)}${plan.when ? ` · ${plan.when}` : ''}`, t: Date.now(), n });
}
function promiseFeel(e, kept) {
  const st = npcStats(e) || {}, has = (k) => k in st;
  const warm = ['trust', 'affection', 'loyalty', 'attraction'].filter(has).slice(0, 2);
  const out = {};
  warm.forEach((k, i) => { out[`${e.name} · ${k}`] = kept ? 1 : i === 0 ? -2 : -1; });
  if (!kept && has('hostility')) out[`${e.name} · hostility`] = 1;
  return out;
}
async function settlePromises(doneList = [], snap = []) {
  const n = narratorCount();
  for (const d of doneList) {
    const p = snap[d.i - 1]; if (!p) continue;
    const e = npcs().find((x) => x.name === p.who); if (!e || !(e.plans || []).some((x) => x.id === p.id && x.status === 'open')) continue;
    const kept = d.status === 'kept', first = e.name.split(/\s+/)[0];
    { const { id, ...rest } = e; await persistLore({ id, ...rest, plans: (e.plans || []).map((x) => (x.id === p.id ? { ...x, status: d.status, settled: n } : x)),
      moments: [...(e.moments || []), { ch: (chronicle()?.chapters || []).length + 1, text: `📌 ${S.char.name} ${kept ? 'kept' : 'broke'} a promise to ${first}: ${p.what}`, src: 'text', kind: 'promise', n }].slice(-16) }); }
    const applied = await applyTraitChanges(promiseFeel(e, kept), +1).catch(() => ({}));
    const parts = Object.entries(applied).map(([k, v]) => `${first} · ${k.split(' · ')[1].replace(/_/g, ' ')} ${v > 0 ? '+' : ''}${v}`);
    const cur = npcs().find((x) => x.name === e.name);
    if (cur) { const { id, ...rest } = cur; await persistLore({ id, ...rest, texts: [...(cur.texts || []), { from: 'sys', text: `${kept ? '✓ Kept' : '✗ Broken'}: ${p.what}${parts.length ? `   ${parts.join('   ')}` : ''}`, t: Date.now(), n }].slice(-80),
      ...(!kept && !cur.present ? { nudge: { kind: 'stood', n, due: n, why: `${S.char.name} promised by text — "${p.what}"${p.when ? ` (${p.when})` : ''} — and didn't follow through. ${first} was let down and wants to know why (hurt, angry, cold or pretending not to care, depending on who they are).` } } : {}) }); }
    S.notice = kept ? `📌 You kept your word to ${first}.` : `📌 You broke your promise to ${first} — they’ll remember.`;
  }
  // promises nobody followed up on quietly lapse
  for (const e of npcs()) if ((e.plans || []).some((p) => p.status === 'open' && n - (p.n ?? n) > PROMISE_TTL)) {
    const { id, ...rest } = e; await persistLore({ id, ...rest, plans: e.plans.map((p) => (p.status === 'open' && n - (p.n ?? n) > PROMISE_TTL ? { ...p, status: 'lapsed', settled: n } : p)) });
  }
}
// ---------- 📱 they text you first ----------
// Not just late at night: after a big moment together they're still thinking about it; if you've been spending all your
// time with someone else they get jealous; if you've gone quiet for ages they miss you (or are annoyed); and if you broke
// a promise, they want to know why. At most one every few passages, each person on their own cooldown.
let evtBusy = false;
const evtKey = () => `ff_evt_${S.char?.id}`;
const narrPassages = () => S.messages.filter((m) => m.role === 'narrator' && !m.pending);
function lastTogether(e) { const narr = narrPassages(); for (let k = narr.length - 1; k >= 0; k--) if ((narr[k].meta?.here || []).includes(e.name)) return k + 1; return 0; }
// They've said their piece and it's your turn, or you two are texting right now: nobody texts first on top of that.
const theirTurnTaken = (e) => {
  const last = phoneThread(e).filter((m) => m.from !== 'sys' && !m.unsent).at(-1); if (!last) return false;
  return Date.now() - (last.t || 0) < 10 * 60e3 || (last.from === 'them' && narratorCount() - (last.n ?? narratorCount()) < 3);
};
const lastTextN = (e) => Math.max(-99, ...(e.texts || []).filter((m) => m.from !== 'sys').map((m) => m.n ?? -99));
function warmTo(e) {
  const st = npcStats(e) || {};
  return (st.affection ?? 0) >= 7 || (st.trust ?? 0) >= 8 || (st.loyalty ?? 0) >= 8 || (st.obsession_with_user ?? 0) >= 6 || (st.attraction ?? 0) >= 7 || (desireOn(e) && desireOf(e) >= 45);
}
function jealousType(e) { const st = npcStats(e) || {}; return (st.jealousy ?? 0) >= 5 || (st.obsession_with_user ?? 0) >= 7 || (desireOn(e) && desireOf(e) >= 55); }
function queueAfterScene(left = [], done = {}) {
  const n = narratorCount(), place = sceneState()?.place || '';
  const snippet = fillNames(String(done.narrative || ''), S.char.name).replace(/\s+/g, ' ').trim().slice(-420);
  for (const name of left) {
    const e = npcs().find((x) => x.name === name); if (!e || e.nudge) continue;
    const st = npcStats(e) || {}, moved = Object.values(done.npcChanges?.[name] || {}).reduce((a, v) => a + Math.abs(Number(v) || 0), 0);
    if (!(warmTo(e) || (st.hostility ?? 0) >= 6 || moved >= 2)) continue;
    const { id, ...rest } = e;
    persistLore({ id, ...rest, nudge: { kind: 'after', n, due: n + 1 + Math.floor(Math.random() * 3), why: `${e.name.split(/\s+/)[0]} and ${S.char.name} were just together${place ? ` (${place})` : ''} and went their separate ways. How it ended: "${snippet}" — it's still on their mind.` } }).catch(() => {});
  }
}
async function maybeEventText({ force = false } = {}) {
  if (evtBusy || !S.char || !S.key || !settings.eventTexts) return;
  if (!force && (S.busy || S.live)) return;
  const n = narratorCount(), charId = S.char.id;
  let last = -99; try { last = Number(localStorage.getItem(evtKey()) ?? -99); } catch {}
  const pool = npcs().filter((e) => !e.present);
  const first = (e) => e.name.split(/\s+/)[0];
  let pick = null, why = '', hungT = null;
  const due = pool.filter((e) => e.nudge && (e.nudge.due ?? 0) <= n && !theirTurnTaken(e)).sort((a, b) => (b.nudge.kind === 'stood') - (a.nudge.kind === 'stood'));
  if (due.length && (force || due[0].nudge.kind === 'stood' || n - last >= 3)) { pick = due[0]; why = pick.nudge.why; }
  if (!pick && (force || n - last >= 4)) {
    const narr = narrPassages().slice(-3);
    const withYou = narr.length === 3 ? narr.map((m) => new Set(m.meta?.here || [])).reduce((a, b) => new Set([...a].filter((x) => b.has(x)))) : new Set();
    const rival = [...withYou].find((r) => npcs().some((x) => x.name === r));
    const jealous = rival ? pool.filter((e) => e.name !== rival && jealousType(e) && n - (e.pinged ?? -99) >= 10 && n - lastTextN(e) >= 3) : [];
    if (jealous.length && (force || Math.random() < 0.4)) {
      pick = jealous[Math.floor(Math.random() * jealous.length)];
      why = `${first(pick)} has a feeling ${S.char.name} has been spending a lot of time with ${rival} lately (they heard something, saw something, or just guessed) — and it stings. They're jealous or feel left out, in their own way.`;
    }
    if (!pick) { // you left them hanging
      const hung = pool.map((e) => ({ e, m: phoneThread(e).filter((x) => x.from !== 'sys' && !x.unsent).at(-1) }))
        .filter(({ e, m }) => m?.from === 'them' && /\?/.test(m.text || '') && e.hungT !== m.t && n - (m.n ?? n) >= 3 && n - (m.n ?? n) <= 14);
      if (hung.length && (force || Math.random() < 0.5)) {
        const { e, m } = hung[0]; pick = e; hungT = m.t;
        why = `${first(e)} texted ${S.char.name} "${cut(m.text, 140)}" a while ago and never got an answer. They text again: a nudge, a "hello??", a "nvm", something passive-aggressive, or acting like they don't care — whatever fits them`;
      }
    }
    if (!pick) {
      const miss = pool.filter((e) => warmTo(e) && n - Math.max(lastTogether(e), lastTextN(e)) >= 10 && n - (e.pinged ?? -99) >= 10);
      if (miss.length && (force || Math.random() < 0.35)) {
        pick = miss[Math.floor(Math.random() * miss.length)];
        why = `${first(pick)} hasn't seen or heard from ${S.char.name} in a while and misses them — or is annoyed at being forgotten, depending on who they are.`;
      }
    }
  }
  if (!pick) return;
  evtBusy = true; const age = phoneAge;
  try {
    try { localStorage.setItem(evtKey(), String(n)); } catch {}
    { const { id, ...rest } = pick; await persistLore({ id, ...rest, nudge: null, pinged: n, ...(hungT ? { hungT } : {}) }); } // null, not left out: the copy in memory merges
    const fresh = npcs().find((x) => x.name === pick.name) || pick;
    const res = await aiFetch('/api/chapter', { method: 'POST', headers: authHeaders(), body: JSON.stringify(textBody(fresh, { initiate: true, reason: why, when: sceneState()?.time || '', ...(desireOn(fresh) ? { desire: desireOf(fresh) } : {}) })) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok || S.char?.id !== charId || age !== phoneAge) return;
    await receiveTexts(fresh, { ...j, initiated: true }, n);
  } catch {} finally { evtBusy = false; }
}
window.__ffEvt = (o) => maybeEventText(o); // test hook
// ---------- 📱 Phone ----------
// Text any character. They answer in their own voice from wherever they are; the narrator knows what was said.
// Texts they send you on their own (from "the others keep living") show up in the same thread.
// ---------- 👤 new faces ----------
// People who show up in a passage and aren't characters yet: tap ＋ to keep them. Named ones come with a ready profile;
// unnamed ones ("the barista") open the add form with what the story says about them, so you can give them a name.
const newFaces = (msgId) => (chronicle()?.faces || {})[msgId] || [];
async function setNewFaces(msgId, list) {
  const ch = chronicle() || { name: 'Chronicle', kind: 'other', keys: [], enabled: true, alwaysOn: true, chronicle: true, chapters: [], text: chronicleText([]) };
  const faces = { ...(ch.faces || {}) };
  if (list.length) faces[msgId] = list.slice(0, 5); else delete faces[msgId];
  const keep = Object.keys(faces).slice(-10); // only the last few passages keep their offers
  await persistLore({ ...ch, faces: Object.fromEntries(keep.map((k) => [k, faces[k]])) });
}
async function dropFace(msgId, face) { await setNewFaces(msgId, newFaces(msgId).filter((f) => (f.name || f.label) !== (face.name || face.label))); draw(); }
async function addFace(msgId, f) {
  try {
    if (f.kind === 'named') {
      if (S.lore.some((l) => l.name.toLowerCase() === f.name.toLowerCase())) { await dropFace(msgId, f); return; }
      await applyCast({ fresh: [f], entered: [], left: [] });
      await fillAges().catch(() => {});
      await saveHereSnapshot().catch(() => {});
      S.notice = `👤 ${f.name} is now a character${f.present === false ? '' : ' — in the scene'}.`;
      await dropFace(msgId, f);
    } else {
      S.sheet = { type: 'who' };
      S.castForm = { where: 'story', edit: null, key: `story:new:${Date.now()}`, prefill: { name: '', text: f.summary ? `${f.label[0].toUpperCase()}${f.label.slice(1)}: ${f.summary}` : '', here: f.present !== false, label: f.label }, fromFace: { msgId, face: f } };
      draw();
      requestAnimationFrame(() => { const el = document.getElementById('nc_name'); el?.scrollIntoView({ block: 'center' }); el?.focus(); });
    }
  } catch (err) { fail(err); }
}
function newFacesRow(m) {
  const list = m.role === 'narrator' && m.id ? newFaces(m.id).filter((f) => !S.lore.some((l) => l.name.toLowerCase() === String(f.name || '').toLowerCase())) : [];
  if (!list.length) return null;
  return h('div', { class: 'newfaces' }, h('span', { class: 'muted small' }, '👤 New here:'),
    ...list.map((f) => h('button', { class: 'chip pick', title: f.summary || '', onclick: (ev) => { ev.stopPropagation(); addFace(m.id, f); } },
      `＋ ${f.kind === 'named' ? f.name.split(/\s+/)[0] : f.label}`)),
    h('button', { class: 'chip', 'aria-label': 'Not interested', onclick: (ev) => { ev.stopPropagation(); setNewFaces(m.id, []).then(draw).catch(fail); } }, '✕'));
}
function phoneThread(e) {
  const own = (e.texts || []).map((m) => ({ ...m, t: m.t || 0 }));
  const fromInbox = inbox().filter((m) => m.from === e.name && (m.kind === 'text' || m.kind === 'call'))
    .map((m) => ({ from: 'them', text: m.kind === 'call' ? `📞 Missed call — “${m.text}”` : m.text, t: Number(m.id) || 0, inbox: m.id, read: m.read }));
  return cleanThread([...own, ...fromInbox].sort((a, b) => a.t - b.t), e.name); // story lines that once slipped in are neither shown nor sent back
}
const phoneUnread = (e) => phoneThread(e).filter((m) => m.from === 'them' && (m.inbox ? !m.read : m.t > (e.textsRead || 0))).length;
const phoneUnreadAll = () => npcs().reduce((n, e) => n + phoneUnread(e), 0);
const textDrafts = new Map(); // a text you started stays in its chat while you look elsewhere
const draftKey = (name) => `${S.char?.id}|${name}`;
function openPhone(name = null) {
  const e = name && npcs().find((x) => x.name === name);
  const isNew = (m) => m.from === 'them' && (m.inbox ? !m.read : m.t > (e.textsRead || 0));
  S.sheet = { type: 'phone', with: name, ...(e ? { draft: textDrafts.get(draftKey(name)) || '', newFrom: phoneThread(e).find(isNew)?.t } : {}) }; S.toolsOpen = false; draw();
  if (!e) return;
  markThreadRead(name);
  autosize(document.getElementById('phonemsg'));
  if (window.matchMedia?.('(pointer: fine)').matches) document.getElementById('phonemsg')?.focus(); // on a phone the keyboard waits until you tap the box
  scrollThread(true);
}
async function markThreadRead(name) {
  const e = npcs().find((x) => x.name === name); if (!e) return;
  try {
    if (phoneThread(e).some((m) => m.from === 'them' && !m.inbox && m.t > (e.textsRead || 0))) { const { id, ...rest } = e; await persistLore({ id, ...rest, textsRead: Date.now() }); }
    const ch = chronicle();
    if (ch && (ch.inbox || []).some((m) => m.from === name && !m.read)) await persistLore({ ...ch, inbox: ch.inbox.map((m) => (m.from === name ? { ...m, read: true } : m)) });
  } catch {}
}
// what a character needs to text in character (shared by your messages and the ones they start)
// How they type, once it has been worked out (3 = with the rest of the cast in mind) or written by you. An older one the app
// made is redone the next time they text, starting from what it was.
const ownStyle = (e) => (e.textStyle && ((e.textStyleV || 0) >= 3 || (e.textStyleV === 2 && !/^(?:Loose|Careful) typist\. /.test(e.textStyle))) ? e.textStyle : '');
function textBody(fresh, extra = {}, skip = null) {
  const skipped = (m) => (skip instanceof Set ? skip.has(m.t) : m.t === skip);
  const list = phoneThread(fresh).filter((m) => !skipped(m) && m.from !== 'sys').slice(-40);
  const gap = (m, i) => i > 0 && (m.n ?? 0) > (list[i - 1].n ?? m.n ?? 0); // the story moved on between these two
  const st = sceneState() || {};
  return { action: 'text', writer: settings.writer, protagonist: S.char.name, genre: S.char.genre,
      ...(ownStyle(fresh) ? {} : { others: npcs().filter((x) => x.name !== fresh.name && ownStyle(x)).slice(-6).map((x) => ({ name: x.name, style: x.textStyle.slice(0, 280) })) }),
      ...extra, avoid: avoidOpts(), present: !!fresh.present, adult: spicy() && isAdult(fresh) && youAdult(), racy: explicitPics() && isAdult(fresh) && youAdult(),
      story: [st.place && `at ${st.place}`, st.time, S.messages.filter((m) => m.role === 'narrator' && m.text).slice(-3).map((m) => fillNames(m.text, S.char.name)).join('\n\n').slice(-2200)].filter(Boolean).join('. '),
      facts: storyFacts().slice(0, 15), chapters: (chronicle()?.chapters || []).slice(-3).map((c) => `${c.n}. ${c.title} — ${fillNames(c.summary || '', S.char.name)}`),
      ...(S.traits.length ? { yourTraits: S.traits.map((t) => ({ name: t.name, value: t.value })) } : {}),
      later: list.length > 0 && narratorCount() > (list.at(-1).n ?? narratorCount()),
      thread: list.map((m, i) => (m.unsent ? { from: 'them', unsent: m.unsent, ...(gap(m, i) ? { later: true } : {}) }
        : { ...(gap(m, i) ? { later: true } : {}), from: m.from, text: [m.photo ? `[sent a photo: ${m.photo}]` : m.voice ? `[voice message] ${m.voice}` : '', m.text || ''].filter(Boolean).join(' '), ...(m.react ? { react: m.react } : {}) })),
      character: { name: fresh.name, about: firstSentences(fillNames(fresh.text, S.char.name, fresh.name), 4), note: fresh.note ? fillNames(fresh.note, S.char.name, fresh.name) : '',
        speech: fresh.speech ? fillNames(fresh.speech, S.char.name, fresh.name).slice(0, 600) : '', ...(hasPersona(fresh) ? { depth: personaText(fresh) } : {}), ...(desireOn(fresh) && bondLine(fresh, { full: true }) ? { bond: bondLine(fresh, { full: true }) } : {}),
        age: fresh.age || '', ...(ownStyle(fresh) ? { textStyle: ownStyle(fresh) } : fresh.textStyle && fresh.textStyleV === 2 ? { textStyleWas: fresh.textStyle } : {}),
        ...(fresh.textMood && narratorCount() - (fresh.textMood.n ?? 0) <= 8 ? { mood: fresh.textMood.t } : {}),
        feelings: Object.entries(npcStats(fresh) || {}).filter(([, v]) => v >= 7 || v <= 2).map(([k, v]) => `${v >= 7 ? 'high' : 'little'} ${k.replace(/_/g, ' ')}`).join(', '),
        lately: (fresh.offlog || []).slice(-2).map((x) => fillNames(x.did, S.char.name, fresh.name)).join('; '),
        where: fresh.present ? 'right here with them' : (fresh.agenda || ''),
        stats: npcStats(fresh) || {}, ...(S.traits.length && fresh.traits ? { traits: npcTraits(fresh) } : {}),
        ...(spicy() && isAdult(fresh) && youAdult() ? { turnOns: fresh.turnOns || '', turnOffs: fresh.turnOffs || '', limits: fresh.limits || '' } : {}),
        moments: (fresh.moments || []).slice(-10).map((m) => fillNames(m.text, S.char.name, fresh.name)) } };
}
// their replies land one by one, like real texts; then any photo/voice, a remembered moment and a nudge to how they feel
// Their side of the conversation, paced like a real person: your message is Delivered, then Read, then they start
// typing; each bubble takes about as long to type as it is long, with small pauses between. How soon they answer comes
// from their personality and mood (instant … busy … left on read). Then what it changed: how they feel about you, and
// your own traits — shown as a small line in the thread.
const WAIT_MS = { instant: [150, 450], quick: [350, 950], slow: [1400, 3200], busy: [3500, 7000], ignore: [0, 0] };
const someWait = () => { const r = Math.random(); return r < 0.45 ? 'instant' : r < 0.9 ? 'quick' : 'slow'; };
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const between = ([a, b]) => a + Math.random() * (b - a);
let phoneBannerTimer = null;
function showPhoneBanner(name, preview) {
  let el = document.getElementById('phonebanner');
  el?.remove(); clearTimeout(phoneBannerTimer);
  const first = String(name || '').split(/\s+/)[0];
  el = h('button', { id: 'phonebanner', class: 'phonebanner', role: 'status', 'aria-label': `Message from ${name}: ${preview}. Tap to open.`,
    onclick: () => { el.remove(); clearTimeout(phoneBannerTimer); openPhone(name); } },
    face(name, 'avatar'),
    h('span', { class: 'pbbody' },
      h('span', { class: 'pbhead' }, h('strong', {}, first), h('span', { class: 'muted small' }, 'now')),
      h('span', { class: 'pbtext' }, cut(String(preview || ''), 90))));
  let y0 = null;
  el.addEventListener('touchstart', (ev) => { y0 = ev.touches[0]?.clientY ?? null; }, { passive: true });
  el.addEventListener('touchmove', (ev) => { if (y0 != null && (ev.touches[0]?.clientY ?? y0) - y0 < -28) { y0 = null; clearTimeout(phoneBannerTimer); el.classList.remove('show'); setTimeout(() => el.remove(), 220); } }, { passive: true });
  document.body.append(el);
  requestAnimationFrame(() => el.classList.add('show'));
  phoneBannerTimer = setTimeout(() => { el.classList.remove('show'); setTimeout(() => el.remove(), 260); }, 5500);
}
async function receiveTexts(e, j, n) {
  const charId = S.char.id, age = phoneAge, here = () => S.char?.id === charId && age === phoneAge; // rewound, or you may have opened another story by the time they answer
  const isOpen = () => here() && S.sheet?.type === 'phone' && S.sheet.with === e.name;
  const setSh = (patch) => { if (isOpen()) { Object.assign(S.sheet, patch); draw(); scrollThread(); } };
  const add = async (item) => {
    const cur = here() && npcs().find((x) => x.name === e.name); if (!cur) return;
    const { id, ...rest } = cur;
    await persistLore({ id, ...rest, texts: [...(cur.texts || []), item].slice(-80), ...(isOpen() ? { textsRead: item.t + 1 } : {}) });
  };
  // the way they text, decided once and kept
  // and the feeling behind this one, which the next one starts from
  if (j.style || j.mood) { const cur = npcs().find((x) => x.name === e.name); if (cur) { const { id, ...rest } = cur; await persistLore({ id, ...rest, ...(j.style ? { textStyle: j.style, textStyleV: 3 } : {}), ...(j.mood ? { textMood: { t: j.mood, n } } : {}) }).catch(() => {}); } }
  const wait = j.wait || someWait();
  const anything = j.replies.length || j.photo || j.voice;
  if (!j.initiated) {
    setSh({ status: 'delivered' });
    await sleep(wait === 'instant' ? 220 : between([300, 700]));
    setSh({ status: 'read' });
    await sleep(Math.min(900, (j.reading || 0) * 8));
  }
  if (j.react && !j.initiated) { // a tapback on your last message
    await sleep(between([250, 650])); if (!here()) return;
    const cur = npcs().find((x) => x.name === e.name);
    const mine = (cur?.texts || []).filter((m) => m.from === 'you').at(-1);
    if (mine) { const { id, ...rest } = cur; await persistLore({ id, ...rest, texts: cur.texts.map((m) => (m === mine ? { ...m, react: j.react } : m)) }); setSh({}); draw(); }
    if (!isOpen()) showPhoneBanner(e.name, `Reacted ${j.react} to your message`);
  }
  if (anything || j.unsent) await sleep(between(WAIT_MS[wait] || WAIT_MS.quick));
  if (!here()) return;
  if (j.hesitate && (anything || j.unsent)) { // typing… stops… starts again
    setSh({ typing: true, status: null }); await sleep(between([800, 1500]));
    setSh({ typing: false }); await sleep(between([650, 1200]));
  }
  if (j.unsent) { // they wrote something, then took it back — you only see that they did
    setSh({ typing: true, status: null }); await sleep(between([900, 1700]));
    await add({ from: 'them', unsent: j.unsent, text: '', t: Date.now(), n });
    setSh({ typing: false }); draw(); scrollThread();
    if (!isOpen()) showPhoneBanner(e.name, 'Unsent a message');
    await sleep(between([500, 1000]));
  }
  // you wrote again while they were typing: they stop there and answer that instead
  const cutIn = () => (npcs().find((x) => x.name === e.name)?.texts || []).some((m) => m.from === 'you' && m.seen === false);
  let cutOff = false;
  for (const [i, r] of j.replies.entries()) {
    if (i && cutIn()) { j.voice = ''; cutOff = true; break; }
    setSh({ typing: true, status: null });
    await sleep(Math.max(350, Math.min(2200, 200 + r.length * 24)) * (0.8 + Math.random() * 0.4));
    if (!here()) return;
    await add({ from: 'them', text: r, t: Date.now(), n });
    if (!isOpen()) showPhoneBanner(e.name, r);
    setSh({ typing: false }); draw(); scrollThread();
    await sleep(Math.random() < 0.2 ? between([700, 1400]) : between([180, 500]));
  }
  if (!here()) return;
  if (j.voice && j.replies.length && cutIn()) { j.voice = ''; cutOff = true; }
  if (j.voice || j.photo) {
    setSh({ typing: true });
    await sleep(between([700, 1400]));
    const item = j.voice ? { from: 'them', voice: j.voice, t: Date.now(), n } : { from: 'them', photo: j.photo, t: Date.now(), n, pending: true };
    await add(item);
    if (!isOpen()) showPhoneBanner(e.name, j.voice ? 'Sent a voice message' : 'Sent a photo');
    setSh({ typing: false }); draw(); scrollThread();
    if (j.photo) paintTextPhoto(e.name, item.t, j.photo); // in the background; the bubble shows "sending a photo…"
    if (j.voice) prepareVoice(j.voice, e.name);
  }
  if (!here()) return;
  if (!anything && !j.unsent && wait === 'ignore') setSh({ status: 'read' }); // left on read
  if (!j.initiated && j.replies.length + (j.photo || j.voice ? 1 : 0) && !j.shift && !j.moment && !j.plan) noteTexts(e, n, (j.answered || 1) + j.replies.length + (j.photo || j.voice ? 1 : 0)).catch(() => {}); // quietly, while the chat goes on
  else await applyTextNotes(e, j, n, add);
  draw(); scrollThread();
  return cutOff;
}
// what an exchange changed is worked out after it has landed, so the writing never waits for the bookkeeping
async function noteTexts(e, n, answered) {
  const charId = S.char.id, age = phoneAge, cur = npcs().find((x) => x.name === e.name); if (!cur) return;
  const newer = new Set((cur.texts || []).filter((m) => m.seen === false).map((m) => m.t)); // sent since: they belong to the next answer
  const body = textBody(cur, {}, newer); body.action = 'textnotes'; body.fresh = answered;
  const res = await aiFetch('/api/chapter', { method: 'POST', headers: authHeaders(), body: JSON.stringify(body) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || S.char?.id !== charId || age !== phoneAge) return;
  await applyTextNotes(e, j, n, async (item) => {
    const now = npcs().find((x) => x.name === e.name); if (!now) return;
    const { id, ...rest } = now, open = S.sheet?.type === 'phone' && S.sheet.with === e.name;
    await persistLore({ id, ...rest, texts: [...(now.texts || []), item].slice(-80), ...(open ? { textsRead: item.t + 1 } : {}) });
  });
  if (S.sheet?.type === 'phone') { draw(); scrollThread(); }
}
// a moment the story remembers, how they feel about you, and your own traits
async function applyTextNotes(e, j, n, add) {
  const changes = {};
  if (Object.keys(j.shift || {}).length) { // someone with no relationship stats yet gets the starting ones, so the chat can move them
    const cur = npcs().find((x) => x.name === e.name);
    if (cur && !cur.stats) { const { id, ...rest } = cur; await persistLore({ id, ...rest, stats: { ...DEFAULT_NPC_STATS } }).catch(() => {}); }
  }
  for (const [k, v] of Object.entries(j.shift || {})) changes[`${e.name} · ${k}`] = v;
  for (const [k, v] of Object.entries(j.you || {})) changes[k] = v;
  let applied = {};
  if (Object.keys(changes).length) applied = await applyTraitChanges(changes, +1).catch(() => ({}));
  if (j.moment) {
    const cur = npcs().find((x) => x.name === e.name);
    if (cur) { const { id, ...rest } = cur; await persistLore({ id, ...rest, moments: [...(cur.moments || []), { ch: (chronicle()?.chapters || []).length + 1, text: `📱 ${j.moment}`, src: 'text', n }].slice(-16) }).catch(() => {}); }
  }
  const first = e.name.split(/\s+/)[0];
  if (j.plan) await addPlan(e, j.plan, n, add).catch(() => {});
  const parts = Object.entries(applied).map(([k, v]) => `${k.includes(' · ') ? `${first} · ${k.split(' · ')[1].replace(/_/g, ' ')}` : `You · ${k}`} ${v > 0 ? '+' : ''}${v}`);
  if (parts.length) await add({ from: 'sys', text: parts.join('   '), t: Date.now(), n });
}
// You can send as many as you like, in a row or while they're typing. They pick up the phone when they pick it up, and
// answer everything you've sent since at once — or just read it, when there's nothing left to say.
const Chats = new Map(); // `${story}|${name}` → { timer, busy, due, grace }
async function sendText(pic = null) {
  const sh = S.sheet, e = npcs().find((x) => x.name === sh?.with);
  const text = (val('phonemsg') || '').trim(); if (!e || (!text && !pic)) return;
  if (pic && typeof pic.desc !== 'string') pic = null; // only a real picture, never a stray event
  const n = narratorCount(), mine = { from: 'you', text: cut(mend(text), 600), t: Date.now(), n, seen: false, ...(pic ? { photo: pic.desc.slice(0, 400), image: pic.image } : {}) };
  sh.status = 'sent'; sh.draft = ''; delete sh.newFrom; textDrafts.delete(draftKey(e.name));
  { const box = document.getElementById('phonemsg'); if (box) { box.value = ''; box.dispatchEvent(new Event('input')); } }
  try {
    const { id, ...rest } = e;
    const saving = persistLore({ id, ...rest, texts: [...(e.texts || []), mine].slice(-80), textsRead: Date.now() });
    draw(); scrollThread(true); // on screen straight away
    await saving;
  } catch (err) { return textFailed(e.name, 'save', err); }
  setTimeout(() => { if (S.sheet === sh && sh.status === 'sent') { sh.status = 'delivered'; draw(); } }, 700);
  answerSoon(e.name, pickUpIn(e, text));
}
// kept per chat, so it's still there when you come back to it
function textFailed(name, what, err) {
  console.error(err);
  const key = draftKey(name), c = Chats.get(key) || {}; Chats.set(key, c); c.failed = what;
  if (S.sheet?.type === 'phone' && S.sheet.with === name) { S.sheet.status = null; draw(); scrollThread(); }
  else if (S.char) { S.notice = `📱 ${name.split(/\s+/)[0]} didn’t get back to you — open the chat to try again.`; draw(); }
}
async function retryText(name) {
  const e = npcs().find((x) => x.name === name), c = Chats.get(draftKey(name)); if (!e || !c) return;
  c.failed = null; if (S.sheet?.with === name) S.sheet.status = 'sent'; draw(); scrollThread();
  try { await persistLore(e); } catch (err) { return textFailed(name, 'save', err); }
  if (S.sheet?.with === name) { S.sheet.status = 'delivered'; draw(); }
  answerSoon(name, 300, { sooner: true });
}
function pickUpIn(e, said = '') {
  const last = phoneThread(e).filter((m) => m.from === 'them').at(-1), st = npcStats(e) || {};
  return replyDelay({ pace: settings.textPace, here: !!e.present, live: !!last && Date.now() - last.t < 180000, urgent: /\b(?:help|emergency|hurry|asap|call me|right now)\b/i.test(said),
    keen: (st.affection ?? 0) >= 8 || (st.obsession_with_user ?? 0) >= 7, cool: (st.hostility ?? 0) >= 6 });
}
// wait: how long until they look. A second text doesn't restart the clock, it only gives you a moment to finish.
function answerSoon(name, wait = 1500, { sooner = false } = {}) {
  const key = `${S.char.id}|${name}`, c = Chats.get(key) || {}; Chats.set(key, c);
  const now = Date.now(), at = now + wait;
  c.due = !c.due || c.due < now ? at : sooner ? Math.min(c.due, at) : Math.max(c.due, now + Math.min(wait, 3500));
  clearTimeout(c.timer);
  c.timer = setTimeout(() => {
    if (c.busy) return; // they'll see it when they've finished this one
    // still typing? give you a moment, but not for ever
    const typing = S.sheet?.type === 'phone' && S.sheet.with === name && (val('phonemsg') || '').trim() && document.activeElement?.id === 'phonemsg';
    c.grace = typing ? (c.grace || 0) + 1 : 0;
    if (typing && c.grace < 10) { c.due = 0; return answerSoon(name, 1200); }
    c.due = 0; c.grace = 0; answerNow(name, key, c);
  }, Math.max(0, c.due - now));
}
// anyone who still owes you an answer gets to it now-ish
function hurryTexts(within = 12000) {
  if (!S.char || !S.key) return;
  for (const e of npcs()) if ((e.texts || []).some((m) => m.from === 'you' && m.seen === false)) answerSoon(e.name, 2000 + Math.random() * within, { sooner: true });
}
// a tapback and nothing more: what they'd tap depends on what you said and how they feel
function tapbackFor(e, said) {
  const st = npcStats(e) || {};
  if (/\b(?:lo+l|lmf?ao|ha(?:ha)+)\b|😂|🤣/i.test(said)) return '😂';
  return ((st.affection ?? 0) >= 7 || (st.attraction ?? 0) >= 7) && closing(said) === 'bye' ? '❤️' : '👍';
}
async function answerNow(name, key, c) {
  const charId = S.char?.id; if (!charId || !key.startsWith(charId)) return;
  const fresh = npcs().find((x) => x.name === name); if (!fresh) return;
  const mine = phoneThread(fresh).filter((m) => m.from === 'you' && m.seen === false); // everything they haven't looked at yet
  if (!mine.length) return;
  const age = phoneAge;
  c.busy = true; c.failed = null; const n = narratorCount(), pic = [...mine].reverse().find((m) => m.photo), words = mine.map((m) => m.text).filter(Boolean).join('\n');
  const upTo = mine.at(-1).t, open = () => S.char?.id === charId && S.sheet?.type === 'phone' && S.sheet.with === name;
  const seenNow = async (extra = {}) => { const cur = npcs().find((x) => x.name === name); if (cur) { const { id, ...rest } = cur; await persistLore({ id, ...rest, texts: (cur.texts || []).map((m) => (m.seen === false && m.t <= upTo ? { ...m, seen: true, ...(m.t === upTo ? extra : {}) } : m)) }); } };
  try {
    const theirs = phoneThread(fresh).filter((m) => m.from === 'them' && m.t < mine[0].t).at(-1);
    const plan = replyPlan({ said: words, photo: !!pic, theirs: theirs?.text || '', hostile: (npcStats(fresh)?.hostility ?? 0) >= 6 });
    if (plan === 'react') { // the chat is over for now: a tapback, and that's it
      await seenNow({ react: tapbackFor(fresh, words) });
      if (open()) S.sheet.status = null;
      if (theirs && closing(words) === 'ack') noteTexts(fresh, n, mine.length).catch(() => {}); // your "ok" may have settled something
      return;
    }
    const res = await aiFetch('/api/chapter', { method: 'POST', headers: authHeaders(), body: JSON.stringify(textBody(fresh, { message: words, ...(c.owed ? { owed: c.owed } : {}), ...(plan === 'bye' ? { ending: true } : {}), ...(pic ? { photo: pic.photo } : {}) }, new Set(mine.map((m) => m.t)))) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(j.error || `Error ${res.status}`);
    if (S.char?.id !== charId || age !== phoneAge) return;
    await seenNow(); // these have been read now, answered or not
    const cut = await receiveTexts(fresh, { ...j, reading: words.length, answered: mine.length }, n);
    c.owed = cut ? words.slice(-400) : ''; // you cut in before they'd finished: that part is still owed
  } catch (err) { if (S.char?.id === charId && age === phoneAge) textFailed(name, 'answer', err); }
  finally {
    c.busy = false; if (open()) S.sheet.typing = false; draw(); scrollThread();
    // you wrote again while they were answering
    const cur = S.char?.id === charId && age === phoneAge && npcs().find((x) => x.name === name);
    if (cur && phoneThread(cur).some((m) => m.seen === false && m.t > upTo)) answerSoon(name, settings.textPace === 'quick' ? 600 : between([3000, 9000]));
  }
}
// 🌙 Late-night texts: after 9 pm (your time), a character whose desire for you is up texts first — a "u up?", a callback,
// a tease, maybe a photo; bolder the higher their 🌡️ desire. At most one every 2 hours per story, only from someone
// who isn't with you and hasn't texted with you in the last 3 hours. Adults only, spicy on.
const isLate = (d = new Date()) => d.getHours() >= 21 || d.getHours() < 3;
const lateKey = () => `ff_late_${S.char?.id}`;
let lateBusy = false;
async function maybeLateText({ force = false } = {}) {
  if (lateBusy || !S.char || !S.key || !spicy() || !youAdult() || !settings.lateTexts) return;
  if (!force && (!isLate() || document.visibilityState !== 'visible' || S.busy || S.live)) return;
  const last = Number(localStorage.getItem(lateKey()) || 0);
  if (!force && Date.now() - last < 2 * 3600e3) return;
  const pool = npcs().filter((e) => isAdult(e) && !e.present && desireOf(e) >= 45 && !theirTurnTaken(e) && !phoneThread(e).some((m) => Date.now() - (m.t || 0) < 3 * 3600e3));
  if (!pool.length) return;
  let r = Math.random() * pool.reduce((a, e) => a + desireOf(e), 0), e = pool[0];
  for (const x of pool) { r -= desireOf(x); if (r <= 0) { e = x; break; } }
  lateBusy = true;
  try { localStorage.setItem(lateKey(), String(Date.now())); } catch {}
  const charId = S.char.id, n = narratorCount(), age = phoneAge;
  try {
    const when = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    const res = await aiFetch('/api/chapter', { method: 'POST', headers: authHeaders(), body: JSON.stringify(textBody(e, { initiate: true, when: `${when} at night`, desire: desireOf(e) })) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok || S.char?.id !== charId || age !== phoneAge) return;
    await receiveTexts(e, { ...j, initiated: true }, n);
  } catch {} finally { lateBusy = false; }
}
setInterval(() => maybeLateText().catch(() => {}), 12 * 60e3);
window.__ffLate = (o) => maybeLateText(o); // test hook
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') setTimeout(() => maybeLateText().catch(() => {}), 6000); });
// A photo a character sends you: painted from their description, in the place they are now.
async function paintTextPhoto(name, t, desc) {
  const setItem = async (patch) => {
    const cur = npcs().find((x) => x.name === name); if (!cur) return;
    const { id, ...rest } = cur;
    await persistLore({ id, ...rest, texts: (cur.texts || []).map((m) => (m.t === t && m.photo ? { ...m, ...patch } : m)) });
    draw(); scrollThread();
  };
  try {
    const e = npcs().find((x) => x.name === name);
    await ensureNpcLook(e, 'auto').catch(() => '');
    const selfie = /\bselfie|mirror|me\b/i.test(desc) || !/\b(view|sunset|sky|street|room|food|meal|screenshot|sign|note|letter)\b/i.test(desc);
    const { plan } = await imageApi({ action: 'plan', when: 'auto', text: '', character: heroInfo(), cast: castPayload([name]), only: [name],
      moment: `${name} takes a photo on their phone to send to ${S.char.name}: ${desc}${e?.present ? '' : ` (${name} is not with ${S.char.name} — somewhere of their own)`}` });
    if (selfie && plan.people?.length && !plan.camera) plan.camera = 'selfie, upper body, looking at viewer';
    const j = await imageApi({ action: 'render', kind: 'scene', plan, character: heroInfo(), cast: castPayload([name]) });
    explainSfw(j);
    const saved = await saveImage('scene', null, j.image);
    picSpots(saved?.id, j.characters, [], { plan: j.plan, seed: j.seed });
    await setItem({ image: saved.id, pending: false });
  } catch (err) { await setItem({ pending: false, failed: true }); S.notice = `📷 The photo didn’t come through: ${String(err.message || err).slice(0, 80)}`; draw(); }
}
// 📱 texts sent in the story ("you text Mindy…", "Mindy's reply lights up your screen") land in the phone thread too.
// You've already read them in the passage, so they don't count as unread.
async function syncStoryTexts(list) {
  const n = narratorCount();
  for (const [i, x] of list.entries()) {
    const e = npcs().find((l) => l.name === x.with); if (!e || isNarration(x.text, e.name)) continue; // the message itself, never the telling around it
    const norm = (t) => String(t || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    if ((e.texts || []).slice(-12).some((m) => m.from === x.from && norm(m.text) === norm(x.text))) continue; // already there (e.g. sent from the phone)
    const t = Date.now() + i;
    const { id, ...rest } = e;
    await persistLore({ id, ...rest, texts: [...(e.texts || []), { from: x.from, text: x.text, t, n, story: true }].slice(-80), textsRead: Math.max(e.textsRead || 0, t) });
  }
}
// make a character's clip ahead of time (same cache readAloud uses), quietly
function prepareVoice(text, who) {
  try {
    const engine = settings.ttsEngine; if (engine === 'device') return;
    const k = voiceKey(who), id = engine === 'kokoro' ? k.kokoro : k.seed;
    // the same pieces readAloud will ask for, so the cache matches
    for (const p of speechPlan([{ text, who }], (w) => JSON.stringify([w, id]), engine === 'kokoro' ? 320 : 900))
      (engine === 'kokoro' ? cachedVoice(['kokoro', id, tuneOf(who).speed, p.text], () => kokoroBlob(p.text, id, tuneOf(who).speed))
        : cachedVoice(['nai', id, p.text], () => fetchVoiceBlob(p.text, id))).catch(() => {});
  } catch {}
}
const voiceSecs = (t) => Math.max(2, Math.round(String(t).split(/\s+/).length / 2.6));
// the wave is drawn from the words, so every message has its own and keeps it
const voiceBars = (t) => { let x = 7; const n = Math.min(26, 12 + Math.round(voiceSecs(t) / 2)); return Array.from({ length: n }, (_, i) => { x = (x * 31 + String(t).charCodeAt((i * 7) % t.length)) % 9973; return 25 + (x % 76); }); };
const clockOf = (t) => {
  const d = new Date(t), day = (x) => new Date(x).setHours(0, 0, 0, 0), days = Math.round((day(Date.now()) - day(t)) / 864e5), at = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return days <= 0 ? at : days === 1 ? `Yesterday, ${at}` : `${d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })}, ${at}`;
};
function textBubble(m, e) {
  const first = e.name.split(/\s+/)[0], me = m.from === 'you', sh = S.sheet;
  if (m.from === 'sys') return h('div', { class: 'txtsys' }, m.text);
  if (m.unsent) return h('div', { class: 'txtunsent' }, `${first} unsent a message`);
  if (m.voice) {
    const on = speaking && sh?.playing === m.t;
    return h('div', { class: `txt them voicemsg${on ? ' on' : ''}` },
      h('button', { class: 'vplay', 'aria-label': on ? 'Stop' : `Play ${first}’s voice message`, onclick: () => { if (on) { sh.playing = null; stopReading(); } else { readAloud(m.voice, { only: e.name }); sh.playing = m.t; } draw(); } }, on ? '■' : '▶'),
      h('span', { class: 'vwave', 'aria-hidden': 'true' }, ...voiceBars(m.voice).map((v) => h('i', { style: `height:${v}%` }))),
      h('span', { class: 'vsecs' }, `${Math.floor(voiceSecs(m.voice) / 60)}:${String(voiceSecs(m.voice) % 60).padStart(2, '0')}`),
      fold(`voice${m.t}`, 'vtext', 'Read it', false, h('div', {}, m.voice)));
  }
  if (m.photo) {
    const img = m.image ? S.images.find((i) => i.id === m.image) : null;
    if (img && !img.url && !img.broken && !imageLoads.has(img.id)) ensureImage(img).then(() => { draw(); scrollThread(); }).catch(() => draw());
    return h('div', { class: `txt ${me ? 'me' : 'them'} photomsg${m.react ? ' reacted' : ''}` },
      img?.url ? h('img', { src: img.url, alt: m.photo, onload: stickThread, onclick: () => { S.lightbox = { url: img.url, caption: me ? `📷 You → ${first}` : `📷 ${first}` }; draw(); } })
        : h('div', { class: `photowait${m.pending || (img && !img.broken) ? ' coming' : ''}` }, icon('camera'), h('span', {}, m.pending ? 'Sending a photo…' : m.failed || img?.broken ? 'Photo didn’t load' : 'Photo')),
      m.text ? h('div', { class: 'pcap' }, me ? m.text : scrub(m.text)) : null,
      m.react ? h('span', { class: 'tapback', title: `${first} reacted` }, m.react) : null);
  }
  // tap a text to see when it was sent
  return h('div', { class: `txt ${me ? 'me' : 'them'}${m.story ? ' fromstory' : ''}${m.react ? ' reacted' : ''}`, onclick: () => { if (!sh || String(window.getSelection?.() || '')) return; sh.peek = sh.peek === m.t ? null : m.t; draw(); stickThread(); } },
    me ? m.text : scrub(m.text), m.react ? h('span', { class: 'tapback', title: `${first} reacted` }, m.react) : null);
}
// 📎 Sending a picture: take one of yourself (painted like your story's pictures), pick one from the story, or upload one.
// The character can't see pixels, so every picture goes with a short description of what's in it — that's what they react to.
const photoOk = (e) => spicy() && isAdult(e) && youAdult(); // revealing photos only between adults, with spicy on
function storyPicDesc(img) {
  const p = bubbleStore()[img.id]?.plan;
  return String(p?.summary || p?.moment || '').replace(/\s+/g, ' ').trim().slice(0, 300);
}
function pickablePics(e) {
  return S.images.filter((i) => i.kind !== 'portrait').slice().reverse().filter((i) => {
    const only = bubbleStore()[i.id]?.plan?.agreedFor; if (only && only !== e.name) return false; // they agreed to this photo going to one person
    if (photoOk(e)) return true;
    // for anyone else, only pictures known to be fully clothed
    const p = bubbleStore()[i.id]?.plan;
    return !!p && !p.sex && (p.people || []).every((x) => !x.dress || x.dress === 'dressed') && !revealing(storyPicDesc(i));
  }).slice(0, 30);
}
// 👀 What I see: a photo through your own eyes. You're behind the phone, so you're never in it; left empty, it's whatever
// is in front of you in the story right now. Everyone in it is fully clothed, unless spicy is on, you, whoever it's for and
// everyone in it are adults, AND they agreed to it in the story (the server checks all of that again).
const inFront = () => npcs().filter((l) => l.present);
const viewOk = (e, names) => photoOk(e) && names.length > 0 && names.every((n) => n !== S.char.name && isAdultName(n));
const viewNames = (at) => [...new Set([...(at.who || []), ...namedIn(String(at.desc || '')).map((l) => l.name)])];
const firsts = (names) => names.map((n) => n.split(/\s+/)[0]).join(' and ');
// where someone could have said yes: the latest passages, and your texts with them
const consentFacts = (names) => ({ story: S.messages.filter((m) => m.text).slice(-8).map((m) => ({ from: m.role === 'player' ? 'you' : 'story', text: fillNames(m.text, S.char.name).slice(-1800) })),
  texts: Object.fromEntries(npcs().filter((l) => names.includes(l.name)).map((l) => [l.name, phoneThread(l).filter((m) => m.from !== 'sys' && !m.unsent && (m.text || m.voice)).slice(-12).map((m) => ({ from: m.from, text: m.text || m.voice }))])),
  limits: Object.fromEntries(npcs().filter((l) => names.includes(l.name) && l.limits).map((l) => [l.name, l.limits])) });
async function takeView() {
  const sh = S.sheet, at = sh?.attach, e = npcs().find((x) => x.name === sh?.with); if (!at || !e || at.busy) return;
  const desc = String(at.desc || '').trim(), names = viewNames(at), ok = viewOk(e, names);
  if (!ok && revealing(desc)) { at.err = 'This photo has to stay fully clothed.'; return draw(); }
  at.busy = true; at.err = ''; at.note = ''; draw();
  try {
    const m = lastNarrator(), limit = ok ? { recipient: e.name } : { nsfw: false, spicy: false };
    await Promise.all(npcs().filter((l) => names.includes(l.name)).map((l) => ensureNpcLook(l).catch(() => '')));
    const { plan, agreed, held } = await imageApi({ action: 'plan', pov: true, ...limit, ...(ok ? { wish: desc, consent: consentFacts(names) } : {}), text: m?.text ? fillNames(m.text, S.char.name).slice(-1700) : '', character: heroInfo(), cast: castPayload(names), only: names, present: names,
      moment: desc ? `${S.char.name} holds up their phone and photographs what is in front of them: ${desc}` : `${S.char.name} holds up their phone and photographs what is in front of them as the passage ends${names.length ? `: ${names.join(', ')}` : ': the place itself, nobody in it'}` });
    if (!plan) { at.err = `${firsts(held || names)} ${(held || names).length > 1 ? 'haven’t' : 'hasn’t'} agreed in the story to a photo like this going to ${firsts([e.name])}. Ask them in the story first, or describe a clothed one.`; return; }
    if (held?.length) at.note = `Kept clothed: ${firsts(held)} ${held.length > 1 ? 'haven’t' : 'hasn’t'} agreed in the story to a photo like this going to ${firsts([e.name])}.`;
    const j = await imageApi({ action: 'render', kind: 'scene', pov: true, ...(agreed ? { ...limit, agreed } : { nsfw: false, spicy: false }), plan, character: heroInfo(), cast: castPayload(names), ...(await refsFor((plan.people || []).map((x) => x.name)).catch(() => ({}))) });
    const saved = await saveImage('scene', null, j.image);
    picSpots(saved?.id, j.characters, [], { plan: { ...(j.plan || plan), ...(agreed ? { agreedFor: e.name } : {}) }, seed: j.seed });
    const seen = desc || String(plan.summary || plan.natural || plan.moment || '').replace(/\bthe viewer's\b/gi, `${S.char.name}'s`).replace(/\bthe viewer\b/gi, S.char.name).replace(/\s+/g, ' ').trim();
    at.desc = seen.slice(0, 300);
    at.preview = { image: saved.id, url: saved.url, desc: at.desc };
  } catch (err) { at.err = `The picture didn’t come out: ${String(err.message || err).slice(0, 100)}`; }
  finally { at.busy = false; draw(); }
}
async function takePhoto() {
  const sh = S.sheet, at = sh?.attach, e = npcs().find((x) => x.name === sh?.with);
  const desc = String(at?.desc || '').trim(); if (!e || !desc || at.busy) return;
  if (!photoOk(e) && revealing(desc)) { at.err = `Pictures to ${e.name.split(/\s+/)[0]} stay fully clothed.`; return draw(); }
  at.busy = true; at.err = ''; draw();
  try {
    const selfie = !/\b(view|sunset|sky|street|food|meal|screenshot|sign|note|letter|my (cat|dog))\b/i.test(desc) || /\bselfie|mirror|me\b/i.test(desc);
    const safe = photoOk(e) ? {} : { nsfw: false, spicy: false };
    const { plan } = await imageApi({ action: 'plan', text: '', character: heroInfo(), cast: [], only: [S.char.name], ...safe,
      moment: `${S.char.name} takes a photo on their phone to send to ${e.name}: ${desc}${photoOk(e) ? '' : ' (fully clothed, nothing revealing)'}` });
    if (selfie && plan.people?.length && !plan.camera) plan.camera = 'selfie, upper body, looking at viewer';
    const j = await imageApi({ action: 'render', kind: 'scene', plan, character: heroInfo(), cast: [], ...safe });
    const saved = await saveImage('scene', null, j.image);
    picSpots(saved?.id, j.characters, [], { plan: j.plan || plan, seed: j.seed });
    at.preview = { image: saved.id, url: saved.url, desc };
  } catch (err) { at.err = `The picture didn’t come out: ${String(err.message || err).slice(0, 100)}`; }
  finally { at.busy = false; draw(); }
}
async function uploadPhoto(input) {
  const f = input.files?.[0], at = S.sheet?.attach; if (!f || !at) return;
  try {
    const url = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(f); });
    at.device = await toJpegDataUrl(url, 1024); at.err = '';
  } catch { at.err = 'That file isn’t a picture I can open.'; }
  input.value = ''; draw();
}
async function sendPhoto() {
  const sh = S.sheet, at = sh?.attach, e = npcs().find((x) => x.name === sh?.with); if (!at || !e) return;
  const desc = String(val('photodesc') || at.desc || '').trim(); at.desc = desc;
  if (!desc) { at.err = `Say what’s in it — ${e.name.split(/\s+/)[0]} reacts to that.`; return draw(); }
  if (!photoOk(e) && revealing(desc)) { at.err = `Pictures to ${e.name.split(/\s+/)[0]} stay fully clothed.`; return draw(); }
  try {
    let image = at.preview?.image || at.pick;
    const seen = at.mode === 'view' ? `taken by ${S.char.name}, showing what they see (${S.char.name} is not in it): ${desc}` : desc;
    if (at.mode === 'device') { at.busy = true; draw(); image = (await saveImage('scene', null, at.device)).id; }
    sh.attach = null; draw();
    await sendText({ desc: seen, image });
  } catch (err) { console.error(err); at.busy = false; at.err = `That picture couldn’t be sent: ${String(err.message || err).slice(0, 100)}`; sh.attach = at; draw(); }
}
// ✨ Animate: WaveSpeedAI brings a story picture to life. The picture is sent to WaveSpeed — the one place a picture leaves
// your encryption — and the finished clip is kept on this device, encrypted with your passphrase. From then on the clip
// plays in the story where the picture was: it starts from that very picture, plays, and melts back into it.
const animKey = () => `ff_anim_${S.session?.user?.id || 'me'}`;
const animIds = () => { try { return new Set(JSON.parse(localStorage.getItem(animKey()) || '[]')); } catch { return new Set(); } };
const hasAnim = (id) => animIds().has(id);
function markAnim(id, on) { const s = animIds(); s.delete(id); if (on) s.add(id); try { localStorage.setItem(animKey(), JSON.stringify([...s].slice(-300))); } catch {} }
const animJobs = {}; // picture id → { id, t, loop, sound } while WaveSpeed is working (also kept in localStorage, so it survives a reload)
const jobsKey = () => `ff_animjobs_${S.session?.user?.id || 'me'}`;
function saveJobs() { try { localStorage.setItem(jobsKey(), JSON.stringify(animJobs)); } catch {} }
async function storeAnim(id, blob, clip = {}) {
  const e = await encryptBytes(S.key, new Uint8Array(await blob.arrayBuffer()));
  await (await caches.open('ff-anim-v1')).put(`/__anim/${id}`, new Response(JSON.stringify({ mime: blob.type || 'video/mp4', ct: e.ct, iv: e.iv, clip }), { headers: { 'content-type': 'application/json' } }));
  markAnim(id, true); forgetClip(id);
}
async function loadAnim(id) {
  try {
    const hit = await (await caches.open('ff-anim-v1')).match(`/__anim/${id}`); if (!hit) { markAnim(id, false); return null; }
    const j = await hit.json(), blob = new Blob([await decryptBytes(S.key, j.ct, j.iv)], { type: j.mime || 'video/mp4' });
    blob.clip = j.clip || {}; // { loop, sound }
    return blob;
  } catch { return null; }
}
async function dropAnim(id) { try { await (await caches.open('ff-anim-v1')).delete(`/__anim/${id}`); } catch {} markAnim(id, false); forgetClip(id); }

// ---- clips playing inside the story ----
const clipUrls = new Map(), clipVer = {}; // picture id → { url, loop, sound }; how many times it was (re)made
const clipReady = async (id) => {
  if (!clipUrls.has(id)) {
    clipUrls.set(id, loadAnim(id).then((b) => (b ? { url: URL.createObjectURL(b), ...b.clip } : null)));
    for (const [old, job] of clipUrls) { // keep a dozen open; let go of the ones nobody is watching
      if (clipUrls.size <= 12) break;
      if (old === id || document.querySelector(`video[data-clip="${old}"][src]`)) continue;
      clipUrls.delete(old); job.then((c) => c && URL.revokeObjectURL(c.url));
    }
  }
  return clipUrls.get(id);
};
function forgetClip(id) { const job = clipUrls.get(id); clipUrls.delete(id); clipVer[id] = (clipVer[id] || 0) + 1; job?.then((c) => c && URL.revokeObjectURL(c.url)); }
function forgetClips() { for (const id of [...clipUrls.keys()]) forgetClip(id); clipDom.clear(); }
// each picture can be told to move or to hold still; otherwise it follows the setting (and the phone's "reduce motion")
const clipPrefs = () => { try { return JSON.parse(localStorage.getItem('ff_clipprefs') || '{}'); } catch { return {}; } };
const calmPhone = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const clipMoves = (id, prefs = clipPrefs()) => (prefs[id] ? prefs[id] === 'play' : settings.clips && !calmPhone());
function toggleClip(id) {
  const all = clipPrefs(), to = clipMoves(id, all) ? 'still' : 'play'; delete all[id]; all[id] = to;
  try { localStorage.setItem('ff_clipprefs', JSON.stringify(Object.fromEntries(Object.entries(all).slice(-200)))); } catch {}
  draw();
}
const clipState = (id, ids, prefs) => (ids.has(id) ? `${clipVer[id] || 0}${clipMoves(id, prefs) ? 'm' : 's'}` : 0);
async function playClip(v) {
  if (v.closest('.veiled') || (settings.vn && !v.classList.contains('vnpic'))) return; // one at a time: the novel view covers the page
  const c = await clipReady(v.dataset.clip); if (!c || !v.isConnected || v.want === false) return;
  if (v.src !== c.url) { v.src = c.url; v.loop = !!c.loop; v.sounds = !!c.sound; v.parentElement?.querySelector('.clipsound')?.classList.toggle('has', v.sounds); }
  v.play().catch(() => {});
}
function restClip(v) { v.muted = true; v.classList.remove('on'); v.pause(); if (v.hasAttribute('src')) { v.removeAttribute('src'); v.load(); } soundIcon(v); }
const clipWatch = 'IntersectionObserver' in window ? new IntersectionObserver((entries) => {
  for (const en of entries) { const v = en.target; v.want = en.isIntersecting && en.intersectionRatio >= 0.3; if (v.want) playClip(v); else if (!en.isIntersecting) restClip(v); else v.pause(); }
}, { threshold: [0, 0.3] }) : null;
function clipVideo(id, cls = '') {
  const v = document.createElement('video');
  v.className = `moving ${cls}`; v.dataset.clip = id; v.muted = true; v.playsInline = true; v.preload = 'auto';
  for (const a of ['muted', 'playsinline', 'webkit-playsinline', 'disablepictureinpicture']) v.setAttribute(a, '');
  v.setAttribute('aria-hidden', 'true');
  v.addEventListener('playing', () => v.classList.add('on'));
  // at the end it melts back into the picture it came from, holds a moment, and plays again — no hard jump
  v.addEventListener('timeupdate', () => { if (!v.loop && v.duration && v.duration - v.currentTime < 0.3) v.classList.remove('on'); });
  v.addEventListener('ended', () => { v.classList.remove('on'); setTimeout(() => { if (v.isConnected && v.want !== false && v.hasAttribute('src')) { v.currentTime = 0; v.play().catch(() => {}); } }, 1100); });
  return v;
}
function soundIcon(v) { const b = v.parentElement?.querySelector('.clipsound'); if (b) { b.replaceChildren(...iconify(v.muted ? '🔇' : '🔊')); b.setAttribute('aria-label', v.muted ? 'Turn the sound on' : 'Turn the sound off'); } }
function clipSound(v) {
  const on = v.muted;
  document.querySelectorAll('video.moving').forEach((x) => { if (x !== v && !x.muted) { x.muted = true; soundIcon(x); } });
  v.muted = !on; if (on) { v.currentTime = 0; v.play().catch(() => {}); } // hear it from the start
  soundIcon(v);
}
const clipSoundButton = (cls = '', muted = true) => h('button', { class: `clipsound ${cls}`, 'aria-label': 'Turn the sound on', onclick: (ev) => { ev.stopPropagation(); const v = ev.currentTarget.parentElement.querySelector('video.moving'); if (v) clipSound(v); } }, muted ? '🔇' : '🔊');
const clipDom = new Map(); // the newest passage is redrawn often: its clip carries on instead of starting over
function clipLayer(p) {
  if (!hasAnim(p.id) || !clipMoves(p.id)) return null;
  const key = `${p.id}:${clipVer[p.id] || 0}`;
  let hit = clipDom.get(p.id);
  if (hit?.key !== key) {
    if (hit) clipWatch?.unobserve(hit.nodes[0]);
    const v = clipVideo(p.id); hit = { key, nodes: [v, clipSoundButton()] }; clipDom.set(p.id, hit);
    if (clipWatch) clipWatch.observe(v); else setTimeout(() => playClip(v), 50);
  } else { const v = hit.nodes[0]; requestAnimationFrame(() => { if (v.isConnected && v.want && v.paused && !v.ended) v.src ? v.play().catch(() => {}) : playClip(v); }); }
  return hit.nodes;
}
// full size, with the usual video controls
function clipFull(L) {
  if (!L.el) {
    const v = L.el = document.createElement('video'); v.controls = true; v.playsInline = true; v.loop = true; v.setAttribute('playsinline', ''); v.poster = srcOf(L.url);
    clipReady(L.clip).then((c) => { if (c) { v.src = c.url; v.play().catch(() => { v.muted = true; v.play().catch(() => {}); }); } });
  }
  return L.el;
}
async function animApi(body) {
  let res;
  try { res = await fetch('/api/animate', { method: 'POST', headers: authHeaders(), body: JSON.stringify(body) }); }
  catch { throw new Error('Couldn’t reach the app’s server — check your connection and try again.'); }
  if (res.status === 404) throw new Error('The animate feature isn’t on the server yet — refresh the app (✨ Update ready → Refresh), or redeploy.');
  const j = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(j.error || `Animate error ${res.status}`); e.setup = !!j.setup; throw e; }
  return j;
}
// the spicy model only for a picture that's cleared for it: explicit pictures on, and everyone in it confirmed 18+
function animRacy(p) {
  const st = bubbleStore()[p.id] || {}, plan = st.plan;
  if (!spicy() || !spice().art || !youAdult()) return false;
  const names = [...new Set([...Object.keys(st.spots || {}), ...(plan?.people || []).map((x) => x.name).filter(Boolean)])];
  if (!names.length || !names.every((n) => isAdultName(n))) return false;
  return !!(plan?.sex || (plan?.people || []).some((x) => x.dress && x.dress !== 'dressed'));
}
// if the director can't be reached: the shot plan and the weather, in plain words
function motionIdea(m, p) {
  const plan = bubbleStore()[p.id]?.plan, t = String(m?.text || '').toLowerCase();
  const weather = /\b(rain\w*|storm\w*|drizzl\w*)\b/.test(t) ? ' Rain falls.' : /\bsnow\w*\b/.test(t) ? ' Snow drifts down.'
    : /\b(fire|campfire|candle\w*|torch\w*|fireplace)\b/.test(t) ? ' Firelight flickers.' : /\b(wind\w*|breeze)\b/.test(t) ? ' A breeze moves hair and clothes.' : '';
  return `${plan?.moment ? `${String(plan.moment).replace(/\s+/g, ' ').trim().replace(/[.\s]*$/, '')}. ` : ''}They breathe, blink and shift their weight; hair and cloth stir.${weather} Camera: slow push-in.`;
}
const SPICY_PRICE = { '480p': { 5: 0.15, 8: 0.24 }, '720p': { 5: 0.3, 8: 0.48 } };
const clipPrice = (sh) => (sh.racy ? SPICY_PRICE[sh.resolution]?.[sh.duration] : clipCost(sh.model, sh)) || 0;
const dressedPic = (p) => dressedPlan(bubbleStore()[p?.id]?.plan, { explicit: explicitPics() }); // WaveSpeed takes no nudity
const usd = (n) => `$${(Math.ceil(n * 100 - 1e-6) / 100).toFixed(2)}`;
const clipOpts = () => { try { return JSON.parse(localStorage.getItem('ff_clipopts') || '{}'); } catch { return {}; } };
const namesIn = (p) => { const st = bubbleStore()[p.id] || {}; return [...new Set([...(st.plan?.people || []).map((x) => x.name), ...Object.keys(st.spots || {})].filter(Boolean))]; };
function openAnimate(m, p, { wish = '' } = {}) {
  const racy = animRacy(p), o = clipOpts(), model = racy || !dressedPic(p) ? 'wan3' : clipModel(o.model), fit = racy ? null : fitClip(model, o);
  const sh = S.sheet = { type: 'animate', mid: m?.id, pid: p.id, prompt: '', wish, racy, state: animJobs[p.id] ? 'working' : 'idle',
    model, ...(fit || { duration: [5, 8].includes(o.duration) ? o.duration : 5, resolution: ['480p', '720p'].includes(o.resolution) ? o.resolution : '480p', sound: false, loop: false }), camera: 'auto' };
  if (hasAnim(p.id)) loadAnim(p.id).then((b) => { if (b && S.sheet === sh && sh.state === 'idle') { sh.blob = b; sh.url = URL.createObjectURL(b); sh.state = 'ready'; draw(); } });
  if (sh.state === 'idle') directShot(sh); else draw();
}
// the director reads the passage this picture belongs to and writes what happens in the clip
async function directShot(sh, { again = false } = {}) {
  const p = S.images.find((i) => i.id === sh.pid), i = S.messages.findIndex((x) => x.id === sh.mid), m = S.messages[i]; if (!p) return;
  const turn = sh.turn = (sh.turn || 0) + 1, mine = () => S.sheet === sh && sh.turn === turn;
  sh.directing = true; sh.dirErr = ''; draw();
  try {
    const plan = bubbleStore()[p.id]?.plan || { people: (namesIn(p).length ? namesIn(p) : [S.char.name, ...namedIn(m?.text || '').map((x) => x.name)]).map((name) => ({ name })) };
    const names = (plan.people || []).map((x) => x.name), before = S.messages.slice(0, Math.max(0, i)).filter((x) => x.role === 'narrator').at(-1)?.text || '';
    const look = names.includes(S.char.name) ? await ensureLook().catch(() => '') : '';
    const r = await imageApi({ action: 'motion', text: String(m?.text || '').slice(0, 4000), before: before.slice(-500), plan, character: heroInfo(), cast: castPayload(names.filter((n) => n !== S.char.name)),
      looks: look ? { [S.char.name]: look } : {}, seconds: sh.duration, sound: sh.sound, loop: sh.loop, camera: sh.camera, wish: sh.wish || '', last: again ? sh.prompt : '' });
    if (!mine()) return;
    sh.prompt = r.prompt; sh.title = r.title || ''; sh.touched = false;
  } catch (e) {
    if (!mine()) return;
    if (!sh.prompt) sh.prompt = motionIdea(m, p);
    sh.dirErr = `Couldn’t write it from the scene (${e.message}). Here’s a simple version — edit it, or tap New take.`;
  }
  sh.directing = false; draw();
}
async function checkAnimSetup() {
  const sh = S.sheet; if (!sh) return;
  sh.check = '⏳ Checking…'; draw();
  try {
    const r = await animApi({ action: 'check' });
    sh.check = r.ok ? `✅ WaveSpeed key works${r.balance != null ? ` — balance $${r.balance.toFixed(2)}` : ''}.${r.balance != null && r.balance < clipPrice(sh) ? ` This clip costs ${usd(clipPrice(sh))}: top up first.` : ''}` : `❌ ${r.error}`;
  } catch (e) { sh.check = `❌ ${e.message}`; }
  draw();
}
async function startAnimate() {
  const sh = S.sheet; if (!sh || sh.directing || sh.state === 'sending' || sh.state === 'working') return;
  const pic = S.images.find((i) => i.id === sh.pid); if (!pic?.url) return;
  sh.prompt = (val('animprompt') ?? sh.prompt ?? '').trim();
  sh.state = 'sending'; sh.err = ''; draw();
  try {
    // send a JPEG no bigger than the clip needs
    let image;
    try {
      const img = await loadImg(pic.url), k = Math.min(1, (sh.resolution === '1080p' ? 1536 : 1024) / Math.min(img.width, img.height), 2048 / Math.max(img.width, img.height)), c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      image = c.toDataURL('image/jpeg', 0.9);
    } catch (e) { throw new Error(`Couldn’t prepare the picture on this phone (${String(e?.message || e).slice(0, 80)}).`); }
    const { id, model } = await animApi({ action: 'start', image, prompt: sh.prompt, racy: sh.racy, adults: namesIn(pic).length > 0 && namesIn(pic).every(isAdultName),
      duration: sh.duration, resolution: sh.resolution, sound: sh.sound, loop: sh.loop, ...(sh.racy ? {} : { model: sh.model, dressed: dressedPic(pic) }) });
    const asked = !sh.racy && model === CLIP_MODELS[sh.model].path; // not when another one had to step in
    animJobs[sh.pid] = { id, t: Date.now(), charId: S.char.id, loop: sh.loop && asked, sound: sh.sound && asked }; saveJobs();
    if (S.sheet === sh) sh.state = 'working';
    draw(); watchAnim(sh.pid);
  } catch (err) { sh.state = 'idle'; sh.err = err.message; sh.setup = err.setup; draw(); }
}
// keep checking on a job in the background, even with the panel closed; when it's done, keep the clip and say so
async function watchAnim(pid) {
  const job = animJobs[pid]; if (!job || job.watching) return;
  job.watching = true;
  try {
    while (animJobs[pid] === job) {
      await new Promise((r) => setTimeout(r, 4000));
      if (Date.now() - job.t > 25 * 60 * 1000) throw new Error('WaveSpeed took too long — try again.');
      const r = await animApi({ action: 'poll', id: job.id }).catch((e) => ({ status: 'processing', blip: e }));
      if (r.status === 'failed') throw new Error(r.error || 'WaveSpeed couldn’t make this clip.');
      if (r.status !== 'completed' || !r.url) { const el = document.querySelector('.animwait span'); if (el) el.textContent = `${Math.round((Date.now() - job.t) / 1000)}s`; continue; }
      let blob;
      try { const res = await fetch(r.url); if (!res.ok) throw 0; blob = await res.blob(); }
      catch { // the link can't be read from the browser: fetch it through our server instead
        const res = await fetch('/api/animate', { method: 'POST', headers: authHeaders(), body: JSON.stringify({ action: 'fetch', url: r.url }) });
        if (!res.ok) throw new Error('The clip was made but couldn’t be downloaded.');
        blob = await res.blob();
      }
      if (!/video/.test(blob.type)) blob = new Blob([blob], { type: 'video/mp4' });
      if (animJobs[pid] !== job) return; // its story was deleted meanwhile
      await storeAnim(pid, blob, { loop: !!job.loop, sound: !!job.sound, job: job.id });
      delete animJobs[pid]; saveJobs();
      if (S.sheet?.type === 'animate' && S.sheet.pid === pid) { S.sheet.blob = blob; S.sheet.url = URL.createObjectURL(blob); S.sheet.state = 'ready'; }
      else { S.notice = '✨ Your scene is moving — the clip plays in the story now.'; }
      draw(); return;
    }
  } catch (err) {
    delete animJobs[pid]; saveJobs();
    if (S.sheet?.type === 'animate' && S.sheet.pid === pid) { S.sheet.state = 'idle'; S.sheet.err = err.message; } else S.error = `✨ ${err.message}`;
    draw();
  } finally { job.watching = false; }
}
function resumeAnimJobs() { // picks up jobs that were still running when the app was closed
  try { Object.assign(animJobs, JSON.parse(localStorage.getItem(jobsKey()) || '{}')); } catch {}
  for (const pid of Object.keys(animJobs)) { animJobs[pid].watching = false; watchAnim(pid); }
}
async function shareAnim(save = false) {
  const sh = S.sheet; if (!sh?.blob) return;
  const name = `${(S.char?.name || 'story').replace(/[^\w-]+/g, '-')}-animated.${/webm/.test(sh.blob.type) ? 'webm' : 'mp4'}`;
  const file = new File([sh.blob], name, { type: sh.blob.type || 'video/mp4' });
  if (!save && navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file], title: 'Animated scene' }); return; } catch (e) { if (e?.name === 'AbortError') return; } }
  const a = document.createElement('a'); a.href = sh.url; a.download = name; document.body.append(a); a.click(); a.remove();
}
function animateSheet() {
  const sh = S.sheet, pic = S.images.find((i) => i.id === sh.pid), busy = sh.state === 'sending' || sh.state === 'working', off = busy || sh.directing;
  // a new length, camera or ending changes what fits in the shot, so it's directed again — unless you wrote it yourself
  const set = (key, v) => {
    if (sh[key] === v) return;
    const was = [sh.duration, sh.sound, sh.loop].join();
    sh[key] = v; if (key === 'model') Object.assign(sh, fitClip(v, sh));
    if (key !== 'camera') { try { localStorage.setItem('ff_clipopts', JSON.stringify({ duration: sh.duration, resolution: sh.resolution, sound: sh.sound, loop: sh.loop, model: sh.racy ? clipOpts().model : sh.model })); } catch {} }
    if (key !== 'resolution' && !(key === 'model' && was === [sh.duration, sh.sound, sh.loop].join()) && !sh.touched) { clearTimeout(sh.soon); sh.directing = true; sh.soon = setTimeout(() => { if (S.sheet === sh) directShot(sh); }, 700); }
    draw();
  };
  const can = CLIP_MODELS[clipModel(sh.model)], free = !sh.racy && dressedPic(pic);
  const opt = (key, v, label) => h('button', { class: `chip${sh[key] === v ? ' on' : ''}`, disabled: busy, 'aria-pressed': String(sh[key] === v), onclick: () => set(key, v) }, label);
  const row = (label, ...chips) => h('div', { class: 'animrow' }, h('span', { class: 'muted small' }, label), h('div', { class: 'chips' }, ...chips));
  if (sh.url && !sh.player) { const v = sh.player = document.createElement('video'); v.controls = true; v.playsInline = true; v.setAttribute('playsinline', ''); v.loop = true; v.muted = true; v.autoplay = true; v.src = sh.url; }
  return sheet('✨ Animate this scene',
    h('div', { class: 'animstage' },
      sh.state === 'ready' && sh.url ? sh.player : pic?.url ? h('img', { src: pic.url, alt: '' }) : null,
      busy ? h('div', { class: 'animwait' }, '✨ ', sh.state === 'sending' ? 'Sending to WaveSpeed…' : 'Bringing it to life… ', sh.state === 'working' ? h('span', {}, '') : null) : null),
    sh.err ? h('p', { class: 'small err' }, sh.err) : null,
    sh.state === 'working' ? h('p', { class: 'muted small' }, 'Usually a minute or two. Close this and keep playing: the clip will start in the story by itself when it’s ready.') : null,
    sh.state === 'ready' ? h('div', { class: 'row animsave' },
      h('button', { onclick: () => shareAnim(true) }, '💾 Save'),
      navigator.canShare ? h('button', { class: 'ghost', onclick: () => shareAnim(false) }, '↗ Share') : null,
      h('button', { class: 'ghost small', 'aria-label': 'Delete this animation', onclick: async () => { await dropAnim(sh.pid); if (sh.url) URL.revokeObjectURL(sh.url); sh.url = sh.blob = sh.player = null; sh.state = 'idle'; if (!sh.prompt) directShot(sh); draw(); } }, '🗑')) : null,
    h('label', { class: 'small block animlabel' }, 'What happens in the clip (written from your scene)',
      h('div', { class: `animscript${sh.directing ? ' directing' : ''}` },
        h('textarea', { id: 'animprompt', rows: 6, maxlength: 1500, value: sh.directing && !sh.prompt ? '' : sh.prompt || '', disabled: off, placeholder: sh.directing ? 'Reading the scene…' : 'Who moves, how, and what the camera does',
          oninput: (e) => { sh.prompt = e.target.value; sh.touched = true; } }))),
    sh.dirErr ? h('p', { class: 'small err' }, sh.dirErr) : null,
    h('div', { class: 'row animwish' },
      h('input', { id: 'animwish', maxlength: 300, value: sh.wish || '', disabled: busy, placeholder: 'Want something else? e.g. she turns and smiles', 'aria-label': 'What should happen instead', oninput: (e) => { sh.wish = e.target.value; },
        onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); if (!off) directShot(sh, { again: true }); } } }),
      h('button', { class: 'ghost', disabled: off, onclick: () => { directShot(sh, { again: true }); } }, sh.directing ? 'Directing…' : '↻ New take')),
    h('label', { class: 'animrow' }, h('span', { class: 'muted small' }, 'Model'),
      h('select', { id: 'clipmodel', disabled: busy || !free, onchange: (e) => set('model', e.target.value) },
        ...(sh.racy ? [h('option', { value: 'wan3', selected: true }, 'Wan 2.2 Spicy')] : Object.entries(CLIP_MODELS).filter(([k]) => free || k === 'wan3').map(([k, m]) =>
          h('option', { value: k, selected: sh.model === k }, `${m.label} · ${usd(clipCost(k, { duration: 5, resolution: m.res[0], sound: true }))}+`))))),
    free ? null : h('p', { class: 'muted small' }, sh.racy ? 'WaveSpeed’s rules don’t allow nudity: a clip of a picture like this can be refused, and the other models aren’t offered for it.' : 'The other models are only for pictures where everyone is dressed (WaveSpeed’s rules).'),
    row('Camera', opt('camera', 'auto', 'Fits the scene'), opt('camera', 'still', 'Still'), opt('camera', 'push', 'Move in'), opt('camera', 'pull', 'Pull back'), opt('camera', 'orbit', 'Circle'), opt('camera', 'handheld', 'Handheld')),
    row('Length', ...(sh.racy ? [5, 8] : can.secs).map((n) => opt('duration', n, `${n} sec`))),
    row('Quality', ...(sh.racy ? ['480p', '720p'] : can.res).map((r) => opt('resolution', r, r))),
    sh.racy || can.sound !== true ? null : row('Sound', opt('sound', true, 'With sound'), opt('sound', false, 'Silent')),
    sh.racy || !can.loop ? null : row('Ending', opt('loop', false, 'Plays out'), opt('loop', true, 'Loops smoothly')),
    h('button', { class: 'full', disabled: off || !pic?.url, onclick: startAnimate }, busy ? '✨ Working…' : `${sh.state === 'ready' ? '↻ Animate again' : '✨ Animate'} · about ${usd(clipPrice(sh))}`),
    h('div', { class: 'row animcheck' }, h('button', { class: 'ghost small', onclick: checkAnimSetup }, '🔑 Check balance'), sh.check ? h('span', { class: 'small' }, sh.check) : null),
    h('p', { class: 'muted small' }, `${sh.racy ? '🔞 Adults-only model (everyone here is confirmed 18+): 5 or 8 seconds, no sound. ' : ''}WaveSpeedAI makes the clip and charges your WaveSpeed account. The picture is sent there to animate; the clip comes back and is kept on this phone, encrypted.`));
}
// ✦ Iris — the companion who rides along in your story and judges your choices. She's one fixed character (no setup):
// proud and encouraging when you do right, guilt-trips when you lie, cheat, break promises or hurt people, and a grade at
// each chapter's end. She never changes the story. Her notes live in their own (encrypted) record, never sent to the narrator.
const COMPANION_NAME = 'Iris';
const MOOD_FACE = { proud: '🥹', impressed: '🤩', amused: '😏', teasing: '😜', worried: '😟', disappointed: '😞', hurt: '💔', angry: '😠', shocked: '😳', neutral: '🙂' };
const SCORE_LABELS = [['kindness', 'Kindness'], ['honesty', 'Honesty'], ['loyalty', 'Loyalty'], ['courage', 'Courage']];
const freshCompanion = () => ({ scores: { kindness: 50, honesty: 50, loyalty: 50, courage: 50 }, log: [], last: 0, seen: 0 });
const companionEntry = () => S.lore.find((l) => l.companion);
function companionData() { const e = companionEntry(); return e?.data ? { ...freshCompanion(), ...e.data } : freshCompanion(); }
const companionUnread = () => { const d = companionData(); return d.log.length > (d.seen || 0); };
async function saveCompanion(data) {
  const e = companionEntry() || { name: '✦ Companion', kind: 'other', keys: [], enabled: false, companion: true, text: '' };
  await persistLore({ ...e, data: { ...data, log: data.log.slice(-40) } });
}
let companionBusy = false;
function companionPayload(kind, said, extra = {}) {
  const d = companionData(), you = S.char.name;
  const texts = npcs().flatMap((e) => cleanThread(e.texts || [], e.name).filter((t) => t.from !== 'sys' && !t.unsent).slice(-3).map((t) => ({ t: t.t || 0, line: `${t.from === 'you' ? `${you} → ${e.name}` : `${e.name} → ${you}`}: ${t.text || (t.photo ? `[photo: ${t.photo}]` : t.voice ? `[voice: ${t.voice}]` : '')}` })))
    .sort((a, b) => a.t - b.t).slice(-8).map((x) => x.line);
  return {
    action: 'companion', kind, said, protagonist: you, ...extra,
    recent: S.messages.filter((m) => (m.role === 'narrator' || m.role === 'player') && m.text).slice(-10).map((m) => ({ who: m.role === 'player' ? 'you' : 'story', text: m.text.slice(0, 700) })),
    decisions: S.decisions.filter((x) => x.summary && x.outcome !== 'continue').slice(-12).map((x) => `${x.summary}${x.d20 != null ? ` (dice: ${x.outcome})` : ''}`),
    chapters: (chronicle()?.chapters || []).slice(-3).map((c) => `${c.n}. ${c.title} — ${fillNames(c.summary || '', you)}`),
    moments: npcs().flatMap((e) => (e.moments || []).slice(-4).map((m) => `${e.name}: ${fillNames(m.text, you, e.name)}`)).slice(-16),
    people: npcs().filter((e) => npcStats(e)).slice(0, 10).map((e) => ({ name: e.name, present: !!e.present, stats: npcStats(e) })),
    texts, facts: storyFacts().slice(0, 10),
    history: d.log.slice(-6).map((x) => ({ mood: x.mood, line: x.line, you: x.you || '' })),
    scores: d.scores, adult: spicy() && youAdult(), avoid: avoidOpts(),
  };
}
async function companionSpeak(kind, said = '', extra = {}) {
  if (!settings.companion || !S.char || companionBusy) return null;
  const charId = S.char.id;
  companionBusy = true; draw();
  try {
    const res = await fetch('/api/chapter', { method: 'POST', headers: authHeaders(), body: JSON.stringify(companionPayload(kind, said, extra)) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(j.error || `Iris error ${res.status}`);
    if (S.char?.id !== charId) return null;
    const d = companionData();
    d.last = S.decisions.length;
    if (!j.speak) { await saveCompanion(d).catch(() => {}); return null; }
    for (const [k, v] of Object.entries(j.scores || {})) d.scores[k] = Math.max(0, Math.min(100, Math.round((d.scores[k] ?? 50) + v)));
    const entry = { t: Date.now(), kind, mood: j.mood, line: j.line, ...(j.about ? { about: j.about } : {}), ...(said ? { you: said.slice(0, 400) } : {}),
      ...(j.grade ? { grade: j.grade } : {}), ...(j.verdict ? { verdict: j.verdict } : {}), ...(extra.chapter ? { ch: extra.chapter } : {}), ...(Object.keys(j.scores || {}).length ? { delta: j.scores } : {}) };
    d.log.push(entry);
    const open = S.sheet?.type === 'companion';
    if (open) d.seen = d.log.length;
    await saveCompanion(d);
    if (!open) { S.irisPop = entry; clearTimeout(companionSpeak.t); companionSpeak.t = setTimeout(() => { if (S.irisPop === entry) { S.irisPop = null; draw(); } }, 14000); }
    return entry;
  } catch (e) {
    if (kind !== 'turn' && kind !== 'chapter') fail(e); // quiet when she was only checking in on her own
    return null;
  } finally { companionBusy = false; draw(); }
}
// after a turn: she speaks up after something big (a crucial roll, a big swing in how someone feels), or every few choices
function companionAfterTurn(mode, done) {
  if (!settings.companion) return;
  const since = S.decisions.length - (companionData().last || 0);
  const big = mode === 'roll' || Object.values(done?.npcChanges || {}).some((st) => Object.values(st || {}).some((v) => Math.abs(Number(v)) >= 2));
  if ((big && since >= 1) || since >= 5) setTimeout(() => companionSpeak('turn'), 2500);
}
function openCompanion() {
  S.irisPop = null; S.sheet = { type: 'companion', reply: '' };
  const d = companionData();
  if (d.log.length > (d.seen || 0)) { d.seen = d.log.length; saveCompanion(d).catch(() => {}); }
  draw();
}
const scoreTitle = (s) => {
  const avg = SCORE_LABELS.reduce((a, [k]) => a + (s[k] ?? 50), 0) / SCORE_LABELS.length;
  return avg >= 80 ? '😇 A genuinely good person' : avg >= 65 ? '🌟 Good egg' : avg >= 52 ? '🙂 Decent, mostly' : avg >= 42 ? '🤨 It’s complicated' : avg >= 28 ? '😬 Trouble' : '😈 Absolute menace';
};
function irisPopup() {
  const e = S.irisPop; if (!e || S.sheet) return null;
  return h('div', { class: 'irispop', role: 'status', onclick: () => openCompanion() },
    h('div', { class: 'irisface' }, MOOD_FACE[e.mood] || '✦'),
    h('div', { class: 'grow' },
      h('div', { class: 'irisline' }, h('strong', {}, `${COMPANION_NAME}${e.grade ? ` · ${e.grade}` : ''}: `), e.line)),
    h('button', { class: 'x', 'aria-label': 'Dismiss', onclick: (ev) => { ev.stopPropagation(); S.irisPop = null; draw(); } }, '×'));
}
function companionSheet() {
  const sh = S.sheet, d = companionData(), last = d.log.at(-1);
  const meters = SCORE_LABELS.map(([k, label]) => {
    const v = d.scores[k] ?? 50;
    return h('div', { class: 'irismeter' }, h('span', { class: 'small' }, label), h('div', { class: 'irisbar' }, h('i', { style: `width:${v}%`, class: v >= 60 ? 'good' : v <= 40 ? 'bad' : '' })), h('span', { class: 'small muted' }, String(v)));
  });
  const send = async () => {
    const said = (val('irisreply') || '').trim(); if (!said) return;
    sh.reply = ''; const el = document.getElementById('irisreply'); if (el) el.value = '';
    await companionSpeak('reply', said);
  };
  return sheet(`✦ ${COMPANION_NAME}`,
    h('div', { class: 'irishead' },
      h('div', { class: 'irisface big' }, companionBusy ? '…' : MOOD_FACE[last?.mood] || '✦'),
      h('div', { class: 'grow' },
        h('div', { class: 'irisline big' }, companionBusy ? 'Thinking about you…' : last ? last.line : 'I’ve been watching since page one. Do something interesting and I’ll tell you what I think. Or ask me.'),
        last?.about ? h('div', { class: 'small muted' }, `About: ${last.about}`) : null)),
    h('div', { class: 'irisreport' }, h('div', { class: 'small' }, h('strong', {}, scoreTitle(d.scores))), ...meters),
    h('div', { class: 'row irisactions' },
      h('button', { disabled: companionBusy, onclick: () => companionSpeak('ask') }, '🤔 What do you think of me?')),
    h('div', { class: 'row phonecompose iriscompose' },
      h('textarea', { id: 'irisreply', rows: 1, maxlength: 400, placeholder: 'Talk back to her…', value: sh.reply || '', disabled: companionBusy,
        oninput: (e) => { sh.reply = e.target.value; }, onkeydown: (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } } }),
      h('button', { disabled: companionBusy, 'aria-label': 'Send to Iris', onclick: send }, '➤')),
    d.log.length ? h('div', { class: 'irislog' }, h('div', { class: 'small muted' }, 'What she’s said'),
      ...d.log.slice().reverse().map((x) => h('div', { class: `irisitem${x.verdict ? ' verdict' : ''}` },
        x.you ? h('div', { class: 'small muted' }, h('span', {}, `You: “${x.you}”`)) : null,
        h('div', {}, h('span', { class: 'irisemo' }, MOOD_FACE[x.mood] || '✦'), ' ', x.grade ? h('span', { class: 'irisgrade' }, `Ch ${x.ch || ''} · ${x.grade}`) : null, ' ', x.line),
        x.verdict ? h('p', { class: 'small' }, x.verdict) : null,
        x.delta ? h('div', { class: 'small muted' }, Object.entries(x.delta).map(([k, v]) => `${v > 0 ? '▲' : '▼'} ${k} ${v > 0 ? '+' : ''}${v}`).join(' · ')) : null))) : null,
    h('p', { class: 'muted small' }, 'Iris never changes the story — she just has opinions. Turn her off in ⚙ Settings → ✦ Story & AI.'));
}
// 🎬 Make a video (from the bottom bar): pick any picture from the story, or describe a new idea — it's painted first,
// then opens in ✨ Animate with the idea as the motion, so you see the picture before anything is charged.
const msgOfPic = (pic) => S.messages.find((m) => m.id === pic.message_id) || lastNarrator() || null;
function openVideo() {
  const pics = S.images.filter((i) => i.kind !== 'portrait');
  S.sheet = { type: 'video', tab: pics.length ? 'pick' : 'idea', idea: '' };
  draw();
}
function videoSheet() {
  const sh = S.sheet;
  const pics = S.images.filter((i) => i.kind !== 'portrait').slice().reverse().slice(0, 60);
  const tab = (k, label) => h('button', { class: `chip pick${sh.tab === k ? ' on' : ''}`, onclick: () => { sh.idea = val('videoidea') ?? sh.idea; sh.tab = k; draw(); } }, label);
  const working = Object.keys(animJobs).length;
  return sheet('🎬 Make a video',
    h('div', { class: 'chips videotabs' }, tab('pick', `🖼 From a picture${pics.length ? ` (${pics.length})` : ''}`), tab('idea', '💡 New idea')),
    working ? h('p', { class: 'muted small' }, `⏳ ${working} video${working > 1 ? 's are' : ' is'} being made — you’ll get a note when ${working > 1 ? 'they’re' : 'it’s'} ready.`) : null,
    sh.tab === 'pick'
      ? (pics.length
        ? h('div', {},
          h('p', { class: 'muted small' }, 'Tap a picture to animate it. ▶ = already animated.'),
          h('div', { class: 'attachgrid videogrid' }, ...pics.map((i) => h('button', { class: `pickpic${i.broken ? ' broken' : ''}`, 'aria-label': hasAnim(i.id) ? 'Animated picture' : 'Animate this picture',
            onclick: () => { if (i.broken) return; const m = msgOfPic(i); if (!i.url) return ensureImage(i).then(() => openAnimate(m, i)).catch(() => {}); openAnimate(m, i); } },
            thumbOf(i), hasAnim(i.id) ? h('span', { class: 'picbadge' }, '▶') : animJobs[i.id] ? h('span', { class: 'picbadge' }, '⏳') : null))))
        : h('p', { class: 'muted' }, 'No pictures yet — try 💡 New idea.'))
      : h('div', { class: 'videoidea' },
        h('label', { class: 'small block animlabel' }, 'What happens in the video?',
          h('textarea', { id: 'videoidea', rows: 3, maxlength: 400, value: sh.idea || '', placeholder: 'e.g. Mindy dancing in the rain on the rooftop, laughing, spinning around' })),
        h('p', { class: 'muted small' }, 'First a picture is painted from your idea (about 20–40 seconds). You’ll see it before animating, so nothing is charged until you tap ✨ Animate.'),
        h('button', { class: 'full', disabled: !!S.painting, onclick: () => {
          const idea = (val('videoidea') || '').trim();
          if (!idea) { sh.idea = ''; return fail('Describe what happens first.'); }
          const m = lastNarrator() || null;
          S.sheet = null;
          quickPicture(m, idea, null, { after: (saved) => {
            openAnimate(m, saved, { wish: idea });
          } });
        } }, S.painting ? '🎨 Painting…' : '🎨 Paint it, then animate')));
}
// (the old 🎬 clip maker was removed: clear any clips it left on this device)
try { caches.delete('ff-clips-v1').catch(() => {}); for (const k of Object.keys(localStorage)) if (k.startsWith('ff_clips_')) localStorage.removeItem(k); } catch {}
// a grid thumbnail: shown at once if the picture is open, otherwise loaded in the background (2 at a time) and dropped
// straight into its <img> — no redraw, so taps and typing aren't interrupted while the grid fills in
const thumbQueue = []; let thumbBusy = 0;
function pumpThumbs() {
  while (thumbBusy < 2 && thumbQueue.length) {
    const [i, el] = thumbQueue.shift(); thumbBusy++;
    ensureImage(i).then((url) => { document.querySelectorAll(`img[data-thumb="${i.id}"]`).forEach((x) => { x.src = url; x.classList.add('in'); }); el.src = url; })
      .catch(() => { document.querySelectorAll(`img[data-thumb="${i.id}"]`).forEach((x) => x.parentElement?.classList.add('broken')); })
      .finally(() => { thumbBusy--; pumpThumbs(); });
  }
}
function thumbOf(i) {
  if (i.url) return h('img', { src: i.url, alt: '', class: 'in' });
  if (i.broken) return h('span', { class: 'muted small' }, '✕');
  const el = h('img', { alt: '', 'data-thumb': i.id });
  if (!thumbQueue.some(([x]) => x.id === i.id) && !imageLoads.has(i.id)) { thumbQueue.push([i, el]); setTimeout(pumpThumbs, 0); }
  else if (imageLoads.has(i.id)) imageLoads.get(i.id).then((url) => { el.src = url; el.classList.add('in'); }).catch(() => {});
  return el;
}
function attachPanel(e) {
  const sh = S.sheet, at = sh.attach, first = e.name.split(/\s+/)[0];
  const close = h('button', { class: 'x', 'aria-label': 'Close', onclick: () => { sh.attach = null; draw(); } }, '×');
  if (at.mode === 'menu') return h('div', { class: 'attach' }, h('div', { class: 'row' }, h('strong', { class: 'grow small athead' }, `Send ${first} a picture`), close),
    h('div', { class: 'attachopts' },
      h('button', { class: 'ghost', onclick: () => { sh.attach = { mode: 'take', desc: '' }; draw(); setTimeout(() => document.getElementById('photodesc')?.focus(), 40); } }, '📸 Take one of me'),
      h('button', { class: 'ghost', onclick: () => { sh.attach = { mode: 'view', desc: '', who: inFront().filter((l) => l.name !== e.name).slice(0, 3).map((l) => l.name) }; draw(); } }, '👀 What I see'),
      h('button', { class: 'ghost', disabled: !pickablePics(e).length, onclick: () => { sh.attach = { mode: 'story', desc: '' }; draw(); } }, '🖼 From the story'),
      h('label', { class: 'btn ghost filebtn' }, '📁 From my phone',
        h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: (ev) => { sh.attach = { mode: 'device', desc: '' }; uploadPhoto(ev.target); } }))));
  const descBox = (ph) => h('textarea', { id: 'photodesc', rows: at.mode === 'view' ? 3 : 2, maxlength: 400, value: at.desc || '', placeholder: ph,
    oninput: (ev) => { at.desc = ev.target.value; }, onchange: (ev) => { at.desc = ev.target.value; } });
  const err = at.err ? h('p', { class: 'small err' }, at.err) : null;
  const hint = photoOk(e) ? null : h('p', { class: 'muted small' }, `Pictures to ${first} stay fully clothed.`);
  const caption = h('p', { class: 'muted small' }, at.busy ? 'One moment…' : 'Add a caption below if you like, then send.'); // the box's own ➤ sends it
  const back = h('button', { class: 'ghost small', onclick: () => { sh.attach = { mode: 'menu' }; draw(); } }, '‹ Back');
  if (at.mode === 'take') {
    if (at.preview) return h('div', { class: 'attach' }, h('div', { class: 'row' }, h('strong', { class: 'grow small athead' }, '📸 Your picture'), close),
      h('img', { class: 'attachprev', onload: stickThread, src: at.preview.url, alt: at.preview.desc }), err, caption,
      h('div', { class: 'row' }, h('button', { class: 'ghost small', disabled: !!at.busy, onclick: () => { at.preview = null; takePhoto(); } }, at.busy ? '⏳ Taking…' : '↻ Take another')));
    return h('div', { class: 'attach' }, h('div', { class: 'row' }, back, h('strong', { class: 'grow small athead' }, '📸 What’s in the picture?'), close),
      descBox('e.g. a mirror selfie in my new red dress, wink'), hint, err,
      h('button', { disabled: !!at.busy, onclick: () => { at.desc = val('photodesc') || at.desc; if (!String(at.desc || '').trim()) { at.err = 'Say what’s in the picture first.'; return draw(); } takePhoto(); } }, at.busy ? '⏳ Taking the picture…' : '📸 Take it'));
  }
  if (at.mode === 'view') {
    if (at.preview) return h('div', { class: 'attach' }, h('div', { class: 'row' }, h('strong', { class: 'grow small athead' }, '👀 What you see'), close),
      h('img', { class: 'attachprev', onload: stickThread, src: at.preview.url, alt: at.preview.desc }),
      h('label', { class: 'small block animlabel' }, `What’s in it (what ${first} sees)`, descBox('')), at.note ? h('p', { class: 'muted small' }, at.note) : null, err, caption,
      h('div', { class: 'row' }, h('button', { class: 'ghost small', disabled: !!at.busy, onclick: () => { at.desc = val('photodesc') || at.desc; at.preview = null; takeView(); } }, at.busy ? '⏳ Taking…' : '↻ Take another')));
    const people = inFront(), flip = (n) => { at.desc = val('photodesc') ?? at.desc; at.who = at.who.includes(n) ? at.who.filter((x) => x !== n) : [...at.who, n].slice(-3); draw(); };
    return h('div', { class: 'attach' }, h('div', { class: 'row' }, back, h('strong', { class: 'grow small athead' }, '👀 A photo through your eyes'), close),
      people.length ? h('div', { class: 'small muted' }, 'Who’s in the shot') : null,
      people.length ? h('div', { class: 'chips' }, ...people.map((l) => h('button', { class: `chip pick${at.who.includes(l.name) ? ' on' : ''}`, 'aria-pressed': String(at.who.includes(l.name)), disabled: !!at.busy, onclick: () => flip(l.name) }, l.name.split(/\s+/)[0]))) : null,
      descBox('What are you looking at? e.g. the view from the roof at night. Leave empty for what’s in front of you now.'),
      h('p', { class: 'muted small' }, `You’re holding the phone, so you’re not in the picture. ${!viewNames(at).length ? 'Anyone you photograph stays fully clothed.' : viewOk(e, viewNames(at)) ? `It matches the scene if ${firsts(viewNames(at))} agreed in the story to a photo like this going to ${first}. Otherwise it stays fully clothed.` : 'Everyone in this photo stays fully clothed.'}`), err,
      h('button', { disabled: !!at.busy, onclick: () => { at.desc = (val('photodesc') ?? at.desc ?? '').trim(); takeView(); } }, at.busy ? '⏳ Taking the picture…' : '📸 Take it'));
  }
  if (at.mode === 'story') {
    const pics = pickablePics(e);
    return h('div', { class: 'attach' }, h('div', { class: 'row' }, back, h('strong', { class: 'grow small athead' }, '🖼 Pick a picture'), close),
      h('div', { class: 'attachgrid' }, ...pics.map((i) => h('button', { class: `pickpic${at.pick === i.id ? ' on' : ''}`, 'aria-label': 'Pick this picture',
        onclick: () => { if (i.broken) return; at.desc = val('photodesc') || at.desc; at.pick = i.id; if (!at.descEdited) at.desc = storyPicDesc(i); draw(); } }, thumbOf(i)))),
      hint, at.pick ? h('div', {}, h('label', { class: 'small block' }, 'What’s in it (what they’ll see)',
        h('textarea', { id: 'photodesc', rows: 2, maxlength: 400, value: at.desc || '', oninput: (ev) => { at.desc = ev.target.value; at.descEdited = true; } })), err, caption) : null);
  }
  // from your phone
  return h('div', { class: 'attach' }, h('div', { class: 'row' }, back, h('strong', { class: 'grow small athead' }, '📁 Your picture'), close),
    at.device ? h('img', { class: 'attachprev', onload: stickThread, src: at.device, alt: '' }) : h('p', { class: 'muted small' }, 'Opening…'),
    h('label', { class: 'small block' }, `What’s in it? ${first} can’t see the picture itself — they react to this.`, descBox('e.g. me at the beach at sunset, squinting into the sun')),
    hint, err, at.device ? caption : null);
}
// The chat follows its newest message, unless you've scrolled up to read: then it stays put and "↓" brings you back.
function stickThread() { const t = document.querySelector('.phonethread'); if (t && !S.sheet?.up) t.scrollTop = t.scrollHeight; }
function scrollThread(force = false) {
  if (force && S.sheet?.type === 'phone') { S.sheet.up = false; threadTouched = 0; showJump(); }
  stickThread(); requestAnimationFrame(stickThread); setTimeout(stickThread, 60);
}
function showJump() { document.querySelector('.threadwrap')?.classList.toggle('up', !!S.sheet?.up); }
let threadTouched = 0; const touchThread = () => { threadTouched = Date.now(); };
function onThreadScroll(ev) {
  const sh = S.sheet, t = ev.currentTarget; if (sh?.type !== 'phone' || !t.isConnected) return;
  const left = t.scrollHeight - t.scrollTop - t.clientHeight, was = !!sh.up, tall = t.clientHeight;
  if (sh.tall !== tall) { sh.tall = tall; if (!sh.up) return stickThread(); } // the room changed (keyboard, a panel), not your place
  if (left < 60) { sh.up = false; sh.upAt = 0; } else if (!sh.up && Date.now() - threadTouched < 2500) { sh.up = true; sh.upAt = Date.now(); } // you did that, not a redraw
  if (was !== !!sh.up) showJump();
}
const paceChoice = () => h('div', { class: 'pacebox' }, h('div', { class: 'muted small' }, 'How soon they text back'),
  segmented(settings.textPace, [['quick', 'Right away'], ['natural', 'Like real life'], ['slow', 'Takes a while']], (v) => { settings.textPace = v; draw(); }));
const closeConversation = () => { if (S.sheet?.playing) stopReading(); if (S.sheet?.type === 'phone') { S.sheet = { type: 'phone', with: null }; draw(); } };
const closePhone = () => { if (S.sheet?.playing) stopReading(); S.sheet = null; S.lightbox = null; draw(); };
const phoneScreen = (label, ...kids) => h('div', { class: 'overlay phone', onclick: (ev) => { if (ev.target.classList.contains('overlay')) closePhone(); } },
  h('div', { class: 'sheet phoneui', role: 'dialog', 'aria-label': label }, ...kids));
// Native swipe gestures:
//  - Inside a phone conversation: swipe right → close conversation (back to chat list); swipe down from top bar (or scrolled-to-top thread) → close phone.
//  - On the phone chat list: swipe right OR swipe down → close phone.
//  - On any bottom sheet (Hub, Character card, Chapter, Settings…): swipe down from the header → close sheet.
document.addEventListener('touchstart', (ev) => {
  if (ev.touches.length !== 1 || S.lightbox) return;
  const from = ev.target;
  if (from.closest('input, textarea, select, audio, video') || String(window.getSelection?.() || '')) return;
  const ui = from.closest?.('.phoneui');
  const sheetEl = !ui && from.closest?.('.sheet');
  if (!ui && !sheetEl) return;
  const t0 = ev.touches[0], x0 = t0.clientX, y0 = t0.clientY, at0 = Date.now();
  if (sheetEl) {
    const head = !!from.closest('.sheethead');
    if (!head && sheetEl.scrollTop > 2) return;
    let dy = 0, active = false;
    const put = (el, v, ease = false) => { if (!el) return; el.style.transition = ease ? 'transform .2s ease-out' : 'none'; el.style.transform = v; };
    const move = (e) => {
      if (e.touches.length > 1) return stop();
      const dx = e.touches[0].clientX - x0, y = e.touches[0].clientY - y0;
      if (!active) { if (Math.hypot(dx, y) < 12) return; if (y > Math.abs(dx) * 1.25 && (head || sheetEl.scrollTop <= 0)) active = true; else return stop(); }
      if (e.cancelable) e.preventDefault();
      dy = Math.max(0, y); put(document.querySelector('.sheet:not(.phoneui)'), `translateY(${dy}px)`);
    };
    const stop = () => { from.removeEventListener('touchmove', move); from.removeEventListener('touchend', end); from.removeEventListener('touchcancel', cancel); };
    const back = () => { const el = document.querySelector('.sheet:not(.phoneui)'); put(el, 'translateY(0)', true); setTimeout(() => { if (el) { el.style.transform = ''; el.style.transition = ''; } }, 220); };
    const cancel = () => { stop(); if (dy) back(); };
    const end = (e) => {
      stop(); if (!active) return;
      if (e.cancelable) e.preventDefault();
      const fast = dy / Math.max(1, Date.now() - at0) > 0.5 && dy > 40;
      if (dy < 100 && !fast) return back();
      const el = document.querySelector('.sheet:not(.phoneui)');
      document.activeElement?.blur?.();
      if (matchMedia('(prefers-reduced-motion: reduce)').matches || !el) { S.sheet = null; S.lightbox = null; return draw(); }
      put(el, `translateY(${innerHeight}px)`, true); setTimeout(() => { S.sheet = null; S.lightbox = null; draw(); }, 180);
    };
    from.addEventListener('touchmove', move, { passive: false }); from.addEventListener('touchend', end, { passive: false }); from.addEventListener('touchcancel', cancel);
    return;
  }
  const inConvo = !!(S.sheet?.type === 'phone' && S.sheet.with);
  const bar = !!from.closest('.phonehead');
  const scroller = ui.querySelector(inConvo ? '.phonethread' : '.phonelist');
  const atTop = !scroller || scroller.scrollTop <= 2;
  for (let el = from; el && el !== ui; el = el.parentElement) if (el.scrollWidth > el.clientWidth + 4 && /auto|scroll/.test(getComputedStyle(el).overflowX) && !el.classList.contains('phonethread') && !el.classList.contains('phonelist')) return;
  let way = '', d = 0; const now = () => document.querySelector('.phoneui');
  const put = (el, v, ease = false) => { if (!el) return; el.style.transition = ease ? 'transform .2s ease-out' : 'none'; el.style.transform = v; };
  const pos = (v) => (way === 'down' ? `translateY(${v}px)` : `translateX(${v}px)`);
  const move = (e) => {
    const t = e.touches[0], dx = t.clientX - x0, dy = t.clientY - y0;
    if (e.touches.length > 1) return stop();
    if (!way) {
      if (Math.hypot(dx, dy) < 12) return;
      way = (bar || atTop) && dy > Math.abs(dx) * 1.25 ? 'down' : dx > Math.abs(dy) * 1.5 ? 'right' : 'no';
      if (way === 'no') return stop();
    }
    if (e.cancelable) e.preventDefault();
    d = Math.max(0, way === 'down' ? dy : dx); put(now(), pos(d));
  };
  const stop = () => { from.removeEventListener('touchmove', move); from.removeEventListener('touchend', end); from.removeEventListener('touchcancel', cancel); };
  const back = () => { const el = now(); put(el, pos(0), true); setTimeout(() => { if (el) { el.style.transform = ''; el.style.transition = ''; } }, 220); };
  const cancel = () => { stop(); if (d) back(); };
  const end = (e) => {
    stop(); if (way !== 'down' && way !== 'right') return;
    if (e.cancelable) e.preventDefault();
    const fast = d / Math.max(1, Date.now() - at0) > 0.45 && d > 36;
    if (d < 95 && !fast) return back();
    const el = now(), calm = matchMedia('(prefers-reduced-motion: reduce)').matches; document.activeElement?.blur?.();
    const finish = () => {
      if (S.sheet?.type !== 'phone') return;
      if (way === 'right' && inConvo) closeConversation();
      else closePhone();
    };
    if (calm || !el) return finish();
    put(el, pos(way === 'down' ? innerHeight : innerWidth), true);
    setTimeout(() => { if (el) { el.style.transform = ''; el.style.transition = ''; } finish(); }, 185);
  };
  from.addEventListener('touchmove', move, { passive: false }); from.addEventListener('touchend', end, { passive: false }); from.addEventListener('touchcancel', cancel);
}, { passive: true });
const closeBtn = () => h('button', { class: 'pbtn', 'aria-label': 'Close the phone', onclick: closePhone }, icon('x'));
function phoneList() {
  const sh = S.sheet || {};
  const people = npcs().map((x) => { const t = phoneThread(x).filter((m) => m.from !== 'sys'); return { x, last: t.at(-1), unread: phoneUnread(x) }; });
  const chats = people.filter((p) => p.last).sort((a, b) => (b.last.t || 0) - (a.last.t || 0)), others = people.filter((p) => !p.last).sort((a, b) => (b.x.present ? 1 : 0) - (a.x.present ? 1 : 0));
  const updates = [...inbox()].reverse();
  const hasUpdates = updates.length > 0;
  const view = sh.tab === 'updates' && hasUpdates ? 'updates' : 'chats';
  const said = ({ x, last }) => {
    if (textDrafts.get(draftKey(x.name))?.trim()) return ['Draft: ', textDrafts.get(draftKey(x.name))];
    if (Chats.get(draftKey(x.name))?.failed && last.from === 'you' && last.seen === false) return ['Not answered — tap to try again', ''];
    if (last.unsent) return ['Unsent a message', ''];
    return [last.from === 'you' ? 'You: ' : '', last.voice ? 'Voice message' : last.photo ? (last.text ? `Photo · ${last.text}` : 'Photo') : last.from === 'you' ? last.text : scrub(last.text)];
  };
  const row = (p) => {
    const { x, last, unread } = p, when = last?.t ? ago(last.t).replace(/ ago$/, '').replace('just now', 'now') : '';
    return h('button', { class: `contact${unread ? ' unread' : ''}`, onclick: () => openPhone(x.name) },
      h('span', { class: `pface${x.present ? ' here' : ''}` }, face(x.name)),
      h('span', { class: 'cmid' },
        h('span', { class: 'cname' }, h('strong', {}, x.name)),
        h('span', { class: 'clast' }, ...(last ? said(p) : [x.present ? 'In the scene with you' : 'Start a conversation']).filter(Boolean).map((t) => h('span', {}, t)))),
      h('span', { class: 'cend' }, when ? h('span', { class: 'cwhen' }, when) : null, unread ? h('span', { class: 'badge', 'aria-label': `${unread} new` }, String(unread)) : null));
  };
  return phoneScreen('Messages',
    h('div', { class: 'phonehead' }, h('h2', { class: 'grow' }, 'Messages'), closeBtn()),
    hasUpdates ? h('div', { class: 'phonetabs' },
      segmented(view, [['chats', 'Chats'], ['updates', `Updates${unread() ? ` (${unread()})` : ''}`]], (v) => {
        S.sheet = { type: 'phone', with: null, tab: v };
        if (v === 'updates' && unread()) { const ch = chronicle(); persistLore({ ...ch, inbox: ch.inbox.map((m) => ({ ...m, read: true })) }).catch(() => {}); }
        draw();
      })) : null,
    h('div', { class: 'phonelist' },
      view === 'updates' ? [
        ...updates.map((m) => h('div', { class: `inmsg${m.read ? '' : ' new'}` },
          h('div', { class: 'row' }, h('strong', { class: 'grow' }, `${INBOX_ICON[m.kind] || '📱'} ${m.kind === 'rumor' ? `About ${m.from}` : m.kind === 'arrive' ? `${m.from} — on the way` : m.from}`), h('span', { class: 'muted small' }, m.kind)),
          h('p', {}, m.kind === 'text' || m.kind === 'call' ? `“${m.text}”` : m.text),
          (m.kind === 'text' || m.kind === 'call') && npcs().some((x) => x.name === m.from) ? h('button', { class: 'ghost small', onclick: () => openPhone(m.from) }, 'Reply') : null)),
        h('button', { class: 'ghost full', disabled: offBusy, onclick: () => runOffscreen({ force: true }) }, offBusy ? 'Updating…' : 'Check what others are up to'),
      ] : [
        people.length ? null : h('p', { class: 'muted center phoneempty' }, 'No one to text yet. Characters appear here as you meet them.'),
        chats.length ? h('div', { class: 'contacts' }, ...chats.map(row)) : null,
        others.length ? [h('div', { class: 'phonelabel' }, chats.length ? 'Start a chat' : 'Who do you want to text?'), h('div', { class: 'contacts' }, ...others.map(row))] : null,
        people.length ? h('details', { class: 'phoneopts' }, h('summary', { class: 'muted small' }, 'Reply timing'), paceChoice()) : null,
      ]));
}
// what ➤ does right now: with a picture ready, it sends the picture (and your words as its caption)
const pictureReady = (at) => !!at && (at.mode === 'device' ? !!at.device : at.mode === 'story' ? !!at.pick : !!at.preview);
const sendNow = () => (pictureReady(S.sheet?.attach) ? (S.sheet.attach.busy ? null : sendPhoto()) : sendText());
function phoneSheet() {
  const sh = S.sheet, e = sh.with ? npcs().find((x) => x.name === sh.with) : null;
  if (!e) return phoneList();
  // Keep the chat looking like a real phone: hide RPG stat-change lines from bubbles (plans stay pinned above).
  const all = phoneThread(e), thread = all.filter((m) => m.from !== 'sys' || /^(?:📌|✓|✗)/u.test(m.text));
  const first = e.name.split(/\s+/)[0], lastSaid = thread.filter((m) => m.from !== 'sys').at(-1), chat = Chats.get(draftKey(e.name));
  const elsewhere = npcs().reduce((n, x) => n + (x === e ? 0 : phoneUnread(x)), 0), waiting = lastSaid?.from === 'you' && lastSaid.seen === false;
  const seen = sh.shown, fresh = (m) => seen && !seen.has(m.t); sh.shown = new Set(thread.map((m) => m.t));
  const plans = (e.plans || []).filter((p) => p.status === 'open');
  const unseen = sh.up && thread.some((m) => m.from === 'them' && m.t > (sh.upAt || 0));
  const has = !!(sh.draft || '').trim() || pictureReady(sh.attach);
  const rows = thread.flatMap((m, i) => {
    const b = textBubble(m, e), nx = thread[i + 1], pv = thread[i - 1], later = pv && (m.n ?? 0) > (pv.n ?? m.n ?? 0) && m.from !== 'sys';
    if (nx && nx.from === m.from && m.from !== 'sys' && !m.unsent && !nx.unsent && (nx.n ?? 0) === (m.n ?? 0) && sh.newFrom !== nx.t && sh.peek !== m.t) b.classList.add('more');
    if (fresh(m)) b.classList.add('fresh');
    return [later ? h('div', { class: 'txtlater' }, h('span', {}, m.at || 'Later')) : null, sh.newFrom && m.t === sh.newFrom ? h('div', { class: 'txtlater new' }, h('span', {}, 'New')) : null, b,
      sh.peek === m.t && m.t ? h('div', { class: `txttime${m.from === 'you' ? ' mine' : ''}` }, `${m.story ? 'Sent in the story · ' : ''}${clockOf(m.t)}`) : null];
  });
  return phoneScreen(`Messages with ${e.name}`,
    h('div', { class: 'phonehead' },
      h('button', { class: 'pbtn', 'aria-label': elsewhere ? `All chats, ${elsewhere} new` : 'All chats', onclick: closeConversation }, icon('left'), elsewhere ? h('i', { class: 'dotn' }, String(elsewhere)) : null),
      h('button', { class: 'pwho', 'aria-label': `${e.name}: open their card`, onclick: () => { if (sh.playing) stopReading(); openCard(e.name); } },
        h('span', { class: `pface${e.present ? ' here' : ''}` }, face(e.name)),
        h('span', { class: 'cmid' }, h('strong', {}, e.name), h('span', { class: 'psub' }, sh.typing ? 'typing…' : e.present ? 'Here with you' : 'Active'))),
      closeBtn()),
    plans.length ? h('div', { class: 'txtplans' }, ...plans.map((p) => h('div', { class: 'txtplan small' }, `📌 ${fillNames(p.what, S.char.name, e.name)}${p.when ? ` · ${p.when}` : ''}`))) : null,
    h('div', { class: `threadwrap${sh.up ? ' up' : ''}` },
      h('div', { class: 'phonethread', 'aria-label': `Chat with ${e.name}`, tabindex: '0', onscroll: onThreadScroll, onwheel: touchThread, ontouchmove: touchThread, onpointerdown: touchThread, onkeydown: touchThread },
        thread.length ? rows : h('div', { class: 'phoneempty' }, face(e.name), h('strong', {}, e.name), h('p', { class: 'muted small' }, `Say something to ${first}. Everything you text carries into the story.`)),
        waiting && chat?.failed && !sh.typing ? h('div', { class: 'txtstatus bad' }, chat.failed === 'save' ? 'Not sent. ' : `${first} didn’t get this. `, h('button', { class: 'linkish', onclick: () => retryText(e.name) }, 'Try again'))
          : lastSaid?.from === 'you' && !sh.typing && (sh.status || lastSaid.seen != null) ? h('div', { class: 'txtstatus' }, { sent: 'Sent', delivered: 'Delivered', read: 'Read' }[sh.status] || (lastSaid.seen ? 'Read' : 'Delivered')) : null,
        sh.typing ? h('div', { class: 'txt them typing', role: 'img', 'aria-label': `${first} is typing` }, h('span', {}), h('span', {}), h('span', {})) : null),
      h('button', { class: `tojump${unseen ? ' news' : ''}`, 'aria-label': unseen ? 'New message: go to it' : 'Go to the newest message', onclick: () => { scrollThread(true); draw(); } }, icon('left'), unseen ? h('span', {}, 'New message') : null)),
    h('div', { class: `phonefoot${has ? ' hastext' : ''}` },
      sh.attach ? attachPanel(e) : null,
      h('div', { class: 'phonecompose' },
        h('button', { class: `pbtn attachbtn${sh.attach ? ' on' : ''}`, 'aria-label': sh.attach ? 'Don’t send a picture' : 'Send a picture', 'aria-expanded': String(!!sh.attach), onclick: () => { sh.attach = sh.attach ? null : { mode: 'menu' }; draw(); scrollThread(); } }, icon(sh.attach ? 'x' : 'camera')),
        h('textarea', { id: 'phonemsg', rows: 1, value: sh.draft || '', placeholder: pictureReady(sh.attach) ? 'Add a caption…' : `Message ${first}…`, 'aria-label': `Text ${first}`, enterkeyhint: 'send', maxlength: 600,
          oninput: (ev) => { sh.draft = ev.target.value; const on = !!sh.draft.trim(); if (on) textDrafts.set(draftKey(e.name), sh.draft); else textDrafts.delete(draftKey(e.name));
            autosize(ev.target); ev.target.closest('.phonefoot')?.classList.toggle('hastext', on || pictureReady(sh.attach)); stickThread(); },
          onkeydown: (ev) => { if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) { ev.preventDefault(); sendNow(); } } }),
        h('button', { class: 'psend', onpointerdown: (ev) => { if (document.activeElement?.id === 'phonemsg') ev.preventDefault(); }, disabled: !!sh.attach?.busy, onclick: () => { sendNow(); }, 'aria-label': pictureReady(sh.attach) ? 'Send the picture' : 'Send text' }, icon('send')))));
}
function inboxSheet() {
  const list = [...inbox()].reverse();
  return sheet('📱 Messages & news',
    h('p', { class: 'muted small' }, 'While you’re elsewhere, the others keep living. Sometimes they reach out — the narrator knows what reached you.'),
    list.length ? null : h('p', { class: 'muted' }, 'Nothing yet.'),
    ...list.map((m) => h('div', { class: `inmsg${m.read ? '' : ' new'}` },
      h('div', { class: 'row' }, h('strong', { class: 'grow' }, `${INBOX_ICON[m.kind] || '📱'} ${m.kind === 'rumor' ? `About ${m.from}` : m.kind === 'arrive' ? `${m.from} — on the way` : m.from}`), h('span', { class: 'muted small' }, m.kind)),
      h('p', {}, m.kind === 'text' || m.kind === 'call' ? `“${m.text}”` : m.text),
      (m.kind === 'text' || m.kind === 'call') && npcs().some((x) => x.name === m.from) ? h('button', { class: 'ghost small', onclick: () => openPhone(m.from) }, m.kind === 'text' ? '↩ Text back' : '📱 Text back') : null)),
    h('label', { class: 'muted small block' }, h('input', { type: 'checkbox', checked: settingsOffscreen(), onchange: (e) => { try { localStorage.setItem('ff_offscreen', e.target.checked ? 'on' : 'off'); } catch {} draw(); } }),
      ' Let characters live their own lives while you’re elsewhere (every few passages)'),
    h('button', { class: 'ghost', disabled: offBusy, onclick: () => runOffscreen({ force: true }) }, offBusy ? '🌙 The world moves…' : '🌙 See what the others are up to now'),
    h('button', { class: 'big', onclick: () => { S.sheet = null; draw(); } }, 'Done'));
}
async function openInbox() {
  S.sheet = { type: 'inbox' }; draw();
  if (unread()) { const ch = chronicle(); await persistLore({ ...ch, inbox: ch.inbox.map((m) => ({ ...m, read: true })) }).catch(() => {}); }
}

// ---------- "Previously on…" ----------
// Coming back after a break (6+ hours since the last passage): a short recap of the story so far, where you are now and
// what's hanging, with the latest scene picture. Also on demand from the Chronicle.
async function recapNow({ manual = false } = {}) {
  if (!S.char || S.recap?.loading) return;
  const narr = S.messages.filter((m) => m.role === 'narrator' && m.text);
  if (narr.length < 2) { if (manual) { S.notice = 'Play a little first — there’s nothing to recap yet.'; draw(); } return; }
  const charId = S.char.id;
  S.recap = { loading: true }; draw();
  try {
    const ch = chronicle() || {}, st = sceneState() || {};
    const res = await aiFetch('/api/chapter', { method: 'POST', headers: authHeaders(), body: JSON.stringify({ action: 'recap', protagonist: S.char.name,
      chapters: (ch.chapters || []).map((c) => `${c.n}. ${c.title}: ${c.summary}`).join('\n'), goal: ch.plan?.goal || '',
      scene: [st.place && `at ${st.place}`, st.time, npcs().filter((e) => e.present).length ? `with ${npcs().filter((e) => e.present).map((e) => e.name).join(', ')}` : 'alone', ...(st.threads || [])].filter(Boolean).join('; '),
      recent: narr.slice(-4).map((m) => fillNames(m.text, S.char.name)).join('\n\n') }) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(j.error || `Error ${res.status}`);
    if (S.char?.id !== charId) return;
    const pic = [...S.images].reverse().find((i) => i.kind === 'scene');
    if (pic) await ensureImage(pic).catch(() => {});
    S.recap = { ...j, pic: pic?.id || null };
  } catch (e) { S.recap = null; if (manual) S.error = `Couldn’t write the recap: ${e.message}`; }
  draw();
}
function recapCard() {
  const r = S.recap; if (!r) return null;
  if (r.loading) return h('div', { class: 'card recap' }, h('h3', {}, '📜 Previously on…'), h('p', { class: 'muted small' }, 'Catching you up…'));
  const pic = r.pic ? S.images.find((i) => i.id === r.pic) : null;
  return h('div', { class: 'card recap' },
    h('div', { class: 'row' }, h('h3', { class: 'grow' }, '📜 Previously on…'), h('button', { class: 'ghost small', 'aria-label': 'Close the recap', onclick: () => { S.recap = null; draw(); } }, '✕')),
    pic?.url ? h('img', { class: 'recapimg', src: pic.url, alt: 'The last scene' }) : null,
    r.previously ? h('p', {}, r.previously) : null,
    r.now ? h('p', {}, h('strong', {}, 'Right now: '), r.now) : null,
    (r.hanging || []).length ? h('ul', { class: 'small' }, ...r.hanging.map((x) => h('li', {}, x))) : null);
}

// ---------- the author's note follows the characters in the scene ----------
// Built fresh every turn from who is in the scene: what they're like (their profile), their notable traits, and how they
// talk (their sample lines). It sits next to your own author's note, so as traits shift the direction shifts with them.
const castNoteOn = () => { try { return localStorage.getItem('ff_castnote') !== 'off'; } catch { return true; } };
const firstSentences = (t, n = 2) => (String(t || '').replace(/\s+/g, ' ').match(/[^.!?]+[.!?]+/g) || [String(t || '')]).slice(0, n).join(' ').trim().slice(0, 300);
function notableTraits(vals) {
  const desc = (n) => S.traits.find((t) => t.name === n)?.description?.replace(/\.$/, '') || '';
  const word = (v) => (v >= 18 ? 'exceptionally strong' : v >= 15 ? 'strong' : v >= 13 ? 'fairly strong' : v <= 3 ? 'almost no' : v <= 6 ? 'weak' : 'low');
  const list = Object.entries(vals).filter(([, v]) => v >= 13 || v <= 7).sort((a, b) => Math.abs(b[1] - 10) - Math.abs(a[1] - 10)).slice(0, 5);
  return list.map(([n, v]) => `${word(v)} ${n} (${v}${desc(n) ? ` — ${desc(n).toLowerCase()}` : ''})`).join('; ');
}
const FLIRTY = /\b(flirt\w*|romantic|teas\w*|heated|sultry|intimate|steamy|sexy|seductive|charged|tender|playful|horny|lustful|aroused|suggestive|sensual)\b/i;
const flirtyNow = () => FLIRTY.test(sceneState()?.mood || '') || !!S.moment;
function forwardness(e) {
  if (!spicy() || !isAdult(e) || !youAdult()) return '';
  const st = npcStats(e) || {}, pull = Math.max(Number(st.attraction) || 0, Number(st.affection) || 0);
  if (!flirtyNow() || pull < 5) return '';
  const tr = e.traits ? npcTraits(e) : {}, bold = ['Courage', 'Charisma', 'Confidence', 'Boldness'].some((k) => (tr[k] ?? 10) >= 13);
  const shy = ['Composure', 'Confidence', 'Courage'].some((k) => (tr[k] ?? 10) <= 7) || /\bshy|timid|reserved|awkward\b/i.test(e.text || '');
  const how = shy ? 'it slips out — a bold line, then a blush or a nervous laugh' : bold || pull >= 8 ? 'says it straight, with a look that means it' : 'teases and tests the waters';
  return ` In this flirty mood they're drawn to you (${pull >= 8 ? 'strongly' : 'clearly'}) and susceptible to saying provocative things — innuendo, bold compliments, dares, a suggestive remark — in their own voice: ${how}.`;
}
function castNote(extra = []) {
  if (!castNoteOn() || !S.char) return '';
  const names = new Set([...npcs().filter((e) => e.present).map((e) => e.name), ...extra.filter(Boolean)]);
  const first = new Set(extra.filter(Boolean)), people = npcs().filter((e) => names.has(e.name)).sort((a, b) => first.has(b.name) - first.has(a.name)).slice(0, 6);
  // everyone's whole personality when it fits; in a crowd, the last ones get the heart of theirs
  const write = (full) => people.map((e, i) => {
    const deep = hasPersona(e) ? `\n  ${personaText(e, { brief: i >= full })}` : '';
    const about = firstSentences(fillNames(e.text, S.char.name, e.name));
    const traits = S.traits.length && e.traits ? notableTraits(npcTraits(e)) : '';
    const voice = String(e.speech || '').split(/\n+/).map((x) => x.trim()).filter(Boolean).slice(0, 2).map((x) => fillNames(x, S.char.name, e.name)).join(' / ');
    const fw = forwardness(e);
    if (e.note) return `- ${e.name}: ${fillNames(e.note, S.char.name, e.name).replace(/\s*\n\s*/g, ' ')}${traits ? `\n  Their traits right now (these change over time): ${traits}.` : ''}${deep}${fw ? `\n ${fw}` : ''}`;
    return `- ${e.name}: ${about}${traits ? ` Traits that should show in what they say and do: ${traits}.` : ''}${voice ? ` How they talk: ${voice}` : ''}${deep}${fw}`;
  });
  let full = people.length, lines = write(full); while (full > 0 && lines.join('\n').length > 5400) lines = write(--full);
  const deep = people.some(hasPersona), nudge = deep && !S.moment ? personaNudge(people, narratorCount()) : '';
  const mine = S.traits.length ? notableTraits(Object.fromEntries(S.traits.map((t) => [t.name, t.value]))) : '';
  if (!lines.length && !mine) return '';
  return [lines.length ? `Play the characters in this scene true to who they are — their dialogue, word choice, rhythm and behaviour come from this:\n${lines.join('\n')}\nEach keeps a distinct voice; high and low traits shape how they act and speak (a cunning one deflects and hints, a shy one hesitates, a bold one interrupts).\nMake them feel like real people: they talk the way people actually talk (contractions, half-finished sentences, interrupting, changing the subject, slang that fits them), say less than they feel and let subtext carry it, react to exactly what was just said or done, have their own wants and moods that don't revolve around the protagonist, and are allowed to be petty, wrong, funny, rude or contradictory. No speeches, no explaining their feelings outright, no everyone-agrees-politely.${deep ? `\nNobody is one note. Play the side of them this moment calls for (relaxed, under pressure, hurt, with someone they trust), and when they have been the same way for a few passages, let another side through. What they want, fear and hide steers what they do; it is never stated, listed or explained, and a secret only comes out when the story has earned it.${nudge ? ` ${nudge}` : ''}` : ''}${flirtyNow() ? ' The mood right now is flirty: let the attraction show in what they say — the adults who are into the protagonist get bolder and more suggestive than they would otherwise.' : ''}` : '',
    mine ? `The protagonist (${S.char.name}): ${mine}. Let these colour how their actions come across and how others read them — never decide for them.` : ''].filter(Boolean).join('\n');
}

// ---------- 🧠 who they are underneath ----------
// Built from their traits and story: what they want, fear, hide, and how they are when relaxed, cornered, hurt or trusted.
const personaText = (e, o) => fillNames(personaNote(e.persona, o), S.char.name, e.name);
const depthBusy = new Set(), depthTried = new Map(); // by story and name
const depthKey = (e) => `${S.char?.id}|${e.name}`;
const traitGap = (e) => { const seen = e.persona?.seen || {}; return Object.entries(npcTraits(e)).map(([k, v]) => [k, k in seen ? v - seen[k] : 0]).filter(([, d]) => Math.abs(d) >= 3); };
async function buildPersona(e, { manual = false } = {}) {
  const key = depthKey(e), charId = S.char.id, name = e.name; if (depthBusy.has(key)) return false;
  depthBusy.add(key); if (manual) draw();
  try {
    if (S.traits.length && unrated(e)) { while (rating) await sleep(300); await rateNpcTraits([npcs().find((x) => x.name === name) || e], { later: !manual }); }
    if (S.char?.id !== charId) return false;
    const cur = npcs().find((x) => x.name === name); if (!cur) return false;
    const mine = cur.persona?.mine || [], firstName = name.split(/\s+/)[0], ch = chronicle(), tr = npcTraits(cur);
    const res = await aiFetch('/api/profile', { method: 'POST', headers: authHeaders(), body: JSON.stringify({ action: 'depth', later: !manual, genre: S.char.genre, protagonist: S.char.name, adult: isAdult(cur),
      keep: Object.fromEntries(mine.map((k) => [k, fillNames(cur.persona[k], S.char.name, name)])),
      character: { name, about: fillNames(cur.text || '', S.char.name, name), age: cur.age || '', note: fillNames(cur.note || '', S.char.name, name), agenda: fillNames(cur.agenda || '', S.char.name, name),
        speech: String(cur.speech || '').split(/\n+/).filter(Boolean).slice(0, 4).map((x) => fillNames(x, S.char.name, name)).join(' / '),
        traits: S.traits.map((t) => ({ name: t.name, description: t.description, value: tr[t.name] })),
        feelings: Object.entries(npcStats(cur) || {}).filter(([, v]) => v >= 7 || v <= 2).map(([k, v]) => `${v >= 7 ? 'high' : 'little'} ${k.replace(/_/g, ' ')}`).join(', '),
        moments: (cur.moments || []).map((m) => fillNames(m.text, S.char.name, name)), lately: (cur.offlog || []).map((x) => fillNames(x.did, S.char.name, name)) },
      others: npcs().filter((x) => x.name !== name).sort((a, b) => hasPersona(b) - hasPersona(a) || !!b.present - !!a.present).slice(0, 12)
        .map((x) => ({ name: x.name, core: x.persona?.core || '', clash: x.persona?.clash || '', about: firstSentences(fillNames(x.text, S.char.name, x.name)) })),
      chapters: (ch?.chapters || []).slice(-4).map((c) => `${c.title}: ${fillNames(c.summary || '', S.char.name)}`).join(' '),
      recent: S.messages.filter((m) => m.role === 'narrator' && m.text && fillNames(m.text, S.char.name).includes(firstName)).slice(-3).map((m) => fillNames(m.text, S.char.name)) }) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok || !j.persona) throw new Error(j.error || `Error ${res.status}`);
    if (S.char?.id !== charId) return false;
    const now = npcs().find((x) => x.name === name); if (!now) return false;
    const kept = now.persona?.mine || [], { id, ...rest } = now; // what you wrote stays, also if you wrote it meanwhile
    await persistLore({ id, ...rest, persona: { ...j.persona, ...Object.fromEntries(kept.map((k) => [k, now.persona[k]])), ...(kept.length ? { mine: kept } : {}), ...(kept.includes('hides') && now.persona.out ? { out: true } : {}), grown: [], seen: npcTraits(now) } });
    depthTried.delete(key);
    if (manual) S.notice = `🧠 ${firstName} has a personality now. It shows from the next passage on.`;
    return true;
  } catch (err) {
    depthTried.set(key, (depthTried.get(key) || 0) + 1); console.error(err);
    if (manual) S.error = `Couldn’t work out ${name}: ${err.message}`;
    return false;
  } finally { depthBusy.delete(key); if (manual || S.sheet?.type === 'npc') draw(); }
}
// by itself, one person per passage: whoever is in the scene first, then the ones who matter most
async function deepenCast() {
  if (!S.char || depthBusy.size || !castNoteOn()) return;
  const weight = (e) => (e.present ? 100 : 0) + (e.moments?.length || 0) * 3 + (e.texts?.length ? 5 : 0) + (e.agenda ? 2 : 0);
  const e = npcs().filter((x) => !hasPersona(x) && (depthTried.get(depthKey(x)) || 0) < 2).sort((a, b) => weight(b) - weight(a))[0];
  if (e) await buildPersona(e);
}
// A chapter has closed: did it change anyone? Only people something happened to, at most one thing each, usually nothing.
async function growCast(n, closed, moments = []) {
  const charId = S.char.id, still = () => S.char?.id === charId && chronicle()?.chapters?.some((c) => c.n === n && c.upto === closed.upto);
  const named = new Set(moments.map((m) => m.name));
  const list = npcs().filter((e) => hasPersona(e) && (named.has(e.name) || traitGap(e).length)).sort((a, b) => named.has(b.name) - named.has(a.name)).slice(0, 3);
  for (const { name } of list) {
    await whileWriting(); if (!still()) return;
    const e = npcs().find((x) => x.name === name); if (!hasPersona(e)) continue;
    try {
      const persona = Object.fromEntries(PERSONA_KEYS.filter((k) => e.persona[k]).map((k) => [k, fillNames(e.persona[k], S.char.name, name)]));
      const res = await aiFetch('/api/profile', { method: 'POST', headers: authHeaders(), body: JSON.stringify({ action: 'grow', later: true, protagonist: S.char.name, adult: isAdult(e), character: { name }, persona: { ...persona, grown: e.persona.grown || [] },
        drift: traitGap(e).map(([k, d]) => `${k} ${d > 0 ? '+' : ''}${d}`).join(', '), chapter: `${closed.title}: ${fillNames(closed.summary || '', S.char.name)}`, moments: moments.filter((m) => m.name === name).map((m) => m.text) }) });
      const j = await res.json().catch(() => ({})); if (!res.ok || !still()) continue;
      const cur = npcs().find((x) => x.name === name); if (!hasPersona(cur)) continue;
      let p = j.secretOut ? secretOut(cur.persona, n) : cur.persona; const before = p.grown?.length || 0;
      p = growPersona(p, j, n); const grew = (p.grown?.length || 0) > before || p.grown?.at(-1)?.ch === n;
      const { id, ...rest } = cur; await persistLore({ id, ...rest, persona: { ...p, seen: npcTraits(cur) } });
      if (grew) S.notice = `🧠 ${name.split(/\s+/)[0]} has changed${p.grown.at(-1).why ? `: ${p.grown.at(-1).why}` : ''}.`;
    } catch (err) { console.error(err); }
  }
  if (S.char?.id === charId) draw();
}
function personaSection(e) {
  const p = e.persona, has = hasPersona(e), busy = depthBusy.has(depthKey(e)), editing = S.sheet?.editPersona, first = e.name.split(/\s+/)[0];
  const save = async (k, v) => {
    const cur = npcs().find((x) => x.id === e.id); if (!cur) return;
    const { id, ...rest } = cur, mine = new Set(cur.persona?.mine || []); if (v) mine.add(k); else mine.delete(k); // emptied: left open for the next time it's built
    try { await persistLore({ id, ...rest, persona: { ...(cur.persona || {}), [k]: v, ...(k === 'hides' ? { out: false } : {}), mine: [...mine] } }); S.notice = 'Saved.'; syncToast(); } catch (err) { fail(err); }
  };
  const build = h('button', { class: 'ghost small', disabled: busy, onclick: () => buildPersona(e, { manual: true }) }, busy ? '🧠 Working them out…' : has ? '↻ Start over from their traits' : `✦ Build ${first}’s personality from their traits`);
  return [h('h3', {}, '🧠 Who they are'),
    editing ? PERSONA_FIELDS.map(([k, label, what]) => h('label', { class: 'small block persona-edit' }, label, h('textarea', { id: `pers_${k}`, rows: 2, maxlength: 300, value: p?.[k] || '', placeholder: `${what[0].toUpperCase()}${what.slice(1)}`, onchange: (ev) => save(k, ev.target.value.replace(/\s+/g, ' ').trim().slice(0, 300)) })))
      : has ? h('div', { class: 'persona' }, PERSONA_FIELDS.filter(([k]) => p[k]).map(([k, label]) => h('p', { class: 'small' }, h('strong', {}, `${k === 'hides' && p.out ? 'Used to hide' : label}: `), fillNames(p[k], S.char.name, e.name))))
        : h('p', { class: 'muted small' }, `What ${first} wants, fears and hides, and how they are when relaxed, cornered or hurt. It’s worked out by itself as you play, or right now:`),
    !editing && p?.grown?.length ? h('details', { class: 'small' }, h('summary', {}, `How ${first} has changed (${p.grown.length})`), h('ul', { class: 'muted' }, ...[...p.grown].reverse().map((g) => h('li', {}, `Chapter ${g.ch}${g.why ? `: ${g.why}` : ''}.`, g.was ? ` ${PERSONA_FIELDS.find(([k]) => k === g.field)?.[1]} was: ${g.was}` : '')))) : null,
    h('div', { class: 'row' }, h('button', { class: 'ghost small', onclick: () => { S.sheet.editPersona = !editing; draw(); } }, editing ? '✓ Done' : has ? '✎ Edit' : '✎ Write it myself'), editing ? null : build),
    has && !editing ? h('p', { class: 'muted small' }, 'Starting over keeps anything you wrote yourself.') : null];
}

// ✦ One character's own author's note, from their traits, what they're like and how they talk.
async function writeCharacterNote(e) {
  (S.writingNotes ||= new Set()).add(e.name); draw();
  try {
    const res = await aiFetch('/api/profile', { method: 'POST', headers: authHeaders(), body: JSON.stringify({ action: 'note', genre: S.char.genre, protagonist: S.char.name,
      character: { name: e.name, about: fillNames(`${e.text || ''}`, S.char.name, e.name),
        feelings: Object.entries(npcStats(e) || {}).filter(([, v]) => v >= 7 || v <= 2).map(([k, v]) => `${v >= 7 ? 'high' : 'little'} ${k.replace(/_/g, ' ')}`).join(', '),
        speech: String(e.speech || '').split(/\n+/).filter(Boolean).slice(0, 3).map((x) => fillNames(x, S.char.name, e.name)).join(' / '),
        current: e.note || '' } }) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(j.error || `Error ${res.status}`);
    const { id, ...rest } = e; await persistLore({ id, ...rest, note: j.note });
    S.notice = `✦ ${e.name}'s note written — it's used whenever they're in the scene. Edit it on their card or here.`;
  } catch (err) { S.error = `Couldn’t write ${e.name}'s note: ${err.message}`; }
  S.writingNotes.delete(e.name); draw();
}
function characterNoteBox(e) {
  const busy = S.writingNotes?.has(e.name);
  return h('div', { class: 'cnote' },
    h('div', { class: 'row' }, h('strong', { class: 'grow' }, e.name), e.present ? h('span', { class: 'chip up' }, '● in the scene') : null),
    h('textarea', { rows: e.note ? 4 : 2, value: e.note || '', placeholder: `How ${e.name.split(/\s+/)[0]} acts and talks…`,
      onchange: async (ev) => { const { id, ...rest } = e; try { await persistLore({ id, ...rest, note: ev.target.value.trim() || undefined }); S.notice = `${e.name}'s note saved.`; draw(); } catch (err) { fail(err); } } }),
    h('button', { class: 'ghost small', disabled: busy, onclick: () => writeCharacterNote(e) }, busy ? '✦ Writing…' : e.note ? '✦ Rewrite it' : '✦ Write it for me'));
}

// ✦ Write the author's note from the story and its characters (it lands in the box for you to edit and Save).
async function writeAuthorsNote() {
  S.writingNote = true; draw();
  try {
    const current = document.getElementById('anote')?.value || S.char.authorsNote || '';
    const present = new Set(npcs().filter((e) => e.present).map((e) => e.name));
    const cast = [...npcs()].sort((a, b) => present.has(b.name) - present.has(a.name)).slice(0, 12);
    const res = await aiFetch('/api/profile', { method: 'POST', headers: authHeaders(), body: JSON.stringify({ action: 'note', genre: S.char.genre,
      premise: fillNames(S.char.backstory, S.char.name), current: fillNames(current, S.char.name), protagonist: S.char.name,
      traits: S.traits.map((t) => ({ name: t.name, value: t.value })),
      characters: cast.map((e) => ({ name: e.name, about: firstSentences(fillNames(e.text, S.char.name, e.name), 3), ...(e.traits ? { traits: npcTraits(e) } : {}),
        speech: String(e.speech || '').split(/\n+/).filter(Boolean).slice(0, 3).map((x) => fillNames(x, S.char.name, e.name)).join(' / ') })) }) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(j.error || `Error ${res.status}`);
    S.noteDraft = j.note;
    S.notice = '✦ New author’s note written — check it and tap Save to keep it.';
  } catch (e) { S.error = `Couldn’t write the note: ${e.message}`; }
  S.writingNote = false; draw();
  const box = document.getElementById('anote'); if (box && S.noteDraft) { box.value = S.noteDraft; box.focus(); }
}

// ---------- everyone in the story has your traits ----------
// Each story character has every one of the protagonist's traits, with their own value (0-20, 10 = ordinary).
// Values are rated from who they are, then move with what they do in the story.
const NPC_TRAIT_KEY = ' ✦ ';
function npcTraits(e) {
  const own = e?.traits && typeof e.traits === 'object' ? e.traits : {};
  return Object.fromEntries(S.traits.map((t) => [t.name, Number.isFinite(Number(own[t.name])) ? Number(own[t.name]) : 10]));
}
const unrated = (e) => S.traits.some((t) => !(e?.traits && t.name in e.traits));
let rating = false;
// Rate characters on your traits from their profiles (several per request). Only fills in traits they don't have yet.
async function rateNpcTraits(list = npcs(), { manual = false, later = !manual } = {}) {
  const todo = list.filter(unrated);
  if (rating || !todo.length || !S.traits.length) { if (manual && !todo.length) { S.notice = 'Everyone already has all your traits.'; draw(); } return; }
  rating = true; if (manual) { S.notice = `✦ Rating ${todo.length} character${todo.length === 1 ? '' : 's'} on your traits…`; draw(); }
  const charId = S.char.id;
  try {
    for (let i = 0; i < todo.length; i += 8) {
      const batch = todo.slice(i, i + 8);
      const res = await aiFetch('/api/profile', { method: 'POST', headers: authHeaders(), body: JSON.stringify({ action: 'rate', later, genre: S.char.genre,
        traits: S.traits.map((t) => ({ name: t.name, description: t.description })),
        characters: batch.map((e) => ({ name: e.name, summary: fillNames(`${e.text || ''} ${e.appearance || ''}`, S.char.name, e.name).slice(0, 500) })) }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || `Error ${res.status}`);
      if (S.char?.id !== charId) return;
      for (const e of batch) {
        const got = j.ratings?.[e.name] || {};
        const traits = { ...Object.fromEntries(S.traits.map((t) => [t.name, 10])), ...got, ...(e.traits || {}) }; // never overwrite values already earned in play
        const { id, ...rest } = e; await persistLore({ id, ...rest, traits });
      }
    }
    if (manual) S.notice = `✓ Everyone in this story now has all ${S.traits.length} of your traits, rated from who they are.`;
  } catch (err) { if (manual) S.error = `Couldn’t rate the characters: ${err.message}`; }
  finally { rating = false; draw(); }
}

function statBars(stats, onAdjust, trend = {}, max = null) {
  return h('div', { class: 'stats' }, ...Object.entries(stats || {}).map(([k, v]) => h('div', { class: 'tbar' },
    h('span', {}, k.replace(/_/g, ' '), trend[k] ? h('span', { class: `trend ${trend[k] > 0 ? 'up' : 'down'}`, title: 'Last change' }, ` ${trend[k] > 0 ? '▲' : '▼'}${Math.abs(trend[k])}`) : null),
    h('div', { class: 'meter' }, h('div', { class: `fill ${/hostil|jealous|anger|hate|fear|suspic/i.test(k) ? 'hot' : ''}`, style: `width:${Math.max(0, Math.min(100, (v / (max || statMax(v))) * 100))}%` })),
    onAdjust ? h('span', { class: 'adj' },
      h('button', { class: 'tool', onclick: () => onAdjust(k, -1) }, '−'), h('b', {}, v), h('button', { class: 'tool', onclick: () => onAdjust(k, +1) }, '+'))
      : h('b', {}, v))));
}

function npcCard(name) {
  const e = S.lore.find((l) => l.name === name);
  if (!e) return sheet(name, h('p', { class: 'muted' }, 'This character is no longer in your Lorebook.'));
  const stats = npcStats(e);
  const prefix = `${name} · `;
  const trend = {};
  const recent = [];
  for (const d of S.decisions) {
    const mine = Object.fromEntries(Object.entries(d.trait_changes || {}).filter(([k]) => k.startsWith(prefix)));
    if (!Object.keys(mine).length) continue;
    for (const [k, v] of Object.entries(mine)) trend[k.slice(prefix.length)] = v;
    for (const [k, v] of Object.entries(d.trait_changes || {})) if (k.startsWith(`${name}${NPC_TRAIT_KEY}`)) trend[`✦ ${k.slice(name.length + NPC_TRAIT_KEY.length)}`] = v;
    recent.push({ d, mine });
  }
  const close = () => { S.sheet = null; };
  const adjust = async (stat, delta) => {
    const { id, ...rest } = e;
    const next = { ...stats, [stat]: Math.max(0, Math.min(statMax(stats[stat]), stats[stat] + delta)) };
    try { await persistLore({ id, ...rest, stats: next }); draw(); } catch (err) { fail(err); }
  };
  return sheet(name,
    h('div', { class: 'npccard' },
      e.portrait ? h('img', { class: 'cardpic', src: e.portrait, alt: name, onclick: () => { S.lightbox = { url: e.portrait, caption: name }; draw(); } })
        : h('div', { class: 'cardpic empty' }, S.painting === `npc:${e.id}` ? '🎨' : name[0]),
      h('div', { class: 'grow' },
        h('div', { class: 'chips' }, h('span', { class: `chip ${e.present ? 'up' : ''}` }, e.present ? '● In the scene' : '○ Not in the scene'),
          e.auto ? h('span', { class: 'chip', title: 'Profile created automatically when they appeared' }, '✦ auto-profiled') : null),
        h('div', { class: 'cardactions' },
          h('button', { onclick: () => { close(); S.inputMode = 'say'; S.talkTo = name; S.tab = 'story'; draw(); document.getElementById('action')?.focus(); } }, '💬 Talk'),
          h('button', { class: 'ghost', onclick: () => { close(); S.inputMode = 'do'; S.talkTo = name; S.tab = 'story'; draw(); document.getElementById('action')?.focus(); } }, '✋ Do something with'),
          h('button', { class: 'ghost', onclick: () => openPhone(name) }, `📱 Text${phoneUnread(e) ? ` (${phoneUnread(e)})` : ''}`),
          e.present
            ? h('button', { class: 'ghost', onclick: async () => { try { await setPresent([name], false); draw(); } catch (err) { fail(err); } } }, 'Leaves the scene')
            : h('button', { class: 'ghost', disabled: S.busy, onclick: () => { close(); bringIn([name]); } }, '✦ Bring into the story'),
          h('button', { class: 'ghost', disabled: !!S.painting, onclick: () => askSelfie(name) }, S.painting === `selfie:${name}` ? '📸 Taking it…' : '📸 Ask for a selfie'),
          h('button', { class: 'ghost', disabled: !!S.painting, onclick: () => paintNpc(e) }, S.painting === `npc:${e.id}` ? paintClock() : e.portrait ? '↻ New portrait' : '🎨 Portrait')))),
    figureRow(e.figure, async (v) => { const { id, ...rest } = e; try { await persistLore({ id, ...rest, figure: v || undefined }); S.notice = v ? `👙 ${name.split(/\s+/)[0]}: ${v} in pictures.` : '👙 Follows the description.'; draw(); } catch (err) { fail(err); } }, isAdult(e)),
    personaSection(e),
    h('h3', {}, 'Traits'),
    S.traits.length ? statBars(npcTraits(e), async (k, d) => { const { id, ...rest } = e; const cur = npcTraits(e);
      try { await persistLore({ id, ...rest, traits: { ...cur, [k]: Math.max(0, Math.min(20, cur[k] + d)) } }); draw(); } catch (err) { fail(err); } }, Object.fromEntries(Object.entries(trend).filter(([k]) => k.startsWith('✦')).map(([k, v]) => [k.slice(2), v])), 20)
      : null,
    S.traits.length && unrated(e) ? h('button', { class: 'ghost small', disabled: rating, onclick: () => rateNpcTraits([e], { manual: true }) }, rating ? '✦ Rating…' : '✦ Rate their traits from who they are') : null,
    h('h3', {}, 'Feelings toward you'),
    stats ? statBars(stats, adjust, trend)
      : h('p', { class: 'muted small' }, 'No stats yet. They get trust, affection and hostility the first time you interact with them.'),
    e.agenda || (e.offlog || []).length ? h('h3', {}, '🌙 Their own life') : null,
    e.agenda ? h('p', { class: 'small' }, h('strong', {}, 'Wants: '), fillNames(e.agenda, S.char.name, e.name)) : null,
    (e.offlog || []).length ? h('ul', { class: 'small muted' }, ...[...e.offlog].reverse().map((x) => h('li', {}, fillNames(x.did, S.char.name, e.name)))) : null,
    h('h3', {}, 'Author’s note for them'),
    characterNoteBox(e),
    h('h3', {}, 'Voice'),
    voicePicker({ id: 'npcvoice', value: settings.ttsEngine === 'device' ? (e.deviceVoice || '') : settings.ttsEngine === 'kokoro' ? npcKokoro(e) : npcVoice(e), sexHint: guessSex(e.imagePrompt, e.text),
      onPick: async (v) => {
        const { id, ...rest } = e;
        const field = settings.ttsEngine === 'device' ? 'deviceVoice' : settings.ttsEngine === 'kokoro' ? 'kvoice' : 'voice';
        try { await persistLore({ id, ...rest, [field]: v || undefined }); if (!v) delete e[field]; } catch (err) { fail(err); }
      },
      test: () => readAloud(sampleLine(e), { only: name }) }),
    h('h3', {}, 'Age'),
    h('div', { class: 'row' },
      h('input', { id: 'npcage', type: 'number', min: 1, max: 999, class: 'num', value: e.age ?? '', placeholder: '—',
        onchange: async (ev) => { const v = ev.target.value === '' ? undefined : Math.max(1, Math.min(999, Math.round(Number(ev.target.value)))); const { id, ...rest } = e;
          try { await persistLore({ id, ...rest, age: v }); if (v === undefined) delete e.age; draw(); } catch (err) { fail(err); } } }),
      h('span', { class: `chip ${isAdult(e) ? 'up' : ''}` }, isAdult(e) ? '✓ Adult' : 'Not confirmed as an adult')),
    !isAdult(e) ? h('p', { class: 'muted small' }, 'Romance, spicy scenes and explicit pictures only include characters whose age is set to 18 or older.') : null,
    desireOn(e) ? romanceSection(e) : null,
    isAdult(e) ? [
      h('h3', {}, 'Desire & boundaries'),
      h('textarea', { id: 'npcons', rows: 2, value: e.turnOns || '', placeholder: 'Into / turn-ons (e.g. confidence, being teased, slow dancing)', onchange: () => saveDesire(e) }),
      h('textarea', { id: 'npcoffs', rows: 2, value: e.turnOffs || '', placeholder: 'Turn-offs (e.g. arrogance, being rushed)', onchange: () => saveDesire(e) }),
      h('textarea', { id: 'npclimits', rows: 2, value: e.limits || '', placeholder: 'Hard limits — things that never happen with them', onchange: () => saveDesire(e) }),
      h('label', { class: 'muted small block' }, h('input', { type: 'checkbox', id: 'npcsecret', checked: !!e.secret, onchange: () => saveDesire(e) }),
        '🤫 Secret affair — nobody else may find out (risky moments call for a roll)'),
      h('p', { class: 'muted small' }, 'The narrator plays them true to these: shared interests raise attraction, turn-offs cost trust, and they can always say no.')] : null,
    h('h3', {}, 'Your history together'),
    momentsList(e),
    h('h3', {}, 'Appearance'),
    h('textarea', { id: 'npcappear', rows: 3, value: e.appearance || '', placeholder: S.describing?.has(e.name) ? '✦ Describing them…' : 'What they look like — face, hair, build, how they dress',
      onchange: async (ev) => { const { id, ...rest } = e; const v = ev.target.value.trim().slice(0, 800) || undefined;
        try { await persistLore({ id, ...rest, appearance: v }); if (!v) delete e.appearance; } catch (err) { fail(err); } } }),
    h('button', { class: 'ghost small', disabled: !!S.describing?.has(e.name), onclick: async () => { await describeLook(e, { force: true }); draw(); } }, e.appearance ? '✦ Rewrite description' : '✦ Describe them'),
    h('h3', {}, 'Outfit'),
    h('input', { id: 'npcoutfit', value: e.outfit || '', placeholder: 'What they’re wearing now (used in pictures; the story updates it)',
      onchange: async (ev) => { const { id, ...rest } = e; const v = ev.target.value.trim().slice(0, 200) || undefined;
        try { await persistLore({ id, ...rest, outfit: v }); if (!v) delete e.outfit; } catch (err) { fail(err); } } }),
    h('h3', {}, 'How they text'),
    h('textarea', { id: 'npctext', rows: e.textStyle && e.textStyleV >= 2 ? 5 : 2, value: e.textStyleV >= 2 ? e.textStyle || '' : '', placeholder: 'Worked out from who they are the first time you text them. Or describe it yourself: “all lowercase, never uses emoji, replies in one word when annoyed”.',
      onchange: async (ev) => { const v = ev.target.value.trim().slice(0, 1900), cur = npcs().find((x) => x.id === e.id); if (!cur) return; const { id, ...rest } = cur; await persistLore({ id, ...rest, textStyle: v, textStyleV: v ? 3 : 0 }).catch(fail); S.notice = v ? 'Saved. Their next text uses it.' : 'Cleared. They’ll find their own style next time you text.'; syncToast(); } }),
    h('h3', {}, 'How they talk'),
    h('textarea', { id: 'npcspeech', rows: 3, value: e.speech || '',
      placeholder: `A few lines in ${name.split(/\s+/)[0]}’s own words, e.g.\n“Oh my gosh, you came! I saved you a seat. And a cookie. Okay, two cookies.”`,
      onchange: () => saveSpeech(e) }),
    h('div', { class: 'row' },
      h('button', { class: 'ghost small', onclick: async () => { await saveSpeech(e); readAloud(val('npcspeech').trim() || sampleLine(e), { only: name }); } }, '▶ Hear it'),
      h('button', { class: 'ghost small', disabled: S.busy, onclick: (ev) => suggestLines(e, ev.currentTarget) }, '✦ Suggest lines'),
      h('button', { class: 'ghost small', onclick: async () => { await saveSpeech(e); S.notice = 'Saved — the narrator will write them like this.'; draw(); } }, 'Save')),
    h('p', { class: 'muted small' }, 'The narrator writes their dialogue to sound like this (it won’t repeat the lines). ▶ plays them in their voice.'),
    h('h3', {}, 'About'),
    h('p', { class: 'about' }, fillNames(e.text, S.char.name, name)),
    (() => {
      const hist = sceneHistory(name);
      return hist.length ? [h('h3', {}, 'In and out of scenes'), h('div', { class: 'chips' }, ...hist.slice(-8).map(([i, what]) =>
        h('button', { class: 'chip pick', onclick: () => { S.sheet = null; S.tab = 'story'; S.selected = S.messages[i].id; draw();
          requestAnimationFrame(() => document.querySelectorAll('.doc .seg')[i]?.scrollIntoView({ block: 'center' })); } }, `#${i + 1} ${what}`)))] : null;
    })(),
    recent.length ? [h('h3', {}, 'How your choices affected them'),
      ...recent.slice(-6).reverse().map(({ d, mine }) => h('div', { class: 'decision' },
        h('div', { class: 'small' }, String(d.summary || '').replace(/^>\s*/, '').slice(0, 120)),
        changeChips(mine)))] : null,
    h('button', { class: 'ghost small', onclick: () => { S.sheet = null; S.tab = 'world'; S.openLore = e.id; draw(); } }, '✎ Edit in Lorebook'));
}

function castPanel() {
  const list = npcs();
  if (!list.length) return h('div', { class: 'card' }, h('h2', {}, 'Cast'),
    h('p', { class: 'muted small' }, 'No characters yet. Add them in World → Lorebook (type: Character), or paste/import a JSON file there.'));
  const adjust = (e) => async (stat, d) => {
    const { id, ...rest } = e;
    const stats = { ...e.stats, [stat]: Math.max(0, Math.min(statMax(e.stats[stat]), e.stats[stat] + d)) };
    try { await persistLore({ id, ...rest, stats }); draw(); } catch (err) { fail(err); }
  };
  return h('div', { class: 'card' }, h('h2', {}, `Cast (${list.length})`),
    h('p', { class: 'muted small' }, 'Characters with stats react to your choices — the narrator nudges them (±2 max per turn) and they show up in your Journal.'),
    ...list.map((e) => h('div', { class: 'npc' },
      h('div', { class: 'npchead' },
        e.portrait ? h('img', { class: 'pthumb', src: e.portrait, alt: e.name }) : h('div', { class: 'pthumb empty' }, S.painting === `npc:${e.id}` ? '🎨' : e.name[0]),
        h('div', { class: 'grow' }, h('button', { class: 'link', onclick: () => openCard(e.name) }, h('strong', {}, e.name), ' ⓘ'),
          h('div', { class: 'muted small clamp' }, fillNames(e.text, S.char.name, e.name)),
          h('div', { class: 'row' },
            h('button', { class: `tool ${e.present ? 'onstage' : ''}`, onclick: async () => { try { await setPresent([e.name], !e.present); draw(); } catch (err) { fail(err); } } },
              e.present ? '● In scene' : '○ Not in scene'),
            !e.present ? h('button', { class: 'tool', disabled: S.busy, onclick: () => bringIn([e.name]) }, '✦ Bring in') : null,
            h('button', { class: 'tool', onclick: () => { S.inputMode = 'say'; S.talkTo = e.name; S.tab = 'story'; draw(); } }, '💬 Talk'),
            h('button', { class: 'tool', disabled: !!S.painting, onclick: () => paintNpc(e) }, S.painting === `npc:${e.id}` ? paintClock() : e.portrait ? '↻ Portrait' : '🎨 Portrait')))),
      e.stats && Object.keys(e.stats).length ? statBars(e.stats, adjust(e)) : null)));
}

// ---------- world tab: lorebook, memory, author's note, settings ----------
function drawWorld() {
  const saveField = async (field, id, label) => {
    try {
      const text = val(id), e = await encrypt(S.key, text);
      const { error } = await S.sb.from('characters').update({ [`${field}_ct`]: e.ct, [`${field}_iv`]: e.iv }).eq('id', S.char.id);
      if (error) throw error;
      S.char[field === 'authors_note' ? 'authorsNote' : field] = text;
      if (field === 'authors_note') S.noteDraft = null;
      S.notice = `${label} saved (encrypted).`; draw();
    } catch (e) { fail(e); }
  };
  const loreEditor = (e = {}) => {
    const k = e.id || 'new';
    return h('div', { class: 'subform' },
      h('div', { class: 'row' },
        h('select', { id: `lc${k}`, class: 'kind' }, ...['character', 'place', 'item', 'faction', 'other'].map((c) =>
          h('option', { value: c, selected: (e.kind || (e.id ? 'other' : 'character')) === c }, c[0].toUpperCase() + c.slice(1)))),
        h('input', { id: `ln${k}`, class: 'grow', placeholder: 'Name (e.g. Captain Vale, The Ashen Court, Moonblade)', value: e.name || '' })),
      h('input', { id: `lk${k}`, placeholder: 'Trigger words, comma-separated (e.g. ashen court, the court, queen)', value: (e.keys || []).join(', ') }),
      h('textarea', { id: `lt${k}`, rows: 4, value: e.text || '',
        placeholder: 'What the narrator should know. For characters: personality, voice, goals, secrets, how they feel about you. {{user}} = your protagonist.' }),
      h('input', { id: `lp${k}`, value: e.imagePrompt || '', placeholder: 'Image prompt for this character’s portrait (optional, NovelAI tags)' }),
      h('input', { id: `ls${k}`, value: Object.entries(e.stats || {}).map(([a, b]) => `${a}: ${b}`).join(', '),
        placeholder: 'Stats, e.g. hostility: 3, loyalty: 7, trust: 5 (0–10, optional)' }),
      h('div', { class: 'row' },
        h('label', { class: 'muted small' }, h('input', { type: 'checkbox', id: `la${k}`, checked: !!e.alwaysOn }), 'Always on'),
        h('label', { class: 'muted small' }, h('input', { type: 'checkbox', id: `le${k}`, checked: e.enabled !== false }), 'Enabled'),
        h('button', { class: 'ghost small', onclick: () => {
          const name = val(`ln${k}`).trim(), text = val(`lt${k}`).trim();
          if (!name || !text) return fail('A lore entry needs a name and text.');
          const stats = {};
          for (const part of val(`ls${k}`).split(',')) {
            const m = part.match(/^\s*([^:=]+?)\s*[:=]\s*(-?\d+)\s*$/);
            if (m) stats[m[1].trim().slice(0, 40)] = Math.max(-100, Math.min(100, Number(m[2])));
          }
          const { id: _i, ...prev } = e;
          saveLore({ ...prev, id: e.id, name, text, kind: val(`lc${k}`) || 'other', keys: val(`lk${k}`).split(',').map((s) => s.trim()).filter(Boolean),
            alwaysOn: document.getElementById(`la${k}`).checked, enabled: document.getElementById(`le${k}`).checked,
            imagePrompt: val(`lp${k}`).trim() || undefined, stats: Object.keys(stats).length ? stats : undefined });
        } }, e.id ? 'Save' : '+ Add entry'),
        e.id && e.kind === 'character' ? h('button', { class: 'ghost small', onclick: () => {
          S.inputMode = 'say'; S.talkTo = e.name; S.tab = 'story'; draw();
        } }, '💬 Talk') : null,
        e.id ? h('button', { class: 'ghost small danger', onclick: async () => {
          if (!confirm(`Delete lore “${e.name}”?`)) return;
          const { error } = await S.sb.from('lore_entries').delete().eq('id', e.id);
          if (error) return fail(error); S.lore = S.lore.filter((l) => l.id !== e.id); draw();
        } }, 'Delete') : null));
  };
  const active = new Set(activeLore(S.messages, '').map((l) => l.name));
  const nNotes = npcs().filter((e) => e.note).length;
  return h('section', {},
    storylineCard(),
    fold('w_note', 'card sect', "✍️ Author's note", false,
      h('p', { class: 'muted small' }, 'Placed right before each new passage — the strongest lever on tone, pacing and style.'),
      h('textarea', { id: 'anote', rows: S.noteDraft ? 9 : 3, value: S.noteDraft ?? S.char.authorsNote ?? '', oninput: (e) => { if (S.noteDraft != null) S.noteDraft = e.target.value; }, placeholder: 'e.g. Dark, tense and grounded. Short punchy paragraphs.' }),
      h('div', { class: 'row' },
        h('button', { class: 'ghost', onclick: () => saveField('authors_note', 'anote', "Author's note") }, 'Save'),
        h('button', { class: 'ghost', disabled: !!S.writingNote, onclick: writeAuthorsNote }, S.writingNote ? '✦ Writing…' : '✦ Write it for me')),
      h('p', { class: 'muted small' }, '✦ writes the story-wide note (tone, pacing, style). Check it, edit it, then Save.')),
    fold('w_facts', 'card sect', `📌 Facts (${storyFacts().length})`, false,
      h('p', { class: 'muted small' }, 'Things that are true in this story and must never be contradicted — the narrator always gets them, and each new passage is checked against them.'),
      ...storyFacts().map((f, i) => h('div', { class: 'row factrow' }, h('span', { class: 'grow' }, `• ${f}`),
        h('button', { class: 'ghost small', 'aria-label': 'Remove fact', onclick: async () => { try { await setFacts(storyFacts().filter((_, j) => j !== i)); draw(); } catch (e) { fail(e); } } }, '✕'))),
      h('div', { class: 'row' }, h('input', { id: 'newfact', class: 'grow', placeholder: 'e.g. Mindy doesn’t know about the bet', maxlength: 200,
        onkeydown: (e) => { if (e.key === 'Enter') document.getElementById('addfact')?.click(); } }),
        h('button', { id: 'addfact', class: 'ghost', onclick: async () => { const v = val('newfact').trim(); if (!v) return; try { await setFacts([...storyFacts(), v]); const el = document.getElementById('newfact'); if (el) el.value = ''; S.notice = '📌 Fact added.'; draw(); } catch (e) { fail(e); } } }, '＋ Add'))),
    npcs().length ? fold('w_chars', 'card sect', `🎭 Character notes${castNoteOn() ? ` (${nNotes}/${npcs().length})` : ' — off'}`, false,
      h('label', { class: 'muted small block' }, h('input', { type: 'checkbox', checked: castNoteOn(), onchange: (e) => { try { localStorage.setItem('ff_castnote', e.target.checked ? 'on' : 'off'); } catch {} draw(); } }),
        ' Play each character from their own note (or, if empty, from their traits and how they talk)'),
      castNoteOn() ? [
        h('p', { class: 'muted small' }, 'Sent only while they’re in the scene. Edit a note and tap outside the box to save it.'),
        npcs().some((e) => !e.note) ? h('button', { class: 'ghost small', disabled: !!S.writingNotes?.size, onclick: async () => { for (const e of npcs().filter((x) => !x.note)) await writeCharacterNote(e); } }, `✦ Write notes for everyone without one (${npcs().filter((e) => !e.note).length})`) : null,
        npcs().some((e) => !hasPersona(e)) ? h('button', { class: 'ghost small', disabled: !!depthBusy.size, onclick: async () => { const id = S.char.id; for (const { name } of npcs().filter((x) => !hasPersona(x))) { const e = S.char?.id === id && npcs().find((x) => x.name === name); if (!e) return; await buildPersona(e, { manual: true }); } } }, depthBusy.size ? '🧠 Working them out…' : `🧠 Build personalities for everyone without one (${npcs().filter((e) => !hasPersona(e)).length})`) : null,
        ...[...npcs()].sort((a, b) => (b.present ? 1 : 0) - (a.present ? 1 : 0)).map(characterNoteBox),
        castNote() ? h('details', {}, h('summary', { class: 'muted small' }, 'What the narrator gets right now'), h('pre', { class: 'notepre' }, castNote())) : null] : null) : null,
    fold('w_mem', 'card sect', '🧠 Memory', false,
      h('p', { class: 'muted small' }, 'Always sent. A running summary of key facts, allies, enemies and goals.'),
      h('textarea', { id: 'memory', rows: 7, value: S.char.memory || '' }),
      h('div', { class: 'row' },
        h('button', { class: 'ghost', onclick: () => saveField('memory', 'memory', 'Memory') }, 'Save'),
        S.messages.length ? h('button', { class: 'ghost', onclick: (e) => updateMemory(e.currentTarget) }, '✦ Update from story') : null),
      S.messages.length ? h('p', { class: 'muted small' }, '“Update from story” writes a new draft from what has happened. Nothing is saved until you tap Save.') : null),
    fold('w_lore', 'card sect', `📚 Lorebook (${S.lore.filter((e) => !e.companion).length})`, false,
      h('p', { class: 'muted small' }, 'Entries reach the narrator only when their name or trigger words come up (or when you talk to that character), so a big world costs nothing until it matters. Fully encrypted.'),
      ...S.lore.filter((e) => !e.companion).map((e) => h('details', { class: 'lore', open: S.openLore === e.id || undefined },
        h('summary', {}, h('span', { class: 'chip' }, e.kind || 'other'), e.name,
          active.has(e.kind && e.kind !== 'other' ? `${e.name} (${e.kind})` : e.name) ? h('span', { class: 'chip up' }, 'active') : null,
          e.alwaysOn ? h('span', { class: 'chip' }, 'always') : null, e.enabled === false ? h('span', { class: 'chip down' }, 'off') : null),
        loreEditor(e))),
      h('h3', {}, 'New entry'), loreEditor()),
    fold('w_import', 'card sect', '📥 Import into this story', false, importCard('story')),
    h('p', { class: 'muted small center' }, 'Dice, voice, pictures and reading options are under ⚙ Settings.'));
}

// ---------- JSON import ----------
function downloadJson(obj, filename) {
  const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' })), download: filename });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function filePicker(onLoad) {
  return h('input', { type: 'file', accept: '.json,.lorebook,.scenario,application/json', class: 'file',
    onchange: async (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      S.error = '';
      try {
        if (f.size > 15_000_000) throw new Error('That file is over 15 MB.');
        const n = normalizeImport(await f.text());
        onLoad(n, f.name);
      } catch (err) { S.importPreview = null; fail(err); }
    } });
}

async function insertStory(charId, story, { after } = {}) {
  // explicit, strictly increasing timestamps keep the passages in order
  let t = Math.max(Date.now(), after ? new Date(after).getTime() + 1 : 0);
  const saved = [];
  for (let i = 0; i < story.length; i += 100) {
    const rows = [];
    for (const s of story.slice(i, i + 100)) {
      const e = await encrypt(S.key, s.text);
      const meta = s.role === 'player' ? { mode: 'player', kind: s.kind || 'act', imported: true } : { mode: 'continue', imported: true };
      rows.push({ character_id: charId, role: s.role, ciphertext: e.ct, iv: e.iv, roll: meta, created_at: new Date(t++).toISOString() });
    }
    const { data, error } = await S.sb.from('messages').insert(rows).select();
    if (error) throw error;
    data.forEach((d, k) => saved.push({ ...d, meta: d.roll, text: story[i + k].text }));
  }
  return saved;
}
async function insertLore(charId, lore) {
  const rows = [];
  for (const l of lore) rows.push({ character_id: charId, ...(await sealed(l)) });
  const out = [];
  for (let i = 0; i < rows.length; i += 100) {
    const { data, error } = await S.sb.from('lore_entries').insert(rows.slice(i, i + 100)).select();
    if (error) throw error;
    data.forEach((d, k) => out.push({ id: d.id, ...lore[i + k] }));
  }
  return out;
}

async function createFromImport(n) {
  const name = val('impname').trim(), genre = val('impgenre').trim() || n.protagonist.genre || 'High fantasy';
  if (!name) return fail('Give your protagonist a name.');
  S.busy = true; S.notice = 'Importing…'; draw();
  try {
    const enc = async (v) => encrypt(S.key, v || '');
    const [bs, ap, an, me] = await Promise.all([enc(fillNames(n.protagonist.backstory, name)), enc(n.protagonist.appearance),
      enc(fillNames(n.authorsNote, name)), enc(fillNames(n.memory, name))]);
    const { data: ch, error } = await S.sb.from('characters').insert({
      name, genre, backstory_ct: bs.ct, backstory_iv: bs.iv, appearance_ct: ap.ct, appearance_iv: ap.iv,
      authors_note_ct: an.ct, authors_note_iv: an.iv, memory_ct: me.ct, memory_iv: me.iv,
    }).select().single();
    if (error) throw error;
    let start = n.traits;
    if (!start.length) {
      try {
        start = await suggestTraits({ name, genre, backstory: n.protagonist.backstory, appearance: n.protagonist.appearance, memory: n.memory,
          cast: n.lore.filter((l) => l.kind === 'character').map((l) => ({ name: l.name, summary: l.text.slice(0, 220) })) });
        start = start.map(({ name: tn, description, keywords, value }) => ({ name: tn, description, keywords, value }));
      } catch { start = DEFAULT_TRAITS.map((t) => ({ ...t, value: 10 })); }
    }
    const traits = start.map((t) => ({ ...t, character_id: ch.id, is_custom: !DEFAULT_TRAITS.some((d) => d.name === t.name) }));
    const { error: te } = await S.sb.from('traits').insert(traits);
    if (te) throw te;
    // a new story's imported cast starts in the scene, so the opening includes them
    const extra = castEntries('import').filter((c) => !n.lore.some((l) => l.name.toLowerCase() === c.name.toLowerCase()));
    const allLore = [...n.lore.map((l) => (l.kind === 'character' ? { ...l, present: true } : l)), ...extra];
    if (allLore.length) await insertLore(ch.id, allLore);
    S.casts = { ...(S.casts || {}), import: [] };
    S.pendingIntro = [];
    S.keepIntro = true;
    S.characters.unshift(ch);
    if (n.story.length) await insertStory(ch.id, n.story.map((x) => ({ ...x, text: fillNames(x.text, name) })));
    S.importPreview = null; S.pasteText = {}; S.busy = false; S.notice = `Imported “${name}”.`;
    await openCharacter(ch);
    if (!S.images.some((i) => i.kind === 'portrait') && S.char.appearance) makePortrait();
  } catch (e) { fail(e); }
}

async function importIntoStory(n) {
  const want = (k) => document.getElementById(`imp_${k}`)?.checked;
  S.busy = true; S.notice = 'Importing…'; draw();
  try {
    const done = [];
    if (want('lore') && n.lore.length) {
      const existing = new Set(S.lore.map((l) => l.name.toLowerCase()));
      const fresh = n.lore.filter((l) => !existing.has(l.name.toLowerCase()));
      // entries that already exist are updated in place
      for (const l of n.lore.filter((x) => existing.has(x.name.toLowerCase()))) {
        const cur = S.lore.find((x) => x.name.toLowerCase() === l.name.toLowerCase());
        const { id: _id, ...prev } = cur;
        // formats without types (NovelAI) mustn't wipe the type you chose; keep your triggers too
        const merged = { ...prev, ...l, kind: l.kind === 'other' ? prev.kind || 'other' : l.kind,
          keys: [...new Set([...(prev.keys || []), ...(l.keys || [])])] };
        const { error } = await S.sb.from('lore_entries').update({ ...(await sealed(merged)), updated_at: new Date().toISOString() }).eq('id', cur.id);
        if (error) throw error;
        Object.assign(cur, merged);
      }
      S.lore.push(...await insertLore(S.char.id, fresh));
      const newChars = n.lore.filter((l) => l.kind === 'character').map((l) => l.name);
      S.pendingIntro = [...new Set([...(S.pendingIntro || []), ...newChars])].filter((x) => !S.lore.find((l) => l.name === x)?.present);
      done.push(`${n.lore.length} lore/characters`);
    }
    if (want('traits') && n.traits.length) {
      let added = 0;
      for (const t of n.traits) {
        const cur = S.traits.find((x) => x.name.toLowerCase() === t.name.toLowerCase());
        if (cur) continue; // never overwrite values your choices have earned
        const { data, error } = await S.sb.from('traits').insert({ ...t, character_id: S.char.id, is_custom: true }).select().single();
        if (error) throw error;
        S.traits.push(data); added++;
      }
      done.push(`${added} new trait${added === 1 ? '' : 's'}`);
    }
    const setField = async (field, key, text) => {
      const e = await encrypt(S.key, text);
      const { error } = await S.sb.from('characters').update({ [`${field}_ct`]: e.ct, [`${field}_iv`]: e.iv }).eq('id', S.char.id);
      if (error) throw error;
      S.char[key] = text;
    };
    if (want('memory') && n.memory) {
      const mode = val('imp_memmode');
      const mem = fillNames(n.memory, S.char.name);
      await setField('memory', 'memory', mode === 'replace' || !S.char.memory ? mem : `${S.char.memory}\n\n${mem}`);
      done.push('memory');
    }
    if (want('note') && n.authorsNote) { await setField('authors_note', 'authorsNote', n.authorsNote); done.push("author's note"); }
    if (want('profile')) {
      if (n.protagonist.appearance) await setField('appearance', 'appearance', n.protagonist.appearance);
      if (n.protagonist.backstory) await setField('backstory', 'backstory', n.protagonist.backstory);
      done.push('profile');
    }
    if (want('story') && n.story.length) {
      S.messages.push(...await insertStory(S.char.id, n.story.map((x) => ({ ...x, text: fillNames(x.text, S.char.name) })), { after: S.messages.at(-1)?.created_at }));
      done.push(`${n.story.length} passages`);
    }
    S.importPreview = null; S.busy = false; S.pasteText = {};
    S.notice = done.length ? `Imported: ${done.join(', ')}.` : 'Nothing was selected to import.';
    if (S.pendingIntro?.length) { S.tab = 'story'; S.notice += ' Your new characters are waiting to enter the story — see below.'; }
    draw();
  } catch (e) { fail(e); }
}

function importCard(where) {
  const p = S.importPreview?.where === where ? S.importPreview : null;
  const head = [
    h('h2', {}, where === 'new' ? '📥 Import a story from JSON' : '📥 Import into this story'),
    h('p', { class: 'muted small' }, 'Works with Fable Forge files, NovelAI .lorebook and .scenario files, and SillyTavern character cards (JSON). Everything is encrypted before it is saved.'),
    h('div', { class: 'row' }, filePicker((n, file) => { S.importPreview = { where, n, file }; draw(); }),
      h('button', { class: 'ghost small', onclick: () => downloadJson(EXAMPLE, 'fable-forge-example.json') }, 'Example file')),
    h('details', { class: 'paste', open: S.pasteOpen === where || undefined, ontoggle: (ev) => { S.pasteOpen = ev.target.open ? where : null; } },
      h('summary', {}, '📋 Or paste JSON'),
      h('textarea', { id: `paste_${where}`, rows: 6, value: S.pasteText?.[where] || '',
        placeholder: '{ "characters": { "Name": { "summary": "…", "stats": { "hostility": 3 } } } }\n— a fragment like "characters": {…} works too',
        oninput: (ev) => { (S.pasteText ||= {})[where] = ev.target.value; } }),
      h('button', { class: 'ghost small', onclick: () => {
        try { S.error = ''; S.importPreview = { where, n: normalizeImport(val(`paste_${where}`)), file: 'Pasted JSON' }; draw(); }
        catch (err) { S.importPreview = null; fail(err); }
      } }, 'Preview')),
  ];
  if (!p) return h('section', { class: 'card' }, ...head);
  const { n } = p;
  const opt = (k, label, on = true, disabled = false) => h('label', { class: 'muted small block' },
    h('input', { type: 'checkbox', id: `imp_${k}`, checked: on && !disabled, disabled }), label);
  const chars = n.lore.filter((l) => l.kind === 'character').length;
  return h('section', { class: 'card import' }, ...head,
    h('div', { class: 'preview' },
      h('div', {}, h('strong', {}, p.file), h('span', { class: 'muted small' }, ` · ${n.format}`)),
      h('div', { class: 'chips' }, ...summarize(n).map((s) => h('span', { class: 'chip' }, s))),
      ...n.warnings.map((w) => h('div', { class: 'muted small' }, `ℹ ${w}`))),
    where === 'new' ? [
      h('input', { id: 'impname', keep: 'imp', placeholder: 'Protagonist name', value: n.protagonist.name || '' }),
      h('input', { id: 'impgenre', keep: 'imp', placeholder: 'Genre / setting', value: n.protagonist.genre || '' }),
      h('h3', {}, 'Add more characters'),
      castBuilder('import'),
      !n.traits.length ? h('p', { class: 'muted small' }, 'No traits in the file — traits that fit the story will be chosen for you.') : null,
      h('div', { class: 'row' },
        h('button', { disabled: S.busy, onclick: () => createFromImport(n) }, 'Create story'),
        h('button', { class: 'ghost', onclick: () => { S.importPreview = null; draw(); } }, 'Cancel')),
    ] : [
      opt('lore', `Characters & lore (${chars} characters, ${n.lore.length - chars} entries — same names are updated)`, true, !n.lore.length),
      opt('traits', `New traits (${n.traits.length}; existing traits keep their values)`, true, !n.traits.length),
      n.memory ? h('div', { class: 'row' }, opt('memory', 'Memory'),
        h('select', { id: 'imp_memmode', class: 'kind' }, h('option', { value: 'append' }, 'add to mine'), h('option', { value: 'replace' }, 'replace mine'))) : null,
      opt('note', "Author's note (replaces yours)", true, !n.authorsNote),
      opt('profile', 'Appearance & backstory (replaces yours)', false, !n.protagonist.appearance && !n.protagonist.backstory),
      opt('story', `Story passages (${n.story.length}, added to the end)`, true, !n.story.length),
      h('div', { class: 'row' },
        h('button', { disabled: S.busy, onclick: () => importIntoStory(n) }, 'Import'),
        h('button', { class: 'ghost', onclick: () => { S.importPreview = null; draw(); } }, 'Cancel')),
    ]);
}

// ---------- reading preferences, toasts, overlays ----------
const PREFS = {
  size: { s: '1rem', m: '1.1rem', l: '1.22rem', xl: '1.38rem' },
  spacing: { normal: '1.65', relaxed: '1.9' },
};
function applyPrefs() {
  const root = document.documentElement;
  root.dataset.theme = settings.theme;
  root.style.setProperty('--story-size', PREFS.size[settings.textSize] || PREFS.size.m);
  root.style.setProperty('--story-lh', PREFS.spacing[settings.spacing] || PREFS.spacing.normal);
}

let toastFor = null, toastTimer = null;
// our own symbol in front becomes an icon; the words somebody typed keep their emoji
const noticeParts = (n) => { const m = String(n).match(/^(📱\s*)([\s\S]*)$/u); return m ? [...iconify(m[1]), h('span', {}, m[2])] : iconify(n); };
function syncToast() {
  let t = document.getElementById('toast');
  if (!t) { t = h('div', { id: 'toast', class: 'toast', role: 'status', onclick: () => {
    // a long one opens up on the first tap; any other tap puts it away
    if (!t.dataset.full && t.scrollHeight > t.clientHeight + 4) { t.dataset.full = '1'; t.classList.add('full'); clearTimeout(toastTimer); return; }
    S.notice = ''; syncToast(); } }); document.body.append(t); }
  if (!S.notice) { t.className = 'toast'; toastFor = null; return; }
  t.replaceChildren(h('span', {}, ...noticeParts(S.notice))); t.className = `toast show${toastFor === S.notice && t.dataset.full ? ' full' : ''}`;
  if (toastFor !== S.notice) {
    toastFor = S.notice; clearTimeout(toastTimer); delete t.dataset.full; t.classList.remove('full');
    const shown = S.notice;
    toastTimer = setTimeout(() => { if (S.notice === shown) { S.notice = ''; syncToast(); } }, Math.min(6000, 3000 + shown.length * 20));
  }
}

function sheet(title, ...kids) {
  return h('div', { class: 'overlay', onclick: (e) => { if (e.target.classList.contains('overlay')) { S.sheet = null; S.lightbox = null; draw(); } } },
    h('div', { class: 'sheet', role: 'dialog', 'aria-label': title },
      h('div', { class: 'sheethead' }, h('h2', {}, title), h('button', { class: 'ghost small', onclick: () => { S.sheet = null; S.lightbox = null; draw(); } }, 'Done')),
      ...kids));
}
// Quick fix for who's in the scene: one tap per character.
function openAddCharacter() {
  S.sheet = { type: 'who' };
  S.castForm = { where: 'story', edit: null, key: `story:new:${Date.now()}` };
  draw();
  requestAnimationFrame(() => { document.getElementById('nc_name')?.scrollIntoView({ block: 'center' }); document.getElementById('nc_name')?.focus(); });
}
async function saveHereSnapshot() {
  const last = [...S.messages].reverse().find((x) => x.role === 'narrator' && x.id);
  if (!last) return;
  last.meta = { ...(last.meta || {}), here: npcs().filter((l) => l.present).map((l) => l.name) };
  const { error } = await S.sb.from('messages').update({ roll: last.meta }).eq('id', last.id);
  if (error) throw error;
}
function dreamSheet() {
  const go = (dreamOf) => { S.sheet = null; runTurn('dream', { dreamOf }); };
  const list = npcs();
  return sheet('💭 A dream',
    h('p', { class: 'muted small' }, 'Tonight you dream. Nothing in it really happens — no stats or scenes change — but it can hint at what someone secretly wants.'),
    h('div', { class: 'wholist' },
      h('button', { class: 'whorow', onclick: () => go('') }, h('span', { class: 'avatar empty' }, '✦'), h('span', { class: 'grow' }, 'Whatever comes')),
      ...list.map((l) => h('button', { class: 'whorow', onclick: () => go(l.name) }, face(l.name), h('span', { class: 'grow' }, `About ${l.name}`)))));
}
function whoSheet() {
  const list = npcs();
  const toggle = async (e) => { try { await setPresent([e.name], !e.present); await saveHereSnapshot(); S.whoEdited = true; draw(); } catch (err) { fail(err); } };
  return sheet('Who’s here?',
    h('p', { class: 'muted small' }, 'The narrator writes with the characters marked here. Tap to fix anyone the story got wrong.'),
    list.length ? h('div', { class: 'wholist' }, ...list.map((e) => h('button', { class: `whorow ${e.present ? 'on' : ''}`, 'aria-pressed': String(!!e.present), onclick: () => toggle(e) },
      face(e.name), h('span', { class: 'grow' }, e.name), h('span', { class: 'whostate' }, e.present ? '● Here' : '○ Not here'))))
      : h('p', { class: 'muted' }, 'No characters yet.'),
    list.some((e) => e.present) ? h('button', { class: 'ghost full', onclick: async () => { try { await setPresent(list.map((e) => e.name), false); await saveHereSnapshot(); draw(); } catch (err) { fail(err); } } }, 'Nobody else is here') : null,
    h('h3', {}, 'Someone new'),
    castBuilder('story', { onSave: async (c, here) => {
      if (S.lore.some((l) => l.name.toLowerCase() === c.name.toLowerCase())) throw new Error(`${c.name} is already in your story.`);
      await persistLore({ ...castEntry(c), present: here || undefined });
      if (!c.appearance) { const e = S.lore.find((l) => l.name === c.name); if (e) describeLook(e).catch(() => {}); }
      if (here) await saveHereSnapshot();
      S.notice = here ? `${c.name} is in the scene now.` : `${c.name} added — bring them in whenever you like.`;
    } }));
}
function overlays() {
  if (S.lightbox) {
    const L = S.lightbox;
    return h('div', { class: 'overlay dark', onclick: (e) => { if (!e.target.closest('a,button,video')) { S.lightbox = null; draw(); } } },
      h('figure', { class: 'lightbox' }, L.clip ? clipFull(L) : h('img', { src: L.url, alt: L.caption }),
        h('figcaption', {}, L.caption,
          h('div', { class: 'row' },
            ...(L.actions || []).map(([label, fn]) => h('button', { class: 'ghost small', onclick: (ev) => { ev.stopPropagation(); fn(); } }, label)),
            h('a', { class: 'btn ghost small', href: L.url, download: `${(L.caption || 'image').replace(/\W+/g, '_').slice(0, 40)}.jpg` }, '⬇ Save'),
            h('button', { class: 'ghost small', onclick: () => { S.lightbox = null; draw(); } }, 'Close')))));
  }
  if (S.sheet === 'settings') return settingsSheet();
  if (S.sheet?.type === 'hub') return hubSheet();
  if (S.sheet?.type === 'npc') return npcCard(S.sheet.name);
  if (S.sheet?.type === 'who') return whoSheet();
  if (S.sheet?.type === 'dream') return dreamSheet();
  if (S.sheet?.type === 'wardrobe') return wardrobeSheet();
  if (S.sheet?.type === 'inbox') return inboxSheet();
  if (S.sheet?.type === 'phone') return phoneSheet();
  if (S.sheet?.type === 'chapter') return chapterSheet();
  if (S.sheet?.type === 'animate') return animateSheet();
  if (S.sheet?.type === 'redraw') return redrawSheet();
  if (S.sheet?.type === 'video') return videoSheet();
  if (S.sheet?.type === 'companion') return companionSheet();
  if (S.sheet?.type === 'passwords') return passwordsSheet();
  if (S.sheet?.type === 'shot') return shotSheet();
  if (S.sheet?.type === 'quickpic') return quickPicSheet();
  return null;
}

function segmented(current, options, onPick) {
  return h('div', { class: 'seg-ctl' }, ...options.map(([v, l]) =>
    h('button', { class: current === v ? 'on' : '', onclick: () => onPick(v) }, l)));
}
// 🔑 Two different secrets: the account password (signing in) and the encryption passphrase (unlocking stories).
function passwordsSheet() {
  const st = S.sheet;
  const note = (k) => st[k] ? h('p', { class: `small ${st[k].ok ? 'okmsg' : 'errmsg'}` }, st[k].text) : null;
  const say = (k, ok, text) => { st[k] = { ok, text }; st.busy = null; draw(); };
  const changeAccount = async () => {
    const pw = val('pw_new'), pw2 = val('pw_new2'), code = st.needCode ? val('pw_code').trim() : '';
    if (pw.length < 8) return say('acct', false, 'Use at least 8 characters.');
    if (pw !== pw2) return say('acct', false, 'The two new passwords don’t match.');
    st.busy = 'acct'; st.acct = null; draw();
    const { error } = await S.sb.auth.updateUser(code ? { password: pw, nonce: code } : { password: pw });
    if (!error) { st.needCode = false; return say('acct', true, '✓ Account password changed. Use it next time you sign in.'); }
    if (/reauth|nonce|recent/i.test(error.message || '')) { // Supabase wants a fresh check: it emails a code
      const r = await S.sb.auth.reauthenticate();
      if (r.error) return say('acct', false, r.error.message);
      st.needCode = true; st.keepPw = pw;
      return say('acct', false, 'For safety, Supabase sent a code to your email. Enter it below and press Change again.');
    }
    say('acct', false, error.message || 'Couldn’t change the password.');
  };
  const changePass = async () => {
    const cur = val('pp_cur'), nx = val('pp_new'), nx2 = val('pp_new2');
    if (nx.length < 8) return say('pass', false, 'Use at least 8 characters.');
    if (nx !== nx2) return say('pass', false, 'The two new passphrases don’t match.');
    if (nx === cur) return say('pass', false, 'That’s the same as the current one.');
    st.busy = 'pass'; st.pass = null; draw();
    try {
      const fields = await rewrapForPassphrase(cur, nx, S.profile);
      if (!fields) return say('pass', false, 'The current passphrase is wrong.');
      const { data, error } = await S.sb.from('profiles').update(fields).eq('user_id', S.session.user.id).select().single();
      if (error) {
        if (/wrap_salt|wrapped_key|column/i.test(error.message || '')) return say('pass', false, 'One-time setup needed: run supabase/migrations/003_passphrase_change.sql in your Supabase SQL editor, then try again. Nothing was changed.');
        return say('pass', false, error.message);
      }
      S.profile = data;
      say('pass', true, '✓ Passphrase changed. Your stories didn’t need re-encrypting; the old passphrase no longer opens them. Other devices stay unlocked until you lock them.');
    } catch (e) { say('pass', false, String(e?.message || e)); }
  };
  return sheet('🔑 Password & passphrase',
    h('h3', {}, 'Account password'),
    h('p', { class: 'muted small' }, `What you sign in with${S.session?.user?.email ? ` (${S.session.user.email})` : ''}.`),
    h('input', { id: 'pw_new', type: 'password', autocomplete: 'new-password', placeholder: 'New password', value: st.keepPw || '' }),
    h('input', { id: 'pw_new2', type: 'password', autocomplete: 'new-password', placeholder: 'Repeat new password', value: st.keepPw || '' }),
    st.needCode ? h('input', { id: 'pw_code', inputmode: 'numeric', autocomplete: 'one-time-code', placeholder: 'Code from the email' }) : null,
    h('button', { disabled: !!st.busy, onclick: changeAccount }, st.busy === 'acct' ? 'Changing…' : 'Change password'),
    note('acct'),
    h('h3', {}, 'Encryption passphrase'),
    h('p', { class: 'muted small' }, 'What unlocks your stories. It never leaves this device, so nobody can reset it for you — you need the current one to change it.'),
    h('input', { id: 'pp_cur', type: 'password', autocomplete: 'current-password', placeholder: 'Current passphrase' }),
    h('input', { id: 'pp_new', type: 'password', autocomplete: 'new-password', placeholder: 'New passphrase (8+ characters)' }),
    h('input', { id: 'pp_new2', type: 'password', autocomplete: 'new-password', placeholder: 'Repeat new passphrase' }),
    h('button', { disabled: !!st.busy, onclick: changePass }, st.busy === 'pass' ? 'Changing… (a few seconds)' : 'Change passphrase'),
    note('pass'));
}
// ---------- 💾 storage & backup ----------
// The free Supabase database holds 500 MB. Pictures are most of it, so: a meter, a one-tap shrink for older pictures,
// and a backup file (everything stays encrypted inside it — it's useless without your passphrase).
const BACKUP_TABLES = ['characters', 'messages', 'traits', 'lore_entries', 'decisions', 'images'];
async function allRows(table, cols = '*') {
  const out = [];
  for (let from = 0; ; from += 500) {
    const { data, error } = await S.sb.from(table).select(cols).order('created_at').order('id').range(from, from + 499);
    if (error) throw error;
    out.push(...data); if (data.length < 500) break;
  }
  return out;
}
async function storageInfo() {
  const [all, small] = await Promise.all([
    S.sb.from('images').select('id', { count: 'exact', head: true }),
    S.sb.from('images').select('id', { count: 'exact', head: true }).like('data_ct', 'b1:%')]);
  const total = all.count || 0, fresh = small.count || 0, old = total - fresh;
  return { total, fresh, old, mb: Math.round((fresh * 0.14 + old * 0.45) * 10) / 10 };
}
async function shrinkOldPictures() {
  S.storage = { ...(S.storage || {}), busy: true, done: 0 }; draw();
  const skip = new Set();
  try {
    for (;;) {
      let q = S.sb.from('images').select('id,data_ct,data_iv').not('data_ct', 'like', 'b1:%').order('id').limit(4);
      if (skip.size) q = q.not('id', 'in', `(${[...skip].join(',')})`);
      const { data, error } = await q;
      if (error) throw error;
      if (!data.length) break;
      for (const r of data) {
        const url = await safeDecrypt(r.data_ct, r.data_iv);
        if (!url || !url.startsWith('data:image')) { skip.add(r.id); continue; }  // unreadable: leave it exactly as it is
        const small = await toJpegDataUrl(url);
        const { error: ue } = await S.sb.from('images').update(await sealPicture(small)).eq('id', r.id);
        if (ue) throw ue;
        const mine = S.images.find((i) => i.id === r.id); if (mine) mine.url = small;
        S.storage.done++; draw();
      }
    }
    S.notice = `✓ Shrank ${S.storage.done} older picture${S.storage.done === 1 ? '' : 's'}.`;
  } catch (e) { S.error = `Couldn’t finish shrinking: ${e.message} (what’s done is kept — tap again to continue)`; }
  S.storage = { ...(await storageInfo().catch(() => ({}))), busy: false }; draw();
}
async function downloadBackup({ pictures = true } = {}) {
  S.storage = { ...(S.storage || {}), backing: true }; draw();
  try {
    const { data: prof, error: pe } = await S.sb.from('profiles').select('*').eq('user_id', S.session.user.id).single();
    if (pe) throw pe;
    const tables = {};
    for (const t of BACKUP_TABLES) {
      if (t === 'images' && !pictures) { tables[t] = (await allRows(t)).filter((r) => r.kind === 'portrait').map(({ user_id, ...r }) => r); continue; }
      tables[t] = (await allRows(t)).map(({ user_id, ...r }) => r);
    }
    const { user_id, id, created_at, updated_at, ...crypto } = prof;
    const file = { app: 'fable-forge', version: 1, made: new Date().toISOString(), note: 'Everything in here is encrypted with your passphrase.', profile: crypto, tables };
    const blob = new Blob([JSON.stringify(file)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
    a.download = `fable-forge-backup-${new Date().toISOString().slice(0, 10)}.json`; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    try { localStorage.setItem('ff_lastbackup', String(Date.now())); } catch {}
    S.notice = `✓ Backup saved (${(blob.size / 1048576).toFixed(1)} MB, ${tables.characters.length} stor${tables.characters.length === 1 ? 'y' : 'ies'}). Keep it somewhere safe.`;
  } catch (e) { S.error = `Backup failed: ${e.message}`; }
  S.storage = { ...(S.storage || {}), backing: false }; draw();
}
async function restoreBackup(fileEl) {
  const f = fileEl.files?.[0]; if (!f) return;
  try {
    const b = JSON.parse(await f.text());
    if (b?.app !== 'fable-forge' || !b.tables) throw new Error('That isn’t a Fable Forge backup file.');
    const same = b.profile?.key_check === S.profile.key_check && b.profile?.key_check_iv === S.profile.key_check_iv;
    if (!same) {
      if (S.characters.length) throw new Error('This backup was made with a different passphrase setup. Restore it into an empty account (no stories yet), then unlock with the passphrase you used back then.');
      if (!confirm('This account is empty. Switch it to the backup’s encryption? You’ll then unlock with the passphrase you used when the backup was made.')) return;
      const { key_check, key_check_iv, enc_salt, wrap_salt, wrapped_key, wrapped_key_iv } = b.profile;
      const { error } = await S.sb.from('profiles').update({ key_check, key_check_iv, enc_salt, ...(wrapped_key ? { wrap_salt, wrapped_key, wrapped_key_iv } : {}) }).eq('user_id', S.session.user.id);
      if (error) throw error;
    }
    let added = 0;
    for (const t of BACKUP_TABLES) {
      const rows = (b.tables[t] || []).map(({ user_id, ...r }) => r);
      for (let i = 0; i < rows.length; i += 100) {
        const { data, error } = await S.sb.from(t).upsert(rows.slice(i, i + 100), { onConflict: 'id', ignoreDuplicates: true }).select('id');
        if (error) throw error;
        added += data?.length || 0;
      }
    }
    alert(`Restored ${added} item${added === 1 ? '' : 's'} (anything already here was left alone). The app will reload now.`);
    location.reload();
  } catch (e) { S.error = `Restore failed: ${e.message}`; draw(); }
  finally { fileEl.value = ''; }
}
function storageCard() {
  const st = S.storage || {};
  if (!st.loaded && !st.loading) { S.storage = { loading: true }; storageInfo().then((i) => { S.storage = { ...i, loaded: true }; draw(); }).catch(() => { S.storage = { loaded: true }; draw(); }); }
  const last = Number((() => { try { return localStorage.getItem('ff_lastbackup'); } catch { return 0; } })()) || 0;
  return [h('h3', {}, '💾 Storage & backup'),
    st.loaded && st.total != null ? h('p', { class: 'small' }, `${st.total} picture${st.total === 1 ? '' : 's'} stored — about ${st.mb} MB of the free 500 MB database.`) : h('p', { class: 'muted small' }, 'Checking storage…'),
    st.old ? h('button', { class: 'ghost', disabled: st.busy, onclick: shrinkOldPictures }, st.busy ? `Shrinking… ${st.done || 0} done` : `🗜 Shrink ${st.old} older picture${st.old === 1 ? '' : 's'} (about 3× smaller, same look on a phone)`) : null,
    h('p', { class: 'muted small' }, `A backup is one file with all your stories, characters and pictures — still encrypted, so it only opens with your passphrase. ${last ? `Last backup: ${new Date(last).toLocaleDateString()}.` : 'No backup yet.'}`),
    h('div', { class: 'row' },
      h('button', { class: 'ghost', disabled: st.backing, onclick: () => downloadBackup({ pictures: true }) }, st.backing ? 'Preparing…' : '⬇ Download backup'),
      h('button', { class: 'ghost', disabled: st.backing, onclick: () => downloadBackup({ pictures: false }) }, '⬇ Without scene pictures (small)')),
    h('label', { class: 'ghost filebtn' }, '⬆ Restore from a backup', h('input', { type: 'file', accept: 'application/json,.json', hidden: true, onchange: (e) => restoreBackup(e.target) }))];
}

function settingsSheet() {
  const set = (k) => (v) => { settings[k] = v; applyPrefs(); draw(); };
  if (S.char && (!S.anlas || Date.now() - S.anlas.at > 60000) && !S.anlasLoading) fetchAnlas();
  return sheet('Settings',
    fold('s_read', 'sect setgroup', '📖 Reading', true,
    h('div', { class: 'muted small' }, 'Paragraphs'),
    segmented(settings.paragraphs, [['short', 'Short (phone)'], ['normal', 'Normal']], (v) => { settings.paragraphs = v; draw(); }),
    h('p', { class: 'muted small' }, 'Short: 2–3 sentences each and a new paragraph for every speaker. Passages stay the same length.'),
    h('h3', {}, '🚫 Words to avoid'),
    h('label', { class: 'muted small block' }, h('input', { type: 'checkbox', checked: settings.avoidGod, onchange: (e) => { settings.avoidGod = e.target.checked; draw(); } }),
      ' No “God” — “oh my God” becomes “oh my gosh”, “thank God” “thank goodness”, “goddamn” “damn” (a lowercase god in a fantasy story stays)'),
    h('input', { id: 'avoidwords', value: settings.avoidWords.join(', '), placeholder: 'Other words to avoid, comma-separated',
      onchange: (e) => { settings.avoidWords = e.target.value.split(',').map((w) => w.trim()).filter((w) => w.length > 1).slice(0, 20); draw(); } }),
    h('p', { class: 'muted small' }, 'The narrator is told not to use them; anything that slips through is rewritten (other words become “—”). Also applies to older passages and texts.'),
    h('div', { class: 'muted small' }, 'Text size'), segmented(settings.textSize, [['s', 'S'], ['m', 'M'], ['l', 'L'], ['xl', 'XL']], set('textSize')),
    h('div', { class: 'muted small' }, 'Line spacing'), segmented(settings.spacing, [['normal', 'Normal'], ['relaxed', 'Relaxed']], set('spacing')),
    h('div', { class: 'muted small' }, 'Theme'), segmented(settings.theme, [['dark', 'Dark'], ['sepia', 'Sepia'], ['light', 'Light']], set('theme')),
    navigator.vibrate ? h('label', { class: 'muted small block' }, h('input', { type: 'checkbox', checked: settings.haptics, onchange: (e) => { settings.haptics = e.target.checked; } }), 'A light buzz when you press a button') : null,
    h('p', { class: 'prose sample' }, 'The rain had not stopped for three days, and the lanterns of Greyhaven burned low.')),
    fold('s_story', 'sect setgroup', '✦ Story & AI', false,
    h('h3', {}, 'Choices'),
    h('label', { class: 'muted small block' }, h('input', { type: 'checkbox', checked: settings.choices, onchange: (e) => { settings.choices = e.target.checked; draw(); } }),
      ' 🔀 Choices — four things you could do appear under each new passage. Tap one to play it, tap its pencil to change it first, or write your own as always (one extra AI request per passage)'),
    h('h3', {}, 'Dice'),
    h('p', { class: 'muted small' }, 'Besides crucial moments the narrator asks you to roll for, Do and Talk actions sometimes get a surprise roll. Talking to someone hostile is harder.'),
    h('select', { id: 'surprise', onchange: (e) => { settings.surprise = Number(e.target.value); S.notice = 'Dice setting saved.'; draw(); } },
      ...[[0, 'Never — only when the narrator asks'], [10, 'Rarely (about 1 in 10)'], [20, 'Sometimes (about 1 in 5)'], [35, 'Often (about 1 in 3)'], [50, 'Very often (about 1 in 2)']]
        .map(([v, l]) => h('option', { value: v, selected: settings.surprise === v }, l))),
    paceChoice(),
    h('label', { class: 'muted small block' }, h('input', { type: 'checkbox', checked: settings.eventTexts, onchange: (e) => { settings.eventTexts = e.target.checked; draw(); } }),
      ' 📱 Characters text you first — after a big moment together, when they’re jealous, when they miss you, or when you didn’t show up'),
    spicy() ? h('label', { class: 'muted small block' }, h('input', { type: 'checkbox', checked: settings.lateTexts, onchange: (e) => { settings.lateTexts = e.target.checked; draw(); } }),
      ' 🌙 Late-night texts — after 9 pm, characters who want you text first (bolder the higher their 🌡️ desire)') : null,
    h('h3', {}, '✦ Iris'),
    h('label', { class: 'muted small block' }, h('input', { type: 'checkbox', checked: settings.companion, onchange: (e) => { settings.companion = e.target.checked; draw(); } }),
      ' ✦ Iris, your companion — she watches your choices and tells you what she thinks: proud when you do right, guilt-trips when you don’t, a grade at each chapter’s end'),
    h('h3', {}, 'Consistency'),
    h('label', { class: 'muted small block' }, h('input', { type: 'checkbox', checked: settings.continuity, onchange: (e) => { settings.continuity = e.target.checked; } }),
      ' 🧩 Continuity check — each passage is checked against 📌 Facts, Memory and who’s here; clear contradictions are fixed before it’s saved'),
    h('h3', {}, 'Characters'),
    h('label', { class: 'muted small block' }, h('input', { type: 'checkbox', checked: settings.trackCast, onchange: (e) => { settings.trackCast = e.target.checked; } }),
      'Track the cast automatically — notice who enters and leaves, and create a profile (summary, stats, image prompt) for new named characters'),
    h('div', { class: 'muted small' }, 'New named characters'),
    segmented(settings.newChars, [['auto', '✦ Add automatically'], ['ask', '👤 Ask me first']], (v) => { settings.newChars = v; draw(); }),
    h('p', { class: 'muted small' }, 'Either way, unnamed people who matter (“the barista”) get a ＋ under the passage so you can make them characters.'),
    h('label', { class: 'muted small block' }, h('input', { type: 'checkbox', checked: settings.paintNew, onchange: (e) => { settings.paintNew = e.target.checked; } }),
      'Paint a portrait for each new character automatically (free on Opus; otherwise uses Anlas)'),
    S.char ? [
      h('h3', {}, 'Writer'),
      segmented(settings.writer, [['xialong', 'Xialong'], ['glm', 'GLM-4.6']], (v) => { settings.writer = v; S.saidWriter = false; draw(); }),
      h('p', { class: 'muted small' }, settings.writer === 'xialong' ? 'NovelAI’s storytelling model writes the story and everyone’s texts (Opus). GLM-4.6 keeps track of stats, scenes and promises.' : 'GLM-4.6 writes everything. Switch back any time — it applies from the next passage.'),
      h('h3', {}, 'Narrator style (this story)'),
      h('select', { onchange: (ev) => { setStoryStyle(ev.target.value); S.notice = 'Narrator style saved — it applies from the next passage.'; draw(); } },
        ...STYLES.filter(([k]) => k !== 'steamy' || spicy()).map(([k, l]) => h('option', { value: k, selected: storyStyle() === k }, l))),
      h('p', { class: 'muted small' }, 'Sets tone and pacing in one go. Your Author’s Note still applies on top.'),
      h('h3', {}, 'Passage length'),
      segmented(settings.passageLength, [['short', 'Short'], ['medium', 'Medium'], ['long', 'Long']], (v) => { settings.passageLength = v; draw(); }),
      h('p', { class: 'muted small' }, 'Short ≈ 1–2 paragraphs, Medium ≈ 3–4, Long ≈ 5–7. If a passage runs out of room it carries on by itself, ending on a full sentence.'),
      h('h3', {}, 'Romance & heat (this story)'),
      segmented(spice().heat, [['fade', 'Fade to black'], ['suggestive', 'Suggestive'], ['explicit', 'Explicit']], (v) => { setSpice({ heat: v }); draw(); }),
      h('p', { class: 'muted small' }, 'Adults only: romance and intimate scenes only ever include characters whose age is set to 18+ on their card. Characters keep their boundaries and can say no.'),
      adultCheck(),
      spicy() ? [
        h('div', { class: 'muted small' }, 'Characters take the initiative'),
        h('select', { id: 'initiative', onchange: (ev) => { setSpice({ initiative: Number(ev.target.value) }); } },
          ...[[0, 'Never'], [8, 'Rarely'], [15, 'Sometimes'], [30, 'Often']].map(([v, l]) => h('option', { value: v, selected: spice().initiative === v }, l))),
        h('p', { class: 'muted small' }, 'When attraction or tension runs high (7+), a character may make a move on their own — a late-night text, showing up at your door, pulling you aside.'),
        spice().heat === 'explicit' ? h('label', { class: 'muted small block' }, h('input', { type: 'checkbox', checked: spice().art, onchange: (ev) => { setSpice({ art: ev.target.checked }); draw(); } }),
          '🔞 Explicit pictures (only when everyone shown is a confirmed adult). Pictures stay blurred until you tap them.') : null,
      ] : null] : null),
    fold('s_pics', 'sect setgroup', '🎨 Pictures', false,
    h('label', { class: 'muted small block' }, h('input', { type: 'checkbox', checked: settings.bubbles, onchange: (e) => { settings.bubbles = e.target.checked; draw(); } }),
      '💬 Speech bubbles on pictures (the last lines spoken, next to whoever said them)'),
    h('label', { class: 'muted small block' }, h('input', { type: 'checkbox', checked: settings.clips, onchange: (e) => { settings.clips = e.target.checked; draw(); } }),
      '✨ Play animated pictures right in the story'),
    h('div', { class: 'muted small' }, 'Auto-picture'),
    segmented(settings.autoPicture, [['every', 'Every passage'], ['smart', 'Big moments'], ['off', 'Off']], (v) => { settings.autoPicture = v; draw(); }),
    h('p', { class: 'muted small' }, 'Paints each new passage in the background and puts the picture under it. “Big moments” = new scenes, intimate moments, surprises and every third passage.'),
    h('div', { class: 'muted small' }, 'Shot planning'),
    segmented(settings.planning, [['quick', 'Quick'], ['full', 'Detailed']], (v) => { settings.planning = v; S.notice = v === 'full' ? 'Detailed planning is back. It applies to the next picture.' : 'Quick planning is on. It applies to the next picture.'; draw(); }),
    h('p', { class: 'muted small' }, 'What happens before a picture is painted. “Quick” describes the scene once, so it’s ready sooner. “Detailed” is the longer plan used before; it can catch more in complicated scenes.'),
    h('div', { class: 'muted small' }, 'Art style'),
    h('select', { onchange: (ev) => { settings.artStyle = ev.target.value; S.notice = 'Art style saved — it applies to the next picture.'; draw(); } },
      ...[['anime', 'Anime (clean, vibrant)'], ['screencap', 'Anime screencap (TV look)'], ['soft', 'Soft anime illustration'], ['vivid', 'Anime game CG (dramatic light)'],
        ['manga', 'Manga (black & white)'], ['semireal', 'Semi-realistic']].map(([v, l]) => h('option', { value: v, selected: settings.artStyle === v }, l))),
    h('div', { class: 'muted small' }, 'Image model'),
    segmented(settings.imageModel, [['v5', 'V5 (best)'], ['v45', 'V4.5']], (v) => { settings.imageModel = v; draw(); }),
    h('p', { class: 'muted small' }, settings.imageModel === 'v5'
      ? 'Sharper faces and backgrounds, and it follows the scene in plain sentences. Free on Opus up to a limit that refills over about a week; when that runs out, V4.5 takes over so nothing costs Anlas.'
      : 'Free on Opus with no limit, but less detailed and looser about who is doing what.'),
    h('div', { class: 'muted small' }, 'Keep faces and outfits the same (uses portraits)'),
    segmented(settings.refMode, [['solo', 'One person'], ['all', 'Two people'], ['off', 'Off']], (v) => { settings.refMode = v; S.refRest = 0; draw(); }),
    h('p', { class: 'muted small' }, settings.refMode === 'off' ? 'No Anlas used. Looks come from the character’s description only.'
      : settings.refMode === 'all' ? 'Up to two portraits per picture, 5 Anlas each. V5 only, and experimental: the two looks can blend into each other.'
        : 'When one person is in the picture, their portrait guides it: 5 Anlas per picture. Not used when anyone is undressed.'),
    anlasLine()),
    fold('s_voice', 'sect setgroup', '🔊 Voice & music', false,
    segmented(settings.ttsEngine, [['novelai', 'NovelAI'], ['kokoro', 'Natural (free)'], ['device', 'Phone']], (v) => { settings.ttsEngine = v; draw(); }),
    h('p', { class: 'muted small' }, settings.ttsEngine === 'novelai'
      ? 'Unlimited with your NovelAI subscription. Voices come from name “seeds” (e.g. Maria, James); seedmix:Name+Other blends two. If NovelAI can’t be reached, your phone’s voices take over.'
      : settings.ttsEngine === 'kokoro'
        ? '27 natural-sounding voices that run on this device (Kokoro). Free and offline after a one-time download; each passage takes a few seconds to start (faster on newer phones).'
        : 'Free and offline, using the voices built into this device. Quality depends on your phone — iPhones can download better ones in Settings → Accessibility → Spoken Content → Voices.'),
    settings.ttsEngine === 'kokoro' ? h('div', { id: 'kokorostatus' }, kokoroStatus()) : null,
    h('label', { class: 'muted small block' }, h('input', { type: 'checkbox', checked: settings.castVoices, onchange: (e) => { settings.castVoices = e.target.checked; } }),
      'Characters speak their dialogue in their own voices (set each one on their card)'),
    h('div', { class: 'muted small' }, 'Narrator'),
    voicePicker({ id: 'voice', value: settings.ttsEngine === 'device' ? settings.deviceNarrator : settings.ttsEngine === 'kokoro' ? settings.kokoroNarrator : settings.voice,
      onPick: (v) => { if (settings.ttsEngine === 'device') settings.deviceNarrator = v; else if (settings.ttsEngine === 'kokoro') settings.kokoroNarrator = v || KOKORO_NARRATOR; else settings.voice = v || 'Aini'; },
      test: () => readAloud('Shall we begin? The story is waiting.', { only: 'narrator' }) }),
    S.char ? [h('div', { class: 'muted small' }, `You (${S.char.name}) — when the story quotes you`), yourVoiceEditor()] : null,
    settings.ttsEngine !== 'novelai' ? h('label', { class: 'muted small block tune' }, 'Reading speed (everyone) ',
      h('input', { type: 'range', min: 0.7, max: 1.4, step: 0.05, value: settings.readSpeed,
        oninput: (ev) => { ev.target.nextSibling.textContent = `${Number(ev.target.value).toFixed(2)}×`; }, onchange: (ev) => { settings.readSpeed = Number(ev.target.value); } }),
      h('span', {}, `${settings.readSpeed.toFixed(2)}×`)) : null,
    h('label', { class: 'muted small block' }, h('input', { type: 'checkbox', checked: settings.autoRead, onchange: (e) => { settings.autoRead = e.target.checked; } }), 'Read new passages aloud automatically'),
    h('label', { class: 'muted small block' }, h('input', { type: 'checkbox', checked: settings.musicMix, onchange: (e) => { settings.musicMix = e.target.checked; audioMode(speaking); } }),
      'Keep my music playing (voices play over it; on iPhone they follow the silent switch)')),
    fold('s_acct', 'sect setgroup', '👤 Account & app', false,
      h('button', { class: 'ghost', onclick: () => { S.sheet = { type: 'passwords' }; draw(); } }, '🔑 Change password or passphrase'),
      ...storageCard(),
      h('h3', {}, `🏆 Achievements (${Object.keys(earned()).length}/${Object.keys(ACHIEVEMENTS).length})`),
      h('details', {}, h('summary', { class: 'muted small' }, 'Show'), achievementsList()),
      h('h3', {}, 'App'),
    onNetlify ? [h('div', { class: 'muted small' }, 'Server'),
      segmented(apiPref(), [['auto', 'Render (no time limit)'], ['here', 'Netlify']], (v) => { try { localStorage.setItem('ff_backend', v); } catch {} probeRender().then(draw); draw(); }),
      h('p', { class: 'muted small' }, backend.state === 'render' ? '✓ Using Render — long passages and checks run in full.'
        : backend.state === 'waking' ? '⏳ Render is waking up (free plan, up to a minute) — using Netlify until it answers.' : 'Using Netlify (30-second limit per request).')] : null,
      h('div', { class: 'row' },
        h('button', { class: 'ghost', onclick: refreshApp }, '↻ Refresh app'),
        h('button', { class: 'ghost danger', onclick: () => { S.sheet = null; forgetKey(); S.sb.auth.signOut(); } }, 'Sign out')),
      h('p', { class: 'muted small' }, 'Refresh reloads the latest version and brings you back here. You stay unlocked until you fully close the app.')));
}

// ---------- Anlas ----------
async function fetchAnlas() {
  if (!S.session) return;
  S.anlasLoading = true;
  try {
    const r = await fetch('/api/anlas', { headers: authHeaders() });
    const j = await r.json().catch(() => ({}));
    S.anlas = r.ok ? { ...j, at: Date.now() } : { error: j.error || `Error ${r.status}`, at: Date.now() };
  } catch (e) { S.anlas = { error: e.message, at: Date.now() }; }
  S.anlasLoading = false;
  const el = document.getElementById('anlas'); if (el) el.replaceWith(anlasLine());
}
function anlasLine() {
  const a = S.anlas;
  return h('div', { id: 'anlas', class: 'muted small anlas' },
    !a ? 'Anlas: checking…' : a.error ? `Anlas: unavailable (${a.error})`
      : `Anlas balance: ${a.anlas.toLocaleString()}${a.tier ? ` · ${a.tier}` : ''}${a.tier === 'Opus' ? ' — pictures without a portrait reference are free' : ''}${a.v5 ? ` · V5 limit: ${a.v5.over ? 'used up, refilling' : `${a.v5.percent}% left`}` : ''}`);
}

// ---------- dice overlay ----------
function showDice(roll) {
  document.getElementById('diceov')?.remove();
  const num = h('div', { class: 'd20num' }, '?');
  const info = h('div', { class: 'diceinfo' }, roll.surprise ? 'Fate steps in…' : (roll.reason || 'The die is cast…'));
  const ov = h('div', { id: 'diceov', class: 'diceov', onclick: () => ov.remove() },
    h('div', { class: 'dicecard' }, h('div', { class: 'd20' }, num), info));
  document.body.append(ov);
  const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  let n = 0;
  const finish = () => {
    num.textContent = roll.d20;
    ov.classList.add('landed', outcomeClass(roll.outcome));
    info.replaceChildren(
      h('div', { class: 'diceout' }, roll.outcome),
      h('div', { class: 'muted small' }, `${roll.trait || 'Unskilled'}: ${roll.d20} ${roll.modifier >= 0 ? '+' : '−'} ${Math.abs(roll.modifier)} = ${roll.total} vs DC ${roll.dc}`));
    setTimeout(() => ov.remove(), 1600);
  };
  if (still) return finish();
  const spin = () => { if (n++ < 14) { num.textContent = 1 + Math.floor(Math.random() * 20); setTimeout(spin, 40 + n * 4); } else finish(); };
  spin();
}

// ---------- slim story bar & unified story hub ----------
const allStories = () => { S.sheet = null; stopReading(); S.moment = null; ambience(); document.body.classList.remove('inmoment'); S.char = null; S.selected = null; loadCharacters(); };
function openHub(tab = 'scene') {
  S.toolsOpen = false; S.barOpen = false;
  S.sheet = { type: 'hub', tab };
  draw();
}
function hubSheet() {
  const tab = S.sheet?.tab || 'scene';
  const onStage = npcs().filter((l) => l.present), st = sceneState() || {}, plan = settings.chapters ? chronicle()?.plan : null;
  const goTab = (t) => { S.sheet = null; S.tab = t; S.editing = null; S.selected = null; draw(); if (t === 'character' && (!S.anlas || Date.now() - S.anlas.at > 60000)) fetchAnlas(); };
  const goSheet = (sh) => { S.sheet = sh; draw(); };
  const rowBtn = (ic, title, sub, onclick, { disabled = false, badge = 0 } = {}) =>
    h('button', { class: 'hubrow', disabled, onclick },
      h('span', { class: 'hubic' }, icon(ic)),
      h('span', { class: 'hubmid' }, h('strong', {}, title), sub ? h('span', { class: 'muted small' }, sub) : null),
      badge ? h('span', { class: 'badge' }, String(badge)) : h('span', { class: 'hubarr muted' }, icon('right')));
  let body;
  if (tab === 'scene') {
    body = [
      st.place || st.time ? h('div', { class: 'hubmeta' },
        st.place ? h('div', {}, h('strong', {}, st.place)) : null,
        st.time ? h('div', { class: 'muted small' }, st.time) : null) : null,
      h('div', { class: 'hubsection' },
        h('div', { class: 'hublabel' }, 'In this scene'),
        h('div', { class: 'hubcast' },
          ...onStage.map((l) => h('button', { class: 'chip pick on', onclick: () => openCard(l.name) }, face(l.name), l.name.split(/\s+/)[0])),
          h('button', { class: 'chip pick', onclick: () => goSheet({ type: 'who' }) }, onStage.length ? '✎ Edit cast' : '＋ Who’s here'))),
      h('div', { class: 'hublist' },
        rowBtn('map', plan?.title || 'This chapter', plan?.goal ? fillNames(plan.goal, S.char.name) : 'Arc, pacing & chapter wishes', () => goSheet({ type: 'chapter' })),
        rowBtn('shirt', 'Scene & clothes', 'Location, mood, outfits & wardrobe', () => goSheet({ type: 'wardrobe' })),
        S.messages.length ? rowBtn('film', 'Visual novel view', 'Full-screen art & dialogue mode', () => { S.sheet = null; setVn(true); }) : null,
        S.messages.length ? rowBtn('camera', S.painting === 'scene' ? 'Painting…' : 'Picture this scene', 'Illustrate the latest passage', () => { S.sheet = null; pictureScene(); }, { disabled: !!S.painting || S.busy }) : null,
        rowBtn('film', 'Animate & videos', 'Bring story pictures to life', () => { S.sheet = null; openVideo(); }),
        rowBtn('thought', 'Dream sequence', 'A quiet, non-canon dream scene', () => goSheet({ type: 'dream' })),
        spicy() && !S.moment && presentAdults().length ? rowBtn('flame', 'Intimate moment', 'Steer pacing, mood & focus', () => { S.sheet = null; startMoment(presentAdults().map((l) => l.name), 'building', true); }) : null),
    ];
  } else if (tab === 'codex') {
    body = [
      h('div', { class: 'hublist' },
        rowBtn('user', S.char.name, `${S.char.genre} · traits, portrait & appearance`, () => goTab('character')),
        rowBtn('globe', 'World & lorebook', `${S.lore.filter((l) => l.kind !== 'character' && !l.chronicle).length} entries · memory, author’s note & import`, () => goTab('world')),
        rowBtn('users', 'Add a character', 'Introduce someone new to the story', () => openAddCharacter())),
      npcs().length ? h('div', { class: 'hubsection' },
        h('div', { class: 'hublabel' }, `Cast (${npcs().length})`),
        h('div', { class: 'hubcast' }, ...npcs().map((l) => h('button', { class: `chip pick${l.present ? ' on' : ''}`, onclick: () => openCard(l.name) }, face(l.name), l.name.split(/\s+/)[0])))) : null,
      S.traits.length ? h('div', { class: 'hubsection' },
        h('div', { class: 'hublabel' }, 'Your traits'),
        h('div', { class: 'sidebar-traits' }, ...S.traits.map(traitBar))) : null,
    ];
  } else if (tab === 'journal') {
    const chaps = chronicle()?.chapters || [];
    body = [
      h('div', { class: 'hublist' },
        rowBtn('book', 'Full journal & gallery', `${S.decisions.length} decisions · ${S.images.length} pictures · charts`, () => goTab('journal')),
        rowBtn('phone', 'Phone & updates', 'All conversations, calls & news', () => openPhone(), { badge: phoneUnreadAll() + unread() }),
        rowBtn('home', 'All stories', 'Switch story or start a new one', allStories)),
      chaps.length ? h('div', { class: 'hubsection' },
        h('div', { class: 'hublabel' }, `Chapters (${chaps.length})`),
        ...chaps.slice(-4).reverse().map((c) => h('div', { class: 'hubchap' }, h('strong', {}, `${c.n}. ${c.title}`), h('p', { class: 'muted small' }, cut(c.summary || '', 150))))) : null,
    ];
  } else {
    const setPref = (k) => (v) => { settings[k] = v; applyPrefs(); draw(); };
    body = [
      h('div', { class: 'hubsection' },
        h('div', { class: 'hublabel' }, 'Reading theme'),
        segmented(settings.theme, [['dark', 'Obsidian'], ['sepia', 'Sepia'], ['light', 'Light']], setPref('theme')),
        h('div', { class: 'hublabel' }, 'Text size'),
        segmented(settings.textSize, [['s', 'S'], ['m', 'M'], ['l', 'L'], ['xl', 'XL']], setPref('textSize')),
        h('div', { class: 'hublabel' }, 'Auto-picture'),
        segmented(settings.autoPicture, [['every', 'Every passage'], ['smart', 'Big moments'], ['off', 'Off']], (v) => { settings.autoPicture = v; draw(); }),
        paceChoice()),
      h('div', { class: 'hublist' },
        rowBtn('gear', 'All settings', 'Voices, heat, writer model, backup & account', () => goSheet('settings')),
        rowBtn('refresh', 'Refresh app', 'Reload the latest version right back here', refreshApp)),
    ];
  }
  return h('div', { class: 'overlay', onclick: (e) => { if (e.target.classList.contains('overlay')) { S.sheet = null; draw(); } } },
    h('div', { class: 'sheet hubsheet', role: 'dialog', 'aria-label': 'Story menu' },
      h('div', { class: 'sheethead' },
        h('h2', {}, S.char.name),
        h('button', { class: 'ghost small', onclick: () => { S.sheet = null; draw(); } }, 'Done')),
      h('div', { class: 'hubtabs', role: 'tablist' },
        ...[['scene', 'Scene'], ['codex', 'Codex'], ['journal', 'Journal'], ['settings', 'Settings']].map(([k, label]) =>
          h('button', { role: 'tab', 'aria-selected': String(tab === k), class: tab === k ? 'on' : '', onclick: () => { S.sheet = { type: 'hub', tab: k }; draw(); } }, label))),
      h('div', { class: 'hubbody' }, ...body)));
}

function storyBar() {
  const p = currentPortrait();
  const onStage = npcs().filter((l) => l.present);
  const st = sceneState() || {};
  const unreadTotal = phoneUnreadAll() + unread();
  return h('div', { class: 'sbar-wrap' },
    h('div', { class: 'sbar' },
      h('button', { class: 'sbicon sbhome', 'aria-label': 'All stories', title: 'All stories', onclick: allStories }, icon('home')),
      p ? h('img', { class: 'sbav', src: p.url, alt: S.char.name, title: S.char.name, onclick: () => openHub('codex') })
        : h('button', { class: 'sbav empty', 'aria-label': 'Your character', onclick: () => openHub('codex') }, S.painting === 'portrait' ? '🎨' : S.char.name[0]),
      h('button', { class: 'sbtitle', onclick: () => openHub('scene') },
        h('span', { class: 'sbname' }, st.place || S.char.name),
        h('span', { class: 'sbsub muted' }, onStage.length ? `with ${onStage.slice(0, 3).map((l) => l.name.split(/\s+/)[0]).join(', ')}${onStage.length > 3 ? ` +${onStage.length - 3}` : ''}` : (st.time || S.char.genre))),
      onStage.length ? h('div', { class: 'sbstack' },
        ...onStage.slice(0, 3).map((l) => h('button', { class: 'sbface', title: l.name, 'aria-label': `${l.name} — card`, onclick: () => openCard(l.name) }, face(l.name)))) : null,
      S.painting === 'scene' ? h('span', { class: 'sbbusy', title: 'Painting…' }, icon('palette')) : null,
      npcs().length ? h('button', { class: `sbicon${unreadTotal ? ' hasbadge' : ''}`, 'aria-label': unreadTotal ? `Phone, ${unreadTotal} unread` : 'Phone', title: 'Phone & messages', onclick: () => openPhone() },
        icon('phone'), unreadTotal ? h('i', { class: 'dotn' }, String(unreadTotal)) : null) : null,
      settings.companion ? h('button', { class: `irisorb${companionUnread() ? ' new' : ''}${companionBusy ? ' busy' : ''}`, 'aria-label': 'Iris, your companion', title: 'Iris — what she thinks of you', onclick: () => openCompanion() },
        companionBusy ? '…' : MOOD_FACE[companionData().log.at(-1)?.mood] || '✦') : null,
      h('button', { class: 'sbicon', 'aria-label': 'Story menu', title: 'Story hub (Scene, Codex, Journal, Settings)', onclick: () => openHub('scene') }, icon('menu'))));
}

// ---------- rewind & branch ----------
async function rewindTo(m) {
  const idx = S.messages.indexOf(m);
  const after = S.messages.length - 1 - idx;
  if (!after || S.busy || heldUp()) return;
  const nTexts = textsAfter(S.messages.slice(0, idx + 1).filter((x) => x.role === 'narrator').length);
  if (!confirm(`Rewind to here? The ${after} passage${after > 1 ? 's' : ''} after this one${nTexts ? ` and the ${nTexts === 1 ? 'text message' : `${nTexts} text messages`} sent since` : ''} will be deleted and the changes they caused undone.\n\nTip: “Branch” keeps the current story and starts a copy from here instead.`)) return;
  S.busy = true; S.notice = 'Rewinding…'; draw();
  try {
    while (S.messages.length - 1 > idx) {
      const last = lastMsg();
      if (last.role === 'narrator') await removeNarrator(last);
      else { const { error } = await S.sb.from('messages').delete().eq('id', last.id); if (error) throw error; S.messages.pop(); }
    }
    S.busy = false; S.selected = null; S.notice = nTexts ? 'Rewound, text messages too.' : 'Rewound.'; draw();
  } catch (e) { fail(e); }
}

async function branchFrom(m) {
  if (S.busy) return;
  const idx = S.messages.indexOf(m);
  const keep = S.messages.slice(0, idx + 1);
  const keepIds = new Set(keep.map((x) => x.id));
  // undo what later decisions did to traits and characters' stats
  const undo = {};
  for (const d of S.decisions) if (!keepIds.has(d.message_id)) for (const [k, v] of Object.entries(d.trait_changes || {})) undo[k] = (undo[k] || 0) + v;
  // and the phones: the copy only has the chats up to here
  const told = keep.filter((x) => x.role === 'narrator').length, back = new Map();
  for (const l of S.lore) { const r = l.chronicle ? rewindInbox(l, told) : rewindPerson(l, told); if (!r) continue; back.set(l.id, r.entry); for (const [k, v] of Object.entries(r.changes || {})) undo[k] = (undo[k] || 0) + v; }
  const base = S.char.name.replace(/ ⑂ \d+$/, '');
  const all = [...S.characters.filter((c) => c.id !== S.char.id), S.char];
  const used = all.filter((c) => c.name === base || c.name.startsWith(`${base} ⑂ `))
    .map((c) => Number((c.name.match(/ ⑂ (\d+)$/) || [0, 1])[1]));
  const siblings = Math.max(1, ...used);
  const name = `${base} ⑂ ${siblings + 1}`;
  S.busy = true; S.notice = `Creating “${name}”…`; draw();
  try {
    const enc = (v) => encrypt(S.key, v || '');
    const [bs, ap, an, me] = await Promise.all([enc(S.char.backstory), enc(S.char.appearance), enc(S.char.authorsNote), enc(S.char.memory)]);
    const kept = S.decisions.filter((d) => keepIds.has(d.message_id));
    const { data: ch, error } = await S.sb.from('characters').insert({
      name, genre: S.char.genre, turn_count: kept.length,
      backstory_ct: bs.ct, backstory_iv: bs.iv, appearance_ct: ap.ct, appearance_iv: ap.iv,
      authors_note_ct: an.ct, authors_note_iv: an.iv, memory_ct: me.ct, memory_iv: me.iv,
    }).select().single();
    if (error) throw error;
    const { error: te } = await S.sb.from('traits').insert(S.traits.map((t) => ({
      character_id: ch.id, name: t.name, description: t.description, keywords: t.keywords, is_custom: t.is_custom,
      value: Math.max(0, Math.min(20, t.value - (undo[t.name] || 0))) })));
    if (te) throw te;
    const later = S.messages.slice(idx + 1).map((x) => x.meta?.cast).filter(Boolean);
    const addedLater = new Set(later.flatMap((c) => c.added || []));
    const presence = new Map(S.lore.map((l) => [l.name, !!l.present]));
    const snap = [...keep].reverse().find((x) => x.role === 'narrator');
    if (Array.isArray(snap?.meta?.here)) for (const k of presence.keys()) presence.set(k, snap.meta.here.includes(k));
    else for (const c of [...later].reverse()) {
      for (const n of c.entered || []) presence.set(n, false);
      for (const n of c.left || []) presence.set(n, true);
    }
    const lore = S.lore.filter((l) => !(l.auto && addedLater.has(l.name))).map((l) => back.get(l.id) || l).map(({ id, ...l }) => {
      l = { ...l, present: presence.get(l.name) || undefined };
      if (!l.stats) return l;
      const stats = {};
      for (const [k, v] of Object.entries(l.stats)) stats[k] = Math.max(0, Math.min(statMax(v), v - (undo[`${l.name} · ${k}`] || 0)));
      return { ...l, stats };
    });
    if (lore.length) await insertLore(ch.id, lore);
    const idMap = new Map();
    for (let i = 0; i < keep.length; i += 100) {
      const slice = keep.slice(i, i + 100);
      const rows = [];
      for (const x of slice) { const e = await encrypt(S.key, x.text); rows.push({ character_id: ch.id, role: x.role, ciphertext: e.ct, iv: e.iv, roll: x.meta || x.roll || null, created_at: x.created_at }); }
      const { data, error: me2 } = await S.sb.from('messages').insert(rows).select();
      if (me2) throw me2;
      data.forEach((d, k) => idMap.set(slice[k].id, d.id));
    }
    if (kept.length) {
      const { error: de } = await S.sb.from('decisions').insert(kept.map((d) => ({
        character_id: ch.id, message_id: idMap.get(d.message_id), summary_ct: d.summary_ct, summary_iv: d.summary_iv,
        d20: d.d20, modifier: d.modifier, dc: d.dc, total: d.total, outcome: d.outcome, trait_used: d.trait_used,
        random_event: d.random_event, trait_changes: d.trait_changes, created_at: d.created_at })));
      if (de) throw de;
    }
    const pics = [];
    for (const p of S.images.filter((i) => i.kind === 'portrait' || keepIds.has(i.message_id))) if (await ensureImage(p).catch(() => null)) pics.push(p);
    for (const p of pics) {
      const { error: ie } = await S.sb.from('images').insert({ character_id: ch.id, kind: p.kind, message_id: p.message_id ? idMap.get(p.message_id) : null, ...(await sealPicture(p.url)) });
      if (ie) throw ie;
    }
    S.busy = false;
    S.characters.unshift(ch);
    await openCharacter(ch);
    S.notice = `Branched: you're now in “${name}”. The original is unchanged.`; draw();
  } catch (e) { fail(e); }
}

// ---------- charts: how traits and relationships changed ----------
const SVGNS = 'http://www.w3.org/2000/svg';
function svg(tag, attrs = {}, ...kids) {
  const el = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) el.setAttribute(k, v);
  for (const k of kids) if (k != null) el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  return el;
}
// values after each decision, rebuilt backwards from today's values
function changeHistory() {
  const now = {};
  for (const t of S.traits) now[t.name] = t.value;
  for (const e of npcs()) for (const [k, v] of Object.entries(e.stats || {})) now[`${e.name} · ${k}`] = v;
  const D = S.decisions.length;
  const canon = new Map(Object.keys(now).map((k) => [k.toLowerCase(), k]));
  const delta = (d, k) => { let sum = 0; for (const [kk, v] of Object.entries(d.trait_changes || {})) if (canon.get(kk.toLowerCase()) === k) sum += Number(v) || 0; return sum; };
  const keys = [...new Set(S.decisions.flatMap((d) => Object.keys(d.trait_changes || {}).map((k) => canon.get(k.toLowerCase())).filter(Boolean)))];
  const series = {};
  for (const k of keys) {
    const pts = new Array(D + 1);
    pts[D] = now[k];
    for (let j = D; j > 0; j--) pts[j - 1] = pts[j] - delta(S.decisions[j - 1], k);
    if (pts.some((v) => v !== pts[D])) series[k] = pts;
  }
  return series;
}
function sparkline(key, pts) {
  const isNpc = key.includes(' · ');
  const max = isNpc ? statMax(Math.max(...pts)) : 20;
  const W = 320, H = 70, L = 4, R = 30, T = 8, B = 10;
  const x = (i) => L + (pts.length < 2 ? 0 : (i / (pts.length - 1)) * (W - L - R));
  const y = (v) => T + (1 - Math.max(0, Math.min(max, v)) / max) * (H - T - B);
  const hot = isNpc && /hostil|jealous|anger|hate|fear|suspic/i.test(key);
  const color = hot ? 'var(--down)' : 'var(--gold)';
  const d = pts.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const last = pts.length - 1, delta = pts[last] - pts[0];
  const cross = svg('line', { x1: 0, x2: 0, y1: T, y2: H - B, stroke: 'var(--muted)', 'stroke-width': 1, opacity: 0 });
  const dot = svg('circle', { r: 4, cx: x(last), cy: y(pts[last]), fill: color, stroke: 'var(--panel)', 'stroke-width': 2 });
  const tip = h('div', { class: 'tip muted small' }, `Now ${pts[last]} · ${delta === 0 ? 'no net change' : `${delta > 0 ? '+' : ''}${delta} since the start`}`);
  const chart = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'spark', role: 'img', 'aria-label': `${key}: ${pts[0]} to ${pts[last]}` },
    svg('line', { x1: L, x2: W - R, y1: H - B, y2: H - B, stroke: 'var(--line)', 'stroke-width': 1 }),
    svg('path', { d, fill: 'none', stroke: color, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }),
    cross, dot,
    svg('text', { x: W - R + 8, y: y(pts[last]) + 4, fill: 'var(--ink)', 'font-size': 12, 'font-weight': 600 }, pts[last]));
  const pick = (ev) => {
    const r = chart.getBoundingClientRect();
    const px = ((ev.clientX - r.left) / r.width) * W;
    const i = Math.max(0, Math.min(last, Math.round(((px - L) / (W - L - R)) * last)));
    cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i)); cross.setAttribute('opacity', 1);
    dot.setAttribute('cx', x(i)); dot.setAttribute('cy', y(pts[i]));
    const dec = S.decisions[i - 1];
    const step = i ? pts[i] - pts[i - 1] : 0;
    tip.textContent = i === 0 ? `Start: ${pts[0]}` : `After #${i}: ${pts[i]}${step ? ` (${step > 0 ? '+' : ''}${step})` : ''} — ${String(dec?.summary || '').replace(/^>\s*/, '').slice(0, 70)}`;
  };
  const reset = () => { cross.setAttribute('opacity', 0); dot.setAttribute('cx', x(last)); dot.setAttribute('cy', y(pts[last]));
    tip.textContent = `Now ${pts[last]} · ${delta === 0 ? 'no net change' : `${delta > 0 ? '+' : ''}${delta} since the start`}`; };
  chart.addEventListener('pointermove', (ev) => { if (ev.pointerType === 'mouse' || ev.buttons) pick(ev); });
  chart.addEventListener('pointerdown', pick);
  chart.addEventListener('pointerleave', (ev) => { if (ev.pointerType === 'mouse') reset(); }); // on a phone, the tapped point stays shown
  return h('div', { class: 'sparkrow' }, h('div', { class: 'sparklabel' }, key.replace(/_/g, ' ')), chart, tip);
}
function chartsCard() {
  const series = changeHistory();
  const keys = Object.keys(series);
  const traitKeys = keys.filter((k) => !k.includes(' · ')), npcKeys = keys.filter((k) => k.includes(' · '));
  const recent = S.decisions.map((d, i) => [d, i]).filter(([d]) => Object.keys(d.trait_changes || {}).length).slice(-12).reverse();
  return h('div', { class: 'card' }, h('h2', {}, 'How things changed'),
    !keys.length && !recent.length ? h('p', { class: 'muted' }, 'This fills in once your choices start changing traits and relationships.')
      : [recent.length ? [h('h3', {}, 'Latest changes'),
          ...recent.map(([d, i]) => h('button', { class: 'logrow', onclick: () => d.message_id && jumpTo(d.message_id) },
            h('span', { class: 'muted small' }, `#${i + 1}`),
            h('div', { class: 'changeitem' }, h('div', { class: 'small' }, String(d.summary || '').replace(/^>\s*/, '').slice(0, 80)), changeChips(d.trait_changes))))] : null,
        keys.length ? h('p', { class: 'muted small' }, 'Tap or drag along a line to see each decision.') : null,
        traitKeys.length ? [h('h3', {}, 'You'), ...traitKeys.map((k) => sparkline(k, series[k]))] : null,
        npcKeys.length ? [h('h3', {}, 'Relationships'), ...npcKeys.map((k) => sparkline(k, series[k]))] : null]);
}

// ---------- scene log ----------
function jumpTo(id) {
  S.tab = 'story'; S.selected = id; S.reading = false; draw();
  requestAnimationFrame(() => document.querySelector(`.doc [data-mid="${CSS.escape(String(id))}"]`)?.scrollIntoView({ block: 'center' }));
}
function sceneLogCard() {
  const rows = [];
  S.messages.forEach((m, i) => { const c = m.meta?.cast; if (m.meta?.scene?.title || (c && (c.added?.length || c.entered?.length || c.left?.length))) rows.push([i, m]); });
  const here = npcs().filter((l) => l.present), away = npcs().filter((l) => !l.present);
  const chip = (l) => h('button', { class: `castev ${l.present ? 'in' : 'out'}`, onclick: () => openCard(l.name) }, face(l.name), h('span', {}, l.name.split(/\s+/)[0]));
  return h('div', { class: 'card' }, h('h2', {}, 'Scene log'),
    h('h3', {}, 'In the scene now'),
    here.length ? h('div', { class: 'castline' }, ...here.map(chip)) : h('p', { class: 'muted small' }, 'Nobody but you.'),
    away.length ? [h('div', { class: 'muted small' }, 'Not here:'), h('div', { class: 'castline' }, ...away.map(chip))] : null,
    h('h3', {}, 'Comings and goings'),
    rows.length ? [h('p', { class: 'muted small' }, 'Newest first. Tap to jump to that passage.'),
      ...rows.slice(-40).reverse().map(([i, m]) => h('button', { class: 'logrow', onclick: () => jumpTo(m.id) },
        h('span', { class: 'muted small' }, `#${i + 1}`), m.meta.scene?.title ? h('strong', { class: 'logscene' }, `🎬 ${m.meta.scene.title}`) : null, castLine(m.meta.cast),
        h('span', { class: 'muted small logsnip' }, m.text.replace(/\s+/g, ' ').slice(0, 70) + (m.text.length > 70 ? '…' : ''))))]
      : h('p', { class: 'muted' }, 'Entrances, exits and new characters will be logged here as the story goes.'));
}

// ---------- gallery ----------
function galleryCard() {
  const items = [
    ...S.images.filter((i) => i.kind === 'portrait').map((i) => ({ url: i.url, pic: i, caption: `${S.char.name} — portrait` })),
    ...npcs().filter((l) => l.portrait).map((l) => ({ url: l.portrait, caption: `${l.name} — portrait` })),
    ...S.images.filter((i) => i.kind === 'scene').map((i) => {
      const n = S.messages.findIndex((m) => m.id === i.message_id);
      return { url: i.url, pic: i, caption: n >= 0 ? `Scene — ${S.messages[n].text.slice(0, 60)}…` : 'Scene' };
    }),
  ];
  const pickable = [{ name: S.char.name, you: true }, ...npcs().map((n) => ({ name: n.name, portrait: n.portrait }))];
  S.pick ||= new Set([S.char.name, ...npcs().filter((n) => n.present).map((n) => n.name)]);
  const maker = h('button', { class: 'ghost full', onclick: () => openShot(null) }, '🎨 Make a picture with your characters');
  return h('div', { class: 'card' }, h('h2', {}, `Gallery (${items.length})`), maker,
    items.length ? h('div', { class: 'gallery' }, ...items.map((it) =>
      !it.url && it.pic ? lazyPic(it.pic, 'gthumb artph') : h('button', { class: 'gthumb', onclick: () => { S.lightbox = it; draw(); } }, h('img', { src: it.url, alt: it.caption, loading: 'lazy' }))))
      : h('p', { class: 'muted' }, 'Portraits and illustrated scenes will collect here.'));
}

// ---------- memory auto-update ----------
// 🧠 Memory keeps itself up to date at each chapter end. It starts from what's there (your own edits included)
// and only changes what the story changed. Quiet: no draft to review, a short notice when done.
async function autoMemory() {
  if (S.memoryBusy || !S.char || !S.messages.length) return;
  S.memoryBusy = true;
  const charId = S.char.id;
  try {
    const res = await aiFetch('/api/summarize', { method: 'POST', headers: authHeaders(), body: JSON.stringify({
      memory: S.char.memory || '', protagonist: S.char.name, cast: npcs().map((l) => l.name), facts: storyFacts(),
      story: S.messages.slice(-80).map((m) => (m.role === 'player' && m.meta?.kind !== 'story' ? `[${S.char.name}] ${m.text}` : m.text)) }) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok || !j.memory || S.char?.id !== charId) return;
    const e = await encrypt(S.key, j.memory);
    const { error } = await S.sb.from('characters').update({ memory_ct: e.ct, memory_iv: e.iv }).eq('id', charId);
    if (error) throw error;
    S.char.memory = j.memory;
    if (!S.notice) { S.notice = '🧠 Memory updated from the last chapter.'; syncToast(); }
  } catch { /* it tries again at the next chapter */ }
  finally { S.memoryBusy = false; }
}
async function updateMemory(btn) {
  btn.disabled = true; const label = btn.textContent; btn.textContent = '✦ Summarizing…';
  try {
    const res = await aiFetch('/api/summarize', { method: 'POST', headers: authHeaders(), body: JSON.stringify({
      memory: val('memory'), protagonist: S.char.name, cast: npcs().map((l) => l.name),
      story: S.messages.map((m) => (m.role === 'player' && m.meta?.kind !== 'story' ? `[${S.char.name}] ${m.text}` : m.text)) }) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error((j.error || `Error ${res.status}`) + (j.detail ? ` — ${j.detail}` : ''));
    const ta = document.getElementById('memory'); if (ta) ta.value = j.memory;
    S.notice = j.covered < j.total ? `Draft ready (from the latest ${j.covered} of ${j.total} passages). Review it, then Save.` : 'Draft ready. Review it, then Save.';
    syncToast();
  } catch (e) { S.error = e.message; draw(); }
  btn.disabled = false; btn.textContent = label;
}

// ---------- story list helpers ----------
function ago(ts) {
  const s = Math.max(1, (Date.now() - new Date(ts).getTime()) / 1000);
  for (const [n, u] of [[86400 * 365, 'y'], [86400 * 30, 'mo'], [86400 * 7, 'w'], [86400, 'd'], [3600, 'h'], [60, 'm']]) if (s >= n) return `${Math.floor(s / n)}${u} ago`;
  return 'just now';
}
async function loadListExtras() {
  const ids = S.characters.map((c) => c.id);
  if (!ids.length) return;
  try {
    const [{ data: pics }, lasts] = await Promise.all([
      S.sb.from('images').select('character_id,data_ct,data_iv,created_at').eq('kind', 'portrait').order('created_at', { ascending: false }),
      Promise.all(ids.map((id) => S.sb.from('messages').select('character_id,ciphertext,iv,role').eq('character_id', id).order('created_at', { ascending: false }).limit(1))),
    ]);
    S.listExtras = {};
    for (const p of pics || []) {
      const x = (S.listExtras[p.character_id] ||= {});
      if (!x.portrait) x.portrait = await openPicture(p.data_ct, p.data_iv);
    }
    for (const r of lasts) {
      const m = r.data?.[0];
      if (m) (S.listExtras[m.character_id] ||= {}).last = (await safeDecrypt(m.ciphertext, m.iv)).replace(/^>\s*/, '');
    }
    if (!S.char) draw();
  } catch (e) { console.warn('list extras', e); }
}
function storyCard(c) {
  const x = S.listExtras?.[c.id] || {};
  return h('div', { class: 'storycard' },
    h('button', { class: 'storymain', onclick: () => openCharacter(c) },
      x.portrait ? h('img', { class: 'pthumb', src: x.portrait, alt: '' }) : h('div', { class: 'pthumb empty' }, c.name[0]),
      h('div', { class: 'grow' },
        h('div', {}, h('strong', {}, c.name)),
        h('div', { class: 'muted small' }, `${c.genre} · ${c.turn_count} decision${c.turn_count === 1 ? '' : 's'} · ${ago(c.updated_at || c.created_at)}`),
        x.last ? h('div', { class: 'small clamp2 lastline' }, x.last) : h('div', { class: 'muted small' }, 'Not started yet'))),
    h('details', { class: 'menu' }, h('summary', { 'aria-label': 'Story options' }, '⋯'),
      h('div', { class: 'menupop' },
        h('button', { class: 'ghost small', onclick: async () => {
          const name = prompt('Rename story', c.name)?.trim();
          if (!name || name === c.name) return;
          const { error } = await S.sb.from('characters').update({ name: name.slice(0, 80) }).eq('id', c.id);
          if (error) return fail(error); c.name = name.slice(0, 80); draw();
        } }, 'Rename'),
        h('button', { class: 'ghost small danger', onclick: () => deleteStory(c) }, 'Delete'))));
}

// ---------- journal ----------
function drawJournal() {
  const exportLog = () => {
    const blob = new Blob([JSON.stringify({
      format: 'fable-forge/1',
      character: { name: S.char.name, genre: S.char.genre, appearance: S.char.appearance, backstory: S.char.backstory },
      memory: S.char.memory, authorsNote: S.char.authorsNote,
      traits: S.traits.map(({ name, value, description, keywords }) => ({ name, value, description, keywords })),
      lorebook: S.lore.map(({ id, ...l }) => l),
      story: S.messages.map(({ role, text, meta, created_at }) => ({ role: meta?.kind === 'story' ? 'story' : role, text, roll: meta?.roll || null, rollRequest: meta?.rollRequest || null, event: meta?.event || null, created_at })),
      decisions: S.decisions.map(({ summary, d20, modifier, dc, total, outcome, trait_used, random_event, trait_changes, created_at }) =>
        ({ summary, d20, modifier, dc, total, outcome, trait_used, random_event, trait_changes, created_at })),
    }, null, 2)], { type: 'application/json' });
    const a = h('a', { href: URL.createObjectURL(blob), download: `${S.char.name.replace(/\W+/g, '_')}_journal.json` });
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const totals = {}, outcomes = {};
  for (const d of S.decisions) {
    for (const [n, v] of Object.entries(d.trait_changes || {})) totals[n] = (totals[n] || 0) + v;
    if (d.d20 != null) outcomes[d.outcome] = (outcomes[d.outcome] || 0) + 1;
  }
  const rolls = S.decisions.filter((d) => d.d20 != null);
  return h('section', {},
    galleryCard(),
    chartsCard(),
    sceneLogCard(),
    h('div', { class: 'card' }, h('h2', {}, 'Summary'),
      h('p', {}, `${S.decisions.length} decisions · ${rolls.length} dice rolls · ${S.messages.length} passages`),
      h('div', { class: 'chips' }, ...Object.entries(outcomes).map(([k, v]) => h('span', { class: 'chip' }, `${k}: ${v}`))),
      h('h3', {}, 'How your choices shaped you'),
      Object.keys(totals).length ? changeChips(totals) : h('p', { class: 'muted' }, 'No trait changes yet.'),
      h('button', { class: 'ghost', onclick: exportLog }, 'Export decrypted story (JSON)'),
      h('p', { class: 'muted small' }, 'Exports can be imported again — as a new story or into another one.')),
    h('div', { class: 'card' }, h('h2', {}, 'Decision log'),
      S.decisions.length ? null : h('p', { class: 'muted' }, 'Your decisions and rolls will appear here.'),
      ...[...S.decisions].reverse().map((d, i) => h('div', { class: 'decision' },
        h('div', { class: 'muted small' }, `#${S.decisions.length - i} · ${new Date(d.created_at).toLocaleString()}`),
        h('div', {}, d.d20 != null ? `🎲 ${d.summary}` : d.summary),
        d.d20 != null ? h('div', { class: `roll ${outcomeClass(d.outcome)}` },
          `${d.trait_used || 'Unskilled'}: ${d.d20} ${d.modifier >= 0 ? '+' : '−'} ${Math.abs(d.modifier)} = ${d.total} vs ${d.dc} — ${d.outcome}`) : null,
        d.random_event ? h('div', { class: 'event' }, evLabel(d.random_event)) : null,
        changeChips(d.trait_changes)))));
}

boot();
