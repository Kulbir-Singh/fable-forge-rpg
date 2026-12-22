// Voices: who says what, and which voice says it.
// Pure functions (no DOM) so they can be unit-tested.

// NovelAI TTS v2 voices come from text "seeds"; common first names reliably steer pitch and intonation
// (NovelAI's docs: the seed "Maria" gives a feminine voice). Each character gets a distinct seed from a pool.
import { noEmoji } from './emoji.js';
export const SEED_POOLS = {
  f: ['Maria', 'Sophie', 'Emma', 'Olivia', 'Chloe', 'Hannah', 'Lily', 'Mia', 'Ava', 'Zoe', 'Clara', 'Ruby', 'Ivy', 'Nora'],
  m: ['James', 'Daniel', 'Michael', 'Ethan', 'Lucas', 'Henry', 'Owen', 'Jack', 'Leo', 'Adam', 'Victor', 'Hugo'],
  n: ['Ligeia', 'Aini', 'Orea', 'Claea', 'Aurae', 'Naia', 'Aulon', 'Ogma'],
};

// Guess a character's voice type from their image prompt / description.
export function guessSex(...texts) {
  const t = texts.filter(Boolean).join(' ').toLowerCase();
  const f = (t.match(/\b(1girl|girl|woman|female|she|her|hers|lady|queen|princess|mother|sister|daughter|wife)\b/g) || []).length;
  const m = (t.match(/\b(1boy|boy|man|male|he|him|his|lord|king|prince|father|brother|son|husband)\b/g) || []).length;
  return f > m ? 'f' : m > f ? 'm' : 'n';
}

const hash = (s) => { let x = 2166136261; for (const c of String(s)) x = Math.imul(x ^ c.charCodeAt(0), 16777619); return x >>> 0; };

// A stable, distinct seed for a character: start at a name-hashed spot in the pool, skip voices already taken.
export function pickSeed(name, sex, taken = []) {
  const pool = SEED_POOLS[sex] || SEED_POOLS.n;
  const used = new Set(taken.map((v) => String(v).toLowerCase()));
  const start = hash(name) % pool.length;
  for (let i = 0; i < pool.length; i++) {
    const v = pool[(start + i) % pool.length];
    if (!used.has(v.toLowerCase())) return v;
  }
  return `seedmix:${pool[start]}+${String(name).split(/\s+/)[0]}`; // pool exhausted: blend in their own name
}

const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const SAY = '(?:say|says|said|ask|asks|asked|reply|replies|replied|whisper|whispers|whispered|shout|shouts|shouted|mutter|mutters|muttered|answer|answers|answered|snap|snaps|snapped|purr|purrs|purred|hiss|hisses|hissed|call|calls|called|add|adds|added|continue|continues|giggle|giggles|giggled|laugh|laughs|laughed|murmur|murmurs|murmured|growl|growls|growled|yell|yells|yelled|scream|screams|screamed|cry|cries|cried|gasp|gasps|gasped|moan|moans|moaned|breathe|breathes|breathed|plead|pleads|pleaded|beg|begs|begged|tease|teases|teased|groan|groans|groaned|sigh|sighes|sighed|exclaim|exclaims|exclaimed|demand|demands|demanded|insist|insists|insisted|blurt|blurts|blurted|stammer|stammers|stammered|sob|sobs|sobed|pant|pants|panted|roar|roars|roared|bellow|bellows|bellowed|shriek|shrieks|shrieked|squeal|squeals|squealed|chuckle|chuckles|chuckled|grin|grins|grinned|smirk|smirks|smirked|warn|warns|warned|offer|offers|offered|admit|admits|admited|confess|confesss|confessed|murmur|murmurs|murmured|respond|responds|responded|retort|retorts|retorted|interrupt|interrupts|interrupted|correct|corrects|corrected|mumble|mumbles|mumbled|coo|coos|cooed|whimper|whimpers|whimpered|beam|beams|beamed|huff|huffs|huffed|scoff|scoffs|scoffed)';

