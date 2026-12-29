// Core game rules: dice, outcomes, random events, prompt building and parsing.
// No network calls here, so everything is unit-testable.
import { cut } from '../../public/emoji.js';
import { CHAPTER_KINDS } from '../../public/arcs.js';
import { readScene, maskQuotes } from './scene.mjs';
import { noThink } from '../../public/textline.js';
import { boxTags, dropTags, tidyProse } from '../../public/tags.js';
import { randomInt, createHmac, timingSafeEqual } from 'node:crypto';

export const MAX_DELTA_PER_TURN = 2;
export const RANDOM_EVENT_CHANCE = 10; // % per player action / continue

export const RANDOM_EVENTS = [
  'A sudden storm rolls in.',
  'A stranger appears with an urgent warning.',
  'Something valuable glints nearby.',
  'An old enemy is mentioned in passing.',
  'The ground gives way beneath someone.',
  'A rumor arrives that changes the stakes.',
  'An animal behaves strangely, as if leading the way.',
  'A trusted ally hesitates at the worst moment.',
  'A lucky coincidence opens a new path.',
  'Someone is watching from the shadows.',
];

export const d = (sides) => randomInt(1, sides + 1); // cryptographically secure
export const modifierFor = (value) => Math.floor(((value ?? 10) - 10) / 2);
const DCS = { easy: 8, normal: 12, hard: 16, extreme: 20 };

export function findTrait(traits, name) {
  if (!name) return null;
  const n = String(name).trim().toLowerCase();
  return traits.find((t) => t.name.toLowerCase() === n) || null;
}

// Which trait an action leans on: its name or one of its keywords in the text; talk falls back to a social trait.
export function pickTrait(input, traits = [], { talk = false, intimate = false } = {}) {
  const text = String(input || '').toLowerCase();
  let best = null, score = 0;
  for (const t of traits) {
    let sc = text.includes(t.name.toLowerCase()) ? 2 : 0;
    for (const k of t.keywords || []) if (hasKeyword(text, k)) sc += 1;
    if (sc > score) { best = t; score = sc; }
  }
  if (!best && intimate) { // in an intimate moment: bold moves lean on dominance/confidence, sweet ones on charm
    const bold = /\b(pin|grab|push|pull|order|command|take|rough|tie|hold (?:her|him|them) down|bite|spank|press)\w*/i.test(text);
    const order = bold ? [/dominan/i, /confiden/i, /flirt|seduc/i, /charm|charisma/i] : [/flirt|seduc/i, /charm|charisma/i, /confiden/i, /dominan/i];
    for (const re of order) { best = traits.find((t) => re.test(t.name)); if (best) break; }
  }
  if (!best && talk) best = traits.find((t) => /charisma|charm|persua|presence|silver/i.test(t.name)) || null;
  return best;
}

// Surprise roll difficulty: talking to someone hostile is harder, someone friendly easier.
export function talkDifficulty(stats = {}) {
  const k = Object.keys(stats).find((x) => /hostil/i.test(x));
  if (k == null) return 'normal';
  const v = Number(stats[k]), max = v > 10 ? 100 : 10;
  return v >= 0.7 * max ? 'hard' : v <= 0.25 * max ? 'easy' : 'normal';
}

export function outcomeFor(d20, total, dc) {
  if (d20 === 20) return 'critical success';
  if (d20 === 1) return 'critical failure';
  if (total >= dc) return 'success';
  if (total >= dc - 3) return 'partial success';
  return 'failure';
}

// Resolve a roll the narrator asked for.
export function resolveRoll({ request = {}, traits = [], rng = d, luck = 0 }) {
  const trait = findTrait(traits, request.trait);
  const modifier = (trait ? modifierFor(trait.value) : 0) + (Number(luck) || 0); // a lucky charm adds to the roll
  const difficulty = DCS[request.difficulty] ? request.difficulty : 'normal';
  const dc = DCS[difficulty] + rng(4) - 2;
  const d20 = rng(20);
  const total = d20 + modifier;
  return {
    d20, modifier, dc, total, difficulty,
    outcome: outcomeFor(d20, total, dc),
    trait: trait?.name ?? null,
    reason: String(request.reason || '').slice(0, 200),
    ...(luck ? { luck: Number(luck) } : {}),
    ts: Date.now(),
  };
}

// ---------- small bonuses & easter eggs ----------
// Now and then the story hands out a little something. Returns { label, detail, reward } or null.
export const BONUS_CHANCE = 5;
export function bonusEvent({ traits = [], cast = [] } = {}, rng = d) {
  const here = cast.filter((c) => c?.present && c.name);
  const opts = [
    [3, () => ({ label: '🍀 A lucky charm', detail: 'The protagonist comes across a small lucky charm that fits this world (a coin, a ribbon, a pressed flower, a token) — describe it briefly and let it feel a little magical.', reward: { luck: 2 } })],
    [3, () => ({ label: '🎁 A small find', detail: 'The protagonist finds something small but delightful that fits the scene — a forgotten note, a useful trinket, a clue, a keepsake. Make it a pleasant surprise that could matter later.', reward: {} })],
    [2, () => { const t = traits[rng(Math.max(1, traits.length)) - 1]; return t ? { label: `✨ ${t.name} +1`, detail: `A small moment lets the protagonist's ${t.name} shine — show it briefly and naturally.`, reward: { trait: t.name } } : null; }],
    [2, () => { const c = here[rng(Math.max(1, here.length)) - 1]; return c ? { label: `💌 ${String(c.name).split(/\s+/)[0]} warms to you`, detail: `${c.name} does or says something unexpectedly kind toward the protagonist — a small gesture that shows they care a little more than before.`, reward: { npc: c.name } } : null; }],
    [1, () => ({ label: '🌟 Perfect timing', detail: 'Something works out with uncanny, delightful timing for the protagonist — a tiny bit of good fortune, nothing that solves the main problem.', reward: {} })],
  ];
  const total = opts.reduce((t, [w]) => t + w, 0);
  let r = rng(total);
  for (const [w, f] of opts) { r -= w; if (r <= 0) return f() || opts[1][1](); }
  return null;
}

// Hidden phrases and special days. Returns { label, detail } or null.
export function easterEgg(input = '', date = new Date(), rng = d) {
  const t = String(input).toLowerCase();
  const eggs = [
    [/\bxyzzy\b/, '🪄 xyzzy', 'The protagonist said the ancient word "xyzzy". Something strange and harmless happens — they blink and find themselves somewhere slightly different, or an echo answers "nothing happens… for now". Keep it brief and playful, then go back to the story.'],
    [/\bplugh\b/, '🪄 plugh', 'The protagonist said "plugh". A hollow voice somewhere says something cryptic and old-fashioned. Brief, playful, then back to the story.'],
    [/\broll for initiative\b/, '🎲 Roll for initiative!', 'The protagonist announced "roll for initiative" — everyone present freezes for a heartbeat, as if the world itself is checking the dice. A wink, then carry on.'],
    [/\b(?:pet|stroke|scratch) the (?:cat|dog)\b/, '🐾 A friendly animal', 'A friendly animal appears (or was already nearby) and happily accepts the attention. Small, warm moment.'],
    [/\b(?:meaning of life|answer to everything)\b/, '🔢 42', 'Someone answers, completely deadpan, with the number forty-two. Then the story moves on.'],
    [/\b(?:i |you )?(?:dance|break into a dance|do a little dance)\b/, '💃 Dance break', 'The protagonist dances. It is surprisingly good — or charmingly bad. Anyone present reacts in character.'],
    [/\bmake a wish\b|\bi wish\b/, '🌠 A wish', 'The protagonist makes a wish. Something tiny about it comes true in a way that is sweet, funny or a little ironic — never anything that breaks the story.'],
  ];
  for (const [re, label, detail] of eggs) if (re.test(t)) return { label, detail };
  const m = date.getMonth() + 1, day = date.getDate(), h = date.getHours();
  const special = m === 10 && day === 31 ? ['🎃 Halloween', 'It is Halloween in the real world: add one subtle, spooky touch to the scene — a flicker, a shadow, a chill.']
    : m === 12 && (day === 24 || day === 25) ? ['❄️ A festive touch', 'It is the holidays in the real world: add one small festive touch — snowflakes, a warm light, a little gift.']
    : m === 2 && day === 14 ? ['🌹 Valentine’s', 'It is Valentine’s Day in the real world: add one small romantic touch — a flower, a lingering look, a sweet word.']
    : m === 4 && day === 1 ? ['🤡 April Fools', 'It is April Fools’ Day: add one harmless, funny little prank or mix-up to the scene.']
    : h === 3 ? ['🌙 The witching hour', 'It is 3 a.m. for the player: add one quiet, eerie touch — a sound, a too-still moment.'] : null;
  return special && rng(100) <= 25 ? { label: special[0], detail: special[1] } : null;
}

export const maybeEvent = (rng = d) =>
  rng(100) <= RANDOM_EVENT_CHANCE ? RANDOM_EVENTS[rng(RANDOM_EVENTS.length) - 1] : null;

// Surprises that grow out of THIS story: its characters (who's here, who isn't, how they feel), its storyline and
// its loose threads. Returns { label, detail } — the label is shown to the player, the detail steers the narrator.
export function storyEvent({ cast = [], lore = [], plan = null } = {}, rng = d) {
  const first = (n) => String(n).split(/\s+/)[0];
  const info = (n) => lore.find((l) => l.npc && l.npc.toLowerCase() === String(n).toLowerCase()) || {};
  const st = (n) => info(n).stats || {};
  const hot = (n) => Math.max(Number(st(n).hostility) || 0, Number(st(n).jealousy) || 0, Number(st(n).rivalry) || 0);
  const warm = (n) => Math.max(Number(st(n).attraction) || 0, Number(st(n).tension) || 0, Number(st(n).affection) || 0);
  const people = cast.filter((c) => c?.name).slice(0, 20);
  const here = people.filter((c) => c.present), away = people.filter((c) => !c.present);
  const options = [];
  const add = (weight, label, detail) => { if (weight > 0) options.push({ weight, label: clip(label, 90), detail }); };
  for (const c of away) {
    const n = c.name;
    add(2 + (hot(n) >= 6 ? 2 : 0) + (warm(n) >= 6 ? 1 : 0), `${first(n)} turns up unexpectedly`,
      `${n} unexpectedly turns up here. Give them a real reason that grows out of what they want and what has already happened, and let their arrival change the situation.`);
    add(1, `A message from ${first(n)}`,
      `${n} gets in touch from somewhere else (a text, call, note or messenger — whatever fits the setting) with news or a demand that matters right now, rooted in their goals and the story so far. ${n} does not appear in person.`);
  }
  for (const c of here) {
    const n = c.name;
    add(2, `${first(n)} lets something slip`,
      `${n} lets slip something they have been keeping back — a secret, a want, a fear or a piece of information that fits their description — and it changes how things stand.`);
    if (hot(n) >= 6) add(3, `${first(n)} snaps`, `${n}'s resentment boils over right now: a confrontation with real stakes, true to their personality.`);
    if (info(n).secret) add(2, 'Someone almost catches you', `Someone nearly discovers the secret between the protagonist and ${n}. Build the risk; it isn't resolved yet.`);
  }
  if (here.length >= 2) {
    const [a, b] = [here[rng(here.length) - 1], here[rng(here.length) - 1]];
    if (a.name !== b.name) add(2, `${first(a.name)} and ${first(b.name)} clash`,
      `${a.name} and ${b.name} clash over something that matters to them (an old grudge, a rivalry, a clash of goals) and the protagonist is caught in the middle.`);
  }
  if (plan?.goal) {
    add(4, 'Things get harder', `Add a complication that makes the protagonist's current goal harder — ${clip(plan.goal, 200)} — growing directly out of what is happening right now (because of this…). Don't resolve it.`);
    add(2, 'An unexpected opening', `Something happening right now opens an unexpected path toward the protagonist's current goal — ${clip(plan.goal, 200)} — at a price or with a catch.`);
  }
  const plot = plan?.goal ? null : lore.find((l) => !l.npc && /^storyline/i.test(String(l.name || '')));
  const beats = String(plot?.text || '').split('\n').map((x) => x.replace(/^\s*[-*•]\s*/, '').trim()).filter((x) => x && x.length < 300 && !/^(where the story|the story opens)/i.test(x));
  if (beats.length > 1) {
    const beat = beats[rng(beats.length) - 1];
    add(3, 'The plot thickens', // the beat itself stays a surprise
      `Move the main storyline forward with this development: ${clip(beat, 280)} Bring it in naturally, as a consequence of what is happening now.`);
  }
  add(2, 'Something from earlier comes back',
    'Bring back an unresolved thread from earlier in this story — a promise, a lie, an object, a rumour or a person mentioned in passing — and make it matter now.');
  add(1, 'Someone overhears', 'A character who matters to this story overhears or witnesses something they were not meant to. Choose whoever makes it most interesting.');
  add(1, 'An interruption', 'Something that fits this exact place, time and genre interrupts the moment and forces a reaction. Not a random stranger — make it part of this world.');
  const total = options.reduce((t, o) => t + o.weight, 0);
  let r = rng(total);
  for (const o of options) { r -= o.weight; if (r <= 0) return { label: o.label, detail: `${o.detail} Keep it consistent with everything established so far.` }; }
  return null;
}

