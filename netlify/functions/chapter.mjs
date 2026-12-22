// POST /api/chapter — closes a chapter of a long story: a title, a short summary the narrator keeps for good,
// and the key moments between the protagonist and each character (for their shared timeline).
import { json, verifyUser, naiJson, looseJson, env } from '../lib/common.mjs';
import { scrubWords, avoidInstruction, revealing } from '../../public/wordfilter.js';

const clip = (s, n) => String(s ?? '').trim().slice(0, n);

export function cleanChapter(j = {}, cast = []) {
  const names = cast.map((n) => String(n));
  const find = (n) => names.find((x) => x.toLowerCase() === String(n || '').toLowerCase()) || names.find((x) => x.split(/\s+/)[0].toLowerCase() === String(n || '').split(/\s+/)[0].toLowerCase());
  const moments = (Array.isArray(j.moments) ? j.moments : []).map((m) => ({ name: find(m?.name), text: clip(m?.moment || m?.text, 160) }))
    .filter((m) => m.name && m.text.length > 4).slice(0, 10);
  return { title: clip(j.title, 80) || 'Untitled chapter', summary: clip(j.summary, 900), moments };
}

// ---------- planning the next chapter as a mini-arc ----------
// Pacing, as a story is built from many small arcs: each chapter has a goal the protagonist is chasing, a few events that
// push and complicate it, and a mini-climax where it's won, lost or knocked sideways. Each chapter grows out of the last
// ("therefore… / because of this…") and is a little bigger than the one before, all heading for the story's main goal.
const KINDS = ['setup', 'complication', 'turn', 'climax'];
export function cleanPlan(j = {}, { number = 1, wish = '' } = {}) {
  wish = clip(String(wish || '').trim(), 600);
  const beats = (Array.isArray(j.beats) ? j.beats : []).map((x) => ({
    text: clip(typeof x === 'string' ? x : x?.text || x?.event, 240),
    kind: KINDS.includes(x?.kind) ? x.kind : 'complication',
  })).filter((x) => x.text.length > 8).slice(0, 5);
  if (!beats.length) return null;
  return {
    n: Number(number) || 1,
    title: clip(j.title, 80) || `Chapter ${Number(number) || 1}`,
    goal: clip(j.goal, 240), stakes: clip(j.stakes, 240),
    beats: beats.map((x) => ({ ...x, done: false })),
    climax: clip(j.climax, 300),
    ...(j.arc ? { arc: clip(j.arc, 300) } : {}),
    ...(wish ? { wish } : {}),
    ...(j.reflection ? { reflection: clip(j.reflection, 400) } : {}),
    ...(j.link ? { link: clip(j.link, 300) } : {}),
    ...(j.conflict ? { conflict: clip(j.conflict, 300) } : {}),
    ...(j.twist ? { twist: clip(j.twist, 300) } : {}),
    ...(Array.isArray(j.threads) ? { threads: j.threads.map((t) => clip(String(t || '').replace(/\s+/g, ' '), 160)).filter(Boolean).slice(0, 6) } : {}),
  };
}
async function planChapter(b) {
  const you = clip(b.protagonist, 60) || 'the protagonist';
  const number = Number(b.number) || 1;
  const cast = (Array.isArray(b.cast) ? b.cast : []).slice(0, 20).map((c) => typeof c === 'string' ? clip(c, 60) : `${clip(c?.name, 60)}${c?.summary ? ` — ${clip(c.summary, 160)}` : ''}`).filter(Boolean);
  const chapters = (Array.isArray(b.chapters) ? b.chapters : []).slice(-8).map((c, i) => `${c?.n || i + 1}. ${clip(c?.title, 80)} — ${clip(c?.summary, 500)}`);
  const recent = (Array.isArray(b.recent) ? b.recent : []).slice(-6).map((p) => clip(p, 1500)).join('\n\n');
  const wish = clip(String(b.wish || '').trim(), 600);
  const threads = (Array.isArray(b.threads) ? b.threads : []).slice(0, 8).map((t) => clip(t, 160)).filter(Boolean);
  // what was planned last time vs what actually happened: the planner reflects on it instead of forcing the old plan
  const pv = b.previous && typeof b.previous === 'object' ? b.previous : null;
  const prevPlan = pv ? `${pv.mid ? 'The plan for THIS chapter so far' : 'What the last chapter was planned to be'}: "${clip(pv.title, 80)}" — goal: ${clip(pv.goal, 200)}\n` +
    (Array.isArray(pv.beats) ? pv.beats.slice(0, 5).map((x) => `${x?.done ? '✓ happened' : '✗ did NOT happen'}: ${clip(x?.text, 200)}`).join('\n') + '\n' : '') +
    `${pv.climax ? `Planned climax: ${clip(pv.climax, 200)}${pv.climaxed ? ' (reached)' : ' (not reached)'}\n` : ''}` : '';
  const mid = !!pv?.mid;
  // the player's own wishes for the chapter come first; the plan is built around them
  const wishRule = wish ? `\nThe player has said what they want from this chapter. Build the plan around it: it comes FIRST, ahead of your own ideas — the goal, the events and the climax should deliver it. Work it in so it still follows from where the story is (find the "because of this…"), keep every established fact, and still never decide the protagonist's choices.${b.racy ? '' : ' Anything sexual stays off-page: plan the tension and the build-up, and leave the rest implied.'}` : '';
  return naiJson({
    tag: 'chapter-plan', maxTokens: 1500, temperature: 0.85, parse: looseJson,
    system: `You plan the next chapter of a long interactive story, like a novelist plotting their next mini-arc. The protagonist is ${you} (the player controls them; written as "you").\n` +
      'How good pacing works: a story is many small arcs inside one big one. Each chapter is its own mini-arc with a beginning, rising tension and a mini-climax — and every chapter is a step on the road to the story\'s MAIN GOAL: it moves the main goal forward, or makes it harder, costlier or more personal. No filler chapters, no side trips that lead nowhere.\n' +
      'FIRST REFLECT on what actually happened. The story is what happened in play, not what was planned: compare the old plan with the real events. Where the player went somewhere else, that IS the story now — never snap back to the old plan or pretend it happened. Instead, bend the road: find how what really happened connects to the main goal (a new route to it, a new obstacle, a price to pay, an ally or enemy made) and plan from there. If the story has truly changed direction, update the main goal in "arc".\n' +
      'The events must follow from each other and from how things stand: every event happens BECAUSE OF what came before ("therefore…", "because of this…"), never at random. Each chapter is a little bigger and more dramatic than the one before.\n' +
      'Never dull: every chapter needs (1) a real CONFLICT between people — clashing wants, jealousy, a rival, a secret coming out, a betrayal, a hard choice between two people — and (2) a TWIST the player won\'t see coming: a reveal, a reversal, someone not being who they seemed, a plan going wrong. The twist must be fair — set up by earlier details or an open thread, never random, never a cliché.\n' +
      'Pay off the past: advance or resolve at least one open thread (a promise, secret, mystery, debt, rivalry) and plant at most one new one.\n' +
      'The player decides what the protagonist does, so plan SITUATIONS and PRESSURES (what other characters want and do, what the world throws at them, what is revealed), never the protagonist\'s choices, and leave the outcome of the climax open — it is decided in play.\n' +
      'Reply with JSON only: {"reflection": "1-2 sentences: what really happened and what it means for where the story goes", "arc": "the story\'s main goal in one sentence (only if none is given, or if the story has truly changed direction)", "title": "short evocative chapter title", ' +
      '"goal": "what the protagonist is trying to accomplish in this chapter", "stakes": "what happens if they fail", "link": "how this chapter moves the main goal forward or complicates it", ' +
      '"conflict": "the clash between people at the heart of this chapter", "twist": "the surprise and what sets it up", ' +
      '"beats": [{"kind": "setup|complication|turn", "text": "one planned event, 1-2 sentences, concrete: who does what, and what it changes"}], ' +
      '"climax": "the mini-climax: the moment the chapter goal is won, lost or knocked sideways — the situation, not the result", ' +
      '"threads": ["up to 6 short open threads still in play after this chapter — old ones that remain plus any new one"]}\n' +
      (mid ? 'This is a RE-PLAN in the middle of a chapter because the story drifted away from the plan: keep what already happened, keep the chapter goal if it still makes sense (or adjust it to where the story is), and plan the REST of the chapter from where things stand now — 2-3 beats.\n'
        : 'Give 3-4 beats in order: one setup that launches the goal, one or two complications that make it harder (the conflict), one turn (the twist) that raises the stakes right before the climax.\n') +
      'Use the existing characters where it fits (their wants create conflict); at most one new character. Keep the genre, tone and every established fact.' + wishRule,
    user: `Story: ${clip(b.genre, 100)}\n${b.premise ? `Premise: ${clip(b.premise, 1500)}\n` : ''}${b.memory ? `What matters so far: ${clip(b.memory, 1500)}\n` : ''}` +
      `${b.arc ? `The story's main goal: ${clip(b.arc, 300)}\n` : ''}Characters:\n${cast.join('\n') || '(none yet)'}\n` +
      `${chapters.length ? `Chapters so far:\n${chapters.join('\n')}\n` : 'This is the first chapter.\n'}` +
      `${b.lastOutcome ? `How the last chapter ended: ${clip(b.lastOutcome, 600)} — this chapter grows out of that.\n` : ''}` +
      `${prevPlan ? `\n${prevPlan}` : ''}` +
      `${threads.length ? `Open threads:\n${threads.map((t) => `- ${t}`).join('\n')}\n` : ''}` +
      `${recent ? `\nWhere the story is right now (latest passages):\n${recent}\n` : ''}` +
      `${wish ? `\nWhat the player wants from this chapter: ${wish}\n` : ''}\n${mid ? `Re-plan the rest of chapter ${number}.` : `Plan chapter ${number}.`} JSON: /nothink`,
  });
}

