// 📱 Texts that read like a person typed them.
// Writing and bookkeeping are separate jobs: the writer only sees a chat and types the next bubbles, one per line — no
// data format to fill in, which is what made texts sound like answers to a form. What the chat changed (feelings, plans,
// memories) is worked out afterwards by the bookkeeping model.
import { cut, tidyEmoji, tapback, onlyEmoji, noEmoji } from '../../public/emoji.js';
import { noThink, unlabel, dropNotes } from '../../public/textline.js';
const clip = (s, n) => cut(String(s ?? '').trim(), n);
export const STYLE_MAX = 1900;

export const TAPBACKS = ['❤️', '😂', '👍', '👎', '‼️', '❓', '😮', '😢', '🔥'];

// ---------- how this person texts: worked out once, kept from then on ----------
// `others`: how the rest of the cast types, so no two sound alike. `was`: how they typed before, which the player may have tuned.
export function stylePrompt({ name, about = '', speech = '', traits = '', age = '', genre = '', others = [], was = '' }) {
  const cast = others.filter((o) => o?.name && o?.style).slice(0, 6).map((o) => `- ${clip(o.name, 60)}: ${clip(o.style, 280)}`);
  return { system: `You work out how one specific person types on their phone. Real people differ wildly: some never capitalise, some use full stops like a weapon, some send six bubbles for one thought, some answer in one word, some can't spell, some still sign off properly. Pick habits that fit THIS person's age, job, temper and confidence — not a generic flirty or bubbly texter, and not a caricature. Only a few people use many emoji.\n` +
      'People are messier, funnier and more emotional on their phone than out loud, so give them a personality you can HEAR in five words: a way of being funny, a way of being angry, a way of caring that is theirs alone. Cold or proper people have feelings too; theirs show in what they hold back and where it slips.\n' +
      (cast.length ? 'NOBODY SOUNDS THE SAME: you are given how the others in this story type. Someone reading a text with the name covered must know at once who sent it, so make this person clearly different from every one of them in at least three ways (caps, rhythm, humour, spelling, how blunt they are). Two people who both type in relaxed lowercase is a failure.\n' : '') +
      'Reply with JSON only: {"typist": "loose" or "careful", "caps": "", "punctuation": "", "emoji": "none, or which one or two and how rarely", "slang": "the actual abbreviations they use, or none", "length": "typical bubble length and how many in a row", "funny": "what their humour is like, or what they do instead of joking", "shows care": "what caring looks like from them (teasing, fussing, offers, insults, showing up) — never just saying it nicely", "when upset": "how their texting changes", "when happy": "how it changes", "when nervous": "how it changes", "habits": "two small odd habits that are only theirs", ' +
      '"samples": ["six short texts to different people, each with a feeling in it — a complaint, a joke, worry about a friend, good news, being annoyed, making a plan — exactly as they would type them"]}',
    user: `${name}${age ? `, ${age}` : ''}${genre ? ` (story: ${genre})` : ''}\nWho they are: ${about || '(little known)'}${speech ? `\nHow they talk out loud: ${speech}` : ''}${traits ? `\nTraits (0-20): ${traits}` : ''}${was ? `\nHow they have typed so far (keep what is distinctive about it, sharpen the rest): ${clip(was, 900)}` : ''}${cast.length ? `\nHow the others in the story type:\n${cast.join('\n')}` : ''}\n\nJSON: /nothink` };
}
export function cleanStyle(j) {
  if (!j || typeof j !== 'object') return '';
  const s1 = (k, n = 110) => clip(String(j[k] || '').replace(/\s+/g, ' ').trim().replace(/\.$/, ''), n);
  const parts = [['caps', s1('caps')], ['punctuation', s1('punctuation')], ['emoji', s1('emoji')], ['slang', s1('slang')], ['length', s1('length')], ['funny', s1('funny')], ['shows care', s1('shows care')], ['when upset', s1('when upset')], ['when happy', s1('when happy')], ['when nervous', s1('when nervous')], ['habits', s1('habits', 160)]].filter(([, v]) => v);
  const samples = (Array.isArray(j.samples) ? j.samples : []).map((x) => clip(String(x).replace(/\s+/g, ' ').trim(), 90)).filter(Boolean).slice(0, 6);
  if (parts.length < 3) return '';
  return clip(`${/careful/i.test(j.typist) ? 'Careful' : 'Loose'} typist. ${parts.map(([k, v]) => `${k}: ${v}`).join('; ')}.${samples.length ? ` Sounds like: ${samples.map((x) => `“${x}”`).join(' ')}` : ''}`, STYLE_MAX);
}
export const carefulTypist = (style) => /^careful/i.test(String(style || '')) || /\b(?:proper|perfect|correct|full) (?:punctuation|grammar|sentences)\b/i.test(String(style || ''));