// Rolls are signed so a "retry" can reuse the same result but a client can't invent one.
const canon = (r) => JSON.stringify([r.d20, r.modifier, r.dc, r.total, r.outcome, r.trait, r.reason, r.ts]);
export const signRoll = (roll, secret) => createHmac('sha256', secret).update(canon(roll)).digest('hex');
export function verifyRoll(roll, sig, secret) {
  if (!roll || typeof sig !== 'string') return false;
  const a = Buffer.from(signRoll(roll, secret)), b = Buffer.from(sig);
  return a.length === b.length && timingSafeEqual(a, b);
}

const clip = (s, n) => cut(s, n);
export const estTokens = (s) => Math.ceil(String(s || '').length / 3.6);

// ---------- romance & heat (adults only) ----------
export const isAdult = (l) => Number(l?.age) >= 18;
export const HEAT = ['fade', 'suggestive', 'explicit'];
// A character's age from their description when no age was entered ("21-year-old", "aged 24", "1girl, adult woman").
export function inferAge(text = '') {
  const t = String(text);
  const m = t.match(/\b(\d{1,2})\s*[-\s]?\s*(?:years?|yrs?|yo)[-\s]*old\b/i) || t.match(/\b(\d{1,2})[-\s]year[-\s]old\b/i)
    || t.match(/\baged?\s*[:=]?\s*(\d{1,2})\b/i) || t.match(/\b(\d{1,2})\s*(?:y\/o|yo)\b/i);
  if (m) { const n = Number(m[1]); return n >= 1 && n <= 99 ? n : null; }
  if (/\b(?:child|kid|girl of|boy of|teen(?:age|ager)?|minor|loli|shota|underage)\b/i.test(t) && !/\badult\b/i.test(t)) return null;
  if (/\badult (?:woman|man|female|male)\b|\bmature (?:female|male|woman|man)\b/i.test(t)) return 18;
  return null;
}
function spiceLines(l) {
  const out = [];
  out.push(isAdult(l) ? `Age: ${Number(l.age)} (adult)` : 'Age: not confirmed as an adult — never part of romantic or sexual content');
  if (isAdult(l)) {
    if (l.turnOns) out.push(`Into / turn-ons: ${clip(l.turnOns, 400)}`);
    if (l.turnOffs) out.push(`Turn-offs: ${clip(l.turnOffs, 400)}`);
    if (l.limits) out.push(`Hard limits (never cross): ${clip(l.limits, 400)}`);
    if (l.secret) out.push('Secret affair with the protagonist — nobody else may find out');
  }
  if (l.outfit) out.push(`Currently wearing: ${clip(l.outfit, 200)}`);
  return out.length ? `\n${out.join('\n')}` : '';
}
function spiceRules(spice, lore) {
  const adults = lore.filter((l) => l.npc && isAdult(l)).map((l) => clip(l.npc, 60));
  const heat = HEAT.includes(spice.heat) ? spice.heat : 'fade';
  const level = {
    fade: 'Romance is welcome but tasteful: when things turn sexual, fade to black and pick up afterwards.',
    suggestive: 'Romance and flirting can be steamy and sensual; intimate scenes are suggestive, not graphic — cut away before explicit acts.',
    explicit: 'Intimate scenes between consenting adults are written explicitly and in full detail — do not fade to black, skip ahead or cut away unless the player asks (Fade out / Skip ahead). Stay in the moment, beat by beat, with the characters\' feelings, boundaries and consent kept real.',
  }[heat];
  return `ROMANCE & HEAT (${heat}):
- ADULTS ONLY: the protagonist is an adult${Number(spice.protagonistAge) ? ` (${Number(spice.protagonistAge)})` : ''}. ${adults.length ? `Only these characters are confirmed adults and may be part of romantic or sexual content: ${adults.join(', ')}.` : 'No other character is confirmed as an adult yet.'} Anyone else is never flirted with sexually, sexualized or described sexually.
- ${level}
- Consent: characters only do what they would genuinely want; they can say no, set the pace, or stop. Never cross a character's hard limits.
- Stats: attraction = how drawn they are to the protagonist; tension = unresolved spark that builds with flirting, touches and near-misses (when it is 8+, the character may start a charged moment themselves); dominance = their lean from 0 (submissive) to 10 (dominant). Compare it with the protagonist's Dominance trait to decide who leads — mismatched leans create friction or negotiation. When a character's own pace is given for this passage, it decides how fast things go, not these numbers.
- When the protagonist does something a character is into, raise their attraction or tension; something on their turn-offs lowers trust or attraction (use the NPC line).
- Tension (their desire) rises with flirting, teasing, touches, near-misses, the protagonist wearing something revealing or getting undressed in front of them, and catching each other looking; it drops after a release (afterglow brings it down to 2-4), a rejection, or a turn-off. Move it every time something charged happens (use the NPC line).
- In intimate scenes, partners with dominance 7+ or tension 9+ often take the initiative themselves — they steer by their own turn-ons instead of waiting for the protagonist.
- Jealousy: when the protagonist flirts or gets intimate with one character in front of others who are attracted to them (attraction or affection 6+), those others react — show it, and lower their trust or raise hostility with the NPC line.
- Secret affairs: whenever someone could catch the protagonist with a secret partner, build up the risk and request a roll ([[ROLL: the most fitting trait | normal|hard | keep the affair hidden]]). If it fails, someone finds out.
- Outfits: whenever someone changes clothes, undresses (even partly) or dresses again — the protagonist included — end with one line per person [[OUTFIT: Full Name | what they wear now, as short tags]]; use "nude", "underwear only", "topless" or "towel" when that's the case.${heat !== 'fade' ? `
- Intimate moments: while an intimate or sexual scene between the protagonist and adult character(s) is under way, end the passage with one line [[MOMENT: Full Name(s) | stage]] — stage is one of building (first touches, anticipation), heated (it's happening), peak, afterglow. When the moment is over, end with [[MOMENT: end]].` : ''}`;
}

// The protagonist steering an intimate moment from the "In the moment" panel (adults only; the heat decides how explicit).
export const MOMENT_FOCUS = {
  touch: 'touch — skin, hands, pressure, warmth, texture', sound: 'sound — breathing, voices, small noises, what is whispered',
  sight: 'sight — how they look right now, light, expressions, bodies', scent: 'scent and taste — perfume, skin, lips',
  words: 'words — what you say to each other, teasing, confessions', feelings: 'feelings — nerves, want, trust, vulnerability',
};
export const MOMENT_MOOD = {
  tender: 'tender and unhurried, full of affection', playful: 'playful and teasing, with laughter in it', passionate: 'passionate and urgent',
  lead: 'the protagonist takes the lead and sets the pace', follow: 'the partner takes the lead; the protagonist lets them',
};
export const MOMENT_STEP = {
  build: 'Build slowly: draw out the anticipation and stay before the next step.', next: 'Let it go further, to the next step of the moment.',
  peak: 'Carry the moment to its peak.', checkin: 'The partner checks in: they ask what the protagonist wants, or say what they want — honest and in character.',
  afterglow: 'Move to the afterglow: closeness, pillow talk, how they feel now.', end: 'Bring the moment gently to a close and let the story move on.',
};
export function momentInstruction(m = {}, lore = []) {
  if (!m || typeof m !== 'object') return '';
  const adults = (Array.isArray(m.with) ? m.with : []).map((n) => lore.find((l) => l.npc && l.npc.toLowerCase() === String(n).toLowerCase()))
    .filter((l) => l && isAdult(l)).map((l) => l.npc);
  if (!adults.length) return '';
  const out = [`This is an intimate moment between the protagonist and ${adults.join(' and ')} (adults). Stay inside it, in the present moment, with rich sensory detail.`];
  if (MOMENT_FOCUS[m.focus]) out.push(`Focus especially on ${MOMENT_FOCUS[m.focus]}.`);
  if (MOMENT_MOOD[m.mood]) out.push(`Mood: ${MOMENT_MOOD[m.mood]}.`);
  if (m.thoughts) out.push(`Include a short passage of ${adults[0]}'s inner thoughts in italics — what they feel and want right now.`);
  if (m.into) out.push(`Weave in something ${adults[0]} is into: ${clip(m.into, 120)}.`);
  if (MOMENT_STEP[m.step]) out.push(MOMENT_STEP[m.step]);
  if (m.roll) out.push(MOMENT_ROLL[m.roll] || '');
  const tried = (Array.isArray(m.tried) ? m.tried : []).slice(-14).map((x) => clip(x, 80)).filter(Boolean);
  if (tried.length) out.push(`Already done or suggested in this moment, so move on to something new and never offer these again: ${tried.join('; ')}.`);
  out.push('Keep everyone\'s consent, limits and feelings real; end with the [[MOMENT]] line, then one line ' +
    '[[ACTIONS: … | … | … | …]] — 4 short, specific things the protagonist could do next right now (a touch, a word, a change of pace or position, ' +
    'something in the room), from tender to bold, each within the partner\'s limits and written as the protagonist\'s action ("Kiss down her neck"). Both lines keep their double square brackets.');
  return out.filter(Boolean).join(' ');
}

// How the dice land in an intimate moment: the partner's reaction, never a punishment.
export const MOMENT_ROLL = {
  'critical success': 'The dice: critical success — it lands perfectly. The partner is overwhelmed in the best way and something unforgettable happens between you.',
  success: 'The dice: success — it works. The partner responds eagerly and the moment deepens.',
  'partial success': 'The dice: partial success — it half works: the partner likes it but wants it a little differently, or it comes with a small hesitation or a teasing condition.',
  failure: 'The dice: failure — it doesn\'t land the way the protagonist hoped: awkward timing, a nervous laugh, or the partner gently redirects or slows things down. Keep it warm and human; it is not the end of the moment.',
  'critical failure': 'The dice: critical failure — a funny or flustering mishap (a bump, a slip, an interruption, a word that comes out wrong). They laugh it off or it changes the mood — the partner decides.',
};

// The partner's reaction to a bold move: easy when they're very into you, hard when the spark is low; never past a limit.
const easier = { easy: 'easy', normal: 'easy', hard: 'normal' }, harder = { easy: 'normal', normal: 'hard', hard: 'hard' };
export function intimateDifficulty(partner = {}, input = '') {
  const st = partner.stats || {};
  const spark = Math.max(Number(st.attraction) || 0, Number(st.tension) || 0, Number(st.affection) || 0);
  const limits = String(partner.limits || '').toLowerCase().split(/[,;\n]+/).map((x) => x.trim()).filter((x) => x.length > 2);
  if (limits.some((x) => String(input).toLowerCase().includes(x))) return 'extreme';
  const base = spark >= 8 ? 'easy' : spark >= 5 ? 'normal' : 'hard', trust = Number(st.trust ?? 5);
  // the same move lands differently on someone bold and on someone who has to be won first
  return partner.pace === 'fast' ? easier[base] : (partner.pace === 'guarded' && trust < 7) || (partner.pace === 'slow' && trust < 4) ? harder[base] : base;
}

// Little surprises inside an intimate moment, drawn from the partner: what they want, what they're into, who else is around.
export function momentEvent({ partners = [], cast = [], stage = 'heated', used = [] } = {}, rng = d) {
  if (!partners.length) return null;
  const p = partners[rng(partners.length) - 1], first = String(p.npc).split(/\s+/)[0];
  const ons = String(p.turnOns || '').split(/[,;\n]+/).map((x) => x.trim()).filter(Boolean);
  const others = cast.filter((c) => c?.name && !partners.some((x) => x.npc === c.name));
  const away = others.filter((c) => !c.present);
  const opts = [];
  const add = (w, label, detail) => opts.push({ w, label, detail });
  add(3, `${first} takes the lead`, `${p.npc} takes the initiative right now — they decide what happens next and show the protagonist exactly what they want.`);
  if (ons.length) { const o = ons[rng(ons.length) - 1]; add(3, `${first} asks for something`, `${p.npc} asks for something they are into: ${clip(o, 120)}. They say it out loud, in character.`); }
  add(2, `${first} whispers a confession`, `${p.npc} whispers something honest and vulnerable in the middle of it — how long they have wanted this, or what it means to them.`);
  add(2, 'A change of place', 'The moment moves somewhere else nearby that fits the setting (onto the bed, against the wall, into the shower — whatever makes sense here), led by one of them.');
  add(1, 'Laughter', 'Something makes them both laugh in the middle of it — a small, real, human moment that brings them closer.');
  if (stage !== 'afterglow') add(2, `${first} teases`, `${p.npc} slows everything down on purpose and teases the protagonist, making them wait.`);
  if (others.length) add(2, 'Someone might hear', `A sound nearby: someone (perhaps ${others[rng(others.length) - 1].name}) might hear or walk in. Raise the risk; let the protagonist choose how to react.`);
  if (away.length) { const a = away[rng(away.length) - 1]; add(1, `A message from ${String(a.name).split(/\s+/)[0]}`, `A phone buzzes with a message from ${a.name} — bad timing. ${a.name} does not appear in person.`); }
  if (p.secret) add(2, 'Almost caught', `Someone nearly discovers the secret between the protagonist and ${p.npc}. Build the risk; don't resolve it yet.`);
  const seen = new Set(used), left = opts.filter((o) => !seen.has(o.label)); // nothing twice in one moment
  const total = left.reduce((t, o) => t + o.w, 0); if (!total) return null;
  let r = rng(total);
  for (const o of left) { r -= o.w; if (r <= 0) return { label: o.label, detail: o.detail }; }
  return null;
}

// Characters should sound like people, not polite NPCs.
export const VOICES = `CHARACTERS ARE PEOPLE, NOT POLITE NPCs:
- Every named character has their own voice — word choice, rhythm, slang, humour, pet phrases — that fits their age, background and personality, and stays consistent. You could tell who's talking with the names covered.
- Dialogue is natural and alive: contractions, fragments, interruptions, people talking over each other, teasing, sarcasm, inside jokes, half-finished thoughts, a swear word when it fits the person. Not stiff, formal, hedging or over-explaining — unless that IS who they are.
- The reader always knows who is talking. A speech tag names its speaker: “Where were you?” Chloe demanded, or she demanded when only one person fits. Never a bare “demanded” or “said” with nobody in front of it. Repeating a name is fine.
- They have opinions, moods and agendas: they want things, push back, joke, sulk, flirt, get defensive, change the subject, lie, refuse. They don't just agree with the protagonist or wait politely for their turn.
- Show feelings through what they say and do (subtext, a look, a deflecting joke), never by announcing them ("I feel nervous"). Cut awkward filler like "Um, well, I mean…" unless it's a deliberate tic.
- Let characters react to each other, not only to the protagonist — banter, rivalries, old history.`;

// The chapter summaries may be longer than other entries. If they still don't fit, the oldest lines go, never the newest.
export function newestPart(text, max = 7500) {
  const s = String(text ?? ''); if (s.length <= max) return s;
  const [head, ...lines] = s.split('\n'), kept = [];
  let left = max - Math.min(head.length, 200) - 1;
  for (const l of lines.reverse()) { if (l.length + 1 > left) break; left -= l.length + 1; kept.unshift(l); }
  return kept.length ? [clip(head, 200), ...kept].join('\n') : s.slice(-max);
}
export function buildSystem({ character = {}, traits = [], lore = [], spice = null, facts = [] }) {
  const traitLines = traits.map((t) =>
    `- ${clip(t.name, 40)} (${t.value}/20)${t.description ? `: ${clip(t.description, 160)}` : ''}`).join('\n');
  const statLine = (st) => Object.entries(st || {}).slice(0, 30).map(([k, v]) => `${clip(k, 40)} ${Number(v)}`).join(', ');
  const loreText = lore.map((l) => `[${clip(l.name, 80)}]${l.present ? ' — present in the current scene' : ''}\n${l.story ? newestPart(l.text) : clip(l.text, 3000)}${l.appearance ? `\nAppearance: ${clip(l.appearance, 800)}` : ''}${Array.isArray(l.moments) && l.moments.length ? `\nKey moments with the protagonist so far: ${l.moments.slice(-8).map((m) => clip(m, 160)).join('; ')}` : ''}${l.traits && typeof l.traits === 'object' && Object.keys(l.traits).length ? `\nTheir traits (0-20, 10 = ordinary; write them true to these): ${Object.entries(l.traits).slice(0, 16).map(([k, v]) => `${clip(k, 30)} ${Math.max(0, Math.min(20, Number(v) || 10))}`).join(', ')}` : ''}${l.stats && Object.keys(l.stats).length
    ? `\nStats (0 = none, 10 = extreme): ${statLine(l.stats)}` : ''}${l.npc && spice ? spiceLines(l) : ''}${l.speech ? `\nHow ${clip(l.npc || l.name, 60)} talks — write their dialogue in this voice (vocabulary, rhythm, quirks), but never reuse these exact lines:\n${clip(l.speech, 1500)}` : ''}`).join('\n\n');
  const onStage = lore.filter((l) => l.present && l.npc).map((l) => l.npc);
  const hasNpcStats = lore.some((l) => l.npc && l.stats && Object.keys(l.stats).length);
  return [
    `You are the narrator of an interactive ${clip(character.genre || 'fantasy', 60)} story, written like a novel.`,
    `The protagonist is ${clip(character.name || 'the hero', 60)}${Number(character.age) ? `, ${Number(character.age)} years old` : ''}. Write in second person ("you").`,
    `Lines starting with ">" are the player's own words for what the protagonist does or says. In them "I", "me", "my" and "we" mean the protagonist (and companions) — narrate those as "you"/"your". But "you" inside the player's line means whoever the protagonist is speaking to, never the protagonist. Anything in quotes is said aloud exactly as written, first person kept ("I want you" stays "I want you").`,
    character.appearance ? `Appearance: ${clip(character.appearance, 800)}` : '',
    character.backstory ? `Backstory: ${clip(character.backstory, 2000)}` : '',
    facts.length ? `📌 FACTS — canon set by the player. Never contradict them; the story must stay consistent with every one:\n${facts.map((f) => `- ${clip(f, 200)}`).join('\n')}` : '',
    character.memory ? `Memory (important facts so far):\n${clip(character.memory, 4000)}` : '',
    loreText ? `World lore relevant right now:\n${loreText}` : '',
    onStage.length ? `Characters currently in the scene with the protagonist: ${onStage.map((n) => clip(n, 60)).join(', ')}. Keep them involved — they act, react and speak according to their descriptions and stats.` : '',
    (() => { const away = lore.filter((l) => l.npc && !l.present).map((l) => clip(l.npc, 60)).slice(0, 30);
      return away.length ? `NOT in the scene right now: ${away.join(', ')}. They cannot speak, act or be seen unless they actually arrive in this passage (then mark it with the CAST line).${onStage.length ? '' : ' No other named character is with the protagonist at the moment.'}` : ''; })(),
    `Protagonist traits (0 = absent, 10 = average, 20 = defining):\n${traitLines || '- none'}`,
    spice ? spiceRules(spice, lore) : '',
    VOICES,
    `RULES:
1. Continue the story as flowing prose, to the length asked for, then stop at a natural point where the protagonist could act. One passage only: when it's done, stop — don't start another. A blank line between paragraphs. Sentences of different lengths, none that runs on through comma after comma. Never decide big choices for the protagonist.
2. Let the traits colour how the protagonist thinks, feels and is treated.
3. CRUCIAL MOMENTS: when the outcome of something important is uncertain (a fight, a dangerous leap, persuading someone, sneaking, resisting magic), build up to the moment and then STOP mid-scene. On the final line write exactly:
[[ROLL: TraitName | easy|normal|hard|extreme | what is being attempted]]
Use a trait from the list above. Do not reveal or hint at the outcome. Do not ask for a roll for trivial actions.
Right after the ROLL line, offer 3 different ways the protagonist could handle the moment, each using a different trait:
[[OPTIONS: short action (Trait, easy|normal|hard|extreme) | short action (Trait, difficulty) | short action (Trait, difficulty)]]
(actions are 2-8 words in the imperative, e.g. "Talk them down", "Charge the nearest bandit").
4. When given a dice result, narrate its consequences faithfully. A failure must fail; a critical must be dramatic.
5. If the passage follows a player action that reveals character, end with one line:
[[TRAITS: TraitName +1, OtherTrait -1]]
(only listed traits, max ±2 each; omit the line if nothing about the protagonist's character was shown).
Traits move BOTH ways: acting against a trait lowers it (backing down lowers Courage/Confidence, a lie lowers Honesty, cruelty lowers Compassion). Judge by what the protagonist actually did, not by the outcome.
6. NEW SCENES: when the story moves to a new scene — a different place, or a jump in time ("Later that night", "The next morning") — and also for the very first passage, begin with one line:
[[SCENE: Short evocative title | Full Name, Full Name]]
listing every named character present in the new scene (leave it empty after the | if the protagonist is alone). Characters from the previous scene who aren't there are gone. Don't use this line while the scene continues.
7. COMINGS AND GOINGS within a scene: whenever a named character arrives or leaves (walks out, is sent away, hangs up, falls asleep elsewhere…), end the passage with one line:
[[CAST: +Full Name, -Full Name]]   (+ arrived, − left; only for changes in this passage)
Never write anything else in square brackets, single or double: no [Style: …], [Tags: …], [Title: …] or [Moment: …] headers, before, between or after paragraphs. No meta commentary, no other headings.${hasNpcStats ? `
8. Characters with Stats must behave according to them (e.g. high hostility = threatening, high loyalty = protective). EVERY time the protagonist interacts with a character (talks to them, acts toward them, helps or hurts them), the interaction changes both sides: end the passage with
[[TRAITS: TraitName +1]] (at least one protagonist trait, reflecting how they behaved) AND
[[NPC: Full Name stat +1, Full Name other_stat -1]] (at least one stat for EACH character interacted with AND every character present who reacts to what the protagonist did, reflecting how they now feel)
(only listed traits/characters/stats, integers ±1 or ±2, never 0).` : ''}`,
  ].filter(Boolean).join('\n\n');
}

const describeRoll = (r) =>
  `[Dice: ${r.trait || 'unskilled'} check — rolled ${r.d20} ${r.modifier >= 0 ? '+' : '−'} ${Math.abs(r.modifier)} = ${r.total} vs ${r.dc}: ${r.outcome.toUpperCase()}]`;

// Narrator style presets (Settings → Narrator style). Each sets tone, pacing and texture in a line.
export const STYLES = {
  default: '',
  slowburn: 'Write it as slow-burn romance — lingering looks, unspoken tension, small touches that mean everything; let feelings build over many scenes.',
  noir: 'Write it as noir — terse, moody, first-person cynicism in the narration, rain and neon, moral greys, sharp dialogue.',
  cozy: 'Write it as cozy — warm, gentle and low-stakes; small comforts, found family, humour and kindness.',
  horror: 'Write it as horror — dread that builds slowly, the wrong detail in a familiar place, things half-seen; restraint over gore.',
  epic: 'Write it as epic adventure — vivid worlds, big stakes, momentum, set-pieces and heroic moments.',
  comedy: 'Write it as comedy — witty banter, comic timing, absurd situations played straight, characters who bounce off each other.',
  gritty: 'Write it as gritty realism — grounded, consequences stick, money and time matter, people are complicated.',
  drama: 'Write it as character drama — inner lives, secrets and loyalties, conversations that change relationships.',
  steamy: 'Write it as steamy romance — charged chemistry, flirtation and desire front and centre (within the romance rules).',
};
export const PACE = {
  slow: 'Slow this moment right down: stay in it — small gestures, glances, breathing, what goes unsaid. No time skip.',
  linger: 'Linger on this moment: sensations, emotions and the words exchanged. Let it breathe before anything moves on.',
  skip: 'Skip ahead past this moment to its aftermath, then continue from there.',
  fade: 'Fade to black on this moment and resume a little later, in its aftermath.',
};
export function dreamInstruction(dreamOf) {
  return `Write a vivid dream the protagonist has tonight${dreamOf ? `, centred on ${clip(dreamOf, 60)} and hinting at what they secretly want` : ', drawn from their hopes, fears and desires'}. ` +
    'Make it unmistakably a dream (shifting places, dream logic) and end when the protagonist wakes. Nothing in it really happens: ' +
    'no [[ROLL]], [[TRAITS]], [[NPC]], [[SCENE]], [[CAST]] or [[OUTFIT]] lines.';
}
// a character with a spark takes the initiative (only adults, only when the heat allows it)
const MOVES_PRESENT = ['makes a bold move on the protagonist — a lingering touch, a loaded line, or pulling them close',
  'pulls the protagonist aside for a private moment, clearly wanting more'];
const MOVES_AWAY = ['texts the protagonist late at night, clearly wanting them', 'shows up at the protagonist\'s door unannounced',
  'catches the protagonist alone at the first chance and makes their feelings obvious'];
// for someone who takes their time, a first move is small and costs them something
const SMALL_PRESENT = ['does something small and brave — says one honest thing they have been holding back, then waits', 'finds a reason to stay when everyone else leaves, and doesn\'t pretend it is about anything else'];
const SMALL_AWAY = ['texts the protagonist something they clearly rewrote several times', 'turns up with a flimsy excuse, because they wanted to see the protagonist'];
export function initiativeEvent(candidates = [], rng = d) {
  const c = candidates.filter((x) => x && x.name && isAdult(x));
  if (!c.length) return null;
  const who = c[rng(c.length) - 1];
  const moves = ['slow', 'guarded'].includes(who.pace) ? (who.present ? SMALL_PRESENT : SMALL_AWAY) : who.present ? MOVES_PRESENT : MOVES_AWAY;
  return `${clip(who.name, 60)} takes the initiative: ${clip(who.name, 60).split(' ')[0]} ${moves[rng(moves.length) - 1]}.`;
}

export function instructionFor({ mode, input, roll, event, talkTo, talkAway = false, introduce = [], involved = [] }) {
  const tagNote = involved.length
    ? `\n\nThis interaction involves ${involved.map((n) => clip(n, 60)).join(', ')}. End with [[TRAITS: …]] and [[NPC: …]] showing how it changed the protagonist, ${involved.length > 1 ? 'each of them' : 'them'}, and anyone else present who reacts.`
    : '';
  const away = talkTo && talkAway ? `\n\n(${clip(talkTo, 80)} is NOT in the scene right now. Keep that true: if the protagonist calls, texts or goes to find them, show that happening (they answer only through it, or not at all); if they simply speak, nobody by that name is there to hear — show what actually happens. Don't make ${clip(talkTo, 80)} appear unless the action brings them, and if it does, show them arriving and add the CAST line.)` : '';
  return instructionCore({ mode, input, roll, event, talkTo, introduce }) + away + tagNote;
}
// The last thing the narrator reads: what you just did or said, and that the passage is about it. Everything before it
// (plans, moods, surprises, romance) is background, and used to drown it out.
export function playersMove({ mode, input = '', talkTo = '' } = {}) {
  const move = clip(String(input).replace(/^>\s*/, ''), 2000); if (mode !== 'act' || !move) return '';
  const spoken = /^I say\b|["“]/.test(move);
  return `\n\nWHAT THE PROTAGONIST JUST ${/^I say\b/.test(move) ? 'SAID' : 'DID'} — this passage is about exactly this, before anything else in these notes:\n${move}\n` +
    `Take it as written: it happens (or is tried) in the first lines of the passage, not something similar, not later, never skipped or replaced. ` +
    (spoken ? `The words are heard just as they stand. ${talkTo ? clip(talkTo, 80) : 'Whoever they are meant for'} responds to what was actually said: a question gets an answer, or a refusal that shows it was heard; if there are several things in it, none is passed over. ` : 'The people and things it touches respond to it. ') +
    'Don\'t give the protagonist other words or actions. The chapter plan, a surprise, romance or somebody\'s own mood may only come in after that, as far as it follows naturally from this; whatever doesn\'t fit waits for another passage.';
}
// Surprises are random, but they must fit what is going on: who is where, what is happening, the mood, what's established.
const surpriseNote = (event) => `\n\nA surprise for this passage: ${event}\nFit it to this exact moment before you use it: it must be possible here and now (who is actually in this place, how they could plausibly get here or get in touch, the time, the world's rules, everything already established) and it must suit the mood (no jokes or trinkets in a tense, sad or intimate moment). Reshape it as much as needed — a different person, a different way it happens, a smaller version — so it feels like a natural consequence of what is going on. Make it matter now. If no version of it could fit without breaking the story, bring in the closest thing that does.`;

function instructionCore({ mode, input, roll, event, talkTo, introduce = [] }) {
  const intro = introduce.filter(Boolean).slice(0, 8).map((n) => clip(n, 60));
  if (intro.length && (mode === 'continue' || mode === 'begin')) {
    let s = mode === 'begin'
      ? `Begin the story with an evocative opening scene that introduces ${intro.join(', ')} through action and dialogue, true to their descriptions, and leads toward a first decision.`
      : `Continue the story from where it left off, and bring ${intro.join(', ')} into the scene naturally — show each through action and dialogue, true to their descriptions — then stop at a point where the protagonist can respond.`;
    if (event) s += surpriseNote(event);
    return s;
  }
  let s;
  if (mode === 'act' && roll) {
    s = `${clip(input, 2000)}\n\n${describeRoll(roll)}\n(The dice decide how this attempt goes. Narrate the result faithfully${
      talkTo ? ` — ${clip(talkTo, 80)} reacts accordingly, in character, mostly dialogue, then stop when it is the protagonist's turn to reply` : ''
    }. Do not request another roll for this same action.)`;
    if (event) s += surpriseNote(event);
    return s;
  }
  if (mode === 'begin') s = 'Begin the story with an evocative opening scene that leads toward a first decision.';
  else if (mode === 'roll') s = `${describeRoll(roll)}\nThe attempt was: ${roll.reason || 'the crucial action'}. Narrate the result and continue.`;
  else if (mode === 'continue') s = 'Continue the story from exactly where it left off.';
  else if (talkTo) s = `${clip(input, 2000)}\n\n(The protagonist is speaking to ${clip(talkTo, 80)}. Have ${clip(talkTo, 80)} answer in character — mostly dialogue, true to their personality, knowledge and agenda, 1-3 paragraphs — then stop when it is the protagonist's turn to reply. Other characters present may react briefly.)`;
  else s = `${clip(input, 2000)}\n\n(Continue the story from this action. If its outcome is uncertain and important, stop and request a roll.)`;
  if (event) s += surpriseNote(event);
  return s;
}

// history: [{role:'user'|'assistant', text}] oldest→newest. Trimmed from the oldest end to fit the budget.
// The chapter plan, as a private guide for the narrator: the goal, what has happened, the next planned event, the climax.
export function chapterGuide(plan) {
  if (!plan || typeof plan !== 'object' || !Array.isArray(plan.beats) || !plan.beats.length) return '';
  const beats = plan.beats.slice(0, 6).map((b) => ({ text: clip(b?.text, 240), done: !!b?.done })).filter((b) => b.text);
  const next = beats.findIndex((b) => !b.done);
  const lines = beats.map((b, i) => `${b.done ? '✓ happened' : i === next ? '→ NEXT' : '· later'}: ${b.text}`);
  const rush = !!plan.rush && !plan.climaxed && next >= 0; // it has dragged on: the rest of the plan is dropped, the climax comes forward
  const atClimax = next < 0 || rush, quiet = !!CHAPTER_KINDS[plan.shape]?.calm && !plan.finale;
  return `[Chapter plan — PRIVATE: never mention it, never show it, never call it a plan. It is the shape of this chapter, a mini-arc.\n` +
    `${plan.arc ? `The story's main goal: ${clip(plan.arc, 300)}. ` : ''}${plan.link ? `This chapter's part in it: ${clip(plan.link, 300)}\n` : plan.arc ? '\n' : ''}` +
    `Chapter ${Number(plan.n) || 1}: "${clip(plan.title, 80)}". The protagonist's goal: ${clip(plan.goal, 240)}${plan.stakes ? ` (stakes: ${clip(plan.stakes, 200)})` : ''}.\n` +
    `${plan.conflict ? `The conflict at its heart: ${clip(plan.conflict, 300)} — keep it alive in what people want, say and do.\n` : ''}` +
    `${plan.twist ? `The twist (never hint at it early; plant only the fair small clues, then let it land at the turn): ${clip(plan.twist, 300)}\n` : ''}` +
    `${(rush ? lines.filter((l) => l.startsWith('✓')) : lines).join('\n')}\nMini-climax: ${clip(plan.climax, 300)}\n` +
    (plan.finale ? 'This chapter is the FINALE of the main goal: its climax settles that goal for good, one way or the other. Pay off what led here; open nothing new.\n' : '') +
    (quiet ? 'This is a quieter chapter after bigger ones: keep it personal and unhurried, with no sudden attacks, disasters or new villains. What happens between people is the event.\n' : '') +
    (rush ? 'This chapter has gone on long enough. Skip the events that have not happened, and let something that is already in play bring on the mini-climax within this passage or the next.\n' : '') +
    (atClimax
      ? `${rush ? 'So now' : 'Every planned event has happened'}: bring the chapter to its mini-climax now — the decisive moment where the goal is won, lost or knocked sideways. Build the tension to it and stop at the moment of decision so the player chooses; its result follows from what they do.`
      : 'Steer toward the NEXT event within the next one to three passages, so it grows naturally out of what just happened (because of this… therefore…). Bring it about through the world and the other characters — what they want and do, what is revealed — never by taking control of the protagonist. If the player heads somewhere else, follow them — the story is what they do — and adapt the event to fit where they are: its purpose matters more than its exact form, and the chapter goal and the main goal stay in view (bring the pressure to them). ' + (quiet ? 'Let closeness or honesty grow a little each passage; it does not need danger to matter.' : 'Keep the tension rising a little each passage.')) + ']';
}

export function buildMessages({ system, history = [], authorsNote, castNote = '', plan = '', scene = '', instruction, budget = 24000, reserve = 900 }) {
  const fixed = estTokens(system) + estTokens(authorsNote) + estTokens(castNote) + estTokens(plan) + estTokens(scene) + estTokens(instruction) + reserve;
  let left = Math.max(1000, budget - fixed);
  const kept = [];
  for (let i = history.length - 1; i >= 0; i--) {
    const cost = estTokens(history[i].text) + 4;
    if (cost > left) break;
    left -= cost;
    kept.unshift(history[i]);
  }
  // merge consecutive same-role turns (keeps strict alternation for chat templates)
  const merged = [];
  for (const h of kept) {
    const role = h.role === 'user' ? 'user' : 'assistant';
    const last = merged.at(-1);
    if (last && last.role === role) last.content += `\n\n${h.text}`;
    else merged.push({ role, content: String(h.text) });
  }
  const messages = [{ role: 'system', content: system }, ...merged];
  if (scene) messages.push({ role: 'system', content: scene });
  if (plan) messages.push({ role: 'system', content: plan });
  if (authorsNote || castNote) messages.push({ role: 'system', content: `[Author's note — style and direction: ${[authorsNote ? clip(authorsNote, 1500) : '', castNote ? clip(castNote, 7600) : ''].filter(Boolean).join('\n\n')}]` });
  messages.push({ role: 'user', content: `${instruction} /nothink` });
  return { messages, trimmed: history.length - kept.length };
}

export function stripThink(text) {
  return noThink(text);
}

// Characters the player's action involves: whoever they talk to, plus any character named in the action.
export function involvedCharacters(text, talkTo, lore = []) {
  const t = String(text || '').toLowerCase();
  const out = [];
  for (const l of lore) {
    if (!l.npc) continue;
    const name = String(l.npc);
    const parts = [name, ...name.split(/\s+/).filter((w) => w.length >= 3)];
    const hit = (talkTo && name.toLowerCase() === String(talkTo).toLowerCase())
      || parts.some((p) => new RegExp(`(^|[^\\p{L}])${p.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}])`, 'u').test(t));
    if (hit && !out.includes(name)) out.push(name);
  }
  return out.slice(0, 6);
}

const clampDelta = (v) => Math.max(-MAX_DELTA_PER_TURN, Math.min(MAX_DELTA_PER_TURN, Math.round(Number(v) || 0)));
const normKey = (x) => String(x).toLowerCase().replace(/[\s_-]+/g, ' ').trim();

// Clean a judge's JSON answer down to known traits / characters / stats.
export function sanitizeJudgement(j, traits = [], lore = [], names = []) {
  const traitChanges = {}, npcChanges = {};
  for (const [k, v] of Object.entries(j?.traits || {})) {
    const t = findTrait(traits, k); const d = clampDelta(v);
    if (t && d) traitChanges[t.name] = d;
  }
  for (const [n, st] of Object.entries(j?.npc || j?.characters || {})) {
    const l = lore.find((x) => x.npc && normKey(x.npc) === normKey(n) && names.some((m) => normKey(m) === normKey(x.npc)));
    if (!l?.stats || typeof st !== 'object') continue;
    for (const [k, v] of Object.entries(st)) {
      const stat = Object.keys(l.stats).find((s) => normKey(s) === normKey(k)); const d = clampDelta(v);
      if (stat && d) (npcChanges[l.npc] ||= {})[stat] = d;
    }
  }
  // story characters' own traits (they have the protagonist's trait names): only clear shifts from what they did
  const npcTraitChanges = {};
  for (const [n, st] of Object.entries(j?.npcTraits || {})) {
    const l = lore.find((x) => x.npc && normKey(x.npc) === normKey(n));
    if (!l || !st || typeof st !== 'object') continue;
    for (const [k, v] of Object.entries(st)) { const t = findTrait(traits, k); const d = clampDelta(v); if (t && d) (npcTraitChanges[l.npc] ||= {})[t.name] = d; }
  }
  return { traitChanges, npcChanges, ...(Object.keys(npcTraitChanges).length ? { npcTraitChanges } : {}) };
}

// Last resort so an interaction never goes unrecorded: the trait used grows; the relationship moves with the outcome.
export function fallbackChanges({ input, roll, talkTo, traits = [], lore = [], needTrait, needNpc = [] }) {
  const traitChanges = {}, npcChanges = {};
  const bad = /failure/.test(roll?.outcome || '');
  if (needTrait && traits.length) {
    // only a trait the action or roll clearly points to — never just the first one on the list
    const t = findTrait(traits, roll?.trait) || pickTrait(input, traits, { talk: !!talkTo });
    if (t) traitChanges[t.name] = bad ? -1 : 1;
  }
  for (const n of needNpc) {
    const l = lore.find((x) => x.npc === n);
    if (!l?.stats) continue;
    const keys = Object.keys(l.stats);
    const prefs = [/trust/i, /affection|love|fond/i, /loyal/i, /obsess|attract|devot/i, /respect|friend|like/i];
    const warm = prefs.map((re) => keys.find((k) => re.test(k))).find(Boolean)
      || keys.find((k) => !/hostil|jealous|anger|hate|fear|suspic|dominan|confiden|charm|flirt/i.test(k));
    const cold = keys.find((k) => /hostil|anger|hate|suspic/i.test(k));
    if (warm) (npcChanges[n] ||= {})[warm] = bad ? -1 : 1;
    else if (cold) (npcChanges[n] ||= {})[cold] = bad ? 1 : -1;
  }
  return { traitChanges, npcChanges };
}

export function judgeMessages({ input, narrative, roll, traits = [], lore = [], names = [] }) {
  const chars = lore.filter((l) => names.includes(l.npc));
  return [
    { role: 'system', content: 'You judge how one interaction in a story changed the people involved. Reply with JSON only: {"traits": {"TraitName": delta}, "npc": {"Character Name": {"stat": delta}}}. Deltas are integers from -2 to 2, never 0. Give at least one protagonist trait from the list, and at least one stat for EACH listed character. Base it on what the protagonist did and how it went. Traits move both ways: behaviour that goes against a trait lowers it.' },
    { role: 'user', content: `Protagonist traits: ${traits.map((t) => `${t.name} (${t.value})`).join(', ')}\n` +
      `Characters involved:\n${chars.map((l) => `- ${l.npc}: ${Object.entries(l.stats || {}).map(([k, v]) => `${k} ${v}`).join(', ')}`).join('\n')}\n` +
      `Protagonist's action: ${clip(input, 600)}\n${roll ? `Dice outcome: ${roll.outcome}\n` : ''}What happened:\n${clip(narrative, 1800)}\n\nJSON: /nothink` },
  ];
}

export function parseNpcTag(body, lore = []) {
  const out = {};
  const npcs = lore.filter((l) => l.npc && l.stats).sort((a, b) => b.npc.length - a.npc.length);
  const norm = (x) => String(x).toLowerCase().replace(/[\s_-]+/g, ' ').trim();
  for (const part of String(body).split(/[,;]/)) {
    const p = part.trim();
    const npc = npcs.find((n) => norm(p).startsWith(norm(n.npc)));
    if (!npc) continue;
    const m = p.slice(npc.npc.length).match(/^[\s:'’s]*(.+?)\s*([+-]\s*\d+)\s*$/);
    if (!m) continue;
    const stat = Object.keys(npc.stats).find((k) => norm(k) === norm(m[1]));
    if (!stat) continue;
    const delta = Math.max(-MAX_DELTA_PER_TURN, Math.min(MAX_DELTA_PER_TURN, parseInt(m[2].replace(/\s/g, ''), 10)));
    if (delta) (out[npc.npc] ||= {})[stat] = delta;
  }
  return out;
}

// "Talk them down (Charisma, normal) | Charge (Courage, hard)" → [{text, trait, difficulty}]
export function parseOptions(body, traits = [], base = {}) {
  const out = [];
  for (const part of String(body || '').split('|')) {
    const p = part.trim().replace(/^["'\d.)\s-]+/, '');
    if (!p) continue;
    const m = p.match(/^(.*?)\s*[(\[]\s*([^,()\]]+?)\s*(?:[,/]\s*(easy|normal|hard|extreme))?\s*[)\]]\s*$/i);
    const text = clip((m ? m[1] : p).replace(/["“”]+/g, '').trim().replace(/[.]$/, ''), 120);
    if (!text) continue;
    const trait = (m && findTrait(traits, m[2])) || pickTrait(text, traits) || findTrait(traits, base.trait);
    const difficulty = (m?.[3] || base.difficulty || 'normal').toLowerCase();
    if (out.some((o) => o.text.toLowerCase() === text.toLowerCase())) continue;
    out.push({ text, trait: trait?.name || base.trait || null, difficulty: DCS[difficulty] ? difficulty : 'normal' });
    if (out.length >= 4) break;
  }
  return out;
}

export function optionsMessages({ passage, request, traits = [] }) {
  return [
    { role: 'system', content: 'The story stopped at a crucial moment. Offer 3 distinct ways the protagonist could handle it, each leaning on a different trait. Reply with JSON only: {"options": [{"text": "2-8 word imperative action", "trait": "TraitName", "difficulty": "easy|normal|hard|extreme"}]}' },
    { role: 'user', content: `Traits: ${traits.map((t) => `${t.name} (${t.value})`).join(', ')}\nThe moment: ${clip(request?.reason, 200)}\nPassage:\n${clip(passage, 2000)}\n\nJSON: /nothink` },
  ];
}

export function parseSegment(raw, traits = [], lore = []) {
  let text = boxTags(stripThink(raw)); // notes that came without their brackets get them back
  let rollRequest = null;
  const traitChanges = {};
  const nm = text.match(/\[\[\s*NPC\s*:\s*([^\]]*)\]\]/i);
  const npcChanges = nm ? parseNpcTag(nm[1], lore) : {};

  const rm = text.match(/\[\[\s*ROLL\s*:\s*([^\]|]*)\|\s*([^\]|]*)\|\s*([^\]]*)\]\]/i)
          || text.match(/\[\[\s*ROLL\s*:\s*([^\]|]*)\|?\s*([^\]|]*)\]\]/i);
  if (rm) {
    const trait = findTrait(traits, rm[1]);
    const diff = String(rm[2] || '').trim().toLowerCase();
    rollRequest = {
      trait: trait?.name ?? (traits[0]?.name || null),
      difficulty: DCS[diff] ? diff : 'normal',
      reason: String(rm[3] ?? (DCS[diff] ? '' : rm[2]) ?? '').trim().slice(0, 200),
    };
  }
  const outfits = {};
  for (const om2 of text.matchAll(/\[\[\s*OUTFIT\s*:\s*([^\]|]+)\|\s*([^\]]+)\]\]/gi)) {
    const k = om2[1].trim().toLowerCase();
    const who = (lore.find((l) => l.npc && l.npc.toLowerCase() === k) || lore.find((l) => l.npc && l.npc.split(/\s+/)[0].toLowerCase() === k))?.npc || om2[1].trim().slice(0, 60);
    outfits[who] = om2[2].trim().replace(/\s+/g, ' ').slice(0, 200);
  }
  let moment = null;
  const mm = text.match(/\[\[\s*MOMENT\s*:\s*([^\]]*)\]\]/i);
  if (mm) {
    const [names, stage] = mm[1].split('|').map((x) => x.trim());
    if (/^end$/i.test(names)) moment = { end: true };
    else {
      const withWho = names.split(/\s*(?:,|&|\band\b)\s*/i).map((n) => lore.find((l) => l.npc && (l.npc.toLowerCase() === n.toLowerCase() || l.npc.split(/\s+/)[0].toLowerCase() === n.toLowerCase())))
        .filter((l) => l && isAdult(l)).map((l) => l.npc);
      if (withWho.length) moment = { with: [...new Set(withWho)], stage: ['building', 'heated', 'peak', 'afterglow'].includes(String(stage).toLowerCase()) ? String(stage).toLowerCase() : 'heated' };
    }
  }
  let actions = [];
  const am = text.match(/\[\[\s*ACTIONS\s*:\s*([^\]]*)\]\]/i);
  if (am) actions = am[1].split('|').map((x) => x.trim().replace(/^["“]|["”]$/g, '')).filter((x) => x.length > 2).map((x) => clip(x, 90)).slice(0, 5);
  const castMarks = { enter: [], exit: [] };
  const cm = text.match(/\[\[\s*CAST\s*:\s*([^\]]*)\]\]/i);
  if (cm) for (const part of cm[1].split(/[,;]/)) {
    const m = part.trim().match(/^([+\-−–])\s*(.+)$/);
    if (m) (m[1] === '+' ? castMarks.enter : castMarks.exit).push(m[2].trim().slice(0, 60));
  }
  let scene = null;
  const sm = text.match(/\[\[\s*SCENE\s*:\s*([^\]|]*)(?:\|([^\]]*))?\]\]/i);
  if (sm) {
    const title = sm[1].replace(/["*_#]/g, '').trim().slice(0, 80);
    const present = String(sm[2] || '').split(/[,;&]|\band\b/).map((n) => n.trim()).filter((n) => n && !/^(none|nobody|alone|-)$/i.test(n)).slice(0, 12);
    if (title) scene = { title, present, listed: sm[2] != null };
  }
  const om = text.match(/\[\[\s*OPTIONS\s*:\s*([^\]]*)\]\]/i);
  if (rollRequest) rollRequest.options = parseOptions(om ? om[1] : '', traits, rollRequest);
  const tm = text.match(/\[\[\s*TRAITS\s*:\s*([^\]]*)\]\]/i);
  if (tm) {
    for (const part of tm[1].split(/[,;]/)) {
      const m = part.match(/([A-Za-z][\w '\-]*?)\s*([+-]\s*\d+)/);
      if (!m) continue;
      const known = findTrait(traits, m[1]);
      if (!known) continue;
      const delta = Math.max(-MAX_DELTA_PER_TURN, Math.min(MAX_DELTA_PER_TURN, parseInt(m[2].replace(/\s/g, ''), 10)));
      if (delta) traitChanges[known.name] = delta;
    }
  }
  text = tidyProse(dropTags(text));
  return { narrative: text, rollRequest, traitChanges, npcChanges, scene, castMarks, outfits, moment, actions };
}

// A keyword counts only as a whole word/phrase ("lie" must not match "believe", "help" not "helpless").
export function hasKeyword(text, k) {
  const w = String(k || '').trim().toLowerCase();
  if (!w) return false;
  return new RegExp(`(^|[^\\p{L}])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}])`, 'u').test(String(text || '').toLowerCase());
}
// Player-defined keywords are a fallback: they only nudge a trait when the narrator tagged no trait at all.
export function keywordChanges(input, traits, existing = {}) {
  if (Object.keys(existing).length) return { ...existing };
  const out = {};
  for (const t of traits) if ((t.keywords || []).some((k) => hasKeyword(input, k))) { out[t.name] = 1; break; }
  return out;
}

// ---------- cast ledger: who entered, who left, who is new (+ any missing interaction changes) ----------
const norm2 = (x) => String(x || '').toLowerCase().replace(/[^\p{L}\p{N} ]/gu, '').replace(/\s+/g, ' ').trim();
// "Vale" matches "Captain Vale"; "Bianca" matches "Bianca Ruiz"
export function matchCast(name, cast = []) {
  const n = norm2(name);
  if (!n) return null;
  return cast.find((c) => norm2(c.name) === n)
    || cast.find((c) => norm2(c.name).split(' ').includes(n) || n.split(' ').includes(norm2(c.name)))
    || cast.find((c) => n.split(' ').length > 1 && norm2(c.name).split(' ').some((w) => w.length > 2 && n.split(' ').includes(w)))
    || null;
}

// ---------- the scene record ----------
// One record of where things stand: place, time, mood, what each person present is doing, and the open threads.
// Who is present and what they wear live with each character (cast + wardrobe); this holds the rest.
const S_LEN = { place: 90, time: 40, mood: 40 };
export function cleanState(j, { cast = [], protagonist = '' } = {}) {
  if (!j || typeof j !== 'object') return null;
  const norm = (x) => String(x).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const nameOf = (n) => {
    const k = norm(n);
    if (!k) return null;
    if (/^(you|protagonist|player|me|i)$/.test(k) || (protagonist && k === norm(protagonist))) return '__you__';
    return cast.find((c) => norm(c.name) === k)?.name || cast.find((c) => norm(c.name).split(' ')[0] === k.split(' ')[0])?.name || null;
  };
  const out = {};
  for (const f of ['place', 'time', 'mood']) { const v = String(j[f] ?? '').replace(/["{}[\]]/g, '').trim(); if (v) out[f] = clip(v, S_LEN[f]); }
  const doing = {};
  for (const [n, v] of Object.entries(j.doing && typeof j.doing === 'object' ? j.doing : {})) { const who = nameOf(n), t = String(v ?? '').trim(); if (who && t) doing[who] = clip(t, 100); }
  if (Object.keys(doing).length) out.doing = doing;
  if (Array.isArray(j.threads)) out.threads = j.threads.map((t) => clip(String(t ?? '').trim(), 140)).filter((t) => t.length > 3).slice(0, 5);
  return Object.keys(out).length ? out : null;
}
// 📌 promises made by text: [{i, who, what, when, ago}] → numbered lines for the narrator and the bookkeeper
export function promiseList(state = {}) {
  return (Array.isArray(state?.promises) ? state.promises : []).slice(0, 6).map((p, k) => {
    const i = Number.isInteger(p?.i) ? p.i : k + 1, who = clip(p?.who, 60), what = clip(p?.what, 140);
    if (!who || !what) return null;
    const when = clip(p?.when, 40), ago = Number(p?.ago);
    return { i, line: `${who}: ${what}${when ? ` (when: ${when})` : ''}${Number.isFinite(ago) ? ` — agreed ${ago <= 0 ? 'just now' : ago === 1 ? '1 passage ago' : `${ago} passages ago`}` : ''}` };
  }).filter(Boolean);
}
export function sceneLine(state = {}) {
  const doing = Object.entries(state.doing || {}).map(([n, v]) => `${n === '__you__' ? 'you' : n}: ${v}`).join('; ');
  return [state.place && `place: ${state.place}`, state.time && `time: ${state.time}`, state.mood && `mood: ${state.mood}`, doing && `doing — ${doing}`,
    (state.threads || []).length && `open threads — ${state.threads.join(' | ')}`].filter(Boolean).join('. ') || '(empty)';
}
// What the narrator reads every turn: the scene as it stands, so the next passage picks up exactly from there.
export function sceneGuide(state, { cast = [], protagonist = '', heroOutfit = '' } = {}) {
  if (!state || typeof state !== 'object') return '';
  const here = cast.filter((c) => c.present);
  const who = here.map((c) => `- ${clip(c.name, 60)}${c.outfit ? ` — wearing ${clip(c.outfit, 120)}` : ''}${state.doing?.[c.name] ? `; ${clip(state.doing[c.name], 100)}` : ''}`);
  const me = `- ${clip(protagonist, 60) || 'You'} (the protagonist)${heroOutfit ? ` — wearing ${clip(heroOutfit, 120)}` : ''}${state.doing?.__you__ ? `; ${clip(state.doing.__you__, 100)}` : ''}`;
  const head = [state.place && `Place: ${clip(state.place, 90)}`, state.time && `Time: ${clip(state.time, 40)}`, state.mood && `Mood: ${clip(state.mood, 40)}`].filter(Boolean).join(' · ');
  const threads = (state.threads || []).slice(0, 5).map((t) => `- ${clip(t, 140)}`);
  return `[Where things stand right now — continue from exactly this (it overrides older details in the history):\n${head ? `${head}\n` : ''}In the scene:\n${me}\n${who.join('\n') || '- nobody else'}\n` +
    `${threads.length ? `Still unresolved:\n${threads.join('\n')}\n` : ''}` +
    (/\b(flirt\w*|romantic|teas\w*|heated|sultry|intimate|steamy|sexy|seductive|charged|sensual|suggestive)\b/i.test(String(state.mood || ''))
      ? 'The mood is flirty: adult characters who are drawn to the protagonist let it show in what they say — teasing, innuendo, bold or provocative lines in their own voice.\n' : '') +
    (Array.isArray(state.meanwhile) && state.meanwhile.length ? `Meanwhile, elsewhere (the protagonist does NOT know this unless they were told — use it for consequences they can run into, and let these characters bring it with them when they appear):\n${state.meanwhile.slice(-6).map((m) => `- ${clip(m, 220)}`).join('\n')}\n` : '') +
    (Array.isArray(state.inbox) && state.inbox.length ? `What reached the protagonist recently (they know this):\n${state.inbox.slice(-4).map((m) => `- ${clip(m, 300)}`).join('\n')}\n` : '') +
    (promiseList(state).length ? `Promises made by text (both sides know them — the story holds the protagonist to them):\n${promiseList(state).map((p) => `- ${p.line}`).join('\n')}\n` +
      'When the story reaches that time or place, the other person is there or expects it — and notices whether the protagonist shows up. If the protagonist goes somewhere else or lets the time pass, they are stood up, and it lands: they don\'t forget. Never settle one without the story showing it.\n' : '') +
    'Nobody changes clothes, place or what they hold without the story showing it.]';
}

export function ledgerMessages({ protagonist, heroOutfit = '', cast = [], passage, action, judge, beats = null, surprise = '', state = null }) {
  const list = cast.map((c) => `- ${clip(c.name, 60)}${c.present ? ' (in the scene)' : ''}${c.outfit ? ` — wearing on record: ${clip(c.outfit, 120)}` : ''}`).join('\n') || '- (nobody yet)';
  const judgePart = judge
    ? (judge.traits.length ? ` Also include "traits": {"TraitName": delta} — the protagonist's traits that this action clearly shows or goes against (1-2 of: ${judge.traits.map((t) => t.name).join(', ')}; acting against a trait lowers it).` : '') +
      (judge.names.length ? ` Also include "npcTraits": {"Name": {"Trait": delta}} only for characters whose OWN behaviour in this passage clearly shows one of the traits above (e.g. they lie → Cunning +1, they risk themselves for someone → Courage +1, they break a promise → Honor -1); leave everyone else out.` : '') +
      (judge.names.length ? ` Also include "npc": {"Name": {"stat": delta}} ${judge.optional ? 'only for those of these characters whose feelings clearly shift in this passage (leave the rest out)' : 'for each of these characters'}: ${judge.names.join(', ')} (stats: ${judge.lore.filter((l) => judge.names.includes(l.npc)).map((l) => `${l.npc}: ${Object.keys(l.stats || {}).join('/')}`).join('; ')}) — how they feel about the protagonist after this.` : '') +
      ' Deltas are integers -2..2, never 0, based on what happened and how it went.'
    : '';
  return [
    { role: 'system', content: 'You keep the cast list for an interactive story. Reply with JSON only: {"scene": {"new": false, "title": "", "present": [names]}, "here": [names], "entered": [names], "left": [names], "new": [{"name": "", "summary": "", "appearance": "", "image_prompt": "", "stats": {}, "keys": []}]}. ' +
      '"scene": set "new" to true only if this passage moves to a different place or jumps forward in time (a new scene, not the same conversation continuing); then give a short evocative "title" and list in "present" EVERY named character who is with the protagonist in the new scene (known or new). ' +
      '"here": go through every known character and list EVERY one who is still physically with the protagonist at the END of the passage (someone who walked out, was left behind or went elsewhere is not here; someone only on the phone, texting, remembered or talked about is not here; someone silent but still in the room is). ' +
      '"entered": known characters who arrive or are clearly present and active in this passage but were not marked in the scene. "left": characters who clearly leave, are sent away, or are no longer with the protagonist. ' +
      `"new": named characters who appear for the first time and speak or act (never ${clip(protagonist, 60)}, never someone on the known list, never unnamed extras like "a guard"). For each: "here" = true if they are physically with ${clip(protagonist, 60)} at the END of the passage, false if only on the phone, texting, on a screen, talked about, or they already left; summary = 2-3 sentences on who they are, personality, and attitude toward ${clip(protagonist, 60)}; voice = 1-2 sentences on how they talk (tone, slang, rhythm, humour, a pet phrase or verbal tic) — make it distinctive; appearance = 2-3 sentences describing how they look (face, hair, eyes, build, height, how they dress, anything distinctive) — invent fitting details if the passage gives none; image_prompt = NovelAI tags starting with 1girl/1boy/1other then age range, build, hair, eyes, clothing; stats = 4-7 integers 0-10 that fit them, always including trust and hostility; keys = names/nicknames they are called. Use [] when nothing applies. ` +
      `"extras": [{"name": "how the passage refers to them, e.g. the barista, the tall stranger", "summary": "1 sentence: who they seem to be", "here": true|false}] — up to 3 UNNAMED people who speak or do something that matters in this passage (not crowds, not background), so the player can choose to make them real characters. Use [] when none. ` +
      `"texts": [{"from": "you" or a character's name, "to": "you" or a character's name, "text": "the exact words"}] — every text message, DM or chat message sent between ${clip(protagonist, 60)} and a character in this passage or in the protagonist's action (typed on a phone, not said aloud; a call is not a text). Use [] when there are none. ` +
      '"wearing": {"Name": "what they have on at the END of the passage, as short tags (e.g. white blouse, black pencil skirt, stockings) — or exactly \'nude\', \'underwear only\', \'topless\' or \'towel\'"} for the protagonist (key "you") and for every character whose clothing is described, changed, removed or put back on in this passage. ALSO correct the record: anyone on record as nude, underwear only, topless or towel who is clearly dressed again at the end of this passage — they got dressed, the scene moved to a new place or a new day, they are out in public, at work or school, or time has passed — gets their clothes back (give what they would be wearing). Only undress someone when the passage really says they take their clothes off or are naked; words like a naked blade, the naked eye, a strip of light or nude lipstick are not undressing. Leave out anyone whose clothes are not mentioned and whose record is still right.' +
      `${judgePart}` +
      (state ? ' Also include "state": the scene record updated to how things stand at the END of this passage — {"place": "where they are, 2-8 words", "time": "time of day / when, 1-4 words", "mood": "the mood, 1-4 words", ' +
        '"doing": {"you": "what the protagonist is doing and holding, 3-10 words", "Name": "same for each character in the scene"}, "threads": ["unresolved situations, promises, questions or dangers still hanging — up to 5, one short line each"]}. ' +
        'Start from the current record below: keep what hasn\'t changed, change only what the passage changed, drop threads that got resolved, add new ones. Only people who are in the scene at the end go in "doing".' : '') +
      (promiseList(state).length ? ' Also include "promises": {"<number>": "kept" or "broken"} for the text promises listed below that were clearly settled in this passage — kept (it happened: the protagonist showed up, did it, kept the secret) or broken (the protagonist clearly missed it, went elsewhere when it was due, let the time pass, or did the opposite). Leave out every one that is still open.' : '') +
      (surprise ? ` Also include "surprise": a short label (3-7 words, no emoji) naming what the planned surprise "${clip(surprise, 120)}" actually turned into in this passage (e.g. "Mindy texts a warning"), or "" if nothing like it happened.` : '') +
      (beats ? ` Also include "beats": [numbers of the planned events below that clearly happened in this passage (fully, even if in a different form than planned)], and "climax": true only if the chapter's decisive moment below was reached and resolved in this passage (won, lost or knocked sideways), else false.` : '') },
    { role: 'user', content: `${state ? `Current scene record (before this passage): ${sceneLine(state)}\n\n` : ''}${promiseList(state).length ? `Promises made by text:\n${promiseList(state).map((p) => `${p.i}. ${p.line}`).join('\n')}\n\n` : ''}${beats ? `Planned events still to happen:\n${beats.pending.map((b) => `${b.i}. ${clip(b.text, 240)}`).join('\n') || '(none — all happened)'}\nThe chapter's decisive moment: ${clip(beats.climax, 300)}\n\n` : ''}Known characters:\n${list}\n${heroOutfit ? `The protagonist's clothes on record: ${clip(heroOutfit, 120)}\n` : ''}\n${action ? `Protagonist's action: ${clip(action, 500)}\n\n` : ''}Passage:\n${clip(passage, 3500)}\n\nJSON: /nothink` },
  ];
}

export function sanitizeLedger(j, { cast = [], protagonist = '' } = {}) {
  const pick = (arr) => [...new Set((Array.isArray(arr) ? arr : []).map((n) => matchCast(n, cast)?.name).filter(Boolean))];
  const entered = pick(j?.entered).filter((n) => !cast.find((c) => c.name === n)?.present);
  const left = pick(j?.left).filter((n) => cast.find((c) => c.name === n)?.present && !entered.includes(n));
  const seen = new Set();
  const fresh = [];
  for (const c of Array.isArray(j?.new) ? j.new : []) {
    const name = clip(String(c?.name || '').replace(/[\[\]{}"]/g, '').trim(), 60);
    if (!name || name.split(/\s+/).length > 5) continue;
    if (norm2(name) === norm2(protagonist) || norm2(protagonist).split(' ').includes(norm2(name))) continue;
    if (matchCast(name, cast) || seen.has(norm2(name))) continue;
    if (/^(a|an|the|some)\s/i.test(name)) continue;
    seen.add(norm2(name));
    const stats = {};
    for (const [k, v] of Object.entries(c.stats || {}).slice(0, 8)) {
      const n = Math.round(Number(v));
      if (Number.isFinite(n) && String(k).trim()) stats[clip(String(k).trim().toLowerCase().replace(/\s+/g, '_'), 30)] = Math.max(0, Math.min(10, n));
    }
    if (!('trust' in stats)) stats.trust = 5;
    if (!('hostility' in stats)) stats.hostility = 2;
    const keys = [...new Set([name, ...name.split(/\s+/).filter((w) => w.length > 2), ...(Array.isArray(c.keys) ? c.keys : []).map((k) => clip(k, 40))].filter(Boolean))].slice(0, 8);
    const voice = clip(String(c.voice || c.speech || '').replace(/\s+/g, ' '), 400);
    fresh.push({ name, present: !(c.here === false || c.here === 'false'), summary: clip(c.summary || `${name}.`, 1200), appearance: clip(c.appearance || '', 800), imagePrompt: clip(c.image_prompt || c.imagePrompt || '', 600), stats, keys, ...(voice ? { voice } : {}) });
    if (fresh.length >= 3) break;
  }
  let scene = null;
  const sc = j?.scene;
  if (sc && (sc.new === true || sc.new === 'true')) {
    const title = clip(String(sc.title || '').replace(/["*_#]/g, '').trim(), 80);
    scene = { title, present: (Array.isArray(sc.present) ? sc.present : []).map((n) => clip(String(n), 60)).slice(0, 12) };
  }
  const here = Array.isArray(j?.here) ? [...new Set(j.here.map((n) => matchCast(n, cast)?.name).filter(Boolean))] : null;
  const isYouName = (x) => /^(you|yourself|me)$/i.test(String(x).trim()) || (protagonist && norm2(x) === norm2(protagonist));
  // 👤 unnamed people worth keeping ("the barista") — offered to the player, never added on their own
  const extras = [];
  for (const x of (Array.isArray(j?.extras) ? j.extras : []).slice(0, 3)) {
    const label = clip(String(x?.name || '').replace(/["\[\]{}]/g, '').trim(), 60);
    if (!label || label.split(/\s+/).length > 6 || matchCast(label, cast) || isYouName(label)) continue;
    extras.push({ label, summary: clip(String(x?.summary || '').trim(), 300), present: !(x?.here === false || x?.here === 'false') });
  }
  // 📱 texts in the story → the same thread on the phone (only between the protagonist and one character)
  const isYou = (x) => /^(you|yourself|me|the protagonist|protagonist)$/i.test(String(x || '').trim()) || (protagonist && norm2(x) === norm2(protagonist));
  const texts = [];
  for (const t of (Array.isArray(j?.texts) ? j.texts : []).slice(0, 8)) {
    const words = clip(String(t?.text || '').replace(/^["“]|["”]$/g, '').trim(), 400);
    if (!words) continue;
    const fromYou = isYou(t.from), other = matchCast(fromYou ? t.to : t.from, cast)?.name;
    if (!other || (!fromYou && !isYou(t.to) && t.to)) continue;
    texts.push({ with: other, from: fromYou ? 'you' : 'them', text: words });
  }
  // the wardrobe: what people have on now (only those the passage says something about)
  const wearing = {};
  for (const [k, v] of Object.entries(j?.wearing && typeof j.wearing === 'object' ? j.wearing : {})) {
    const tags = clip(String(v || '').replace(/["{}\[\]]/g, '').trim(), 160);
    if (!tags || /^(unchanged|same|unknown|n\/a|none|nothing new|no change)$/i.test(tags) || /\b(same as|as before|usual|normal clothes|regular clothes|her clothes|his clothes|their clothes|unspecified|not mentioned|unchanged)\b/i.test(tags)) continue;
    const who = /^(you|yourself|the protagonist|protagonist)$/i.test(String(k).trim()) || norm2(k) === norm2(protagonist) ? '__you__' : matchCast(k, cast)?.name || fresh.find((f) => norm2(f.name) === norm2(k))?.name;
    if (who) wearing[who] = tags;
  }
  const state = cleanState(j?.state, { cast, protagonist });
  const surprise = typeof j?.surprise === 'string' ? j.surprise.replace(/["{}\[\]]/g, '').trim().slice(0, 60) : '';
  const promisesDone = [];
  for (const [k, v] of Object.entries(j?.promises && typeof j.promises === 'object' && !Array.isArray(j.promises) ? j.promises : {})) {
    const i = Number(k), st = String(v || '').toLowerCase().trim();
    if (Number.isInteger(i) && i >= 1 && i <= 6 && (st === 'kept' || st === 'broken') && !promisesDone.some((p) => p.i === i)) promisesDone.push({ i, status: st });
  }
  const beatsDone = Array.isArray(j?.beats) ? [...new Set(j.beats.map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n < 8))] : [];
  return { entered, left, fresh, scene, here, ...(texts.length ? { texts } : {}), ...(extras.length ? { extras } : {}), ...(Object.keys(wearing).length ? { wearing } : {}), ...(beatsDone.length ? { beatsDone } : {}), ...(promisesDone.length ? { promisesDone } : {}), ...(j?.climax === true ? { climax: true } : {}), ...(surprise ? { surprise } : {}), ...(state ? { state } : {}) };
}

// A new scene replaces who's present: exactly the people named for it (plus anyone new), everyone else has left.
export function sceneCast({ cast = [], named = [], fresh = [], protagonist = '' }) {
  const here = new Set();
  for (const n of named) {
    if (norm2(n) === norm2(protagonist)) continue;
    const c = matchCast(n, cast);
    if (c) here.add(c.name);
  }
  const freshNames = fresh.map((f) => f.name);
  return {
    entered: [...here].filter((n) => !cast.find((c) => c.name === n)?.present),
    left: cast.filter((c) => c.present && !here.has(c.name)).map((c) => c.name),
    fresh, present: [...here, ...freshNames],
  };
}

// Deterministic backup for the cast ledger: known characters who visibly speak or act in a passage
// ("Grace says…", "Bianca steps in", '…," Mindy whispers'). Being mentioned isn't enough.
const NOT_VERBS = new Set(['is', 'was', 'has', 'his', 'hers', 'its', 'this', 'as', 'us', 'yes', 'less', 'unless', 'perhaps', 'always', 'sometimes',
  'needed', 'used', 'named', 'called', 'tired', 'scared', 'interested', 'bored', 'excited', 'worried', 'surprised', 'pleased', 'red', 'bed', 'shed']);
export function actingCharacters(text, names = []) {
  const t = String(text || '');
  const out = [];
  const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  for (const name of names) {
    const forms = [name, ...String(name).split(/\s+/).filter((w) => w.length >= 3)];
    const hit = forms.some((f) => {
      const re = new RegExp(`(?:^|[^\\p{L}])${esc(f)}(?:\\s+[\\p{L}]+ly)?\\s+([a-z]+)`, 'gu');
      let m;
      while ((m = re.exec(t))) {
        const w = m[1];
        if (/(?:s|ed)$/.test(w) && !NOT_VERBS.has(w) && w.length > 2) return true;
      }
      return new RegExp(`[”"],?\\s+(?:${esc(f)})\\s+(?:says|said|asks|asked|whispers|whispered|replies|replied|adds|added|murmurs|murmured|snaps|snapped|calls|called)`, 'u').test(t);
    });
    if (hit && !out.includes(name)) out.push(name);
  }
  return out;
}

// Who arrives or leaves in a passage, read in order by the rule-based scene reader (see scene.mjs).
export function castMoves(text, names = []) {
  const last = readScene(text, names.map((n) => ({ name: n, present: false }))).final;
  const entered = [], left = [];
  for (const n of names) { const e = last.get(n); if (e?.kind === 'in') entered.push(n); else if (e?.kind === 'out') left.push(n); }
  return { entered, left };
}

// Decide who is with the protagonist after a passage. In order of trust:
//  1. the narrator's own [[CAST]] line;
//  2. what the text shows (read in order) and the AI presence check's quoted evidence — whichever happened LATER wins;
//  3. the presence check saying someone is still here / still away (blocks the weaker signals below);
//  4. the bookkeeper's lists — only for characters the passage or your action actually mentions (or when you left).
export function resolveCast({ cast = [], marks = { enter: [], exit: [] }, check = null, scene = null, moves = null, ledger = {}, passage = '', action = '' }) {
  const match = (n) => matchCast(n, cast)?.name;
  const final = new Map();
  const set = (n, v, force) => { if (n && cast.some((c) => c.name === n) && (force || !final.has(n))) final.set(n, v); };
  for (const n of marks.exit || []) set(match(n), false, true);
  for (const n of marks.enter || []) set(match(n), true, true);
  const len = scene?.length || 1;
  for (const c of cast) {
    if (final.has(c.name)) continue;
    const t = scene?.final?.get(c.name); // what the text shows, { at, kind }
    const k = check?.changes?.get(c.name); // the presence check's change, { here, at (0..1) }
    if (t && k) set(c.name, k.at > t.at / len + 0.02 ? k.here : t.kind === 'in');
    else if (t) set(c.name, t.kind === 'in');
    else if (k) set(c.name, k.here);
  }
  if (moves) { for (const n of moves.left || []) set(n, false); for (const n of moves.entered || []) set(n, true); }
  for (const n of check?.here || []) set(n, true); // plain lists (older callers)
  for (const n of check?.gone || []) set(n, false);
  if (check?.confirm) for (const [n, v] of check.confirm) set(n, v);
  for (const n of scene?.remote || []) set(n, false); // only texted / called in this passage
  const mentioned = new Set(involvedCharacters(`${passage}\n${action}`, null, cast.map((c) => ({ npc: c.name }))));
  const youLeft = !!scene?.events?.some((e) => e.kind === 'depart');
  for (const n of ledger.left || []) if (mentioned.has(n) || youLeft) set(n, false);
  for (const n of ledger.entered || []) if (mentioned.has(n)) set(n, true);
  // "here" confirms people the passage shows. Leaving someone off the list is NOT an exit by itself (the bookkeeper
  // forgets people) — only when the presence check isn't available AND the text itself says they're gone.
  if (Array.isArray(ledger.here)) for (const c of cast) {
    if (ledger.here.includes(c.name)) { if (mentioned.has(c.name)) set(c.name, true); }
    else if (!check && c.present && absentCue(passage, c.name)) set(c.name, false);
  }
  const entered = [], left = [];
  for (const c of cast) {
    if (!final.has(c.name)) continue;
    if (final.get(c.name) && !c.present) entered.push(c.name);
    if (!final.get(c.name) && c.present) left.push(c.name);
  }
  return { entered, left };
}

// "Bianca is nowhere to be seen", "no sign of Mindy", "Mindy's gone": the text says someone isn't there
const ABSENT = /\b(?:nowhere\s+to\s+be\s+(?:seen|found)|no\s+sign\s+of|(?:is|was|'s|’s)\s+(?:already\s+)?gone|(?:has|had)\s+(?:already\s+)?(?:gone|left)|isn['’]t\s+here|is\s+not\s+here|wasn['’]t\s+there|missing|already\s+left|long\s+gone)\b/i;
export function absentCue(passage, name) {
  const first = String(name || '').split(/\s+/)[0];
  if (!first || first.length < 2) return false;
  const re = new RegExp(`(^|[^\\p{L}])${first.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=$|[^\\p{L}])`, 'iu');
  return maskQuotes(String(passage || '')).split(/(?<=[.!?…])\s+/).some((sn) => re.test(sn) && ABSENT.test(sn));
}

// ---------- presence check: after every passage, decide for each character whether they're with the protagonist ----------
// The presence check is a whole extra AI call. Skip it when nobody could plausibly have come or gone:
// no new scene, no [[CAST]] marks, no movement words, and nobody who's away is even mentioned.
const MOVE = /\b(leav(?:e|es|ing)|left|walk(?:s|ed|ing)?\s+(?:in|out|away|off|over|up|back)|arriv\w*|enter\w*|storm(?:s|ed)?\s+(?:in|out|off)|door\w*|exit\w*|depart\w*|good-?bye|bye|c(?:o|a)me?s?\s+(?:in|back|over|along)|show(?:s|ed)?\s+up|join\w*|follow\w*|r[au]n(?:s)?\s+(?:off|away|out|in)|disappear\w*|vanish\w*|step(?:s|ped)?\s+(?:in|out|inside|outside|away)|head(?:s|ed)?\s+(?:out|off|home|back)|gone|returns?|returned|burst\w*\s+in|knock\w*|call(?:s|ed)?\s+out)\b/i;
export function presenceNeeded({ cast = [], passage = '', action = '', scene = null, marks = null } = {}) {
  if (scene || marks?.enter?.length || marks?.exit?.length) return true;
  // anyone with you can leave in a hundred ways no word list catches ("slips into the crowd", "excuses herself") — always check
  if (cast.some((c) => c.present)) return true;
  const text = `${passage}\n${action}`;
  if (MOVE.test(text)) return true;
  const low = text.toLowerCase();
  return cast.some((c) => !c.present && String(c.name || '').toLowerCase().split(/[^\p{L}\p{N}'-]+/u)
    .some((w) => w.length >= 3 && new RegExp(`(^|[^\\p{L}])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^\\p{L}]|$)`, 'u').test(low)));
}
export function presenceMessages({ protagonist = '', cast = [], recent = [], passage = '', action = '' }) {
  const who = clip(protagonist, 60) || 'the protagonist';
  const list = cast.map((c) => `- ${clip(c.name, 60)} — currently marked: ${c.present ? 'HERE' : 'away'}`).join('\n');
  return [
    { role: 'system', content: `You check scene continuity for an interactive story. For EACH listed character decide whether they are physically with ${who} at the END of the LATEST passage — in the same room or place, close enough to see and touch.\n` +
      'Rules:\n' +
      '- Arrived, walked in, is sitting or standing nearby, or speaks or acts in person → "here".\n' +
      `- Walked out, left, was sent away, went home, or stayed behind when ${who} went somewhere else → "gone".\n` +
      '- Only on the phone, texting, on a video call, remembered, imagined, or just talked about → NOT here.\n' +
      `- Not mentioned at all → keep their current mark, unless ${who} clearly moved to a different place (then everyone not shown there is gone).\n` +
      '- Decide from the text. Do not just copy the current marks.\n' +
      'Reply with JSON only: {"characters": [{"name": "", "status": "here"|"gone", "evidence": ""}]}. Include every character. ' +
      'For any status DIFFERENT from the current mark, "evidence" must be a short exact quote (5-15 words) copied word for word from the LATEST passage or the protagonist\'s action that shows it. Otherwise leave evidence empty.' },
    { role: 'user', content: `Characters:\n${list}\n\n${recent.length ? `Earlier passages (for context):\n${recent.map((t) => clip(t, 1500)).join('\n---\n')}\n\n` : ''}` +
      `${action ? `Protagonist's action: ${clip(action, 500)}\n\n` : ''}LATEST passage:\n${clip(passage, 3500)}\n\nJSON: /nothink` },
  ];
}
const squash = (x) => String(x || '').toLowerCase().replace(/[“”"‘’'`*_]/g, '').replace(/[—–-]/g, ' ').replace(/[^\p{L}\p{N} ]+/gu, ' ').replace(/\s+/g, ' ').trim();
// Keep only changes backed by a real quote from the text (so the checker can't invent an exit or an arrival),
// remember where in the passage the quote is (later events win), and keep "still here / still away" verdicts.
export function sanitizePresence(j, { cast = [], passage = '', action = '' } = {}) {
  const P = squash(passage), A = squash(action);
  const here = [], gone = [], changes = new Map(), confirm = new Map();
  for (const c of Array.isArray(j?.characters) ? j.characters : []) {
    const k = matchCast(c?.name, cast);
    if (!k || changes.has(k.name) || confirm.has(k.name)) continue;
    const st = String(c.status || '').toLowerCase();
    const want = st === 'here' ? true : st === 'gone' || st === 'away' ? false : null;
    if (want === null) continue;
    if (want === !!k.present) { confirm.set(k.name, want); continue; }
    const w = squash(c.evidence).split(' ').filter(Boolean);
    let at = -1;
    if (w.length >= 3) {
      const whole = w.join(' ');
      if (P.includes(whole)) at = P.indexOf(whole) / (P.length || 1);
      else if (A.includes(whole)) at = 0;
      for (let i = 0; at < 0 && i + 4 <= w.length; i++) {
        const win = w.slice(i, i + 4).join(' ');
        if (P.includes(win)) at = P.indexOf(win) / (P.length || 1);
        else if (A.includes(win)) at = 0;
      }
    }
    if (at < 0) continue; // no real quote → ignore
    changes.set(k.name, { here: want, at });
    (want ? here : gone).push(k.name);
  }
  return { here, gone, changes, confirm };
}

// The cast as it stands at the START of a new scene: only the people the scene line names.
export function sceneStartCast(cast = [], named = [], protagonist = '') {
  const here = new Set();
  for (const n of named) { if (norm2(n) === norm2(protagonist)) continue; const c = matchCast(n, cast); if (c) here.add(c.name); }
  return cast.map((c) => ({ ...c, present: here.has(c.name) }));
}


// ---------- continuity check ----------
// Runs alongside the bookkeeper after each passage: compares it with the facts, Memory, the scene record and who is
// (and isn't) here, and returns at most 3 sentence-level fixes for clear contradictions. Style and choices are never touched.
export function continuityMessages({ passage, facts = [], memory = '', state = null, here = [], away = [], previous = '', protagonist = '' }) {
  return [
    { role: 'system', content: 'You are a continuity editor for an interactive story. Find only CLEAR contradictions between the NEW passage and the established record: ' +
      'someone acting or speaking who is not in the scene (and does not arrive in the passage), a dead or absent person present, the wrong place or time of day, clothing that contradicts what they had on with no change shown, ' +
      'a fact or Memory item contradicted, someone knowing something they could not know, a name mixed up. Ignore style, pacing, word choice and anything merely new (new events are fine). ' +
      'For each problem give the EXACT sentence from the passage (copied character for character) and a corrected sentence that changes as little as possible. ' +
      'Reply with JSON only: {"fixes": [{"find": "exact sentence", "replace": "corrected sentence", "why": "3-8 words"}]} — at most 3, or {"fixes": []} when it is consistent (the usual case).' },
    { role: 'user', content: [
      facts.length ? `Facts (canon):\n${facts.map((f) => `- ${clip(f, 200)}`).join('\n')}` : '',
      memory ? `Memory:\n${clip(memory, 2500)}` : '',
      state ? `Scene record before the passage: ${sceneLine(state)}` : '',
      `In the scene before the passage: ${[protagonist, ...here].filter(Boolean).join(', ') || 'the protagonist'}.${away.length ? ` Not here: ${away.slice(0, 20).join(', ')}.` : ''}`,
      previous ? `End of the previous passage:\n…${clip(previous, 1200)}` : '',
      `NEW passage:\n${clip(passage, 6000)}`, 'Check it. /nothink'].filter(Boolean).join('\n\n') },
  ];
}
export function applyFixes(passage, j) {
  let text = String(passage || ''); const done = [];
  for (const f of (Array.isArray(j?.fixes) ? j.fixes : []).slice(0, 3)) {
    const find = String(f?.find || '').trim(), rep = String(f?.replace || '').trim();
    if (find.length < 8 || !rep || find === rep || rep.length > find.length * 2 + 80) continue;
    const at = text.indexOf(find);
    if (at < 0 || text.indexOf(find, at + 1) >= 0) continue; // must match exactly once
    text = text.slice(0, at) + rep + text.slice(at + find.length);
    done.push(clip(f.why || 'continuity', 60));
  }
  return { text, fixed: done };
}
