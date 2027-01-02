// POST /api/chapter — closes a chapter of a long story: a title, a short summary the narrator keeps for good,
// and the key moments between the protagonist and each character (for their shared timeline).
import { cut, tapback } from '../../public/emoji.js';
import { json, verifyUser, naiJson, looseJson, env, naiWrite } from '../lib/common.mjs';
import { scrubWords, avoidInstruction, revealing } from '../../public/wordfilter.js';
import { dropNarration, dropNotes, isNarration, spokenIn, unlabel } from '../../public/textline.js';
import { CHAPTER_KINDS, nextKinds, goalStage } from '../../public/arcs.js';
import { POINTS_WANTED, openPoints, pointPace, pointsRequest, readPoints, pointsRule, readPlanPoint, reachedRule, readReached } from '../../public/points.js';
import { closing } from '../../public/textline.js';
import { movesRequest, cleanMoves, readMoves } from '../lib/moves.mjs';
import { TAPBACKS, stylePrompt, cleanStyle, pickTextShape, overused, chatLog, writerRules, parseChat, humanize, notesPrompt, robotic, copiedExample, answerCheck, mostBubbles, textBudget, oneTurn, voiceAllowed, spokenNote, STYLE_MAX } from '../lib/texting.mjs';

const clip = (s, n) => cut(String(s ?? '').trim(), n);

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
// ("therefore… / because of this…"), all heading for the story's main goal. Chapters differ in kind, tension comes in waves,
// and what was already used (conflicts, twists, places) isn't used again. In the end the main goal is settled and a new one grows from it.
const KINDS = ['setup', 'complication', 'turn', 'climax'];
export function cleanPlan(j = {}, { number = 1, wish = '', finale = false } = {}) {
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
    ...(CHAPTER_KINDS[j.shape] ? { shape: j.shape } : {}),
    ...(finale && j.settles !== false ? { finale: true } : {}), // its climax decides the main goal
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
  const cast = (Array.isArray(b.cast) ? b.cast : []).slice(0, 20).map((c) => typeof c === 'string' ? clip(c, 60) : `${clip(c?.name, 60)}${c?.summary ? ` — ${clip(c.summary, 160)}` : ''}${c?.depth ? ` (${clip(c.depth, 420)})` : ''}${c?.bond ? ` [with the protagonist: ${clip(c.bond, 300)}]` : ''}`).filter(Boolean);
  const deep = (Array.isArray(b.cast) ? b.cast : []).some((c) => c?.depth);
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
  // what kind of chapter, what is worn out, and how far along the main goal is
  const used = (Array.isArray(b.used) ? b.used : []).slice(-12).filter((u) => u && typeof u === 'object');
  const settled = clip(b.settled, 300), stage = !b.arc || settled ? 'new' : mid ? (pv.finale ? 'finale' : 'mid') : goalStage(Number(b.goalAge) || 1);
  const kindLine = (k) => `"${k}": ${CHAPTER_KINDS[k].what}`;
  const kinds = mid ? [] : nextKinds((Array.isArray(b.kinds) ? b.kinds : []).map(String), { settled: !!settled, not: String(b.notKind || '') });
  const quiet = mid ? !!CHAPTER_KINDS[pv.shape]?.calm : kinds.every((k) => CHAPTER_KINDS[k].calm);
  const kindRule = mid ? (CHAPTER_KINDS[pv.shape] ? `This chapter is ${kindLine(pv.shape)}. Keep it that kind of chapter.\n` : '')
    : stage === 'finale' ? '' : `KIND OF CHAPTER: this one is one of these; take the one that grows most naturally out of what just happened, and let it shape the goal, the events and the climax: ${kinds.map(kindLine).join('; ')}. Put its name in "shape".${wish ? ` If the player's wish asks for something else, their wish wins (any of: ${Object.keys(CHAPTER_KINDS).join(', ')}).` : ''}\n`;
  const waveRule = quiet && stage !== 'finale' ? 'Tension comes in WAVES, and this is a calmer chapter after bigger ones: the stakes are personal, the conflict is between people who care about each other or have to get along, the twist is a quiet one (a truth said out loud, an unexpected kindness, a detail seen in a new light), and the climax is a moment between people. No attacks, disasters, chases or new villains' + (wish ? ' unless the player\'s wish asks for them' : '') + '.\n'
    : stage !== 'finale' && (mid || kinds.some((k) => CHAPTER_KINDS[k].calm)) ? 'Tension comes in WAVES: match the size of the chapter to the kind it is. It doesn\'t have to be bigger than the last one, only different.\n'
    : 'Tension comes in WAVES: this is one of the bigger chapters, so let it cost something and change something for good. Bigger means more personal or harder to undo, not louder.\n';
  const goalRule = stage === 'finale' ? 'THE MAIN GOAL IS SETTLED NOW: this chapter is its finale. The chapter goal IS the main goal, the open threads that matter to it come together, and the climax is the moment it is won, lost or paid for, for good (which one is decided in play). No new mysteries, no postponing, no "but the real enemy is…". Leave "arc" empty. Set "settles" to true; only if the player\'s wish asks to hold off, plan another chapter toward it and set "settles" to false.\n'
    : stage === 'close' ? 'The main goal has been chased for a while: bring it within reach. Close more threads than you open, start no new mystery about it, and end where the last step is in sight.\n'
      : settled ? `The story's last main goal has just been settled: "${settled}". Never reopen it or undo how it ended. ${b.arc ? '' : 'Give a NEW main goal in "arc" that grows out of how it ended (what it cost, what it made possible, who it changed): a different kind of goal, wanted for a different reason. '}This chapter lets the ending sink in and lets the new goal begin.\n` : '';
  const usedList = used.map((u) => { const c = clip(u.conflict, 140), t = clip(u.twist, 140), p = clip(u.place, 60);
    return c || t ? `- ${Number(u.n) || '?'}${CHAPTER_KINDS[u.shape] ? ` (${u.shape})` : ''}${p ? `, ended at ${p}` : ''}: ${c ? `conflict: ${c}` : ''}${c && t ? ' | ' : ''}${t ? `twist: ${t}${u.landed ? '' : ' (never came out)'}` : ''}` : ''; }).filter(Boolean);
  const freshRule = usedList.length ? 'NOTHING TWICE: the list of what earlier chapters were built on is below. Use a different kind of conflict, a different kind of twist and a different setting from all of them; the same thing with other names is still the same (another betrayal, another secret relative, another attack at night). A twist marked "never came out" may still land here if it fits.\n' : '';
  // 🧭 the big moments the story is on its way to (none before there is a main goal)
  const pts = stage === 'new' ? null : pointsRule(b.points, { finale: stage === 'finale', wish: !!wish, current: mid ? String(pv.point || '') : '',
    pace: pointPace({ age: Number(b.goalAge) || 1, open: openPoints(b.points).length, since: Number(b.sincePoint) || 0, quiet }) });
  // the player's own wishes for the chapter come first; the plan is built around them
  const wishRule = wish ? `\nThe player has said what they want from this chapter. Build the plan around it: it comes FIRST, ahead of your own ideas — the goal, the events and the climax should deliver it. Work it in so it still follows from where the story is (find the "because of this…"), keep every established fact, and still never decide the protagonist's choices.${b.racy ? '' : ' Anything sexual stays off-page: plan the tension and the build-up, and leave the rest implied.'}` : '';
  return naiJson({
    tag: 'chapter-plan', maxTokens: 1800, temperature: 0.85, parse: looseJson,
    system: `You plan the next chapter of a long interactive story, like a novelist plotting their next mini-arc. The protagonist is ${you} (the player controls them; written as "you").\n` +
      'How good pacing works: a story is many small arcs inside one big one. Each chapter is its own mini-arc with a beginning, rising tension and a mini-climax — and every chapter is a step on the road to the story\'s MAIN GOAL: it moves the main goal forward, or makes it harder, costlier or more personal. No filler chapters, no side trips that lead nowhere.\n' +
      'FIRST REFLECT on what actually happened. The story is what happened in play, not what was planned: compare the old plan with the real events. Where the player went somewhere else, that IS the story now — never snap back to the old plan or pretend it happened. Instead, bend the road: find how what really happened connects to the main goal (a new route to it, a new obstacle, a price to pay, an ally or enemy made) and plan from there. If the story has truly changed direction, update the main goal in "arc".\n' +
      'The events must follow from each other and from how things stand: every event happens BECAUSE OF what came before ("therefore…", "because of this…"), never at random.\n' + kindRule + waveRule + goalRule + (pts?.rule || '') + freshRule + ((Array.isArray(b.cast) ? b.cast : []).some((c) => c?.bond) ? 'Where the protagonist stands with someone is given in brackets. Let what is still unresolved there matter in this chapter: it can complicate the goal, cost an ally or force a choice. Plan the feelings and consequences, never a sex scene.\n' : '') + (deep ? 'The characters are given with what they want, fear and hide. Let that drive the chapter: conflicts come from two people wanting things that cannot both happen, from a fear being touched or a flaw doing damage, and the twist can be something someone hides starting to show. At most one hidden thing comes out per chapter, and only when it has been earned.\n' : '') +
      'Never dull: every chapter needs (1) a real CONFLICT between people — clashing wants, jealousy, a rival, a secret coming out, a betrayal, a hard choice between two people — and (2) a TWIST the player won\'t see coming: a reveal, a reversal, someone not being who they seemed, a plan going wrong. The twist must be fair — set up by earlier details or an open thread, never random, never a cliché.\n' +
      'Pay off the past: advance or resolve at least one open thread (a promise, secret, mystery, debt, rivalry) and plant at most one new one.\n' +
      'The player decides what the protagonist does, so plan SITUATIONS and PRESSURES (what other characters want and do, what the world throws at them, what is revealed), never the protagonist\'s choices, and leave the outcome of the climax open — it is decided in play.\n' +
      'Reply with JSON only: {"reflection": "1-2 sentences: what really happened and what it means for where the story goes", "arc": "the story\'s main goal in one sentence (only if none is given, or if the story has truly changed direction)", "title": "short evocative chapter title", ' +
      '"goal": "what the protagonist is trying to accomplish in this chapter", "stakes": "what happens if they fail", "link": "how this chapter moves the main goal forward or complicates it", ' +
      '"conflict": "the clash between people at the heart of this chapter", "twist": "the surprise and what sets it up", ' +
      '"shape": "the kind of chapter, from the list (empty if none is given)", ' + (stage === 'finale' ? '"settles": true, ' : '') + (pts?.keys || '') +
      '"beats": [{"kind": "setup|complication|turn", "text": "one planned event, 1-2 sentences, concrete: who does what, and what it changes"}], ' +
      '"climax": "the mini-climax: the moment the chapter goal is won, lost or knocked sideways — the situation, not the result", ' +
      '"threads": ["up to 6 short open threads still in play after this chapter — old ones that remain plus any new one"]}\n' +
      (mid ? 'This is a RE-PLAN in the middle of a chapter because the story drifted away from the plan: keep what already happened, keep the chapter goal if it still makes sense (or adjust it to where the story is), and plan the REST of the chapter from where things stand now — 2-3 beats.\n'
        : 'Give 3-4 beats in order: one setup that launches the goal, one or two complications that make it harder (the conflict), one turn (the twist) that raises the stakes right before the climax.\n') +
      'Use the existing characters where it fits (their wants create conflict); at most one new character. Keep the genre, tone and every established fact.' + wishRule,
    user: `Story: ${clip(b.genre, 100)}\n${b.premise ? `Premise: ${clip(b.premise, 1500)}\n` : ''}${b.memory ? `What matters so far: ${clip(b.memory, 1500)}\n` : ''}` +
      `${b.arc ? `The story's main goal: ${clip(b.arc, 300)}\n` : ''}Characters:\n${cast.join('\n') || '(none yet)'}\n` +
      `${chapters.length ? `Chapters so far:\n${chapters.join('\n')}\n` : 'This is the first chapter.\n'}` +
      `${pts?.list || ''}${b.lastOutcome ? `How the last chapter ended: ${clip(b.lastOutcome, 600)} — this chapter grows out of that.\n` : ''}` +
      `${prevPlan ? `\n${prevPlan}` : ''}` +
      `${usedList.length ? `Already used in earlier chapters (don't repeat):\n${usedList.join('\n')}\n` : ''}` +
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
    name: clip(c?.name, 60), about: clip(c?.about, 500), goal: clip(c?.agenda, 200), feelings: clip(c?.feelings, 160), types: clip(c?.textStyle, 500), depth: clip(c?.depth, 900),
    lately: (Array.isArray(c?.lately) ? c.lately : []).slice(-3).map((x) => clip(x, 200)) })).filter((c) => c.name);
  if (!people.length) return { value: { characters: [] } };
  return naiJson({ tag: 'offscreen', priority: b.later ? 0 : 1, maxTokens: 1100, temperature: 0.85, parse: looseJson,
    system: `You run the off-screen lives of characters in an interactive story while the protagonist (${you}, "you") is elsewhere. ` +
      'For each character listed, decide the ONE thing they did since we last saw them, as a step toward what they want — grounded in who they are, how they feel about the protagonist, and what has been happening. Small and concrete beats big and dramatic; it must be plausible for the time that passed and must not contradict the story. ' +
      'They are not waiting around for the protagonist: they have jobs, friends, schemes, worries, crushes, grudges. Some steps should create consequences the protagonist will run into later. ' +
      'Optionally ONE of them reaches out or affects the protagonist now — only if it truly follows from what they did: "text" (the exact message they send: one or two short lines typed the way THAT person types, with a feeling in it and something specific, never polite filler), "call" (what they say when you pick up), "rumor" (what you hear from someone else), "arrive" (they are on their way to where the protagonist is, and why). Often nobody reaches out; then leave "contact" out. ' +
      'Reply with JSON only: {"characters": [{"name": "", "did": "one sentence, past tense", "goal": "what they want now, one short line"}], "contact": {"from": "", "kind": "text|call|rumor|arrive", "message": ""}}',
    user: `Story: ${clip(b.genre, 100) || 'drama'}\n${b.chapterGoal ? `The protagonist is currently trying to: ${clip(b.chapterGoal, 240)}\n` : ''}` +
      `${b.where ? `Where the protagonist is now: ${clip(b.where, 300)}\n` : ''}${b.recent ? `What just happened: ${clip(b.recent, 1200)}\n` : ''}` +
      `${b.chapters ? `The story so far: ${clip(b.chapters, 1200)}\n` : ''}\nCharacters elsewhere:\n` +
      people.map((c) => `- ${c.name}: ${c.about || '(little known)'}${c.goal ? ` | wants: ${c.goal}` : ''}${c.feelings ? ` | toward ${you}: ${c.feelings}` : ''}${c.lately.length ? ` | lately: ${c.lately.join('; ')}` : ''}${c.types ? ` | texts like this: ${c.types}` : ''}${c.depth ? ` | who they are underneath: ${c.depth}` : ''}`).join('\n') +
      `\n\n${b.noContact ? 'Nobody reaches out this time. ' : ''}JSON: /nothink` });
}

