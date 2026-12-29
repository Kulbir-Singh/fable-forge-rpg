// 📱 What belongs in a text message, and when a chat is over. Used by the server (before a text is sent) and by the app
// (so older messages that slipped through are neither shown nor read back to the model, which would copy them).

import { mend, tidyEmoji, onlyEmoji } from './emoji.js';

// ---------- the model's own scratch marks ----------
// "<think>…</think>answer", an unclosed <think>, or a stray "</think>" with nothing before to match it
export function noThink(text) {
  let t = String(text ?? '').replace(/<think(?:ing)?>[\s\S]*?<\/think(?:ing)?>/gi, '').replace(/<think(?:ing)?>[\s\S]*$/i, '');
  const at = t.search(/<\/think(?:ing)?>(?![\s\S]*<\/think(?:ing)?>)/i);
  if (at >= 0) { const after = t.slice(at).replace(/^<\/think(?:ing)?>/i, ''), before = t.slice(0, at); t = after.trim() ? after : before; }
  return mend(t).replace(/<\/?think(?:ing)?>/gi, '').replace(/<\|[^|>\n]{1,40}\|>/g, '').replace(/\s*\/no_?think\b/gi, '');
}

// ---------- labels: the model filling in a form nobody asked for ----------
// "Emotion: confused", "Trust: 6/10", "(Tone: cold)" are notes to itself; "Reply: on my way" is a text with a label on it
const NOTE = '(?:current |inner |internal )?(?:emotions?|emotional state|mood|tone|feelings?|expression|facial expression|body language|demeanou?r|vibe|delivery|subtext|intent(?:ion)?|motivation|internal monologue|thoughts?|reasoning|reaction|action|context|character|typing style|style|shape)';
const NOTE_LINE = new RegExp(`^[\\W_]*${NOTE}[*_]*\\s*[:=]\\s*.*$`, 'iu'), NOTE_TAIL = new RegExp(`\\s*[([*_]*\\b${NOTE}\\s*:\\s*[^:?!]{2,40}$`, 'iu');
const SCORE = /^[\W_]*\p{L}[\p{L} _]{2,28}[*_]*\s*[:=]\s*[+\-−–]?\d{1,3}\s*(?:\/\s*\d{1,3}|%)?[\s*_.)\]]*$/u;
const WRAP = /^[*_\s]*(?:reply|response|message|text(?: message)?|sms|output|bubble(?: \d)?|text \d|message \d|answer)[*_]*\s*:\s*[*_]*\s*/i;
export function unlabel(line) {
  const t = String(line ?? '');
  if (NOTE_LINE.test(t) || (SCORE.test(t) && !/\b(?:room|apt|gate|flight|bus|code|pin|total|score|floor|table|seat|line|number|no|at|platform|unit|door|rent)\b/i.test(t))) return '';
  // tacked onto the end of a real text, always with a capital: "back? Emotion: confused"
  const m = t.match(NOTE_TAIL), cut = m && /\b\p{Lu}\p{Ll}+\s*:/u.test(m[0]) && /[.!?…)\]*_]$/.test(t.slice(0, m.index).trim()) ? t.slice(0, m.index) : t;
  return cut.replace(WRAP, '').trim();
}

