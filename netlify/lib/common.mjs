// Shared helpers for the Netlify functions.
import { createHash } from 'node:crypto';
import { noThink } from '../../public/textline.js';
import zlib from 'node:zlib';

export const env = (k, d = '') => (globalThis.Netlify?.env?.get(k) ?? process.env[k] ?? d);

export const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

export async function verifyUser(req) {
  const auth = req.headers.get('authorization') || '';
  if (!auth.startsWith('Bearer ')) return null;
  const res = await fetch(`${env('SUPABASE_URL')}/auth/v1/user`, {
    headers: { authorization: auth, apikey: env('SUPABASE_ANON_KEY') },
  });
  if (!res.ok) return null;
  const user = await res.json();
  // Only the people on ALLOWED_EMAILS may use the storyteller (it spends your NovelAI subscription).
  // Not set = anyone signed in (warned in the logs).
  const allow = String(env('ALLOWED_EMAILS', '')).split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
  if (!allow.length) { if (!verifyUser.warned) { verifyUser.warned = true; console.warn('ALLOWED_EMAILS is not set: anyone who signs up can use this server.'); } return user; }
  return allow.includes(String(user?.email || '').toLowerCase()) ? user : { blocked: true };
}

// Secret for signing dice rolls, derived from the NovelAI key so no extra setting is needed.
export const rollSecret = () => env('ROLL_SECRET') || createHash('sha256').update(`roll:${env('NOVELAI_API_KEY')}`).digest('hex');

export const naiHeaders = () => ({
  'content-type': 'application/json',
  authorization: `Bearer ${env('NOVELAI_API_KEY')}`,
});