// Split a passage into narration and dialogue, and attribute each line of dialogue to a speaker.
// cast: [{ name, keys? }], protagonist: the player character's name. Returns [{ text, who }] where who is
// null for narration, a cast name, or '__you__' for the protagonist.
export function segmentSpeech(text, cast = [], protagonist = '') {
  const people = cast.map((c) => ({ name: c.name, words: [...new Set([c.name, ...String(c.name).split(/\s+/).filter((w) => w.length > 2), ...(c.keys || [])])].filter(Boolean) }));
  const findIn = (snippet, last) => {
    const hits = [];
    for (const p of people) for (const w of p.words) {
      const re = new RegExp(`(^|[^\\p{L}])${esc(w)}(?=$|[^\\p{L}])`, 'giu');
      let m; while ((m = re.exec(snippet))) hits.push({ at: m.index, name: p.name });
    }
    if (!hits.length) return null;
    hits.sort((a, b) => a.at - b.at);
    return (last ? hits.at(-1) : hits[0]).name;
  };
  const youSpeak = (s) => new RegExp(`^\\s*[,.!?—–-]*\\s*you\\s+(?:\\w+ly\\s+)?${SAY}\\b`, 'i').test(s);
  // “…,” Mindy says / “…” Bianca snaps — a name right after the quote only counts when a speaking verb follows
  const saidBy = (after) => {
    for (const p of people) for (const w of p.words) {
      if (new RegExp(`^\\s*[,.!?—–-]*\\s*${esc(w)}\\s+(?:\\w+ly\\s+)?${SAY}\\b`, 'iu').test(after)) return p.name;
    }
    return null;
  };
  const lastSentence = (s) => s.split(/(?<=[.!?…]["”’)]?)\s+/).map((x) => x.trim()).filter(Boolean).at(-1) || '';
  const out = [];
  const push = (t, who) => {
    const text = t.replace(/\s+/g, ' ').trim();
    if (!text || !/[\p{L}\p{N}]/u.test(text)) return;
    const prev = out.at(-1);
    if (prev && prev.who === who) prev.text += ` ${text}`; else out.push({ text, who });
  };
  for (const para of String(text || '').split(/\n+/)) {
    const re = /[“"]([^”"]+)[”"]/g;
    let last = 0, m, lastSpeaker = null;
    while ((m = re.exec(para))) {
      const before = para.slice(last, m.index);
      push(before, null);
      const after = para.slice(m.index + m[0].length, m.index + m[0].length + 80);
      const prevSentence = lastSentence(para.slice(0, m.index));          // Grace finds her voice. “…”
      // You shrug. “…” / You turn to Bianca. “…” — you act, then speak (not when you only hear/see something)
      const youLead = /^\s*you\b/i.test(prevSentence) && !/^\s*you\s+(?:\w+ly\s+)?(?:hear|see|notice|watch|catch|overhear|spot|feel)\b/i.test(prevSentence);
      const closed = /[.…]$/.test(m[1].trim()); // “I said I would.” Mindy laughs. → a new sentence, not a speech tag
      const who = youSpeak(after) ? '__you__'
        : (youLead && closed ? '__you__' : null)
        || saidBy(after)
        || (/\byou\s+(?:\w+ly\s+)?(?:say|ask|reply|whisper|shout|mutter|answer)\b/i.test(prevSentence) ? '__you__' : null)
        || (youLead ? '__you__' : null)
        || findIn(prevSentence, true)
        // “…” she repeats / She blinks. “…” → the last person named before the quote
        || (/^\s*[,.!?—–-]*\s*(?:she|he|they)\b/i.test(after) || /^(?:she|he|they)\b/i.test(prevSentence)
          ? lastSpeaker || findIn(para.slice(0, m.index), true) : null)
        || lastSpeaker;
      lastSpeaker = who;
      push(m[1], who || null);
      last = m.index + m[0].length;
    }
    push(para.slice(last), null);
  }
  return out;
}

// Group segments into playable chunks (≤ max chars each) with the voice resolved.
export function speechPlan(segments, voiceOf, max = 900) {
  const plan = [];
  for (const s of segments) {
    const voice = voiceOf(s.who);
    const words = /\p{Extended_Pictographic}|\p{RI}/u.test(s.text) ? noEmoji(s.text) : s.text; // emoji aren't read out
    if (!/[\p{L}\p{N}]/u.test(words)) continue;
    const sentences = words.match(/[^.!?…]+[.!?…]+["”’)]*\s*|[^.!?…]+$/g) || [words];
    let cur = '';
    const flush = () => { if (cur.trim()) plan.push({ text: cur.trim(), voice, who: s.who }); cur = ''; };
    for (const sen of sentences) {
      if ((cur + sen).length > max && cur) flush();
      cur += sen.length > max ? sen.slice(0, max) : sen;
    }
    flush();
  }
  // merge neighbours that share a voice and still fit
  const merged = [];
  for (const p of plan) {
    const prev = merged.at(-1);
    if (prev && prev.voice === p.voice && (prev.text.length + p.text.length + 1) <= max) prev.text += ` ${p.text}`;
    else merged.push({ ...p });
  }
  return merged;
}

// Natural voices that run on this device (Kokoro-82M, Apache-2.0): best-rated first.
export const KOKORO = {
  f: ['af_heart', 'af_bella', 'bf_emma', 'af_nicole', 'af_aoede', 'af_kore', 'af_sarah', 'bf_isabella', 'af_nova', 'af_alloy', 'af_sky', 'bf_alice', 'bf_lily', 'af_jessica', 'af_river'],
  m: ['am_michael', 'am_fenrir', 'am_puck', 'bm_george', 'bm_fable', 'bm_lewis', 'am_echo', 'am_eric', 'am_liam', 'am_onyx', 'bm_daniel', 'am_adam'],
};
export const KOKORO_NARRATOR = 'af_heart';
export const kokoroLabel = (id) => {
  const [, acc, sex, name] = String(id).match(/^([ab])([fm])_(\w+)$/) || [];
  return name ? `${name[0].toUpperCase()}${name.slice(1)} (${acc === 'b' ? 'UK' : 'US'} ${sex === 'f' ? '♀' : '♂'})` : String(id);
};
// A distinct natural voice for a character, by gender, skipping voices already taken.
export function pickKokoro(name, sex, taken = []) {
  const pool = sex === 'm' ? KOKORO.m : sex === 'f' ? KOKORO.f : [...KOKORO.f, ...KOKORO.m];
  const used = new Set(taken.map((v) => String(v)));
  const start = hash(name) % Math.min(pool.length, 6); // spread across the better voices
  for (let i = 0; i < pool.length; i++) { const v = pool[(start + i) % pool.length]; if (!used.has(v)) return v; }
  return pool[start];
}

// 16-bit PCM WAV (plays everywhere, including older iPhones).
export function wav16(samples, rate = 24000) {
  const n = samples.length, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
  const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) { const s = Math.max(-1, Math.min(1, samples[i] || 0)); v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true); }
  return buf;
}
