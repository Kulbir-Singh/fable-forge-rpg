// 🧠 Working out who a character is from their traits, and what a big moment does to them.
import { cut } from '../../public/emoji.js';
import { revealing } from '../../public/wordfilter.js';
import { PERSONA_FIELDS, PERSONA_KEYS } from '../../public/persona.js';
import { ROMANCE } from './moves.mjs';
const clip = (s, n) => cut(String(s ?? '').trim(), n);
const LEN = 220;
const tidy = (v) => { const t = clip(String(v ?? '').replace(/\s+/g, ' ').trim().replace(/^["“]+|["”]+$/g, '').trim(), LEN); return /^(?:null|none|n\/a|unknown|nothing)\.?$/i.test(t) ? '' : t; };
// nothing sexual in anyone's personality; nothing romantic either unless they're a confirmed adult
const allowed = (t, adult) => !revealing(t) && (adult || !ROMANCE.test(t));

export function cleanPersona(j, { adult = false } = {}) {
  const src = j?.persona && typeof j.persona === 'object' ? j.persona : j; if (!src || typeof src !== 'object') return null;
  const out = {}; for (const k of PERSONA_KEYS) { const t = typeof src[k] === 'string' ? tidy(src[k]) : ''; if (t.length > 5 && allowed(t, adult)) out[k] = t; }
  return Object.keys(out).length >= 6 && (out.core || out.want) ? out : null;
}

const word = (v) => (v >= 18 ? 'exceptional' : v >= 15 ? 'strong' : v >= 13 ? 'above average' : v <= 3 ? 'almost none' : v <= 6 ? 'weak' : v <= 8 ? 'below average' : 'ordinary');
function who(c = {}, you) {
  const traits = (Array.isArray(c.traits) ? c.traits : []).slice(0, 16).map((t) => ({ name: clip(t?.name, 40), what: clip(t?.description, 120), v: Math.max(0, Math.min(20, Number(t?.value) || 0)) })).filter((t) => t.name).sort((a, b) => Math.abs(b.v - 10) - Math.abs(a.v - 10));
  const some = (x, n, len) => (Array.isArray(x) ? x : []).slice(-n).map((t) => clip(t, len)).filter(Boolean);
  const moments = some(c.moments, 10, 180), lately = some(c.lately, 4, 180);
  return `Who the story says they are: ${clip(c.about, 1800) || '(little known)'}\n${c.age ? `Age: ${clip(String(c.age), 4)}\n` : ''}` +
    `${traits.length ? `Their traits, most telling first (0-20, 10 = ordinary):\n${traits.map((t) => `- ${t.name} ${t.v} (${word(t.v)})${t.what ? `: ${t.what}` : ''}`).join('\n')}\n` : ''}` +
    `${c.note ? `How the player wants them played: ${clip(c.note, 800)}\n` : ''}${c.speech ? `How they talk: ${clip(c.speech, 400)}\n` : ''}${c.feelings ? `Toward ${you}: ${clip(c.feelings, 200)}\n` : ''}` +
    `${moments.length ? `What has happened between them and ${you}: ${moments.join('; ')}\n` : ''}${lately.length ? `What they did on their own lately: ${lately.join('; ')}\n` : ''}${c.agenda ? `After right now: ${clip(c.agenda, 200)}\n` : ''}`;
}
const safe = (adult) => (adult ? 'Nothing sexual in it: this is who they are, not what they do in bed. ' : 'Nothing romantic or sexual anywhere in it, no crushes: this character is not a confirmed adult. ');