// Minimal ZIP reader: returns the first file's bytes (NovelAI images arrive as a zipped PNG).
export function firstFileFromZip(buf) {
  const b = Buffer.from(buf);
  let eocd = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) {
    if (b.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('Not a zip file');
  const cd = b.readUInt32LE(eocd + 16);
  if (b.readUInt32LE(cd) !== 0x02014b50) throw new Error('Bad zip directory');
  const method = b.readUInt16LE(cd + 10);
  const compSize = b.readUInt32LE(cd + 20);
  const localOff = b.readUInt32LE(cd + 42);
  const nameLen = b.readUInt16LE(localOff + 26), extraLen = b.readUInt16LE(localOff + 28);
  const start = localOff + 30 + nameLen + extraLen;
  const data = b.subarray(start, start + compSize);
  if (method === 0) return data;
  if (method === 8) return zlib.inflateRawSync(data);
  throw new Error(`Unsupported zip compression ${method}`);
}

// NovelAI text: one generation at a time per account. When it's busy (429 "concurrent generation"), wait and retry
// instead of failing. Every failure is logged so it shows up in the function logs.
export const NAI_CHAT = 'https://text.novelai.net/oa/v1/chat/completions';
const sleep = (ms, signal) => new Promise((res, rej) => {
  const t = setTimeout(res, ms);
  signal?.addEventListener?.('abort', () => { clearTimeout(t); rej(Object.assign(new Error('aborted'), { name: 'AbortError' })); }, { once: true });
});
// NovelAI's non-streaming replies arrive with empty text (only token ids), so every request is streamed;
// a caller that didn't ask for a stream gets the pieces joined into an ordinary chat.completion reply.
async function joinStream(res) {
  const reader = res.body.getReader(), dec = new TextDecoder();
  let buf = '', content = '', reasoning = '', finish = null, id = '';
  const eat = (line) => {
    line = line.trim();
    if (!line.startsWith('data:')) return;
    const data = line.slice(5).trim();
    if (!data || data === '[DONE]') return;
    try {
      const j = JSON.parse(data), c = j.choices?.[0] || {};
      id ||= j.id || '';
      content += c.delta?.content ?? c.text ?? c.message?.content ?? '';
      reasoning += c.delta?.reasoning_content ?? c.delta?.reasoning ?? '';
      finish = c.finish_reason || finish;
    } catch { /* keep-alive or partial */ }
  };
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) { eat(buf.slice(0, i)); buf = buf.slice(i + 1); }
  }
  eat(buf);
  return new Response(JSON.stringify({ id, object: 'chat.completion', choices: [{ index: 0, message: { role: 'assistant', content, ...(reasoning ? { reasoning_content: reasoning } : {}) }, finish_reason: finish }] }),
    { status: 200, headers: { 'content-type': 'application/json' } });
}
// One NovelAI text request at a time from this server: helper calls (cast check, bookkeeping, choices…) wait their
// turn instead of colliding with each other and getting "Concurrent generation is locked".
// Waiting requests are served by priority, then arrival: the story you're waiting to read (priority 3) goes before
// a picture you asked for (2.5), then the story's bookkeeping and people's texts (2), everything else (1), automatic
// pictures (0.5), and last the background jobs nobody is waiting for (0).
let naiBusy = false, naiSeq = 0;
const naiWaiting = [];
export async function naiChat(init, opts = {}) {
  const pri = Number.isFinite(opts.priority) ? opts.priority : 1;
  const step = typeof opts.onStep === 'function' ? opts.onStep : () => {}; // lets a caller show what it's waiting for
  if (naiBusy) step('wait');
  if (naiBusy) await new Promise((wake) => { naiWaiting.push({ pri, seq: naiSeq++, wake }); naiWaiting.sort((a, b) => b.pri - a.pri || a.seq - b.seq); });
  naiBusy = true; step('plan');
  try { return await naiChatNow(init, opts); }
  finally { const next = naiWaiting.shift(); if (next) next.wake(); else naiBusy = false; }
}
async function naiChatNow(init, { waitMs = Number(env('NAI_BUSY_WAIT_MS', '20000')), tag = 'chat', onStep = null } = {}) {
  const t0 = Date.now();
  let joined = false;
  try {
    const body = JSON.parse(init.body);
    init = { ...init, body: init.body.replace(/(^|[^\\])((?:\\\\)*)\\ud[89a-f][0-9a-f]{2}/g, '$1$2') }; // half an emoji would get the whole request refused
    if (!body.stream) { body.stream = true; init = { ...init, body: JSON.stringify(body).replace(/(^|[^\\])((?:\\\\)*)\\ud[89a-f][0-9a-f]{2}/g, '$1$2') }; joined = true; }
  } catch { /* not JSON: send as is */ }
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(NAI_CHAT, init);
    if (res.ok && attempt) onStep?.('plan');
    if (res.ok) return joined && res.body && !/json/i.test(res.headers.get('content-type') || '') ? joinStream(res) : res;
    const body = await res.text().catch(() => '');
    const busy = res.status === 429 || res.status === 503 || /concurren|too many|busy|locked/i.test(body);
    const delay = Math.min(4000, 1200 * 1.5 ** attempt) + Math.random() * 400;
    console.error(`[novelai ${tag}] ${res.status} (attempt ${attempt + 1}): ${body.slice(0, 300)}`);
    if (!busy || Date.now() - t0 + delay > waitMs || init.signal?.aborted) return new Response(body, { status: res.status, headers: res.headers });
    onStep?.('busy');
    await sleep(delay, init.signal);
  }
}

// The text of a (non-streaming) chat reply. GLM sometimes "thinks" first — in <think>…</think> or a separate
// reasoning field — and can run out of room before answering. Prefer the answer; if it's empty, fall back to the
// last thing it drafted while thinking (often the JSON itself).
export function replyText(j, { thoughts = true } = {}) {
  const m = j?.choices?.[0]?.message || {}, c = j?.choices?.[0] || {};
  const content = String(m.content ?? c.text ?? '');
  const answer = noThink(content).trim();
  if (answer || !thoughts) return answer; // when it's words people will read, its thinking is never a stand-in
  const thought = [m.reasoning_content, m.reasoning, (content.match(/<think>([\s\S]*?)(?:<\/think>|$)/i) || [])[1]].filter(Boolean).join('\n');
  return thought.trim();
}
export const finishOf = (j) => j?.choices?.[0]?.finish_reason || '?';