// ---------- story narration, which nobody types into a phone ----------
const BODY = '(?:eyes|gaze|voice|lips?|lower lip|mouth|jaw|face|expression|shoulders?|fingers?|hands?|breath|breathing|chest|cheeks?|brow|hair|posture|knuckles)';
const SPEAK = '(?:says?|said|whispers?|whispered|murmurs?|murmured|asks?|asked|mutters?|muttered|breathes?|snaps?|replies|replied|adds?|calls?|hisses?)';
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export function narrationScore(text, name = '') {
  const raw = String(text || '').trim(), first = String(name).trim().split(/\s+/)[0];
  const t = raw.replace(/["“][^"”]*["”]/g, ' “” '); // what's said aloud doesn't count, only what's told around it
  let s = 0;
  if (first.length > 1) {
    const n = esc(first);
    if (new RegExp(`(?:^|[.!?,]\\s+|\\b(?:and|then|as|while|but|when)\\s+)${n}(?:'s|’s)\\s+(?:\\p{L}+\\s+){0,2}${BODY}\\b`, 'u').test(t)) s += 4;
    const verb = t.match(new RegExp(`(?:^|[.!?,]\\s+|\\b(?:[Aa]nd|[Tt]hen|[Aa]s|[Ww]hile|[Bb]ut|[Ww]hen)\\s+)${n}\\s+(?:(?:just|only|slowly|quietly|finally|still|\\p{L}+ly)\\s+)?(\\p{Ll}+)`, 'u'));
    if (verb && /(?:s|ed)$|^(?:shook|took|stood|sat|bit|held|let|fell|felt|looked|ran|went|came|saw|said)$/.test(verb[1]) && !/^(?:is|was|has|does|yes|pls|vs|us|this|always|says|needs|wants|likes)$/.test(verb[1])) s += 4;
  }
  if (new RegExp(`“”[,.!?]?\\s*(?:she|he|they|\\p{Lu}\\p{L}+)\\s+${SPEAK}\\b`, 'u').test(t)) s += 4;
  if (/(?:^|[.!?]\s+)(?:She|He) (?:\p{L}+ly )?(?:looks|turns|shifts|pauses|hesitates|steps|leans|smiles|smirks|sighs|swallows|glances|stares|nods|shrugs|flinches|waits|stands|reaches|pulls|tilts|bites)\b/u.test(t)) s += 2;
  if (/\bthis is (?:where|when|the moment) you\b/i.test(t)) s += 2;
  if (/\b(?:as|before|while|when) (?:she|he) (?:\p{L}+ly )?\p{L}+s\b/iu.test(t)) s += 1;
  if (new RegExp(`\\b(?:her|his|their)\\s+(?:\\p{L}+\\s+)?${BODY}\\b`, 'iu').test(t) || new RegExp(`\\p{Lu}\\p{L}+(?:'s|’s)\\s+${BODY}\\b`, 'u').test(t)) s += 1;
  if (/\byour?\b/i.test(t) && /\b(?:she|her|he|his|him)\b/i.test(t)) s += 1;
  if (/\b(?:coming off (?:her|him) in waves|hangs? (?:heavy )?in the air|barely (?:above )?a whisper|into shadow|silence stretches|sends? a shiver)\b/i.test(t)) s += 2;
  if (raw.length > 90) s += 1;
  if (/^["“]?\p{Lu}/u.test(raw) && /[.!?…]["”]?$/.test(raw) && raw.split(/\s+/).length > 5) s += 1;
  if (/\b(?:i|i'm|i’m|im|i'll|i’ll|i've|i’ve|i'd|me|my|mine|we|we're|us|our)\b/i.test(t)) s -= 2; // a person texting is "I"
  return s;
}
// ---------- a note about how they feel, which is for behind the scenes ----------
// "Chloe Vance is shutting down, pulling away emotionally": the model's own stage direction. Nobody texts that about themselves.
const INNER = /\b(?:emotionally|emotional(?: distance| walls?)?|shut(?:s|ting)? down|clos(?:es|ing) (?:off|up)|pull(?:s|ing) (?:away|back)|withdraw(?:s|ing|n)|retreat(?:s|ing)|guarded|defensive(?:ly|ness)?|vulnerab(?:le|ility)|conflicted|(?:putting|puts) up walls?|walls? (?:up|going up)|deflect(?:s|ing)|mask(?:s|ing) (?:her|his|their|the)|hid(?:es|ing) (?:her|his|their|the|behind)|dismissive(?:ly)?|passive[- ]aggressive(?:ly)?|softening|soften(?:s)?|warming up|testing (?:him|her|them)|lash(?:es|ing) out|bristl(?:es|ing)|distant|detached|cold(?:er|ly)?|aloof|wary|insecure|resentful|betray(?:ed|al)|hurt|wounded|stung|bitter|angry|furious|upset|flustered|embarrassed|mortified|ashamed|guilty|jealous|anxious|nervous|relieved|hopeful|heartbroken|devastated|overwhelmed|frustrated|disappointed|suspicious|flirt(?:y|atious|ing)|playful(?:ly)?|teasing(?:ly)?|affectionate|feeling|feelings|tone|mood)\b/gi;
const LIGHT = /[!?\p{Extended_Pictographic}]|\b(?:i|i'?m|im|i'?ll|i'?ve|i'?d|me|my|mine|myself|we|us|our|idk|lol|lmao|haha\w*|omg|btw|tbh|rn|ur|u)\b/iu; // somebody is really typing, or joking about themselves
const STATE = "(?:(?:is|was|feels?|felt|seems?|seemed|looks?|looked|sounds?|sounded|remains?|stays?|stayed|becomes?|became|grows?|grew|gets?|got|goes|went|starts?|started|begins?|began|tries|tried|appears?)\\b|(?:'s|’s)\\s)";
export function innerNote(text, name = '') {
  const t = String(text || '').trim().replace(/^[\s"“(*_[]+|[\s"”)*_\]]+$/g, ''), full = String(name).trim(), first = full.split(/\s+/)[0];
  if (t.length < 8 || LIGHT.test(t)) return false;
  const inner = new Set((t.match(INNER) || []).map((x) => x.toLowerCase())).size;
  if (full.includes(' ') && new RegExp(`^${esc(full)}\\s*${STATE}`, 'u').test(t)) return inner > 0 || /^\S+(?:\s+\S+)*?\s+(?:is|was)\s+(?:\p{L}+ly\s+)?\p{L}+ing\b/u.test(t); // their own full name, and what they're doing
  if (first.length > 1 && new RegExp(`^${esc(first)}\\s*${STATE}`, 'u').test(t)) return inner > 0;
  if (/^(?:She|He|They)(?:['’](?:s|re)| is| are| feels?| seems?)\b/.test(t)) return inner > 1;
  return inner > 1 && /^(?:\p{L}+ly,? )?(?:shutting|pulling|closing|withdrawing|retreating|hiding|masking|deflecting|putting|feeling|softening|bristling|lashing|guarded|defensive|withdrawn|hurt|wounded|stung|conflicted|distant|detached|wary)\b/iu.test(t) && !/\b(?:you|your)\b/i.test(t); // the same with nobody named
}
// a message without such notes: a whole line of it goes, or just the sentence tacked onto real words
export function dropNotes(text, name = '') {
  const s = String(text ?? ''); if (innerNote(s, name)) return '';
  const parts = s.match(/[^.!?…\n]+(?:[.!?…]+["”)\]*]*|\n|$)\s*/g) || [];
  return parts.length > 1 && parts.some((x) => innerNote(x, name)) ? parts.filter((x) => !innerNote(x, name)).join('').trim() : s;
}
export const isNarration = (text, name) => innerNote(text, name) || narrationScore(text, name) >= 4;
// one reply's bubbles: if any of it is plainly narration, the rest of the telling goes with it; real lines stay
export function dropNarration(bubbles, name = '') {
  if (!bubbles.some((b) => isNarration(b, name))) return bubbles;
  return bubbles.filter((b) => narrationScore(b, name) < 1);
}
// a reply written as a scene still has their words in it: “I’m sorry,” she says → I’m sorry
export function spokenIn(text, max = 4) {
  return [...String(text || '').matchAll(/["“]([^"“”]{2,160})["”]/g)].map((m) => m[1].trim().replace(/,$/, '')).filter(Boolean).slice(0, max);
}
// a saved thread, without the slips
export function cleanThread(list, name = '') {
  const out = [];
  for (let i = 0; i < list.length;) {
    const m = list[i], plain = (x) => x && x.from === 'them' && x.text && !x.photo && !x.voice && !x.unsent;
    if (!plain(m)) { out.push(m); i++; continue; }
    const run = []; while (plain(list[i]) && (list[i].n ?? 0) === (m.n ?? 0)) run.push(list[i++]);
    const said = run.map((x) => { const text = unlabel(/think|<\||[\uFFFD\uD800-\uDFFF\u2600-\u27BF]|:\w+:/i.test(x.text) ? tidyEmoji(noThink(x.text)).trim() : x.text), told = dropNotes(text, name); return told === x.text ? x : { ...x, text: told }; }).filter((x) => x.text);
    const keep = new Set(dropNarration(said.map((x) => x.text), name));
    out.push(...said.filter((x) => keep.has(x.text)));
  }
  return out;
}

// ---------- is there anything left to answer? ----------
const BYE = /^(?:(?:ok(?:ay)?|k+|alright|fine|well|anyway|cool|thanks|lol|haha|yeah|love (?:you|u))[\s,.!]*)*(?:good ?night|g?night+(?: night)?|gn|sweet dreams|sleep well|bye+(?: bye)?|goodbye|cya|see (?:you|u|ya)\b.*|ttyl|talk (?:to (?:you|u) )?(?:later|soon|tomorrow)|later|laters|(?:i )?(?:gotta|got to|have to|g2g|need to) (?:go|run|sleep)\b.*|gtg|heading (?:out|to bed)\b.*|take care|good ?bye forever|leave me alone|don'?t (?:text|contact|message) me(?: again)?|we'?re done(?: here)?)[\s\p{P}\p{S}]*$/iu;
const ACK = /^(?:(?:ok(?:ay|ie)?|k+|kay|alright|aight|fine|sure|cool|nice|great|good|perfect|sounds good|deal|got it|gotcha|will do|noted|understood|yep|yup|yeah|ya|yes|no|nope|nah|np|no problem|no worries|thanks?(?: (?:you|u))?|thx|ty|(?:you'?re|ur) welcome|yw|lo+l|lmf?ao+|ha(?:ha)+h?|he(?:he)+|aw+|true|fair(?: enough)?|same|whatever|i know|ik|bet|word|right)[\s\p{P}\p{S}]*)+$/iu;
export function closing(text) {
  const t = String(text || '').trim();
  if (!t || /\?/.test(t)) return '';
  if (BYE.test(t) && t.split(/\s+/).length <= 10) return 'bye';
  return onlyEmoji(t.replace(/[.!]+/g, ' ')) || (ACK.test(t) && t.split(/\s+/).length <= 5) ? 'ack' : '';
}
const HEAVY = /\b(?:sorry|love|miss(?:ed)?|hate|hurt|scared|afraid|died|dead|hospital|help|need you|forgive|lied|cheat\w*|truth|serious)\b/i;
// What they do with what you just sent: 'answer' it, 'bye' (one short sign-off), or 'react' (a tapback only when both sides already closed).
export function replyPlan({ said = '', photo = false, theirs = '', hostile = false, rand = Math.random } = {}) {
  const lines = String(said).split(/\n+/).map((x) => x.trim()).filter(Boolean), last = lines.at(-1) || '';
  if (photo || !last || /\?/.test(said)) return 'answer';
  const end = closing(last), rest = lines.slice(0, -1).some((x) => !closing(x)), asked = /\?\s*[\p{P}\p{S}\s]*$/u.test(String(theirs));
  if (end === 'bye') return closing(theirs) === 'bye' ? 'react' : 'bye';
  if (rest || HEAVY.test(said)) return 'answer';
  if (end === 'ack') return !asked && closing(theirs) === 'ack' && !hostile && rand() < 0.5 ? 'react' : 'answer';
  return 'answer';
}
// How long before they pick up the phone, in milliseconds. pace: quick | natural | slow
const PACE = { quick: { live: [0.4, 1.2], cold: [0.8, 2.0], busy: 0, away: [0, 0] }, natural: { live: [1.2, 3.6], cold: [2.2, 6.5], busy: 0.05, away: [9, 20] }, slow: { live: [6, 18], cold: [15, 45], busy: 0.15, away: [60, 150] } };
export function replyDelay({ pace = 'natural', live = false, urgent = false, keen = false, cool = false, here = false, rand = Math.random } = {}) {
  const p = PACE[pace] || PACE.natural, away = !urgent && !here && rand() < p.busy, [a, b] = away ? p.away : live || here ? p.live : p.cold;
  return Math.round((a + rand() * (b - a)) * (keen ? 0.6 : cool ? 1.5 : 1) * (urgent ? 0.6 : 1) * 1000);
}
