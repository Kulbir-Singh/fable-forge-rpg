// ⏮ When the story goes back, the phones go back with it. Everything a chat leaves behind carries the passage it happened
// after (n, or `at` in the inbox and off-screen log), so whatever came later than the passage you go back to can be taken out again.
import { rewindRomance } from './romance.js';
const later = (n, keep) => Number.isFinite(Number(n)) && n != null && Number(n) > keep;

// "Mindy · trust +1   You · Charm -1" under a chat is the record of what it changed: read back, so it can be undone.
export function noteChanges(text, name = '') {
  const out = {};
  for (const part of String(text || '').split(/\s{3,}/)) {
    const m = part.trim().match(/^(.{1,40}?) · (.{1,40}?) ([+-]\d{1,2})$/u); if (!m) continue;
    const key = m[1] === 'You' ? m[2] : name && m[1].toLowerCase() === name.split(/\s+/)[0].toLowerCase() ? `${name} · ${m[2]}` : ''; // only you and them
    if (key) out[key] = (out[key] || 0) + Number(m[3]);
  }
  return out;
}

const plansBack = (plans, keep) => (plans || []).map((p) => {
  if (later(p.settled, keep)) { const { settled, ...rest } = p; p = { ...rest, status: 'open' }; } // kept, broken or lapsed later: open again
  while (later(p.n, keep) && p.was) { const { was, n, ...rest } = p; p = { ...rest, ...was }; } // changed later: as first agreed
  return later(p.n, keep) ? null : p;
}).filter(Boolean);

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// One character as they were after `keep` passages. Returns null when nothing changes, else { entry, changes, texts }:
// changes = what the removed chats did to feelings and traits (take it off again); texts = how many messages went.
// retold: the passage is only being written again, so what you two texted since stays; what the passage itself did goes.
export function rewindPerson(e, keep, { retold = false, chapter = Infinity } = {}) {
  const gone = [], stay = [], changes = {};
  for (const m of e.texts || []) (later(m.n, keep) && (!retold || m.story || (m.from === 'sys' && /^[✓✗]/u.test(m.text || ''))) ? gone : stay).push(m);
  for (const m of gone) if (m.from === 'sys') for (const [k, v] of Object.entries(noteChanges(m.text, e.name))) changes[k] = (changes[k] || 0) + v;
  const love = rewindRomance(e, keep), next = love.entry; // where you two stood, what was in the air, how desire had cooled
  if (love.give) changes[`${e.name} · tension`] = (changes[`${e.name} · tension`] || 0) + love.give;
  if (gone.length) next.texts = stay;
  if (e.moments?.length) next.moments = e.moments.filter((x) => !(x.src === 'text' && (retold ? later(x.n, keep) && x.kind === 'promise' : later(x.n, keep) || (x.n == null && later(x.ch, chapter)))));
  if (e.plans?.length) next.plans = retold ? e.plans.map((p) => { if (!later(p.settled, keep)) return p; const { settled, ...rest } = p; return { ...rest, status: 'open' }; }) : plansBack(e.plans, keep);
  if (e.nudge && later(e.nudge.n ?? e.nudge.due, keep)) next.nudge = null;
  if (!retold) {
    if (later(e.textMood?.n, keep)) delete next.textMood;
    if (later(e.pinged, keep)) delete next.pinged;
    if (e.hungT && gone.some((m) => m.t === e.hungT)) delete next.hungT;
    if (e.offlog?.some((x) => later(x.at, keep))) { // what they did meanwhile hasn't happened either
      next.offlog = e.offlog.filter((x) => !later(x.at, keep));
      const first = e.offlog.find((x) => later(x.at, keep)); if ('was' in first) next.agenda = first.was;
    }
  }
  return same(next, e) ? null : { entry: next, changes, texts: gone.filter((m) => m.from !== 'sys').length };
}
// The inbox: texts and calls that reached you on their own, rumours, people on their way.
export function rewindInbox(ch, keep) {
  if (!ch) return null;
  const next = { ...ch };
  if (ch.inbox?.length) next.inbox = ch.inbox.filter((m) => !later(m.at, keep));
  for (const k of ['offAt', 'contactAt']) if (later(ch[k], keep)) next[k] = keep;
  return same(next, ch) ? null : { entry: next, texts: (ch.inbox || []).filter((m) => later(m.at, keep) && (m.kind === 'text' || m.kind === 'call')).length };
}
// A passage taken out of the middle: nothing is rewound, everything after it just happened one passage earlier.
export function closeGap(e, at) {
  const down = (n) => (later(n, at) ? n - 1 : n), list = (l, k) => l?.map((x) => (later(x[k], at) ? { ...x, [k]: x[k] - 1 } : x));
  const next = { ...e, ...(e.texts ? { texts: list(e.texts, 'n') } : {}), ...(e.offlog ? { offlog: list(e.offlog, 'at') } : {}), ...(e.inbox ? { inbox: list(e.inbox, 'at') } : {}),
    ...(e.moments ? { moments: list(e.moments, 'n') } : {}), ...(e.plans ? { plans: list(list(e.plans, 'n'), 'settled') } : {}), ...(e.textMood ? { textMood: { ...e.textMood, n: down(e.textMood.n) } } : {}) };
  if (e.bond?.log) next.bond = { ...e.bond, log: list(e.bond.log, 'n') };
  for (const k of ['scenes', 'ebbs']) if (e[k]) next[k] = list(e[k], 'n');
  if (e.echoes) next.echoes = list(list(list(e.echoes, 'n'), 'due'), 'done');
  for (const k of ['pinged', 'offAt', 'contactAt', 'heatAt', 'bondAt']) if (k in e) next[k] = down(e[k]);
  return same(next, e) ? null : next;
}