// ---------- two models, two jobs ----------
// Xialong (NovelAI's storytelling model, Opus) writes what you read: the story and people's texts.
// GLM keeps the books: who's in the scene, stats, promises, picture plans — things that must come back as clean data.
export const trackerModel = () => env('NOVELAI_MODEL', 'glm-4-6');
let writerDownUntil = 0; // Xialong refused (not on this plan, renamed…): don't knock on every message
export const writerModel = (want) => (want === 'glm' || Date.now() < writerDownUntil ? trackerModel() : env('NOVELAI_WRITER_MODEL', 'xialong-v1'));
export const writerRefused = (status) => [400, 401, 402, 403, 404, 422].includes(status);
export const restWriter = (ms = 600000) => { writerDownUntil = Date.now() + ms; };

// Ask for JSON: one call, and if nothing usable comes back, one more with more room and a firmer instruction.
export async function naiJson({ system, user, maxTokens = 900, temperature = 0.7, tag = 'json', parse, writer = null, priority, retryWithin = 12000 }) {
  let model = writer ? writerModel(writer) : trackerModel();
  const t0 = Date.now();
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt && Date.now() - t0 > retryWithin) break; // no time for a second try inside the request limit
    if (attempt) model = trackerModel(); // the writer didn't give clean data: the bookkeeper will
    const sys = attempt ? `${system}\nIMPORTANT: do not think out loud or explain. Output the JSON object immediately and nothing else.` : system;
    const res = await naiChat({ method: 'POST', headers: naiHeaders(), body: JSON.stringify({ model, temperature, max_tokens: attempt ? Math.max(1600, maxTokens * 2) : maxTokens,
      messages: [{ role: 'system', content: sys }, { role: 'user', content: user }] }) }, { tag, priority });
    if (!res.ok && model !== trackerModel() && writerRefused(res.status)) { restWriter(); await res.text().catch(() => ''); continue; }
    if (!res.ok) return { error: `NovelAI error ${res.status}`, detail: (await res.text()).slice(0, 300), status: res.status };
    const j = await res.json().catch(() => null);
    const text = replyText(j);
    const out = parse(text);
    if (out) return { value: out };
    console.error(`[${tag}] unusable reply (attempt ${attempt + 1}, finish ${finishOf(j)}, ${text.length} chars): ${JSON.stringify(j?.choices?.[0]?.message || j).slice(0, 500)}`);
  }
  return { error: 'garbled' };
}

// Ask for plain words from the writer; if Xialong isn't available, or nothing comes back, GLM writes them.
export async function naiWrite({ system, user, maxTokens = 260, temperature = 0.9, tag = 'write', writer = null, penalties = null }) {
  const t0 = Date.now();
  let model = writerModel(writer), pen = penalties;
  for (let attempt = 0; attempt < 4; attempt++) {
    if (attempt && Date.now() - t0 > 14000) break;
    const res = await naiChat({ method: 'POST', headers: naiHeaders(), body: JSON.stringify({ model, temperature, max_tokens: maxTokens, ...(pen || {}),
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }) }, { tag, priority: 2 });
    if (!res.ok) {
      const detail = (await res.text().catch(() => '')).slice(0, 300);
      if (pen && (res.status === 400 || res.status === 422)) { pen = null; continue; }
      if (model !== trackerModel() && writerRefused(res.status)) { restWriter(); model = trackerModel(); pen = penalties; continue; }
      return { error: `NovelAI error ${res.status}`, detail };
    }
    const text = replyText(await res.json().catch(() => null), { thoughts: false });
    if (text) return { value: text };
    model = trackerModel();
  }
  return { error: 'garbled' };
}

// The outermost {...} in a reply (tolerates ```json fences and a trailing comma).
export function looseJson(t) {
  const s = String(t || '').replace(/```(?:json)?/gi, '');
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  for (const x of [s.slice(a, b + 1), s.slice(a, b + 1).replace(/,\s*([}\]])/g, '$1')]) { try { return JSON.parse(x); } catch { /* next */ } }
  return null;
}