// ---------- 📱 phone: texting a character ----------
// They answer like a real text thread: short, in their own voice, from wherever they are and whatever they're doing.
// What a texting exchange leaves behind: one line the story remembers, and a small nudge to how they feel (±1 per stat).
export function cleanTextMemory(j, { stats = {}, traits = [] } = {}) {
  const v = j || {};
  const you = {};
  if (v.you && typeof v.you === 'object') for (const [k, x] of Object.entries(v.you)) {
    const t = traits.find((n) => String(n).toLowerCase() === String(k).trim().toLowerCase());
    const n = Math.round(Number(x));
    if (t && Number.isFinite(n) && n && Object.keys(you).length < 2) you[t] = Math.max(-1, Math.min(1, n));
  }
  const wait = ['instant', 'quick', 'slow', 'busy', 'ignore'].includes(String(v.wait || '').toLowerCase()) ? String(v.wait).toLowerCase() : null;
  const style = clip(String(v.style || '').replace(/\s+/g, ' ').trim(), STYLE_MAX), mood = clip(String(v.mood || '').replace(/\s+/g, ' ').trim(), 140);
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
  const react = none(v.react) ? '' : tapback(v.react);
  const unsent = none(v.unsent) ? '' : clip(String(v.unsent).replace(/\s+/g, ' ').replace(/^["“]|["”]$/g, '').trim(), 200);
  return { ...(moment && !/^(null|none|nothing)\.?$/i.test(moment) ? { moment: clip(moment, 200) } : {}), ...(Object.keys(shift).length ? { shift } : {}),
    ...(Object.keys(you).length ? { you } : {}), ...(wait ? { wait } : {}), ...(style ? { style } : {}), ...(mood.length > 3 ? { mood } : {}), ...(plan ? { plan } : {}),
    ...(react ? { react } : {}), ...(unsent ? { unsent } : {}), ...(v.hesitate === true || v.hesitate === 'true' ? { hesitate: true } : {}) };
}
export function cleanTexts(j, { name = '', you = '' } = {}) {
  const raw = Array.isArray(j?.replies) ? j.replies : typeof j?.reply === 'string' ? [j.reply] : [];
  const low = (x) => String(x || '').toLowerCase().split(/\s+/)[0];
  const out = [];
  for (const x of raw) {
    let t = String(x || '').split('\n').map(unlabel).filter(Boolean).join('\n').trim().replace(/^["“]|["”]$/g, '').trim();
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
  const thread = chatLog(b.thread, { name, you, brief: true });
  const sent = clip(String(b.photo || '').trim(), 400); // a photo the protagonist just sent
  const said = String(b.message || '').trim(), owed = clip(String(b.owed || '').replace(/\s+/g, ' ').trim(), 400);
  const stats = c.stats && typeof c.stats === 'object' ? Object.entries(c.stats).filter(([, v]) => Number.isFinite(Number(v))).slice(0, 10) : [];
  const traits = c.traits && typeof c.traits === 'object' ? Object.entries(c.traits).slice(0, 16) : [];
  const moments = (Array.isArray(c.moments) ? c.moments : []).slice(-10).map((m) => clip(m, 200)).filter(Boolean);
  const facts = (Array.isArray(b.facts) ? b.facts : []).slice(0, 15).map((f) => clip(f, 200)).filter(Boolean);
  const chapters = (Array.isArray(b.chapters) ? b.chapters : []).slice(-3).map((x) => clip(x, 500)).filter(Boolean);
  // pictures, both ways, are handled the way THIS person would — by their personality, traits, feelings and limits
  const picRule = `Photos follow who ${name} is. How they react to a photo from ${you}, and whether and what they send, comes from their personality, traits and how they feel about ${you} right now (the numbers below): ` +
    `someone shy or reserved gets flustered, goes quiet or deflects; someone confident or flirty is bold and playful; someone guarded or with low trust is cool, suspicious or asks why; someone hostile can be dismissive or mocking; low affection or trust means they may simply not send one, or send something plain. ` +
    `Asked for a photo, they decide in character — they can refuse, bargain, tease, or need coaxing. ${b.adult ? 'Never let them do or react warmly to anything on their turn-offs or limits; their turn-ons colour what they like seeing and what they choose to show. ' : ''}`;
  // how they type is worked out once (from who they are) and kept from then on
  let style = clip(c.textStyle, STYLE_MAX), fresh = '';
  if (!style) {
    const sp = stylePrompt({ name, about: [clip(c.about, 900), clip(c.depth, 900)].filter(Boolean).join(' '), speech: clip(c.speech, 500), traits: traits.map(([k, v]) => `${clip(k, 30)} ${v}`).join(', '), age: clip(String(c.age || ''), 4), genre: clip(b.genre, 60),
      others: Array.isArray(b.others) ? b.others : [], was: clip(c.textStyleWas, 900) });
    const r = await naiJson({ ...sp, tag: 'text-style', maxTokens: 1100, temperature: 0.9, parse: looseJson });
    style = fresh = cleanStyle(r.value);
    if (!style) style = clip(c.textStyleWas, STYLE_MAX);
  }
  const theirs = (Array.isArray(b.thread) ? b.thread : []).filter((m) => m.from !== 'you' && !m.unsent).map((m) => String(m.text || ''));
  const feels = (k, or) => { const v = stats.find(([n]) => n === k); return v ? Number(v[1]) : or; };
  const shape = pickTextShape({ said, photo: !!sent, initiate: !!b.initiate, ending: b.ending === true, cold: feels('hostility', 0) >= 6 || feels('affection', 5) <= 2 });
  const budget = textBudget({ shape, said, initiate: !!b.initiate }), voice = voiceAllowed({ said, thread: b.thread, initiate: !!b.initiate });
  const ask = { tag: 'text', writer: b.writer || 'xialong', maxTokens: shape === 'bye' || shape === 'one' ? 180 : 320, temperature: 0.88, penalties: { frequency_penalty: 0.25, presence_penalty: 0.25 },
    system: `This is a real text thread on two phones, inside an interactive story (${clip(b.genre, 60) || 'modern'}). You are ${name}, texting ${you}. ` +
      `${writerRules({ name, you, style, shape, avoid: overused(theirs), adult: !!b.adult, mood: clip(c.mood, 140), budget, voice })}\n\n` +
      `${b.present ? `${name} is in the same place as ${you} right now, so texting is a little odd — they might text back anyway, or say so.` : `${name} is NOT with ${you}: they answer from where they are, in the middle of whatever they're doing.`} ` +
      (b.adult ? 'Both are adults; if the mood is there they can flirt and be suggestive in their own way — because they want to, not because they were spoken to. ' : '') +
      `${name} remembers everything in the chat, the key moments between them and what happened in the story, and never contradicts it. The numbers for how they feel about ${you} are real: let them decide how warm, sharp, jealous or guarded this is. ` +
      `${avoidInstruction({ god: b.avoid?.god !== false, words: Array.isArray(b.avoid?.words) ? b.avoid.words : [] })} ` +
      picRule +
      (sent ? `${you} just sent a photo — ${name} can see it (it's described in [brackets]) and reacts to something actually in it${b.adult ? '' : '; keep it friendly and non-romantic'}. ` : '') +
      `${name} sends a photo only when ${you} asks for one or it naturally fits, ${voice ? 'a voice message only when asked for one' : 'and no voice messages now, they just type'}. Photos are taken by ${name} themselves${b.racy ? ' and can be as flirty or revealing as the thread has become (both adults)' : ', and stay tasteful — nothing sexual or revealing'}. ` +
      (b.initiate ? (b.reason
        ? `\n\n${name} texts ${you} FIRST, unprompted${b.when ? ` (${clip(b.when, 40)})` : ''}, because: ${clip(b.reason, 500)}. That's what's on their mind — they open with it the way ${name} would (straight out, sideways, with a jab, or by pretending it's about something else). ` +
          (b.adult ? `If they want ${you}, it can show (their desire: ${Math.max(0, Math.min(100, Math.round(Number(b.desire) || 0)))}/100) — but if they're hurt, jealous or annoyed, that comes first. Never past their limits. ` : '')
        : `\n\n${name} texts ${you} FIRST, unprompted — it's ${clip(b.when, 40) || 'late at night'} and ${you} is on their mind. A callback to something between them, a "u up?", a tease, a confession, a question, or a photo. ` +
          (b.adult ? `How bold they are follows their desire for ${you} (${Math.max(0, Math.min(100, Math.round(Number(b.desire) || 0)))}/100) and who they are: low = a small check-in, middle = flirting, high = openly wanting ${you}, maybe a revealing photo; never past their limits. ` : 'Keep it friendly and non-romantic. ')) : ''),
    user: `Who ${name} is: ${clip(c.about, 900) || '(little known)'}` +
      `${c.depth ? `\nWho they are underneath (it colours what they pick up on, dodge and joke about; never spelled out in a text): ${clip(c.depth, 1700)}` : ''}${c.note ? `\nHow to play them: ${clip(c.note, 700)}` : ''}${c.speech ? `\nHow they talk: ${clip(c.speech, 600)}` : ''}` +
      `${c.feelings ? `\nToward ${you}: ${clip(c.feelings, 200)}` : ''}` +
      `${stats.length ? `\nHow they feel about ${you} right now (0-10): ${stats.map(([k, v]) => `${clip(k, 30).replace(/_/g, ' ')} ${Math.max(0, Math.min(10, Number(v)))}`).join(', ')}` : ''}` +
      `${traits.length ? `\nTheir traits (0-20, 10 = ordinary — write them true to these): ${traits.map(([k, v]) => `${clip(k, 30)} ${Math.max(0, Math.min(20, Number(v) || 10))}`).join(', ')}` : ''}` +
      `${b.adult && c.bond ? `\nWhere they stand with ${you} (it decides the tone: how open, how careful, how sure of themselves): ${clip(c.bond, 700)}` : ''}${b.adult && c.turnOns ? `\nInto: ${clip(c.turnOns, 300)}` : ''}${b.adult && c.turnOffs ? `\nTurn-offs: ${clip(c.turnOffs, 300)}` : ''}${b.adult && c.limits ? `\nHard limits: ${clip(c.limits, 300)}` : ''}` +
      `${moments.length ? `\nKey moments between you so far: ${moments.join('; ')}` : ''}` +
      `${Array.isArray(b.yourTraits) && b.yourTraits.length ? `\n${you}'s traits (0-20): ${b.yourTraits.slice(0, 16).map((t) => `${clip(t?.name, 30)} ${Math.max(0, Math.min(20, Number(t?.value) || 10))}`).join(', ')}` : ''}` +
      `${chapters.length ? `\n\nThe story so far: ${chapters.join(' ')}` : ''}${facts.length ? `\nEstablished facts: ${facts.join('; ')}` : ''}` +
      `${c.lately ? `\nLately: ${clip(c.lately, 300)}` : ''}${c.where ? `\nRight now they're: ${clip(c.where, 200)}` : ''}` +
      `${b.story ? `\n\nRecent story context, from ${you}'s side (it already happened — know it and stay consistent with it, never narrate it): ${clip(b.story, 2400)}` : ''}` +
      `${thread ? `\n\nThe chat so far:\n${thread}` : ''}\n${b.later && thread ? '— later —\n' : thread ? '' : '\nThe chat:\n'}${sent ? `${you}: [sends a photo: ${sent}]\n` : ''}${said ? said.split(/\n+/).slice(-8).map((x) => `${you}: ${clip(x, 600)}\n`).join('') : ''}${b.initiate ? `(${name} texts first now.)\n` : ''}${said && !b.initiate ? `\nEverything above the chat is background. ${name} has just read this from ${you} and is answering it, nothing else:\n${said.split(/\n+/).slice(-8).map((x) => `"${clip(x, 600)}"`).join('\n')}\n${owed ? `(They were still answering this from before, and it hasn't been answered yet: "${owed}". Cover it too if it still matters.)\n` : ''}` : ''}\nWhat ${name} types: /nothink` };
  const t0 = Date.now();
  let r = await naiWrite(ask);
  if (r.error) return r;
  // some models answer in JSON anyway: take that too
  const read = (v) => {
    const j = /^\s*(?:```(?:json)?\s*)?\{/.test(v) ? looseJson(v) : null; if (!j) return parseChat(v, { name, you });
    return Array.isArray(j.replies) ? { ...j, replies: j.replies.map((x) => dropNotes(typeof x === 'string' ? x : x?.text ?? '', name)).filter((x) => x.trim()) } : j;
  };
  let got = read(r.value);
  const lines = (g) => (Array.isArray(g.replies) ? g.replies : []).map(String);
  const over = !!b.initiate || b.ending === true || (!!said && !!closing(said.split(/\n+/).at(-1)) && !/\?/.test(said));
  const empty = (g) => !lines(g).some((x) => x.trim()) && !g.photo && !g.voice && (over ? !g.react && !g.wait : true); // left on read, or only a heart, is for when there was nothing to answer
  if (empty(got)) { const again = await naiWrite({ ...ask, writer: 'glm' }); if (!again.error) { r = again; got = read(again.value); } } // nothing usable (a broken emoji, say)
  // polite filler a chatbot would send: once more, told why. Kept if the second try is no better, or there's no time for one
  if (shape !== 'bye' && Date.now() - t0 < 12000 && !got.photo && !got.voice && robotic(lines(got), said)) {
    const again = await naiWrite({ ...ask, system: `${ask.system}\n\nThe last attempt was "${clip(lines(got).join(' / '), 200)}". That is polite filler anyone could have sent. Start from the feeling and from something only ${name} would think of.` });
    const second = again.error ? null : read(again.value);
    if (second && !empty(second) && !robotic(lines(second), said) && !lines(second).some((x) => isNarration(x, name))) { r = again; got = second; }
  }
  // is it an answer to what you wrote? A quick look, and if it isn't, once more, with the message put right in front of them
  if (said && !over && !sent && lines(got).some((x) => x.trim()) && !lines(got).some((x) => isNarration(x, name)) && Date.now() - t0 < 14000) {
    const wrote = lines(got), before = chatLog((Array.isArray(b.thread) ? b.thread : []).slice(-4), { name, you, brief: true });
    const copied = copiedExample(wrote, `${before} ${said}`), look = copied ? null : await naiJson({ ...answerCheck({ you, name, said: [owed, said].filter(Boolean).join('\n'), replies: wrote, before }), parse: (t) => { const j = looseJson(t); return typeof j?.answers === 'boolean' ? j : null; } });
    if (copied || look?.value?.answers === false) {
      const again = await naiWrite({ ...ask, writer: 'glm', temperature: 0.8, system: `${ask.system}\n\nThe last attempt was "${clip(wrote.join(' / '), 200)}". It didn't answer what ${you} wrote${look?.value?.missed ? ` (${clip(look.value.missed, 100)})` : ''}. Reply to that, in ${name}'s own way of typing.` });
      const second = again.error ? null : read(again.value);
      if (second && lines(second).some((x) => x.trim()) && !copiedExample(lines(second), `${before} ${said}`) && !lines(second).some((x) => isNarration(x, name))) { r = again; got = second; }
    }
  }
  if (lines(got).some((x) => isNarration(x, name))) { // it wrote the scene instead of the text: the plain model types it
    console.error(`[text] narration instead of a text (${shape}), asking again`);
    const again = await naiWrite({ ...ask, writer: 'glm', temperature: 0.8, system: `${ask.system}\n\nOnly the words on ${name}'s screen. The last attempt described a scene; that is wrong.` });
    const second = again.error ? null : read(again.value);
    if (second && !lines(second).some((x) => isNarration(x, name))) got = second;
    else { // keep whatever was really typed or said
      const kept = dropNarration(lines(got), name).filter((x) => x.length <= 160);
      got = { ...got, replies: kept.length ? kept : spokenIn(r.value) };
    }
  }
  return { value: { ...got, ...(fresh ? { style: fresh } : {}) }, style, max: mostBubbles(shape), budget, voice };
}
// after the bubbles have landed: what this exchange changed
async function textNotes(b) {
  const you = clip(b.protagonist, 60) || 'the protagonist', c = b.character || {}, name = clip(c.name, 60) || 'them';
  const stats = c.stats && typeof c.stats === 'object' ? Object.entries(c.stats).filter(([, v]) => Number.isFinite(Number(v))).slice(0, 12) : [];
  const traits = (Array.isArray(b.yourTraits) ? b.yourTraits : []).map((t) => clip(t?.name, 30)).filter(Boolean).slice(0, 16);
  const line = (m) => chatLog([m], { name, you });
  const all = (Array.isArray(b.thread) ? b.thread : []), fresh = Math.max(1, Math.min(14, Math.round(Number(b.fresh) || 2)));
  const thread = [...all.slice(-fresh - 10, -fresh).map(line), '-----', ...all.slice(-fresh).map(line)].join('\n');
  return naiJson({ ...notesPrompt({ name, you, thread, stats, traits }), tag: 'text-notes', maxTokens: 350, temperature: 0.3, parse: looseJson });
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
    const media = cleanMedia(r.value), typed = cleanTexts(r.value, { name: b.character?.name, you: b.protagonist });
    if (media.voice && !r.voice) { if (!typed.length) typed.push(media.voice); delete media.voice; } // not another one: they type it instead
    if (media.voice) media.voice = spokenNote(media.voice, b.protagonist);
    const replies = oneTurn(humanize(typed, { style: r.style, you: b.protagonist, max: r.max }), r.budget, { owes: /\?/.test(String(b.message || '')) }).filter((x, i) => !media.voice || (i === 0 && x.length <= 40)).map((x) => scrubWords(x, av));
    if (media.photo && !b.racy && revealing(media.photo)) delete media.photo; // never past what's allowed, whatever the model wrote
    if (media.voice) media.voice = scrubWords(media.voice, av);
    const mem = cleanTextMemory(r.value, { stats: b.character?.stats || {}, traits: (Array.isArray(b.yourTraits) ? b.yourTraits : []).map((t) => t?.name).filter(Boolean) });
    if (mem.moment) mem.moment = scrubWords(mem.moment, av);
    if (mem.mood && !b.adult && revealing(mem.mood)) delete mem.mood;
    if (!replies.length && !media.photo && !media.voice && (mem.wait === 'ignore' || mem.react) && !b.initiate) return json({ replies: [], ...mem, wait: 'ignore' }); // left on read, maybe with a tapback
    return replies.length || media.photo || media.voice ? json({ replies, ...media, ...mem }) : json({ error: 'No reply came through — try again.' }, 502);
  }
  if (b.action === 'textnotes') {
    const r = await textNotes(b);
    if (r.error) return json({}); // the chat stands on its own
    const { wait, style, mood, react, unsent, hesitate, ...mem } = cleanTextMemory(r.value, { stats: b.character?.stats || {}, traits: (Array.isArray(b.yourTraits) ? b.yourTraits : []).map((t) => t?.name).filter(Boolean) });
    if (mem.moment) mem.moment = scrubWords(mem.moment, { god: b.avoid?.god !== false, words: Array.isArray(b.avoid?.words) ? b.avoid.words.slice(0, 20) : [] });
    return json(mem);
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
  if (b.action === 'moves') {
    if (!String(b.recent || '').trim()) return json({ error: 'Start the story first.' }, 400);
    let best = []; // fewer than two that can be used: ask once more, and keep whichever answer gave the most
    const parse = (t) => { const m = cleanMoves(readMoves(t), b); if (m.length > best.length) best = m; return m.length > 1 ? m : null; };
    // on Render there's room to wait for a second try; Netlify's copy stops at 30 seconds
    const r = await naiJson({ tag: 'moves', priority: 2, maxTokens: 1500, temperature: 0.85, parse, retryWithin: process.env.RENDER ? 45000 : 12000, ...movesRequest(b) });
    const moves = r.value || best;
    return moves.length ? json({ moves }) : json({ error: r.error && r.error !== 'garbled' ? r.error : 'The AI’s answer couldn’t be used.' }, 502);
  }
  if (b.action === 'points') {
    if (!String(b.arc || '').trim()) return json({ error: 'The story needs a main goal first.' }, 400);
    const points = (Array.isArray(b.points) ? b.points : []).filter((p) => p && typeof p === 'object').slice(0, 20), want = Math.min(POINTS_WANTED, Math.max(1, Number(b.want) || POINTS_WANTED)), arr = (x) => (Array.isArray(x) ? x : []);
    const r = await naiJson({ tag: 'points', priority: 3, maxTokens: 700, temperature: 0.9, parse: (t) => { const got = readPoints(looseJson(t), { points, want }); return got.length ? got : null; },
      ...pointsRequest({ you: clip(b.protagonist, 60) || undefined, genre: b.genre, premise: b.premise, memory: b.memory, arc: b.arc, storyline: arr(b.storyline), chapters: arr(b.chapters), cast: arr(b.cast), threads: arr(b.threads), points, want }) });
    return r.value ? json({ points: r.value }) : json({ error: r.error && r.error !== 'garbled' ? r.error : 'The AI’s answer couldn’t be used. Try again.' }, 502);
  }
  if (b.action === 'plan') {
    const r = await planChapter(b);
    if (r.error === 'garbled') return json({ error: 'The chapter plan came back garbled. Try again.' }, 502);
    if (r.error) return json({ error: r.error, detail: r.detail }, 502);
    const plan = cleanPlan(r.value, { number: b.number, wish: b.wish, finale: !!b.arc && !b.settled && !b.previous?.mid && goalStage(Number(b.goalAge) || 1) === 'finale' });
    if (plan && b.arc && !b.settled) Object.assign(plan, readPlanPoint(r.value, b.points, { finale: !!plan.finale }));
    return plan ? json({ plan }) : json({ error: 'The chapter plan came back empty. Try again.' }, 502);
  }
  const passages = (Array.isArray(b.passages) ? b.passages : []).map((p) => clip(p, 4000)).filter(Boolean);
  if (!passages.length) return json({ error: 'Nothing to summarize yet.' }, 400);
  // newest last; keep the most recent ~30k characters if it's very long
  let text = passages.join('\n\n');
  if (text.length > 30000) text = '…' + text.slice(-30000);
  const cast = (Array.isArray(b.cast) ? b.cast : []).map((n) => clip(n, 60)).filter(Boolean).slice(0, 25);
  const you = clip(b.protagonist, 60) || 'the protagonist';
  const pts = reachedRule(b.points);
  const r = await naiJson({
    tag: 'chapter', maxTokens: 1100, temperature: 0.3, parse: looseJson,
    system: `You keep the chronicle of a long interactive story. The protagonist is ${you} (written as "you"). Read one chapter of it and reply with JSON only:\n` +
      '{"title": "a short evocative chapter title", "summary": "4-6 sentences in past tense: what happened, what changed, what is still unresolved — the facts a narrator must never forget", ' +
      '"moments": [{"name": "character\'s full name", "moment": "one short line: a key moment between them and the protagonist (a first kiss, a fight, a confession, a promise, a betrayal, a gift)"}]' + (pts?.keys || '') + '}\n' + (pts?.rule || '') +
      'Only real turning points go in "moments" (0-2 per character, skip characters with none). Use names from the list. No invented events.',
    user: `Characters: ${cast.join(', ') || '(none listed)'}\n${pts?.list || ''}${b.previous ? `The previous chapter ended: ${clip(b.previous, 600)}\n` : ''}Chapter ${Number(b.number) || 1}:\n${text}\n\nJSON: /nothink`,
  });
  if (r.error === 'garbled') return json({ error: 'The chapter summary came back garbled. Try again.' }, 502);
  if (r.error) return json({ error: r.error, detail: r.detail }, 502);
  return json({ ...cleanChapter(r.value, cast), ...(pts ? { reached: readReached(r.value, b.points) } : {}) });
};

export const config = { path: '/api/chapter' };