// ---------- what this reply is like: people don't answer at the same length every time, and nobody sends a flood ----------
const SHAPES = {
  one: 'one short bubble with some life in it',
  two: 'one bubble, or two if there is really a second thought',
  burst: 'they are worked up: two or three quick bubbles, no more',
  side: 'one bubble reacting to what was said, one with something of their own that it made them think of',
  flat: 'one plain, low-effort bubble — they are half paying attention',
  long: 'one longer bubble, typed in one go',
  bye: 'one short sign-off, the way they say bye — no question, no new subject, nothing that needs an answer',
  real: 'this one matters: they actually answer it and it gets to them — one or two bubbles, in their own way, no speech',
};
export const mostBubbles = (shape) => ({ burst: 4, flat: 1, bye: 1, long: 2 })[shape] || 3;
// How much they type in one go, in characters, all bubbles together. Gives natural replies room to breathe
// without turning a text thread into a wall of prose.
export function textBudget({ shape = 'two', said = '', initiate = false } = {}) {
  if (shape === 'bye') return 85;
  if (shape === 'flat') return 90;
  const most = { one: 150, two: 240, burst: 280, side: 260, long: 380, real: 360 }[shape] || 240;
  if (initiate) return Math.min(most, 200);
  if (/\b(?:tell me|what happened|how (?:was|did)|why|explain|describe|what do you (?:think|mean))\b/i.test(said)) return Math.max(most, 340);
  return Math.min(most, Math.max(120, Math.round(String(said).trim().length * 1.8) + 95));
}
// Keep replies conversational without chopping natural thoughts mid-stride: only trim true run-on speeches
// past the budget, and stop stacking extra filler after a real question.
const SENTENCE = /(?<=(?:(?<!\.)\.|[!?])["')]?)\s+(?=[\p{L}\p{N}"'(])/u; // an emoji stays with what it's about
// owes: you asked them something, so a question back ("what do you think?") isn't the end until they've said something, too.
export function oneTurn(bubbles, budget = 240, { owes = false } = {}) {
  const out = []; let used = 0, done = false, told = !owes, asked = false;
  for (const b of bubbles) {
    const keep = [];
    for (let s of String(b).split(SENTENCE)) {
      if (used && used + s.length > budget) { done = true; break; }
      if (!used && s.length > budget * 1.55) { // one endless run-on: end cleanly at a natural pause
        const at = [...s.slice(0, Math.round(budget * 1.35)).matchAll(/(?:\.\.\.|…|,)\s|\s(?=(?:and|but|because|so|when|which)\s)/gi)].map((m) => m.index).filter((x) => x >= 35).at(-1);
        if (at) { s = s.slice(0, at).replace(/(?:[\s,]+(?:and|but|because|so|when|which))+$/i, '').trim(); done = true; }
      }
      // Once they've already asked a real question AND answered/reacted, don't let them pile on another unrelated sentence or answer it themselves
      if (asked && told && (/\bdon'?t answer that\b/i.test(s) || /\?/.test(s) || out.length >= 1)) { done = true; break; }
      keep.push(s); used += s.length;
      if (/\?["')\s\p{Extended_Pictographic}\uFE0F]*$/u.test(s) && s.split(/\s+/).length > (/\?[?!]/.test(s) ? 5 : 3)) {
        if (told) asked = true;
      } else if (!/\?/.test(s)) told = true;
      if (done) break;
    }
    if (keep.length) out.push(keep.join(' '));
    if (done) break;
  }
  return out;
}
// Voice messages are for when you ask, or once in a long while: a few seconds, said out loud, and then they ARE the reply.
export const wantsVoice = (said) => /\b(?:voice|vm|voicemail|hear (?:you|your)|say it out loud)\b/i.test(String(said || ''));
export function voiceAllowed({ said = '', thread = [], initiate = false } = {}) {
  return wantsVoice(said) || (!initiate && !(Array.isArray(thread) ? thread : []).slice(-24).some((m) => m?.from !== 'you' && /^\[voice message\]/.test(String(m?.text || ''))));
}
export const spokenNote = (voice, you = '') => oneTurn(humanize([noEmoji(voice)], { style: 'Careful typist.', you, max: 1 }), 150).join(' ');
const HEAVY = /\b(?:sorry|love|miss(?:ed)? you|hate|hurt|scared|afraid|cry(?:ing)?|died|dead|hospital|break ?up|broke up|why (?:did|didn'?t|are|won'?t) (?:you|u)|talk about|need you|forgive|lied|cheat\w*|truth|serious|i can'?t do this|(?:bad|awful|terrible|worst|rough|shit(?:ty)?|horrible) (?:day|night|week)|stressed|lonely|exhausted|fired|dumped|got the job|passed|failed|proud)\b/i;
export function pickTextShape({ said = '', photo = false, initiate = false, ending = false, cold = false, rand = Math.random } = {}) {
  if (ending) return 'bye';
  const words = String(said).trim().split(/\s+/).filter(Boolean).length;
  const w = initiate ? { one: 3, two: 5, burst: 2 }
    : HEAVY.test(said) || words > 24 ? { real: 7, long: 2, burst: 1 }
      : photo ? { two: 5, burst: 3, one: 2 }
        : words <= 3 ? { one: 4, two: 4, side: 2, ...(cold ? { flat: 2 } : {}) }
          : { two: 5, one: 2, burst: 2, side: 2, long: 1, ...(cold ? { flat: 1 } : {}) };
  let r = rand() * Object.values(w).reduce((a, b) => a + b, 0);
  for (const [k, v] of Object.entries(w)) { r -= v; if (r < 0) return k; }
  return 'two';
}
const EMOJI = /\p{Extended_Pictographic}/u;
// what they've been doing too much of lately, so the next reply doesn't do it again
export function overused(theirs = []) {
  const last = theirs.slice(-8), out = [];
  if (last.slice(-3).filter((t) => /\?\s*\p{Extended_Pictographic}*\s*$/u.test(t)).length >= 2) out.push("don't end on a question this time");
  if (last.length >= 3 && last.slice(-3).every((t) => EMOJI.test(t))) out.push('no emoji this time');
  const starts = last.map((t) => (t.toLowerCase().match(/[\p{L}']+/u) || [''])[0]).filter(Boolean);
  const again = [...new Set(starts.filter((x, i) => starts.indexOf(x) !== i))].slice(0, 4);
  if (again.length) out.push(`don't start a bubble with ${again.map((x) => `"${x}"`).join(' or ')}`);
  return out;
}

// ---------- the chat as they see it ----------
// brief: their own long messages are cut short, so the way they used to go on isn't copied
export function chatLog(thread, { name, you, brief = false }) {
  const out = [];
  for (const m of (Array.isArray(thread) ? thread : []).slice(-40)) {
    if (m.later && out.length) out.push('— later —');
    if (m.unsent) out.push(`(${name} typed "${clip(m.unsent, 200)}" and unsent it — ${you} never saw the words, only that a message was unsent)`);
    else out.push(`${m.from === 'you' ? you : name}: ${clip(m.text, brief && m.from !== 'you' ? (/^\[voice message\]/.test(String(m.text)) ? 90 : 150) : 400)}${m.react ? ` [${m.from === 'you' ? name : you} reacted ${clip(m.react, 16)}]` : ''}`);
  }
  return out.join('\n');
}

export function writerRules({ name, you, style = '', shape = 'two', avoid = [], adult = false, mood = '', budget = 240, voice = true }) {
  const first = name.split(/\s+/)[0];
  return `Write ONLY what ${name} texts next to ${you}. One bubble per line. No names, no quotes, no narration, no *actions*, no labels, nothing typed by ${you}. This is a phone screen, not a scene — ${first} is "I".\n` +
    `Start with one hidden line nobody sees: [mood: what ${first} genuinely feels reading this and why, 4-12 words]${adult ? '' : ' (nothing romantic)'}.${mood ? ` Last time they texted they were: ${clip(mood, 140)} — let that carry over or shift naturally.` : ''}\n\n` +
    `How ${name} types — keep to it exactly (use the voice and rhythm, never copy sample lines):\n${clip(style, STYLE_MAX) || `Match who ${name} is in caps, punctuation, slang, and rhythm.`}\n\n` +
    `Pacing: ${SHAPES[shape] || SHAPES.two}. Never more than ${mostBubbles(shape)} bubbles, roughly ${Math.round(budget / 5)} words max.${avoid.length ? ` Also: ${avoid.join('; ')}.` : ''}\n` +
    `IT IS A CONVERSATION — sound like a real person, not a chatbot:\n` +
    `- React directly to what ${you} actually said (specific details, questions, subtext) before bringing up anything else. Answer questions cleanly — never dodge with a generic line.\n` +
    `- Show feeling through phrasing, rhythm, teasing, bluntness, or warmth rather than polite filler ("glad to hear", "i understand", "here for you"). Give ${first} a real point of view, a callback to the story, or a specific detail from their own day.\n` +
    `- Leave room for ${you} to reply: if ${first} asks a question, let it land without answering it themselves. When something makes them curious they ask about that exact detail — not "how are you?".\n` +
    `- Keep continuity with the story and their feelings right now.${adult ? '' : ' Keep it non-romantic and non-sexual.'}\n\n` +
    `Optional tag on its own line (use sparingly, at most one): [react ❤️] tapback on ${you}'s last message (${TAPBACKS.join(' ')}) · [typing] starts/stops typing · [unsent: the words] typed then deleted · [busy] replies later · [read] left on read (only when the chat is genuinely over or they're stonewalling) · [photo: 8-25 word description of what it shows]${voice ? ' · [voice: exact spoken words, ≤20 words, instead of typing]' : ''}.`;
}

// ---------- polite filler: what a chatbot says when it has nothing to say ----------
const FILLER = /\b(?:i(?:'?m| am) (?:(?:so|really|just|very) )*(?:glad|happy) (?:that )?(?:you|to hear|it|for you)|(?:that(?:'?s| is) |so )?(?:good|great|nice|wonderful) to hear|it'?s good (?:that )?you|(?:i )?(?:guess )?it'?s good you|thank(?:s| you) (?:so much )?for (?:telling|sharing|letting|understanding|being|reaching)|i (?:really )?appreciate (?:it|that|you)|i (?:completely |totally )?understand|i hear you|i'?m (?:always )?here (?:for you|if you)|take care of yourself|(?:i )?hope you(?:'?re| are)? (?:okay|ok|well|doing|feel)|(?:that|it) (?:sounds|must (?:be|have been)) (?:\p{L}+ )?(?:nice|hard|tough|rough|difficult|stressful|frustrating)|you'?ve got this|that means a lot|let me know if)\b/iu;
const bare = (t) => (String(t).toLowerCase().replace(/[’']/g, '').match(/[\p{L}\p{N}]+/gu) || []);
const echoes = (t, said) => { const w = bare(t).filter((x) => x.length > 3), s = new Set(bare(said)); return w.length > 2 && w.filter((x) => s.has(x)).length / w.length >= 0.75; };
// true when nothing would be left of the reply without the filler
export function robotic(bubbles, said = '') {
  const real = bubbles.filter((t) => String(t).trim()); if (!real.length) return false;
  const alive = real.filter((t) => !FILLER.test(String(t).replace(/’/g, "'")) && !echoes(t, said));
  return alive.length < real.length && alive.reduce((n, t) => n + bare(t).length, 0) < 4;
}

// ---------- did they answer you? ----------
// The example chats in the rules are about a driving test and a rewritten text: if that turns up in a real chat, it was copied, not answered.
const COPIED = /\b(?:driving (?:test|instructor)|parallel park\w*|examiner|nine times)\b/i;
export const copiedExample = (bubbles, before = '') => COPIED.test(bubbles.join(' ')) && !COPIED.test(before);
export function answerCheck({ you, name, said, replies, before = '' }) {
  return { tag: 'text-check', maxTokens: 160, temperature: 0, retryWithin: -1,
    system: `You check whether a text message was answered. You get the last lines of a chat, what ${you} just wrote, and what ${name} replied. "answers" is true when the reply makes sense as a response to what ${you} just wrote: it can be short, rude, joking, jealous or a refusal, as long as it is clearly about that. It is false when it is about something else, ignores a direct question completely, or could not follow from it. When in doubt, true.\n` +
      'Reply with JSON only: {"answers": true} or {"answers": false, "missed": "what it should have responded to, under 12 words"}',
    user: `${before ? `Before:\n${before}\n\n` : ''}${you} just wrote:\n${said}\n\n${name} replied:\n${replies.join('\n')}\n\nJSON: /nothink` };
}

// ---------- reading what came back ----------
// Plain lines → { mood, replies, react, unsent, hesitate, wait, photo, voice }
export function parseChat(text, { name = '', you = '' } = {}) {
  const out = { replies: [] }, low = (x) => String(x || '').toLowerCase().split(/\s+/)[0];
  // the hidden first line sometimes runs over several lines, or has brackets of its own: all of it stays hidden
  const seen = tidyEmoji(noThink(text)).replace(/```\w*/g, '').replace(/^([ \t]*)\[\s*mood\s*:((?:[^\[\]]|\[[^\[\]]*\]){1,600})\]/im, (all, lead, v) => `${lead}[mood: ${v.replace(/[()*[\]]/g, ' ').replace(/\s+/g, ' ').trim()}]\n`);
  const lines = seen.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  for (let l of lines) {
    const mood = l.match(/^[\s[(*]*mood\s*:\s*([^\])*]+)[\])*]*\s*(.*)$/i); // the feeling behind it: kept for next time, never shown
    if (mood) { out.mood ??= clip(mood[1], 140); l = mood[2].trim(); if (!l) continue; }
    l = unlabel(l); if (!l) continue; // "Emotion: confused" is a note to itself, not a text
    const pre = l.match(/^\**([\p{L} .'-]{1,40})\**:\s*/u);
    if (pre) {
      const who = low(pre[1]);
      if (who === 'you' || (you && who === low(you))) break; // it went on to write the other side: stop there
      if (who === 'b' || who === low(name) || String(pre[1]).toLowerCase() === name.toLowerCase()) l = l.slice(pre[0].length).trim();
    }
    // [react 😂] and the others, on a line of their own or tacked onto a text
    l = l.replace(/\[\s*(react(?:s|ed|ion)?|typing|unsent|busy|left on read|read|photo|voice)\b\s*:?\s*([^\[\]]*)(?:\]|$)/gi, (all, kind, val) => {
      const k = kind.toLowerCase(), v = val.trim().replace(/^["“]|["”]$/g, '');
      if (k.startsWith('react')) { const e = tapback(v); if (e) out.react ??= e; }
      else if (k === 'typing' || k === 'busy' || k === 'read' || k === 'left on read') { if (v && all !== l) return all; if (k === 'typing') out.hesitate = true; else out.wait = k === 'busy' ? 'busy' : 'ignore'; }
      else if (v && (k !== 'voice' || dropNotes(v, name))) out[k] ??= k === 'voice' ? dropNotes(v, name) : v;
      return ' ';
    }).trim();
    const boxed = l.match(/^([[(*])\s*(.+?)\s*[\])*]$/);
    if (boxed && onlyEmoji(boxed[2])) { if (boxed[1] === '[') { out.react ??= tapback(boxed[2]); continue; } l = boxed[2]; } // "(😭)" is a 😭
    if (/^[—–-]{1,3}[^—–]*[—–-]{1,3}$/.test(l) || /^\(.*\)$/.test(l) || /^\[.*\]$/.test(l)) continue; // "— later —", (narration)
    l = l.replace(/^[-•]\s+/, '').trim();
    const told = dropNotes(l, name); if (told !== l) { if (!told) out.mood ??= clip(l, 140); l = told; } // "Chloe Vance is shutting down": how they feel is kept for next time, and never sent
    if (l) out.replies.push(l);
  }
  if (out.replies.length || out.photo || out.voice) { if (out.wait === 'ignore') delete out.wait; }
  return out;
}

// The last pass: things nobody types on a phone.
export function humanize(bubbles, { style = '', you = '', max = 6 } = {}) {
  const careful = carefulTypist(style), first = String(you).split(/\s+/)[0], out = [];
  let named = false;
  for (let t of bubbles) {
    t = tidyEmoji(t).replace(/\*([^*\n]{2,})\*/g, (all, x) => (onlyEmoji(x) ? x : ' ')).replace(/^["“](.*)["”]$/s, '$1').replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
      .replace(/\s*[—–]\s*/g, careful ? ', ' : ' ').replace(/([:;]-?\))(?=\p{L})/gu, '$1 ').replace(/;(?!-?[)\]]|-?[DPp]\b)\s*/g, ', ').replace(/\s+/g, ' ').replace(/\s+,/g, ',').trim();
    if (first) { // saying your name in every text is the surest sign of a machine
      const re = new RegExp(`(?:^${first},?\\s+|,\\s*${first}(?=[.!?]*$))`, 'i');
      t = t.replace(new RegExp(`([.!?])\\s+${first}[.!?]*$`, 'i'), '$1'); // "…is back? Alex?"
      if (re.test(t) && t.split(' ').length > 1) { if (named || !careful) t = t.replace(re, '').trim(); named = true; }
    }
    if (!t) continue;
    let parts = [t];
    if (!careful && t.length > 150 && max > 1) { // a speech becomes a few bubbles
      const each = Math.max(90, Math.ceil(t.length / max) + 20);
      parts = []; for (const x of t.match(/[^.!?]+[.!?]*\s*/g) || [t]) { if (parts.length && (parts.at(-1) + x).length <= each) parts[parts.length - 1] += x; else parts.push(x); }
    }
    for (let p of parts) {
      p = p.trim();
      // one finished thought doesn't get a full stop — but "No." and "Fine." keep theirs, that's the point of them
      if (!careful && p.split(/\s+/).length > 2 && /[^.]\.$/.test(p) && !/[.!?]\s/.test(p)) p = p.slice(0, -1);
      if (p && p !== out.at(-1)) out.push(p); // "wait" then "WAIT" is fine; the same thing twice isn't
    }
  }
  // more than anyone would send at once: the shortest neighbours were one text all along, and what's still too much goes unsaid
  while (out.length > max) {
    let at = 0; const size = (i) => out[i].length + out[i + 1].length;
    for (let i = 1; i < out.length - 1; i++) if (size(i) < size(at)) at = i;
    if (size(at) > 160) { out.length = max; break; }
    out.splice(at, 2, `${out[at]}${/[.!?…,\p{Extended_Pictographic}\uFE0F]$|[:;]-?[)DPp]$/u.test(out[at]) ? '' : careful ? '.' : ','} ${out[at + 1]}`);
  }
  return out;
}

// ---------- afterwards: what the chat changed ----------
export function notesPrompt({ name, you, thread, stats = [], traits = [] }) {
  return { system: `You keep notes on a text chat between ${name} and ${you} in an interactive story. Look ONLY at the newest messages (after the line of dashes) and note what they changed. Most small talk changes nothing.\n` +
      `Reply with JSON only: {"moment": null or "ONE short past-tense line worth remembering for the story, naming both (a plan made, a promise, a confession, a fight, a secret, a photo sent and how it landed)", ` +
      `"shift": {} or {"stat": -2..2} — how it changed how ${name} feels about ${you} (use the stat names given, at most 3; 2 only for something big), ` +
      `"you": {} or {"Trait": 1 or -1} — only if ${you} clearly showed a trait in what they wrote (use the trait names given, at most 2), ` +
      `"plan": null or {"what": "the arrangement, 4-16 words, who does what (e.g. ${you} meets ${name.split(/\s+/)[0]} at the pier)", "when": "e.g. 9 tonight, tomorrow after class — or \\"\\""} — only when BOTH clearly agreed on something concrete that should happen in the story}`,
    user: `${stats.length ? `${name}'s feelings toward ${you} (0-10): ${stats.map(([k, v]) => `${k} ${v}`).join(', ')}\n` : ''}${traits.length ? `${you}'s traits: ${traits.join(', ')}\n` : ''}\nThe chat:\n${thread}\n\nJSON: /nothink` };
}
