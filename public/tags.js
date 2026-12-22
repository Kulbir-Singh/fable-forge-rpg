// The narrator ends a passage with notes for the app: [[MOMENT: Serena | heated]], [[ACTIONS: … | …]], [[TRAITS: Charm +1]].
// They're never story. Sometimes it forgets the brackets, uses one instead of two, or adds bold or a list, so before anything
// is read or shown, every note is put back in its [[box]]. Then the rest of the app can count on finding it — and hiding it.
const NAMES = ['ROLL', 'OPTIONS', 'TRAITS', 'NPC', 'SCENE', 'CAST', 'OUTFIT', 'MOMENT', 'ACTIONS'];
const N = NAMES.join('|');
// words in capitals can be story too ("SCENE: a locked room" on a script page), so what follows has to look like a note
const FITS = { ROLL: /\|/, OPTIONS: /\||\((?:\w[\w ]*),\s*(?:easy|normal|hard|extreme)\)/i, TRAITS: /[+\-−–]\s*\d/, NPC: /[+\-−–]\s*\d/, SCENE: /\|/, CAST: /(?:^|[,;]\s*)[+\-−–]\s*\p{L}/u, OUTFIT: /\|/,
  MOMENT: /\||^end\b/i, ACTIONS: /\|/ };
const HEAD = new RegExp(`^[\\s>*_\`#\\-•]*(\\[{0,2})\\s*[*_]*(${N})[*_]*\\s*:\\s*[*_]*\\s*(.*)$`);
const tidy = (v) => v.replace(/[\s*_`]+$/, '').replace(/\]{1,2}$/, '').replace(/[\s*_`]+$/, '').trim();