// ---------- the world moves while you're elsewhere ----------
// Characters who aren't with the protagonist keep living: each takes a step toward their own goal. Now and then one of
// them reaches out (a text, a call, word that reaches you, or they're on their way).
const CONTACTS = ['text', 'call', 'rumor', 'arrive'];
export function cleanOffscreen(j, names = [], { allowContact = true } = {}) {
  const norm = (x) => String(x).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const find = (n) => names.find((x) => norm(x) === norm(n)) || names.find((x) => norm(x).split(' ')[0] === norm(n).split(' ')[0]);
  const people = (Array.isArray(j?.characters) ? j.characters : []).map((c) => {
    const name = find(c?.name || '');
    const did = clip(String(c?.did || '').trim(), 260);
    return name && did ? { name, did, agenda: clip(String(c?.goal || c?.agenda || '').trim(), 200) } : null;
  }).filter(Boolean);
  const seen = new Set(); const uniq = people.filter((p) => !seen.has(p.name) && seen.add(p.name));
  let contact = null;
  const c = j?.contact;
  if (allowContact && c && typeof c === 'object' && CONTACTS.includes(c.kind)) {
    const from = find(c.from || '');
    const text = clip(String(c.message || c.text || '').trim(), 400);
    if (from && text) contact = { from, kind: c.kind, text };
  }
  return { people: uniq, ...(contact ? { contact } : {}) };
}
async function offscreen(b) {
  const you = clip(b.protagonist, 60) || 'the protagonist';
  const people = (Array.isArray(b.characters) ? b.characters : []).slice(0, 5).map((c) => ({
    name: clip(c?.name, 60), about: clip(c?.about, 500), goal: clip(c?.agenda, 200), feelings: clip(c?.feelings, 160),
    lately: (Array.isArray(c?.lately) ? c.lately : []).slice(-3).map((x) => clip(x, 200)) })).filter((c) => c.name);
  if (!people.length) return { value: { characters: [] } };
  return naiJson({ tag: 'offscreen', maxTokens: 1100, temperature: 0.85, parse: looseJson,
    system: `You run the off-screen lives of characters in an interactive story while the protagonist (${you}, "you") is elsewhere. ` +
      'For each character listed, decide the ONE thing they did since we last saw them, as a step toward what they want — grounded in who they are, how they feel about the protagonist, and what has been happening. Small and concrete beats big and dramatic; it must be plausible for the time that passed and must not contradict the story. ' +
      'They are not waiting around for the protagonist: they have jobs, friends, schemes, worries, crushes, grudges. Some steps should create consequences the protagonist will run into later. ' +
      'Optionally ONE of them reaches out or affects the protagonist now — only if it truly follows from what they did: "text" (the exact message they send, in their voice), "call" (what they say when you pick up), "rumor" (what you hear from someone else), "arrive" (they are on their way to where the protagonist is, and why). Often nobody reaches out; then leave "contact" out. ' +
      'Reply with JSON only: {"characters": [{"name": "", "did": "one sentence, past tense", "goal": "what they want now, one short line"}], "contact": {"from": "", "kind": "text|call|rumor|arrive", "message": ""}}',
    user: `Story: ${clip(b.genre, 100) || 'drama'}\n${b.chapterGoal ? `The protagonist is currently trying to: ${clip(b.chapterGoal, 240)}\n` : ''}` +
      `${b.where ? `Where the protagonist is now: ${clip(b.where, 300)}\n` : ''}${b.recent ? `What just happened: ${clip(b.recent, 1200)}\n` : ''}` +
      `${b.chapters ? `The story so far: ${clip(b.chapters, 1200)}\n` : ''}\nCharacters elsewhere:\n` +
      people.map((c) => `- ${c.name}: ${c.about || '(little known)'}${c.goal ? ` | wants: ${c.goal}` : ''}${c.feelings ? ` | toward ${you}: ${c.feelings}` : ''}${c.lately.length ? ` | lately: ${c.lately.join('; ')}` : ''}`).join('\n') +
      `\n\n${b.noContact ? 'Nobody reaches out this time. ' : ''}JSON: /nothink` });
}