export function depthRequest(b = {}) {
  const c = b.character || {}, name = clip(c.name, 60), you = clip(b.protagonist, 60) || 'the protagonist', adult = !!b.adult;
  const mine = Object.entries(b.keep && typeof b.keep === 'object' ? b.keep : {}).filter(([k, v]) => PERSONA_KEYS.includes(k) && v).map(([k, v]) => `- ${k}: ${clip(v, LEN)}`);
  const others = (Array.isArray(b.others) ? b.others : []).slice(0, 12).map((o) => `- ${clip(o?.name, 60)}: ${clip(o?.core || o?.about, 200)}${o?.clash ? ` | contradiction: ${clip(o.clash, 160)}` : ''}`).filter((x) => x.length > 6);
  const recent = (Array.isArray(b.recent) ? b.recent : []).slice(-3).map((t) => clip(t, 1400)).join('\n---\n');
  return {
    system: `You turn a flat character in an interactive story into a person. You are given ${name || 'a character'}, their traits and what has happened. Work out who they are.\n` +
      'BUILD IT FROM THE TRAITS. The numbers are real; ask what kind of life gives someone exactly this mix. The interesting part is where a strong trait and a weak one meet: someone brave but dishonest is brave about everything except the truth; someone charming with no composure charms you right up to the moment it matters. The contradiction must come from two of their own traits, or from a trait and what they want. Never write trait names, scores or numbers: write what they DO.\n' +
      'NOT ONE NOTE. Whatever the story already shows of them (the shy one, the flirt, the tough one) is only their most visible side. Their four sides must be really different from each other: someone who knew them only relaxed would be surprised to see them hurt.\n' +
      'SPECIFIC BEATS DEEP. "Failed the entrance exam twice and told her mother she never applied" is a person; "afraid of failure" is a label. The want is something concrete that could be got or lost soon, and it does not have to do with the protagonist. Not everyone is traumatised: an ordinary embarrassment, a sister who did better, a promise they regret can shape a person just as well. No dead parents, orphans, abusive pasts, chosen ones or secret royalty unless the story already says so.\n' +
      `TRUE TO THE STORY. Never contradict anything given. New facts are fine when they fit and change nothing that has happened. Never decide anything ${you} did or feels. ${safe(adult)}\n` +
      (others.length ? 'DIFFERENT FROM THE OTHERS. No two people in the cast share a fear, a kind of secret or a kind of contradiction. The person in their life should be one of the others when that makes sense, and then it must not contradict what is said about them.\n' : '') +
      `Reply with JSON only, each value one plain sentence of 8-28 words: {${PERSONA_FIELDS.map(([k, , what]) => `"${k}": "${what}"`).join(', ')}}`,
    user: `Story: ${clip(b.genre, 100) || 'drama'}\nProtagonist: ${you}\nCharacter: ${name}\n${who(c, you)}` +
      `${mine.length ? `\nThe player has decided these. Keep them word for word and make the rest fit:\n${mine.join('\n')}\n` : ''}${others.length ? `\nThe others in the story:\n${others.join('\n')}\n` : ''}` +
      `${b.chapters ? `\nThe story so far: ${clip(b.chapters, 1800)}\n` : ''}${recent ? `\nPassages they were in lately:\n${recent}\n` : ''}\nJSON: /nothink`,
  };
}

export function growRequest(b = {}) {
  const c = b.character || {}, name = clip(c.name, 60), you = clip(b.protagonist, 60) || 'the protagonist', p = b.persona || {};
  const now = PERSONA_FIELDS.filter(([k]) => p[k]).map(([k, , what]) => `- ${k} (${what}): ${clip(p[k], LEN)}`).join('\n');
  const past = (Array.isArray(p.grown) ? p.grown : []).slice(-4).map((g) => `chapter ${Number(g?.ch) || '?'}: ${clip(g?.field, 12)}`).join(', ');
  return {
    system: `A chapter of an interactive story has just ended. Decide whether what happened in it changed who ${name || 'this character'} is. People change slowly. Most chapters change nothing, and saying so is the right answer.\n` +
      'Only something that really happened TO them or that they did themselves counts: a betrayal, a kindness they had no reason to expect, a loss, getting what they wanted, being found out, breaking their own rule. Being present, or a nice or tense scene, is not enough.\n' +
      'If something did change them, pick the ONE thing it changed most. It grows out of what it was, a step and not a new person: a fear gets worse, or loses its grip; a want is won or lost and another takes its place; a flaw is seen for what it is, which is not the same as cured; someone moves into the circle they trust.\n' +
      `"secretOut" is true only if what they hide came out in this chapter, to ${you} or to everyone.\n${safe(!!b.adult)}\n` +
      'Reply with JSON only: {"changed": false, "secretOut": false} or {"changed": true, "field": "one of the names given", "now": "the new version, one plain sentence of 8-28 words", "why": "what did it, under 14 words, past tense", "secretOut": false}',
    user: `Protagonist: ${you}\nCharacter: ${name}\nWho they are now:\n${now}\n${past ? `Changed before: ${past}\n` : ''}${clip(b.drift, 300) ? `Traits that moved in play since: ${clip(b.drift, 300)}\n` : ''}` +
      `\nThe chapter that just ended: ${clip(b.chapter, 1200)}\n${(Array.isArray(b.moments) ? b.moments : []).length ? `Key moments for them in it: ${b.moments.slice(0, 5).map((m) => clip(m, 200)).join('; ')}\n` : ''}\nJSON: /nothink`,
  };
}
export function cleanGrowth(j, { adult = false } = {}) {
  if (!j || typeof j !== 'object') return null;
  const out = { secretOut: j.secretOut === true }, now = tidy(j.now), field = String(j.field || '').trim().toLowerCase();
  if (j.changed === true && PERSONA_KEYS.includes(field) && now.length > 5 && allowed(now, adult)) { const why = clip(tidy(j.why), 120); Object.assign(out, { field, now, why: allowed(why, adult) ? why : '' }); }
  return out;
}