// NovelAI's models are raised on stories that open with a header — "[ Author: …; Title: …; Tags: …; Genre: … ]", "[ S: 4 ]",
// "[ Style: prose ]" — and now and then they write one themselves. It is never part of the story, and one that turns up
// after a full passage means the passage is over and another text is beginning.
const HEADER = "author|title|tags?|genres?|style|s|perspective|pov|tense|rating|word ?count|language|format|type|prose|narration|narrator|setting|mood|tone|atmosphere|theme|themes|characters?|chapter|part|synopsis|summary|instructions?|notes?|author'?s note|note to self|end|end of (?:passage|scene|chapter)|continue[ds]?|to be continued|style of writing|writing style|moment|actions?|scene|cast|options?|traits?|npc|roll|outfits?|stage|heat|pacing|focus|length|time|location|date|event|response|output|passage|story|knowledge|memory";
const BRACKETED = new RegExp(`(?<!\\[)\\[\\s*(?:(?:${HEADER})\\s*(?:[:=][^\\[\\]\\n]*)?|[\\p{L}][\\p{L} '’_-]{0,28}\\s*[:=]\\s*)\\](?!\\])`, 'giu'); // "[Style: prose]", or any "[Label: ]" with nothing in it
const BARE = /^[ \t*_]*(?:Author|Title|Tags|Genre|Style|Writing style|Word count)[*_]*:[ \t]*[^\n]{0,160}$/gm; // the same without brackets, on a line of its own
const OPEN_END = new RegExp(`(?<!\\[)\\[\\s*(?:${HEADER})\\s*:[^\\]\\n]*$`, 'iu'); // cut off half-way through one
const NEW_TEXT = /(?<!\[)\[\s*(?:author|title|tags?|genres?|style|s)\s*:[^\[\]\n]*\](?!\])/i;
export const hasHeaders = (t) => { BRACKETED.lastIndex = 0; BARE.lastIndex = 0; return BRACKETED.test(t) || BARE.test(t); };
export function dropHeaders(text) {
  const s = String(text ?? '');
  if (!s.includes('[') && !/^[ \t*_]*(?:Author|Title|Tags|Genre|Style|Writing style|Word count)[*_]*:/m.test(s)) return s;
  return s.replace(BRACKETED, (m, at) => { // taken out of the middle of a line, what's left must not run together
    const before = s.slice(0, at).replace(/[ \t]+$/, ''), after = s.slice(at + m.length);
    return !before || /\n$/.test(before) || /^[ \t]*(?:\n|$)/.test(after) ? '' : /[.!?…]["”’)]*$/.test(before) ? '\n\n' : ' ';
  }).replace(BARE, '').replace(OPEN_END, '');
}
export const countWords = (t) => (String(t).match(/\S+/g) || []).length;
// where the passage really ends, if a new text was started after at least `min` words of story (-1: it wasn't)
export function newTextAt(text, min = 80) {
  const m = NEW_TEXT.exec(String(text)); if (!m) return -1;
  return countWords(dropTags(text.slice(0, m.index))) >= min ? m.index : -1;
}
// layout: every line break is a paragraph, and no sentence is glued to the one before
export const tidyProse = (t) => String(t ?? '').replace(/([\p{Ll}]{2}[.!?…]+["”’]?)(?=[“"]?\p{Lu}[\p{Ll}’' ])/gu, (m, a, at, all) => (/["]$/.test(a) || !/\S/.test(all[at + m.length] || ' ') ? m : `${a} `))
  .replace(/[ \t]*\n\s*/g, '\n\n').replace(/[ \t]{2,}/g, ' ').replace(/^(?:\s*(?:\*\s*){3,}(?:\n|$))+|(?:\n\s*(?:\*\s*){3,})+\s*$/g, '').trim(); // and no scene divider with nothing on one side

export function boxTags(text) {
  const src = String(text ?? '').replace(new RegExp(`(?<!\\[)\\[\\s*(${N})\\s*:([^\\[\\]\\n]*)\\](?!\\])`, 'gi'), (all, k, v) => (FITS[k.toUpperCase()].test(v.trim()) ? `\n[[${k.toUpperCase()}:${v}]]\n` : all)); // [Moment: Serena | heated]
  if (!new RegExp(`(?:${N})[*_]*\\s*:`).test(src)) return src;
  const out = [], lines = src
    .replace(new RegExp(`\\[\\[\\s*(${N})\\s*:([^\\[\\]]*)\\]\\]`, 'gi'), (all, k, v) => `\n[[${k.toUpperCase()}:${v.replace(/\s*\n\s*/g, ' ')}]]\n`) // good ones, each on its own line
    .replace(new RegExp(`(\\S)[ \\t]+(?=\\[{0,2}(?:${N}):\\s)`, 'g'), '$1\n') // two notes run together
    .split('\n');
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(HEAD);
    if (!m || /^\s*\[\[[A-Z]+:.*\]\]\s*$/.test(lines[i])) { out.push(lines[i]); continue; }
    const k = m[2]; let v = tidy(m[3]), j = i;
    if (k === 'ACTIONS' || k === 'OPTIONS') { // written as a list underneath
      const items = [];
      while (j + 1 < lines.length && /^\s*(?:[-•*]|\d[.)])\s+\S/.test(lines[j + 1])) items.push(tidy(lines[++j].replace(/^\s*(?:[-•*]|\d[.)])\s+/, '')));
      if (items.length) v = [v, ...items].filter(Boolean).join(' | '); else j = i;
    }
    const last = !lines.slice(j + 1).some((l) => l.trim() && !HEAD.test(l) && !/^\s*\[\[/.test(l)); // nothing but notes after it
    if (m[1] || FITS[k].test(v) || (last && /^(?:ACTIONS|MOMENT|TRAITS|NPC|OPTIONS)$/.test(k))) { out.push(`[[${k}: ${v.replace(/[[\]]/g, '')}]]`); i = j; } else out.push(lines[i]);
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n');
}
// the story alone. `live`: the text is still arriving, so a note that has only just begun is held back too
export function dropTags(text, { live = false } = {}) {
  let t = dropHeaders(boxTags(text)).replace(/\[\[[\s\S]*?\]\]/g, '').replace(/\[\[[\s\S]*$/, '');
  if (live) t = t.replace(/\[[^\]]*$/, '').replace(/(^|\n)[\s*_#>[]*([A-Z]{1,7})[*_]*\s*:?[^\S\n]*$/, (all, nl, w) => (NAMES.some((n) => n.startsWith(w)) ? nl : all));
  return t.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n');
}
// a passage saved before this: leave it be unless a note is showing in it
export const cleanPassage = (text) => { const s = String(text ?? ''); return hasHeaders(s) || (new RegExp(`(?:${N})[*_]*\\s*:`).test(s) && boxTags(s) !== s) ? tidyProse(dropTags(s)) || s : s; };