// ---------- 📱 phone: texting a character ----------
// They answer like a real text thread: short, in their own voice, from wherever they are and whatever they're doing.
// What a texting exchange leaves behind: one line the story remembers, and a small nudge to how they feel (±1 per stat).
export const TAPBACKS = ['❤️', '😂', '👍', '👎', '‼️', '❓', '😮', '😢', '🔥'];
export function cleanTextMemory(j, { stats = {}, traits = [] } = {}) {
  const v = j || {};
  const you = {};
  if (v.you && typeof v.you === 'object') for (const [k, x] of Object.entries(v.you)) {
    const t = traits.find((n) => String(n).toLowerCase() === String(k).trim().toLowerCase());
    const n = Math.round(Number(x));
    if (t && Number.isFinite(n) && n && Object.keys(you).length < 2) you[t] = Math.max(-1, Math.min(1, n));
  }
  const wait = ['instant', 'quick', 'slow', 'busy', 'ignore'].includes(String(v.wait || '').toLowerCase()) ? String(v.wait).toLowerCase() : null;
  const style = clip(String(v.style || '').replace(/\s+/g, ' ').trim(), 300);
  const moment = String(v.moment || '').replace(/\s+/g, ' ').trim();
  const shift = {};
  if (v.shift && typeof v.shift === 'object') for (const [k, x] of Object.entries(v.shift)) {
    const key = String(k).toLowerCase().replace(/\s+/g, '_');
    const n = Math.round(Number(x));
    if (key in stats && Number.isFinite(n) && n && Object.keys(shift).length < 3) shift[key] = Math.max(-2, Math.min(2, n));
  }
  const none = (x) => !x || /^(null|none|no|n\/a|false|nothing)\.?$/i.test(String(x).trim());
  // 📌 a concrete arrangement made in the chat — the story will hold the protagonist to it
  let plan = null;
  const pv = v.plan && typeof v.plan === 'object' ? v.plan : typeof v.plan === 'string' ? { what: v.plan } : null;
  if (pv && !none(pv.what)) {
    const what = clip(String(pv.what).replace(/\s+/g, ' ').replace(/^["“]|["”]$/g, '').trim(), 140);
    if (what.split(/\s+/).length >= 2) plan = { what, ...(!none(pv.when) ? { when: clip(String(pv.when).replace(/\s+/g, ' ').trim(), 40) } : {}) };
  }
  // small human touches: a tapback, a message typed and unsent, typing that stops and starts
  const react = TAPBACKS.find((e) => String(v.react || '').trim().startsWith(e)) || null;
  const unsent = none(v.unsent) ? '' : clip(String(v.unsent).replace(/\s+/g, ' ').replace(/^["“]|["”]$/g, '').trim(), 200);
  return { ...(moment && !/^(null|none|nothing)\.?$/i.test(moment) ? { moment: clip(moment, 200) } : {}), ...(Object.keys(shift).length ? { shift } : {}),
    ...(Object.keys(you).length ? { you } : {}), ...(wait ? { wait } : {}), ...(style ? { style } : {}), ...(plan ? { plan } : {}),
    ...(react ? { react } : {}), ...(unsent ? { unsent } : {}), ...(v.hesitate === true || v.hesitate === 'true' ? { hesitate: true } : {}) };
}
export function cleanTexts(j, { name = '', you = '' } = {}) {
  const raw = Array.isArray(j?.replies) ? j.replies : typeof j?.reply === 'string' ? [j.reply] : [];
  const low = (x) => String(x || '').toLowerCase().split(/\s+/)[0];
  const out = [];
  for (const x of raw) {
    let t = String(x || '').trim().replace(/^["“]|["”]$/g, '').trim();
    const pre = t.match(/^([\p{L} .'-]{1,40}):\s+/u);
    if (pre) {
      const who = low(pre[1]);
      if (who === 'you' || who === 'me' || (you && who === low(you))) continue; // it spoke for the protagonist
      if (!name || who === low(name)) t = t.slice(pre[0].length);
    }
    if (!t || /^\[.*\]$/.test(t)) continue;
    // one long block becomes bubbles: split on line breaks the way people hit send
    for (const piece of t.split(/\n+/).map((x) => x.trim()).filter(Boolean)) { if (out.length < 6) out.push(clip(piece, 300)); }
    if (out.length >= 6) break;
  }
  return out;
}
export function cleanMedia(j) {
  const s1 = (x, n) => (typeof x === 'string' && !/^(null|none|no|n\/a|false)$/i.test(x.trim()) ? clip(x.replace(/^["“]|["”]$/g, '').trim(), n) : '');
  const photo = s1(j?.photo, 300), voice = s1(j?.voice, 500);
  // one or the other, never both
  return voice && !photo ? { voice } : photo ? { photo } : {};
}
async function texting(b) {
  const you = clip(b.protagonist, 60) || 'the protagonist', c = b.character || {};
  const name = clip(c.name, 60) || 'them';
  const thread = (Array.isArray(b.thread) ? b.thread : []).slice(-40).map((m) => m.unsent
    ? `(${name} typed "${clip(m.unsent, 200)}" and unsent it — ${you} never saw the words, only that a message was unsent)`
    : `${m.from === 'you' ? you : name}: ${clip(m.text, 400)}${m.react ? ` [${m.from === 'you' ? name : you} reacted ${clip(m.react, 4)}]` : ''}`).join('\n');
  const sent = clip(String(b.photo || '').trim(), 400); // a photo the protagonist just sent
  const said = String(b.message || '').trim();
  const stats = c.stats && typeof c.stats === 'object' ? Object.entries(c.stats).filter(([, v]) => Number.isFinite(Number(v))).slice(0, 10) : [];
  const traits = c.traits && typeof c.traits === 'object' ? Object.entries(c.traits).slice(0, 16) : [];
  const moments = (Array.isArray(c.moments) ? c.moments : []).slice(-10).map((m) => clip(m, 200)).filter(Boolean);
  const facts = (Array.isArray(b.facts) ? b.facts : []).slice(0, 15).map((f) => clip(f, 200)).filter(Boolean);
  const chapters = (Array.isArray(b.chapters) ? b.chapters : []).slice(-3).map((x) => clip(x, 500)).filter(Boolean);
  // pictures, both ways, are handled the way THIS person would — by their personality, traits, feelings and limits
  const picRule = `Photos follow who ${name} is. How they react to a photo from ${you}, and whether and what they send, comes from their personality, traits and how they feel about ${you} right now (the numbers below): ` +
    `someone shy or reserved gets flustered, goes quiet or deflects; someone confident or flirty is bold and playful; someone guarded or with low trust is cool, suspicious or asks why; someone hostile can be dismissive or mocking; low affection or trust means they may simply not send one, or send something plain. ` +
    `Asked for a photo, they decide in character — they can refuse, bargain, tease, or need coaxing. ${b.adult ? 'Never let them do or react warmly to anything on their turn-offs or limits; their turn-ons colour what they like seeing and what they choose to show. ' : ''}`;
  return naiJson({ tag: 'text', writer: b.writer || 'xialong', maxTokens: 500, temperature: 0.85, parse: looseJson,
    system: `You are ${name}, texting ${you} on your phone in an interactive story (${clip(b.genre, 60) || 'modern'}). Write ${name}'s reply exactly like a real text thread: ` +
      'REAL texting, not prose: several quick bubbles instead of one block — usually 1-4 bubbles, each mostly 1-12 words (a longer one only when they really have something to say). People split thoughts across bubbles, answer only part of what was asked, react first ("wait", "lol", "omg", "??", a single emoji) and then say more, trail off, correct themselves ("*their"), or send just "k" when that\'s them. No paragraphs, no stage directions, no formal full sentences unless that IS how they text. ' +
      `How ${name} texts comes from their personality and traits — caps or lowercase, punctuation, emoji, abbreviations, how long and how fast, double-texting, dry one-word answers, rambling — ` +
      (c.textStyle ? `and it's established: ${clip(c.textStyle, 300)} Keep to it. ` : `decide it now and describe it in "style" so it stays the same from now on. `) +
      `Stay true to who they are, what they want, how they feel about ${you} and what has happened between you; react to what ${you} actually wrote. You can ask things back, tease, dodge, make plans, or leave them on read with a single word if that's them. ` +
      `${b.present ? `${name} is in the same place as ${you} right now, so texting is a little odd — they might glance up, smirk or text back anyway. ` : `${name} is NOT with ${you}: answer from where they are and what they're doing.`} ` +
      (b.adult ? 'Both of you are adults; if the mood is flirty they can flirt, tease and be suggestive in text in their own way. ' : 'Keep it non-romantic and non-sexual. ') +
      `${avoidInstruction({ god: b.avoid?.god !== false, words: Array.isArray(b.avoid?.words) ? b.avoid.words : [] })} ` +
      'Never narrate, never describe actions in asterisks, never speak for ' + you + '. ' +
      `${name} remembers: everything in the thread, the key moments between you, and what happened in the story — stay consistent with all of it, bring earlier things up when it's natural (a plan you made, a photo from before, something said in person), and never contradict it. ` +
      picRule +
      (b.initiate ? (b.reason
        ? `${name} texts ${you} FIRST, unprompted${b.when ? ` (${clip(b.when, 40)})` : ''}, because: ${clip(b.reason, 500)}. That's what's on their mind — open with it the way ${name} would (straight out, sideways, with a joke, a question, a jab, a photo, or by pretending it's about something else), true to how they feel about ${you}. ` +
          (b.adult ? `If they want ${you}, it can show (their desire: ${Math.max(0, Math.min(100, Math.round(Number(b.desire) || 0)))}/100) — but if they're hurt, jealous or annoyed, that comes first. Never past their limits. ` : 'Keep it non-romantic. ')
        : `${name} texts ${you} FIRST, unprompted — it's ${clip(b.when, 40) || 'late at night'} and ${you} is on their mind. Start the conversation the way ${name} would: a callback to something between you, a "u up?", a tease, a confession, a question, or a photo. ` +
          (b.adult ? `How bold they are follows their desire for ${you} (${Math.max(0, Math.min(100, Math.round(Number(b.desire) || 0)))}/100) and their personality: low = a sweet or playful check-in, middle = flirting and teasing, high = openly wanting ${you}, suggestive, maybe a revealing photo — in their own voice and style; never past their limits. ` : 'Keep it friendly and non-romantic. ')) : '') +
      `Small human touches, only when they fit (most replies have none, never more than one): "react" — one tapback on ${you}'s last message (${TAPBACKS.join(' ')}) when a reaction says it; "unsent" — the words of a message ${name} typed and then unsent (too honest, too much, said in the heat of the moment — ${you} only sees that something was unsent); "hesitate": true — ${name} starts typing, stops, starts again (nervous, rewriting, unsure). Typos only if that's how they text; fix one with a quick "*word" bubble. ` +
      `If the two of you settle something concrete that should happen in the story — meet somewhere, come over, bring something, call later, keep a secret, do a favour — put it in "plan" so the story can hold ${you} to it. `+
      (sent ? `${you} just sent you a photo — you can see it (it's described in [brackets]). React to what's actually in it, the way ${name} would: notice details, tease, compliment, ask about it, or play it cool${b.adult ? '' : ', and keep it friendly and non-romantic'}. ` : '') +
      `They can also send ONE photo or ONE voice message with the reply — a photo when ${you} asks for one or it naturally fits (a selfie, where they are, what they're wearing, something they want to show), a voice message when they'd rather talk (teasing, emotional, a long story, they're busy) — but most replies are just text. ` +
      `Photos are taken by ${name} themselves${b.racy ? ' and can be as flirty or revealing as the thread has become (both adults)' : ', and stay tasteful — nothing sexual or revealing'}. ` +
      'Reply with JSON only: {"replies": ["message", "message"], "photo": null or "what the photo shows, 8-25 words, who is in it and how they pose", "voice": null or "the exact words of the voice message, 1-3 sentences", ' +
      `"moment": null or "ONE short past-tense line worth remembering for the story, naming both (a plan made, a promise, a confession, a fight, a secret, a photo sent and how it landed) — null for small talk", ` +
      `"shift": {} or {"stat": -2..2} — how this exchange changed how ${name} feels about ${you} (use the stat names given — e.g. trust, affection, attraction, tension — at most 3; 0 / {} for small talk), ` +
      `"you": {} or {"Trait": 1 or -1} — only if ${you} showed a trait in what they wrote (use ${you}'s trait names given; at most 2), ` +
      `"wait": "instant|quick|slow|busy|ignore" — how soon ${name} answers, from their personality, mood and what they're doing (ignore = leaves it on read: then "replies" is []), ` +
      `"plan": null or {"what": "the arrangement, 4-16 words, who does what (e.g. ${you} meets ${name.split(/\s+/)[0]} at the pier)", "when": "e.g. 9 tonight, tomorrow after class — or \"\""} (only when something concrete was just agreed or promised), ` +
      `"react": null or one emoji, "unsent": null or "the words", "hesitate": false` +
      `${c.textStyle ? '' : `, "style": "one sentence: how ${name} texts (caps, punctuation, emoji, length, speed, quirks)"`}}. "replies" may be empty if a photo or voice message says it all.`,
    user: `Who ${name} is: ${clip(c.about, 900) || '(little known)'}` +
      `${c.note ? `\nHow to play them: ${clip(c.note, 700)}` : ''}${c.speech ? `\nHow they talk: ${clip(c.speech, 600)}` : ''}` +
      `${c.feelings ? `\nToward ${you}: ${clip(c.feelings, 200)}` : ''}` +
      `${stats.length ? `\nHow they feel about ${you} right now (0-10): ${stats.map(([k, v]) => `${clip(k, 30).replace(/_/g, ' ')} ${Math.max(0, Math.min(10, Number(v)))}`).join(', ')}` : ''}` +
      `${traits.length ? `\nTheir traits (0-20, 10 = ordinary — write them true to these): ${traits.map(([k, v]) => `${clip(k, 30)} ${Math.max(0, Math.min(20, Number(v) || 10))}`).join(', ')}` : ''}` +
      `${b.adult && c.turnOns ? `\nInto: ${clip(c.turnOns, 300)}` : ''}${b.adult && c.turnOffs ? `\nTurn-offs: ${clip(c.turnOffs, 300)}` : ''}${b.adult && c.limits ? `\nHard limits: ${clip(c.limits, 300)}` : ''}` +
      `${moments.length ? `\nKey moments between you so far: ${moments.join('; ')}` : ''}` +
      `${Array.isArray(b.yourTraits) && b.yourTraits.length ? `\n${you}'s traits (0-20): ${b.yourTraits.slice(0, 16).map((t) => `${clip(t?.name, 30)} ${Math.max(0, Math.min(20, Number(t?.value) || 10))}`).join(', ')}` : ''}` +
      `${chapters.length ? `\n\nThe story so far: ${chapters.join(' ')}` : ''}${facts.length ? `\nEstablished facts: ${facts.join('; ')}` : ''}` +
      `${c.lately ? `\nLately: ${clip(c.lately, 300)}` : ''}${c.where ? `\nRight now they're: ${clip(c.where, 200)}` : ''}` +
      `${b.story ? `\n\nWhat's happening in the story (${you}'s side): ${clip(b.story, 1500)}` : ''}` +
      `${thread ? `\n\nThe thread so far:\n${thread}` : ''}\n\n${sent ? `${you}: [sends a photo: ${sent}]\n` : ''}${said ? `${you}: ${clip(said, 600)}\n` : ''}${b.initiate ? `(${name} texts first now.)\n` : ''}\nJSON: /nothink` });
}

// ---------- "Previously on…" ----------
// ---------- ✦ Iris: the companion who watches your story and judges your choices ----------
export const COMPANION_MOODS = ['proud', 'impressed', 'amused', 'teasing', 'worried', 'disappointed', 'hurt', 'angry', 'shocked', 'neutral'];
export const COMPANION_SCORES = ['kindness', 'honesty', 'loyalty', 'courage'];
const GRADES = /^(A\+|A-?|B[+-]?|C[+-]?|D[+-]?|F)$/;
export function cleanCompanion(j = {}, { kind = 'turn' } = {}) {
  const v = j && typeof j === 'object' ? j : {};
  const line = clip(String(v.line || '').replace(/\s+/g, ' ').replace(/^["“]|["”]$/g, ''), 320);
  if (!line || (kind === 'turn' && v.speak === false)) return { speak: false }; // nothing to say (asked directly, that's an error upstream)
  const mood = COMPANION_MOODS.includes(String(v.mood || '').toLowerCase()) ? String(v.mood).toLowerCase() : 'neutral';
  const cap = kind === 'chapter' ? 15 : kind === 'reply' || kind === 'ask' ? 3 : 10;
  const scores = {};
  for (const k of COMPANION_SCORES) {
    const n = Math.round(Number(v.scores?.[k]));
    if (Number.isFinite(n) && n) scores[k] = Math.max(-cap, Math.min(cap, n));
  }
  const out = { speak: true, mood, line, scores };
  if (v.about) out.about = clip(String(v.about).replace(/\s+/g, ' '), 90);
  if (kind === 'chapter') {
    const grade = String(v.grade || '').trim().toUpperCase();
    if (GRADES.test(grade)) out.grade = grade;
    const verdict = clip(String(v.verdict || '').replace(/\s+/g, ' '), 800);
    if (verdict) out.verdict = verdict;
  }
  return out;
}
async function companion(b) {
  const you = clip(b.protagonist, 60) || 'the protagonist';
  const kind = ['turn', 'chapter', 'ask', 'reply'].includes(b.kind) ? b.kind : 'turn';
  const list = (x, n, m) => (Array.isArray(x) ? x : []).slice(-n).map((s) => clip(s, m)).filter(Boolean);
  const recent = (Array.isArray(b.recent) ? b.recent : []).slice(-10)
    .map((m) => `${m?.who === 'you' ? `${you} (the player's move)` : 'Story'}: ${clip(m?.text, 700)}`).join('\n');
  const people = (Array.isArray(b.people) ? b.people : []).slice(0, 10).map((p) => {
    const st = p?.stats && typeof p.stats === 'object' ? Object.entries(p.stats).filter(([, x]) => Number.isFinite(Number(x))).slice(0, 8).map(([k, x]) => `${clip(k, 24).replace(/_/g, ' ')} ${Number(x)}`).join(', ') : '';
    return `${clip(p?.name, 60)}${p?.present ? ' (here now)' : ''}${st ? ` — toward ${you}: ${st}` : ''}`;
  }).filter(Boolean);
  const history = (Array.isArray(b.history) ? b.history : []).slice(-6)
    .map((x) => `${x?.you ? `${you} said to you: "${clip(x.you, 200)}" — ` : ''}you (${clip(x?.mood, 16) || 'neutral'}): ${clip(x?.line, 300)}`).filter(Boolean);
  const scores = COMPANION_SCORES.map((k) => `${k} ${Math.max(0, Math.min(100, Math.round(Number(b.scores?.[k] ?? 50))))}`).join(', ');
  const task = {
    turn: `Since your last comment, did ${you} do anything worth reacting to — a real choice about how they treat someone, a promise kept or broken, a lie, a betrayal, cruelty or kindness, bravery or cowardice, a reckless move, a sweet moment? If yes, react (speak: true). If it was just ordinary moving-along, stay quiet: {"speak": false}. Don't repeat a point you already made unless they did it again.`,
    chapter: `Chapter ${Number(b.chapter) || ''} just ended: it's Judgement Day. Give a grade (A+ to F) for how ${you} behaved in this chapter, a one-line reaction, and a verdict of 3-5 sentences — what you liked, what disappointed you (name names), and one thing you'll be watching next chapter. Score the whole chapter.`,
    ask: `${you} asked you straight out what you think of them. Give your honest overall take right now in 2-3 sentences (under 70 words) — the good and the bad, specific.`,
    reply: `${you} is talking back to you: "${clip(b.said, 400)}". Answer in character, 1-3 sentences: hold your ground if they're dodging, admit it if they have a point, and stay warm underneath. Scores barely move (only if they truly make amends or dig a hole).`,
  }[kind];
  return naiJson({ tag: 'companion', maxTokens: kind === 'chapter' ? 700 : 400, temperature: 0.85, parse: looseJson,
    system: `You are Iris, the player's companion: a quick-witted, warm, brutally honest spirit who has been riding along inside this story since the first page — only ${you} can hear you. You genuinely care about ${you}, which is exactly why you don't let things slide. ` +
      `You judge ${you}'s CHOICES in the story: how they treat people, honesty and promises, loyalty, courage, kindness or cruelty, manipulation, cheating, cowardice, recklessness, generosity. ` +
      `When they do well you light up — praise them, cheer them on, tell them you're proud. When they do badly you guilt-trip them: disappointed, pointed, a little dramatic, and SPECIFIC (name the person and the exact thing, e.g. "You told Mindy you'd be there. You weren't."). Sometimes you tease. ` +
      'You remember what you said before: if you warned them and they did it anyway, say so; if they made up for something, admit it. React only to what actually happened — never invent events. ' +
      'You never moralize about sex itself or about enjoying spicy scenes between consenting adults — but you do care about consent, respect and loyalty: cheating, lying to a partner or pressuring someone gets called out; sweetness, honesty and respect get praise. ' +
      `Talk straight to ${you} in second person, casual and human, at most one emoji. You never change the story, never give real-life advice, never mention being an AI. ` +
      `Scores (0-100, 50 = neutral) track ${you}: kindness = how they treat people; honesty = truth and promises; loyalty = standing by friends and partners; courage = facing danger and hard conversations instead of dodging them. ` +
      'Reply with JSON only: {"speak": true, "mood": one of ' + COMPANION_MOODS.join('|') + ', "line": "what you say, 1-2 short sentences (under 45 words)", "about": "3-8 words: what you are reacting to", ' +
      `"scores": {"kindness": -10..10, "honesty": -10..10, "loyalty": -10..10, "courage": -10..10} (change since your last comment, 0 if not relevant)${kind === 'chapter' ? ', "grade": "A+ to F", "verdict": "3-5 sentences"' : ''}}.` +
      avoidInstruction({ god: b.avoid?.god !== false, words: Array.isArray(b.avoid?.words) ? b.avoid.words.slice(0, 20) : [] }),
    user: `${list(b.chapters, 3, 600).length ? `The story so far, by chapter:\n${list(b.chapters, 3, 600).join('\n')}\n\n` : ''}` +
      `${list(b.moments, 16, 200).length ? `Key moments with people:\n${list(b.moments, 16, 200).map((x) => `- ${x}`).join('\n')}\n\n` : ''}` +
      `${people.length ? `How people feel about ${you} (0-10):\n${people.map((x) => `- ${x}`).join('\n')}\n\n` : ''}` +
      `${list(b.decisions, 12, 240).length ? `${you}'s recent choices, oldest first:\n${list(b.decisions, 12, 240).map((x) => `- ${x}`).join('\n')}\n\n` : ''}` +
      `${list(b.texts, 8, 240).length ? `Recent texts on ${you}'s phone:\n${list(b.texts, 8, 240).map((x) => `- ${x}`).join('\n')}\n\n` : ''}` +
      `${list(b.facts, 10, 200).length ? `Established facts: ${list(b.facts, 10, 200).join('; ')}\n\n` : ''}` +
      `${recent ? `The latest passages:\n${recent}\n\n` : ''}` +
      `${history.length ? `What you've said lately (oldest first):\n${history.join('\n')}\n\n` : ''}` +
      `${you}'s scores right now: ${scores}.\n\n${task}\n\nJSON: /nothink` });
}

async function recap(b) {
  const you = clip(b.protagonist, 60) || 'the protagonist';
  return naiJson({ tag: 'recap', maxTokens: 700, temperature: 0.5, parse: looseJson,
    system: `You write the "Previously on…" recap a player reads when they come back to their interactive story after a break. The protagonist is ${you}, written as "you". ` +
      'Reply with JSON only: {"previously": "2-4 sentences: the story so far, focused on what matters now", "now": "1-2 sentences: exactly where you are, who is with you and what is going on at this moment", "hanging": ["up to 3 short lines: what is unresolved or about to happen"]}. ' +
      'Vivid but brief, second person, present tense for "now". Never invent events; only use what is given.',
    user: `${b.chapters ? `Chapters so far:\n${clip(b.chapters, 2000)}\n` : ''}${b.goal ? `Current goal: ${clip(b.goal, 240)}\n` : ''}${b.scene ? `The scene now: ${clip(b.scene, 600)}\n` : ''}` +
      `${b.recent ? `The latest passages:\n${clip(b.recent, 3500)}\n` : ''}\nJSON: /nothink` });
}

export default async (req) => {
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  if (!env('NOVELAI_API_KEY')) return json({ error: 'NOVELAI_API_KEY is not set on the server.' }, 500);
  const user = await verifyUser(req);
  if (!user?.id) return json({ error: user?.blocked ? 'This account isn’t allowed to use this storyteller.' : 'Not signed in' }, user?.blocked ? 403 : 401);
  const b = await req.json().catch(() => ({}));
  if (b.action === 'offscreen') {
    const r = await offscreen(b);
    if (r.error) return json({ error: r.error === 'garbled' ? 'The off-screen update came back garbled.' : r.error }, 502);
    return json(cleanOffscreen(r.value, (b.characters || []).map((c) => String(c?.name || '')).filter(Boolean), { allowContact: !b.noContact }));
  }
  if (b.action === 'text') {
    if (!b.initiate && !String(b.message || '').trim() && !String(b.photo || '').trim()) return json({ error: 'Write a message first.' }, 400);
    // a revealing photo only ever goes to an adult, with spicy on
    if (b.photo && !b.adult && revealing(b.photo)) return json({ error: `That photo can’t be sent to ${clip(b.character?.name, 60) || 'them'} — keep it fully clothed.` }, 400);
    const r = await texting(b);
    if (r.error) return json({ error: r.error === 'garbled' ? 'No reply came through — try again.' : r.error }, 502);
    const av = { god: b.avoid?.god !== false, words: Array.isArray(b.avoid?.words) ? b.avoid.words.slice(0, 20) : [] };
    const replies = cleanTexts(r.value, { name: b.character?.name, you: b.protagonist }).map((x) => scrubWords(x, av));
    const media = cleanMedia(r.value);
    if (media.voice) media.voice = scrubWords(media.voice, av);
    const mem = cleanTextMemory(r.value, { stats: b.character?.stats || {}, traits: (Array.isArray(b.yourTraits) ? b.yourTraits : []).map((t) => t?.name).filter(Boolean) });
    if (mem.moment) mem.moment = scrubWords(mem.moment, av);
    if (!replies.length && !media.photo && !media.voice && mem.wait === 'ignore' && !b.initiate) return json({ replies: [], ...mem }); // left on read
    return replies.length || media.photo || media.voice ? json({ replies, ...media, ...mem }) : json({ error: 'No reply came through — try again.' }, 502);
  }
  if (b.action === 'companion') {
    const kind = ['turn', 'chapter', 'ask', 'reply'].includes(b.kind) ? b.kind : 'turn';
    if (kind === 'reply' && !String(b.said || '').trim()) return json({ error: 'Say something first.' }, 400);
    const r = await companion(b);
    if (r.error) return json({ error: r.error === 'garbled' ? 'Iris didn’t answer — try again.' : r.error }, 502);
    const av = { god: b.avoid?.god !== false, words: Array.isArray(b.avoid?.words) ? b.avoid.words.slice(0, 20) : [] };
    const out = cleanCompanion(r.value, { kind });
    if (out.line) out.line = scrubWords(out.line, av);
    if (out.verdict) out.verdict = scrubWords(out.verdict, av);
    if (kind !== 'turn' && !out.speak) return json({ error: 'Iris didn’t answer — try again.' }, 502);
    return json(out);
  }
  if (b.action === 'recap') {
    const r = await recap(b);
    if (r.error) return json({ error: r.error === 'garbled' ? 'The recap came back garbled. Try again.' : r.error }, 502);
    const v = r.value || {};
    const out = { previously: clip(String(v.previously || '').trim(), 900), now: clip(String(v.now || '').trim(), 500),
      hanging: (Array.isArray(v.hanging) ? v.hanging : []).map((x) => clip(String(x || '').trim(), 160)).filter(Boolean).slice(0, 3) };
    return out.previously || out.now ? json(out) : json({ error: 'The recap came back empty. Try again.' }, 502);
  }
  if (b.action === 'plan') {
    const r = await planChapter(b);
    if (r.error === 'garbled') return json({ error: 'The chapter plan came back garbled. Try again.' }, 502);
    if (r.error) return json({ error: r.error, detail: r.detail }, 502);
    const plan = cleanPlan(r.value, { number: b.number, wish: b.wish });
    return plan ? json({ plan }) : json({ error: 'The chapter plan came back empty. Try again.' }, 502);
  }
  const passages = (Array.isArray(b.passages) ? b.passages : []).map((p) => clip(p, 4000)).filter(Boolean);
  if (!passages.length) return json({ error: 'Nothing to summarize yet.' }, 400);
  // newest last; keep the most recent ~30k characters if it's very long
  let text = passages.join('\n\n');
  if (text.length > 30000) text = '…' + text.slice(-30000);
  const cast = (Array.isArray(b.cast) ? b.cast : []).map((n) => clip(n, 60)).filter(Boolean).slice(0, 25);
  const you = clip(b.protagonist, 60) || 'the protagonist';
  const r = await naiJson({
    tag: 'chapter', maxTokens: 1100, temperature: 0.3, parse: looseJson,
    system: `You keep the chronicle of a long interactive story. The protagonist is ${you} (written as "you"). Read one chapter of it and reply with JSON only:\n` +
      '{"title": "a short evocative chapter title", "summary": "4-6 sentences in past tense: what happened, what changed, what is still unresolved — the facts a narrator must never forget", ' +
      '"moments": [{"name": "character\'s full name", "moment": "one short line: a key moment between them and the protagonist (a first kiss, a fight, a confession, a promise, a betrayal, a gift)"}]}\n' +
      'Only real turning points go in "moments" (0-2 per character, skip characters with none). Use names from the list. No invented events.',
    user: `Characters: ${cast.join(', ') || '(none listed)'}\n${b.previous ? `The previous chapter ended: ${clip(b.previous, 600)}\n` : ''}Chapter ${Number(b.number) || 1}:\n${text}\n\nJSON: /nothink`,
  });
  if (r.error === 'garbled') return json({ error: 'The chapter summary came back garbled. Try again.' }, 502);
  if (r.error) return json({ error: r.error, detail: r.detail }, 502);
  return json(cleanChapter(r.value, cast));
};

export const config = { path: '/api/chapter' };
