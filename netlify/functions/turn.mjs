// POST /api/turn — streams the next passage of the story from NovelAI.
// modes: begin | act (player input) | continue | roll (resolve a roll the narrator asked for)
// Server-side dice; rolls are HMAC-signed so a retry can reuse the same result but can't be faked.
// Plaintext only passes through memory here (NovelAI must read it); nothing is logged or stored.
import { boxTags, dropTags, newTextAt, countWords } from '../../public/tags.js';
import { varietyInstruction } from '../lib/variety.mjs';
import { romanceNote } from '../lib/romance.mjs';
import { PACES } from '../../public/romance.js';
import { env, json, verifyUser, rollSecret, naiHeaders, naiChat, replyText, writerModel, trackerModel, writerRefused, restWriter } from '../lib/common.mjs';
import { readScene, maskQuotes } from '../lib/scene.mjs';
import { namelessTags, speakerOf, putNames, whoSaid, readWho } from '../../public/speakers.js';
import { scrubWords, avoidInstruction } from '../../public/wordfilter.js';
import { resolveRoll, signRoll, verifyRoll, maybeEvent, storyEvent, RANDOM_EVENT_CHANCE, buildSystem, instructionFor, playersMove, buildMessages, chapterGuide, sceneGuide,
  parseSegment, keywordChanges, pickTrait, talkDifficulty, d, involvedCharacters, sanitizeJudgement, fallbackChanges,
  judgeMessages, ledgerMessages, sanitizeLedger, optionsMessages, findTrait, actingCharacters, sceneCast, castMoves, resolveCast, presenceMessages, presenceNeeded, sanitizePresence, sceneStartCast, HEAT, PACE, momentInstruction, inferAge, momentEvent, intimateDifficulty, isAdult, STYLES, bonusEvent, easterEgg, BONUS_CHANCE, dreamInstruction, initiativeEvent , continuityMessages, applyFixes } from '../lib/game.mjs';

// Cut a passage back to its last complete sentence (and drop a half-written [[tag]]).
export function trimToSentence(text) {
  let t = String(text || '').replace(/\[\[[^\]]*$/, '').trimEnd();
  const m = [...t.matchAll(/[.!?…]["”’)*_]*(?=\s|$)/g)].pop();
  if (m && m.index + m[0].length > t.length * 0.5) t = t.slice(0, m.index + m[0].length);
  return t;
}

export default async (req) => {
  const T0 = Date.now();
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  if (!env('NOVELAI_API_KEY')) return json({ error: 'NOVELAI_API_KEY is not set on the server.' }, 500);
  const user = await verifyUser(req);
  if (!user?.id) return json({ error: user?.blocked ? 'This account isn’t allowed to use this storyteller.' : 'Not signed in' }, user?.blocked ? 403 : 401);

  let b;
  try { b = await req.json(); } catch { return json({ error: 'Bad JSON' }, 400); }
  const { mode = 'act', input = '', request, fixedRoll, talkTo } = b;
  // whatever arrives, the shapes below are guaranteed (a bad field never crashes a turn)
  const arr = (x) => (Array.isArray(x) ? x : []);
  const character = b.character && typeof b.character === 'object' ? b.character : {};
  const traits = arr(b.traits).filter((t) => t && typeof t === 'object' && typeof t.name === 'string' && t.name.trim())
    .map((t) => ({ ...t, value: Number.isFinite(Number(t.value)) ? Number(t.value) : 10, keywords: arr(t.keywords).map(String) }));
  const lore = arr(b.lore).filter((l) => l && typeof l === 'object');
  const history = arr(b.history).filter((h) => h && typeof h === 'object' && (typeof h.text === 'string' || typeof h.text === 'number'))
    .map((h) => ({ ...h, role: h.role === 'user' || h.role === 'player' ? h.role : 'assistant', text: String(h.text) }));
  const authorsNote = typeof b.authorsNote === 'string' ? b.authorsNote : '';
  const facts = arr(b.facts).map((f) => String(f).trim().slice(0, 200)).filter(Boolean).slice(0, 25);
  // surprises and bonus events only at natural breaks (Continue, a scene change, a quiet moment) — never mid-conversation
  const naturalBreak = mode === 'continue' || b.naturalBreak === true;
  const sceneState = b.sceneState && typeof b.sceneState === 'object' ? b.sceneState : null;
  // the chapter plan's events still to happen, for the bookkeeper to tick off
  const planBeats = mode !== 'dream' && b.chapterPlan && Array.isArray(b.chapterPlan.beats) && b.chapterPlan.beats.length
    ? { pending: b.chapterPlan.beats.slice(0, 6).map((x, i) => ({ i, text: String(x?.text || ''), done: !!x?.done })).filter((x) => !x.done && x.text), climax: String(b.chapterPlan.climax || '') } : null;
  // the whole cast (names + who's in the scene), for spotting entrances, exits and new characters
  const cast = (Array.isArray(b.cast) ? b.cast : []).slice(0, 80).map((c) => ({ name: String(c.name || '').slice(0, 80), present: !!c.present,
    sex: ['f', 'm', 'n'].includes(c.sex) ? c.sex : undefined,
    keys: (Array.isArray(c.keys) ? c.keys : []).slice(0, 6).map((k) => String(k).slice(0, 40)).filter(Boolean),
    ...(c.outfit ? { outfit: String(c.outfit).slice(0, 160) } : {}) })).filter((c) => c.name);
  const trackCast = b.trackCast !== false;
  // talking to someone who isn't with you: the narrator must not just conjure them up
  const talkAway = !!talkTo && arr(b.cast).some((c) => String(c?.name || '').toLowerCase() === String(talkTo).toLowerCase() && !c.present);
  const surpriseChance = Math.max(0, Math.min(60, Number(b.surpriseChance ?? 20) || 0)); // % of Do/Talk actions
  if (!['begin', 'act', 'continue', 'roll', 'dream'].includes(mode)) return json({ error: 'Bad mode' }, 400);
  // romance & heat: only adults count (the server checks ages itself)
  // the protagonist's age: romance is off entirely if they're under 18
  const youAge = Number(b.character?.age) || null;
  if (b.character && youAge) b.character.age = youAge;
  const spice = b.spice && HEAT.includes(b.spice.heat) && !(youAge && youAge < 18) ? { heat: b.spice.heat, protagonistAge: youAge } : null;
  for (const l of lore) {
    if (!l) continue;
    if (l.age != null && l.age !== '') l.age = Number(l.age) || null;
    else if (l.npc) l.age = inferAge(`${l.text || ''} ${l.appearance || ''}`); // "21-year-old…" in their description
  }
  const pace = PACE[b.pace] ? b.pace : null;
  // an intimate moment in progress (adults only — checked against their ages)
  const momentOn = !!(spice && spice.heat !== 'fade' && b.moment && Array.isArray(b.moment.with));
  const partners = momentOn ? b.moment.with.map((n) => lore.find((l) => l.npc && l.npc.toLowerCase() === String(n).toLowerCase())).filter((l) => l && isAdult(l)) : [];
  // 🌡️ desire at its peak: this character makes a move (adults only, spicy on)
  const mover = spice && b.makeMove ? lore.find((l) => l.npc && l.npc.toLowerCase() === String(b.makeMove).toLowerCase() && isAdult(l)) : null;
  // 👑 in the moment: a partner takes the lead
  const leader = momentOn && b.moment?.lead ? partners.find((l) => l.npc.toLowerCase() === String(b.moment.lead).toLowerCase()) : null;
  // 💞 each romance at its own pace: only people confirmed as adults, only when romance is on
  const adultNamed = (n) => lore.find((l) => l?.npc && l.npc.toLowerCase() === String(n || '').toLowerCase() && isAdult(l));
  const romances = spice && spice.heat !== 'fade' && mode !== 'dream' ? (Array.isArray(b.romance) ? b.romance : []).filter((r) => r && PACES[r.pace] && adultNamed(r.name)).slice(0, 4) : [];
  for (const r of romances) adultNamed(r.name).pace = r.pace;
  if (mode === 'act' && !String(input).trim()) return json({ error: 'Write an action first' }, 400);

  const secret = rollSecret();
  let roll = null, sig = null, event = null, eventDetail = null, reward = null;
  if (mode === 'roll') {
    if (fixedRoll && verifyRoll(fixedRoll.roll, fixedRoll.sig, secret)) ({ roll, sig } = fixedRoll); // retry: same dice
    else { roll = resolveRoll({ request, traits, luck: b.luck ? 2 : 0 }); sig = signRoll(roll, secret); }
  } else if (mode !== 'begin' && mode !== 'dream') {
    const egg = !('event' in b) && mode === 'act' ? easterEgg(input) : null; // a hidden phrase always wins
    if (egg) ({ label: event, detail: eventDetail } = egg);
    else if ('event' in b) { event = b.event ? String(b.event).slice(0, 200) : null; eventDetail = b.eventDetail ? String(b.eventDetail).slice(0, 600) : null; } // retries keep their event
    else if (partners.length && !pace && !['afterglow', 'end', 'fade'].includes(b.moment.step) && d(100) <= Math.max(0, Math.min(60, Number(b.moment.surprise ?? 25)))) {
      const ev = momentEvent({ partners, cast, stage: b.moment.stage, used: arr(b.moment.used).map(String).slice(-12) }); // something happens in the moment
      if (ev) ({ label: event, detail: eventDetail } = ev);
    } else if (naturalBreak && !pace && d(100) <= Number(env('EVENT_CHANCE', String(RANDOM_EVENT_CHANCE)))) {
      const ev = storyEvent({ cast, lore, plan: b.chapterPlan && typeof b.chapterPlan === 'object' ? b.chapterPlan : null }); // a surprise that grows out of this story (and this chapter)
      if (ev) ({ label: event, detail: eventDetail } = ev);
    }
    // a character with a spark takes the initiative
    if (!('event' in b) && !event && spice && spice.heat !== 'fade' && !pace && d(100) <= Math.max(0, Math.min(50, Number(b.initiativeChance) || 0))) {
      const cand = (Array.isArray(b.initiative) ? b.initiative : []).slice(0, 12).map((c) => ({ name: String(c.name || '').slice(0, 80), present: !!c.present,
        age: lore.find((l) => l.npc === c.name)?.age ?? c.age, pace: PACES[c.pace] ? c.pace : undefined }));
      event = initiativeEvent(cand);
    }
    // easter eggs (a hidden phrase, a special day) and, now and then, a small bonus
    const atClimax = Array.isArray(b.chapterPlan?.beats) && b.chapterPlan.beats.length && b.chapterPlan.beats.every((x) => x?.done);
    if (!('event' in b) && !event && !b.resume && !partners.length && !atClimax && naturalBreak) {
      if (d(100) <= Number(env('BONUS_CHANCE', String(BONUS_CHANCE)))) {
        const bonus = bonusEvent({ traits, cast });
        if (bonus) { ({ label: event, detail: eventDetail } = bonus); reward = bonus.reward; }
      }
    }
    if (mode === 'act') {
      if (fixedRoll && verifyRoll(fixedRoll.roll, fixedRoll.sig, secret)) ({ roll, sig } = fixedRoll); // retry keeps its dice
      else if (partners.length && b.moment.dice !== false && !b.noSurprise && d(100) <= Number(env('MOMENT_ROLL_CHANCE', '60'))) {
        // in an intimate moment: the partner's reaction to your move is up to the dice
        const p = partners.find((x) => new RegExp(`\\b${x.npc.split(/\s+/)[0]}\\b`, 'i').test(input)) || partners[0];
        const trait = pickTrait(input, traits, { talk: !!talkTo, intimate: true });
        roll = resolveRoll({ traits, luck: b.luck ? 2 : 0, request: { trait: trait?.name, difficulty: intimateDifficulty(p, input), reason: String(input).replace(/^>\s*/, '').slice(0, 200) } });
        roll.surprise = true; roll.intimate = true;
        sig = signRoll(roll, secret);
      } else if (!b.noSurprise && d(100) <= surpriseChance) {
        // Surprise roll: the dice decide this Do/Talk action straight away.
        const talk = !!talkTo;
        const trait = pickTrait(input, traits, { talk });
        const npc = talk ? lore.find((l) => l.npc && l.npc.toLowerCase() === String(talkTo).toLowerCase()) : null;
        roll = resolveRoll({ traits, luck: b.luck ? 2 : 0, request: {
          trait: trait?.name, difficulty: talk ? talkDifficulty(npc?.stats) : 'normal',
          reason: String(input).replace(/^>\s*/, '').slice(0, 200) } });
        roll.surprise = true;
        sig = signRoll(roll, secret);
      }
    }
  }

  const avoid = { god: b.avoid?.god !== false, words: arr(b.avoid?.words).map((w) => String(w).slice(0, 40)).slice(0, 20) };
  const system = [buildSystem({ character, traits, lore, spice, facts }), avoidInstruction(avoid)].filter(Boolean).join('\n\n');
  const introduce = Array.isArray(b.introduce) ? b.introduce.map(String) : [];
  // every Do/Talk/roll that involves a character changes the protagonist AND that character
  const involved = mode === 'act' ? involvedCharacters(input, talkTo, lore)
    : mode === 'roll' ? involvedCharacters(`${roll?.reason || ''}`, null, lore) : [];
  // passage length (Settings): words to aim for, and enough room for them plus the end-of-passage tags
  // phone-friendly paragraphs: same amount of story, more breaks
  const SHORT_PARAS = 'Paragraphs: short, like a light novel read on a phone — usually 2-3 sentences each, never more than 4, with a blank line between them. Start a new paragraph every time a different person speaks, and whenever the focus shifts. Now and then give a single striking line its own paragraph for impact, but don\'t make every paragraph one sentence.';
  const LENGTHS = { short: ['1-2 paragraphs (about 150 words)', 800, 150], medium: ['3-4 paragraphs (about 300 words)', 1400, 300], long: ['5-7 paragraphs (about 550 words)', 2200, 550] };
  const length = LENGTHS[b.length] ? b.length : 'medium';
  const maxTokens = Number(env('NOVELAI_MAX_TOKENS', '0')) || LENGTHS[length][1];
  const resumeOf = b.resume ? String(b.resume).slice(-1500) : '';
  const instruction = mode === 'dream' ? dreamInstruction(b.dreamOf ? String(b.dreamOf).slice(0, 80) : '')
    : instructionFor({ mode, input, roll, event: eventDetail || event, talkTo, talkAway, introduce, involved }) + (pace ? `\n\n${PACE[pace]}` : '')
      + (momentOn ? `\n\n${momentInstruction({ ...b.moment, roll: roll && (partners.length ? roll.outcome : null) }, lore)}`.trimEnd() : '')
      + (romances.length || (spice && spice.heat !== 'fade' && (partners.length || mover)) ? `\n\n${romanceNote(romances, { moment: partners.length > 0, charged: !!mover, scenes: arr(b.pastScenes).filter((s) => adultNamed(s?.name)) })}`.trimEnd() : '')
      + (mover ? `\n\n${mover.npc}'s desire for the protagonist has hit its peak — they can't hold back any longer. In this passage ${mover.npc} makes a move, in their own style (how dominant they are, what they're into): a bold kiss, pulling the protagonist close, a whispered invitation, a hand that lingers. Make it charged and specific — then stop and leave the protagonist room to answer: welcome it, slow it down, or turn it down (a "no" is respected).` : '')
      + (leader ? `\n\n${leader.npc} takes the lead now: THEY decide what happens next and guide the protagonist — what they want, how they want it, at their pace, true to their dominance and turn-ons (never past their or the protagonist's limits). Show their confidence (or nervous boldness) in what they say and do, and check in naturally.` : '')
      + (mode === 'dream' ? '' : b.paragraphs === 'short'
        ? `\n\nLength: about ${LENGTHS[length][2]} words. ${SHORT_PARAS}`
        : `\n\nLength: ${LENGTHS[length][0]}.`)
      + (STYLES[b.style] && !(b.style === 'steamy' && !spice) ? `\n\n${STYLES[b.style]}` : '')
      + (b.variety === false ? '' : `\n\n${varietyInstruction(history.filter((h) => h.role === 'assistant').map((h) => String(h.text || '')).slice(-6),
        { names: [b.character?.name, ...lore.map((l) => l.npc).filter(Boolean)].filter(Boolean) })}`)
      + (resumeOf ? `\n\nThe previous passage ran out of room and stopped here: "…${resumeOf.slice(-300)}". Carry on seamlessly from exactly that point — same scene, same moment, no recap and no repeated lines. Wrap it up in at most 1-2 short paragraphs and stop as soon as it's the protagonist's turn to act. Don't start anything new.` : playersMove({ mode, input, talkTo }));
  const { messages, trimmed } = buildMessages({
    system, history, authorsNote, castNote: typeof b.castNote === 'string' ? b.castNote.slice(0, 7500) : '',
    scene: mode === 'dream' ? '' : sceneGuide(sceneState, { cast, protagonist: character.name, heroOutfit: String(character.outfit || '') }).slice(0, 3000), plan: mode === 'dream' ? '' : chapterGuide(b.chapterPlan), instruction,
    budget: Number(env('NOVELAI_CONTEXT_TOKENS', '26000')), reserve: maxTokens,
  });

  // If the player presses Stop, the browser drops the connection; stop paying for tokens upstream too.
  const upstream = new AbortController();
  req.signal?.addEventListener?.('abort', () => upstream.abort());
  // Bookkeeping calls get a deadline so the passage always finishes inside the function's time limit
  // (when one runs out, the rule-based reading of the text still decides who's in the scene).
  const deadline = (ms) => {
    const left = Math.max(400, Math.min(ms, T0 + Number(env('TURN_BUDGET_MS', '25000')) - Date.now()));
    return typeof AbortSignal.any === 'function' ? AbortSignal.any([upstream.signal, AbortSignal.timeout(left)]) : upstream.signal;
  };
  // light penalties on repeated words keep the prose from looping (only light: a name is a repeated word too, and at 0.3 it
  // started leaving them out: “Where were you?” demanded.); if NovelAI ever refuses them, ask again without
  let writer = writerModel(b.writer), writerNote = null;
  const narrate = (penalties) => naiChat({
    method: 'POST', signal: upstream.signal,
    headers: naiHeaders(),
    body: JSON.stringify({
      model: writer,
      messages, stream: true, max_tokens: maxTokens,
      temperature: Number(env('NOVELAI_TEMPERATURE', '0.8')), top_p: 0.95,
      ...(penalties ? { frequency_penalty: Number(env('NOVELAI_FREQ_PENALTY', '0.12')), presence_penalty: Number(env('NOVELAI_PRESENCE_PENALTY', '0.15')) } : {}),
    }),
  }, { priority: 3, tag: 'narrate' });
  let ai = await narrate(true);
  if (ai.status === 400 || ai.status === 422) ai = await narrate(false);
  if (!ai.ok && writer !== trackerModel() && writerRefused(ai.status)) { // Xialong isn't available on this account: GLM tells the story instead
    writerNote = `NovelAI refused Xialong (${ai.status}) — GLM-4.6 wrote this passage. Xialong needs an Opus plan.`;
    await ai.text().catch(() => ''); restWriter(); writer = trackerModel();
    ai = await narrate(true);
    if (ai.status === 400 || ai.status === 422) ai = await narrate(false);
  }
  if (!ai.ok || !ai.body) {
    const detail = (await ai.text()).slice(0, 400);
    return json({ error: `NovelAI error ${ai.status}`, detail }, 502);
  }

  const enc = new TextEncoder();
  const stream = new ReadableStream({
    cancel() { upstream.abort(); },
    async start(controller) {
      const send = (obj) => { try { controller.enqueue(enc.encode(`data: ${JSON.stringify(obj)}\n\n`)); } catch { upstream.abort(); } };
      send({ type: 'start', writer, ...(writerNote ? { writerNote } : {}), roll, sig, event, eventDetail, trimmed, ...(reward ? { reward } : {}) });
      let full = '', buf = '', finish = null, cutByTime = false, enough = false, seenAt = 0;
      // It should stop by itself; when it doesn't, it's stopped: at a paragraph break well past the length asked for, or as soon
      // as it has finished the passage and begun a new text. The notes at the end are always let through.
      const target = resumeOf ? 130 : LENGTHS[length][2];
      const isEnough = () => {
        if (full.length - seenAt < 40) return false; seenAt = full.length;
        const at = newTextAt(full, target * 0.45);
        if (at >= 0) return countWords(dropTags(full.slice(at))) > 25;
        if (/\[\[[^\n]*$|\[\[[\s\S]*\]\]\s*$|(?:^|\n)[\s*[]*(?:ROLL|OPTIONS|TRAITS|NPC|SCENE|CAST|OUTFIT|MOMENT|ACTIONS)\b[^\n]*$/.test(full)) return false;
        const n = countWords(dropTags(full));
        return n > target * 1.9 || (n > target * 1.45 && /\n\s*\S{0,12}$/.test(full));
      };
      const dec = new TextDecoder();
      const reader = ai.body.getReader();
      // Netlify stops a request at ~30 s: stop writing in time to save the passage (the app continues it in a new request)
      const narrLeft = Number(env('NARRATION_BUDGET_MS', '18000')) - (Date.now() - T0);
      const timer = setTimeout(() => { cutByTime = true; try { reader.cancel(); } catch {} }, Math.max(6000, narrLeft));
      try {
        for (;;) {
          const { value, done } = await reader.read().catch((e) => { if (cutByTime) return { done: true }; throw e; });
          if (done) break;
          buf += dec.decode(value, { stream: true });
          let i;
          while ((i = buf.indexOf('\n')) >= 0) {
            const line = buf.slice(0, i).trim();
            buf = buf.slice(i + 1);
            if (!line.startsWith('data:')) continue;
            const data = line.slice(5).trim();
            if (data === '[DONE]') continue;
            try {
              const j = JSON.parse(data);
              const c = j.choices?.[0];
              const t = c?.delta?.content ?? c?.text ?? '';
              if (c?.finish_reason) finish = c.finish_reason;
              if (t && !enough) { full += t; send({ type: 'text', t }); if (isEnough()) enough = true; }
            } catch { /* ignore keep-alives */ }
          }
          if (enough) { try { await reader.cancel(); } catch {} break; }
        }
        clearTimeout(timer); // (the narration stream was already closed; the bookkeeping below still runs)
        // ran out of room or time mid-way: keep it to the last complete sentence and let the app carry on
        // only carry on when it stopped clearly short of the length asked for (not when it's long enough already),
        // and never chain a continuation onto a continuation
        { const at = newTextAt(full, target * 0.45); // what came after the end was the start of something else; only its notes count
          if (at >= 0) full = `${full.slice(0, at)}\n${(boxTags(full.slice(at)).match(/\[\[[^\]]*\]\]/g) || []).join('\n')}`; else if (enough) full = trimToSentence(full); }
        full = boxTags(full);
        const words = full.replace(/\[\[[^\]]*\]\]?/g, '').split(/\s+/).filter(Boolean).length;
        const cut = (cutByTime || finish === 'length') && !resumeOf && words < LENGTHS[length][2] * 0.8;
        if (cutByTime || finish === 'length') full = trimToSentence(full);
        const seg = parseSegment(full, traits, lore);
        // an empty reply (it happens now and then) must not become a blank passage: say so, nothing is saved, retry works
        if (!seg.narrative.trim() && !seg.rollRequest) {
          send({ type: 'error', error: 'The narrator came back empty this time. Tap Retry — nothing was saved or used up.', empty: true });
          try { controller.close(); } catch {}
          return;
        }
        // the narrator's own [[TRAIT]] lines first; then the judge; keywords only as a last resort
        let traitChanges = mode === 'act' || mode === 'roll' ? { ...seg.traitChanges } : {};
        const reacts = mode === 'act' || mode === 'roll' || mode === 'continue'; // moments that can change how people feel
        const npcChanges = reacts ? { ...seg.npcChanges } : {};
        let npcTraitChanges = {};
        let source = 'narrator';
        // Everyone the action touched: who you addressed or named, plus anyone in the scene who reacts in the passage.
        // Everyone in the scene the passage shows reacting — even when you only said "her" or "him", or just tapped Continue.
        const reacted = reacts ? involvedCharacters(seg.narrative, null, lore.filter((l) => l.present || involved.includes(l.npc))) : [];
        const alone = lore.filter((l) => l.npc && l.present);
        const pronounOnly = mode === 'act' && !involved.length && alone.length === 1 && /\b(her|him|them|she|he|they)\b/i.test(input) ? [alone[0].npc] : [];
        const affected = [...new Set([...involved, ...pronounOnly, ...partners.map((p) => p.npc), ...reacted])].slice(0, 6);
        // your traits are judged after every action or roll — not only when someone else is involved
        const needTrait = () => (mode === 'act' || mode === 'roll') && traits.length > 0 && !seg.rollRequest && !Object.keys(traitChanges).length;
        const needNpc = () => (affected.length && !seg.rollRequest
          ? affected.filter((n) => lore.find((l) => l.npc === n)?.stats && !Object.keys(npcChanges[n] || {}).length) : []);
        let castUpdate = { entered: [], left: [], fresh: [] };
        // When the narrator opens a new scene, arrivals/exits are judged from who was there when it STARTED
        // (so someone who walks in halfway through still counts).
        const baseCast = seg.scene ? sceneStartCast(cast, seg.scene.present, character.name) : cast;
        // presence check runs alongside the bookkeeper, every passage
        const actionText = mode === 'roll' ? (b.approach || roll?.reason || '') : mode === 'act' ? input : '';
        if (mode === 'dream') {
          send({ type: 'done', narrative: seg.narrative, rollRequest: null, traitChanges: {}, npcChanges: {}, involved: [], source: 'dream', cast: { entered: [], left: [], fresh: [] }, scene: null, dream: true });
          try { controller.close(); } catch {}
          return;
        }
        const judging = needTrait() || needNpc().length;
        const ledgerP = (trackCast && seg.narrative) || judging ? naiChat({
          method: 'POST', headers: naiHeaders(), signal: deadline(25000),
          body: JSON.stringify({ model: trackerModel(), max_tokens: 900, temperature: 0.3,
            messages: trackCast
              ? ledgerMessages({ protagonist: character.name, heroOutfit: String(character.outfit || '').slice(0, 160), beats: planBeats, state: mode === 'dream' ? null : sceneState || {}, surprise: event && !/^\p{Extended_Pictographic}/u.test(event) ? event : '', cast, passage: seg.narrative, action: mode === 'roll' ? roll?.reason : input, judge: judging ? { traits: needTrait() ? traits : [], lore, names: needNpc(), optional: mode === 'continue' } : null })
              : judgeMessages({ input: mode === 'roll' ? roll?.reason : input, narrative: seg.narrative, roll, traits, lore, names: needNpc() }) }),
        }, { priority: 2, tag: 'ledger' }).catch((e) => ({ ok: false, error: e })) : null;
        const continuityP = b.continuity !== false && seg.narrative && ['act', 'continue', 'roll'].includes(mode) ? (async () => {
          try {
            const r = await naiChat({ method: 'POST', headers: naiHeaders(), signal: deadline(22000),
              body: JSON.stringify({ model: trackerModel(), max_tokens: 700, temperature: 0.1,
                messages: continuityMessages({ passage: seg.narrative, facts, memory: String(character.memory || ''), state: sceneState, protagonist: character.name,
                  here: baseCast.filter((c) => c.present).map((c) => c.name), away: baseCast.filter((c) => !c.present).map((c) => c.name),
                  previous: [...history].reverse().find((h) => h.role === 'assistant')?.text || '' }) }) }, { priority: 2, tag: 'continuity' });
            if (!r.ok) return null;
            const m = replyText(await r.json()).replace(/<think>[\s\S]*?<\/think>/gi, '').match(/\{[\s\S]*\}/);
            return m ? JSON.parse(m[0]) : null;
          } catch { return null; }
        })() : null;
        const presenceP = trackCast && seg.narrative && baseCast.length
          && presenceNeeded({ cast: baseCast, passage: seg.narrative, action: actionText, scene: seg.scene, marks: seg.castMarks }) ? (async () => {
          try {
            const r = await naiChat({
              method: 'POST', headers: naiHeaders(), signal: deadline(25000),
              body: JSON.stringify({ model: trackerModel(), max_tokens: 1200, temperature: 0.1,
                messages: presenceMessages({ protagonist: character.name, cast: baseCast, passage: seg.narrative, action: actionText,
                  recent: history.slice(-3).map((h) => String(h.text || '')).filter(Boolean) }) }),
            }, { priority: 2, tag: 'presence' });
            if (!r.ok) return null;
            const raw = replyText(await r.json());
            const m = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').match(/\{[\s\S]*\}/);
            return m ? sanitizePresence(JSON.parse(m[0]), { cast: baseCast, passage: seg.narrative, action: actionText }) : null;
          } catch { return null; }
        })() : null;
        // One bookkeeping call after the passage: cast changes, new characters, and any missing interaction changes.
        if (ledgerP) {
          send({ type: 'judging', what: judging ? 'changes' : 'cast' });
          try {
            const r = await ledgerP;
            if (r.ok) {
              const raw = replyText(await r.json());
              const m = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').match(/\{[\s\S]*\}/);
              const parsed = m ? JSON.parse(m[0]) : {};
              if (trackCast) castUpdate = sanitizeLedger(parsed, { cast, protagonist: character.name });
              if (judging) {
                const jd = sanitizeJudgement(parsed, traits, lore, needNpc());
                if (needTrait()) traitChanges = { ...traitChanges, ...jd.traitChanges };
                for (const [n, st] of Object.entries(jd.npcChanges)) if (!Object.keys(npcChanges[n] || {}).length) npcChanges[n] = st;
                if (jd.npcTraitChanges) npcTraitChanges = jd.npcTraitChanges;
                source = 'judge';
              }
            }
          } catch { /* ran out of time or garbled: keep going with what we have (the rules below fill in) */ }
          if (trackCast) {
            // combine: the narrator's [[CAST]] line, the order of arrivals/exits in the text, the bookkeeper's list
            const check = await presenceP; // null if it failed or ran out of time
            const r = resolveCast({ cast: baseCast, marks: seg.castMarks, check, scene: readScene(seg.narrative, baseCast),
              ledger: castUpdate, passage: seg.narrative, action: actionText });
            castUpdate = { ...castUpdate, entered: r.entered, left: r.left };
          }
          if (needTrait() && mode === 'act') traitChanges = keywordChanges(input, traits, traitChanges);
          if (needTrait() || needNpc().length) {
            const fb = fallbackChanges({ input, roll, talkTo, traits, lore, needTrait: !!needTrait(), needNpc: mode === 'continue' ? [] : needNpc() });
            traitChanges = { ...fb.traitChanges, ...traitChanges };
            for (const [n, st] of Object.entries(fb.npcChanges)) if (!Object.keys(npcChanges[n] || {}).length) npcChanges[n] = st;
            source = 'rule';
          }
        }
        if (!trackCast && (seg.castMarks.enter.length || seg.castMarks.exit.length)) {
          const r = resolveCast({ cast: baseCast, marks: seg.castMarks });
          castUpdate = { ...castUpdate, entered: r.entered, left: r.left };
        }
        delete castUpdate.here;
        // Scene change (from the narrator's [[SCENE]] line, or the bookkeeper noticing a new place/time):
        // the title goes above the passage and the cast becomes exactly who is in the new scene.
        let scene = null;
        const cue = /\b(later|the next (?:day|morning|night|evening)|next morning|hours? (?:later|pass)|days? (?:later|pass)|that (?:night|evening|afternoon)|meanwhile|by the time|you arrive|you reach|back at|back in|weeks? later|the following)\b/i;
        // the bookkeeper alone may only start a scene when it names who's there or the text clearly jumps place/time
        const plain = maskQuotes(seg.narrative); // narration only: "see you later" in dialogue is not a time jump
        const placeNow = String(castUpdate.state?.place || '').toLowerCase(), placeBefore = String(sceneState?.place || '').toLowerCase();
        const moved = !!placeNow && !!placeBefore && !placeNow.includes(placeBefore) && !placeBefore.includes(placeNow)
          && !placeNow.split(/\W+/).filter((w) => w.length > 3).some((w) => placeBefore.includes(w));
        const ledgerScene = castUpdate.scene && (cue.test(plain) || moved) ? castUpdate.scene : null;
        if (seg.scene || ledgerScene) {
          const title = seg.scene?.title || ledgerScene?.title || 'A new scene';
          // who is there at the start of the scene…
          let named = [...(seg.scene?.present || []), ...(ledgerScene?.present || [])];
          // no list given: whoever the text shows in the new place
          if (!named.length && !(seg.scene?.listed)) named = readScene(seg.narrative, cast.map((c) => ({ ...c, present: false }))).entered;
          const start = new Set(sceneStartCast(cast, named, character.name).filter((c) => c.present).map((c) => c.name));
          // …plus everyone who arrives during it, minus anyone who leaves again
          // (with a narrator scene line the checks above were already measured from the scene's start)
          const arrived = castUpdate.entered || [], departed = seg.scene ? castUpdate.left || [] : (castUpdate.left || []).filter((n) => start.has(n));
          const finalHere = new Set([...start, ...arrived].filter((n) => !departed.includes(n)));
          castUpdate = {
            ...castUpdate, // keep the wardrobe and the chapter's progress
            entered: cast.filter((c) => !c.present && finalHere.has(c.name)).map((c) => c.name),
            left: cast.filter((c) => c.present && !finalHere.has(c.name)).map((c) => c.name),
            fresh: castUpdate.fresh || [],
          };
          scene = { title, present: [...finalHere, ...castUpdate.fresh.filter((f) => f.present !== false).map((f) => f.name)] };
        }
        delete castUpdate.scene;
        // A crucial moment should always come with choices — ask for them if the narrator didn't give enough.
        if (seg.rollRequest && (seg.rollRequest.options || []).length < 2) {
          try {
            const r = await naiChat({
              method: 'POST', headers: naiHeaders(), signal: deadline(12000),
              body: JSON.stringify({ model: trackerModel(), max_tokens: 300, temperature: 0.7,
                messages: optionsMessages({ passage: seg.narrative, request: seg.rollRequest, traits }) }),
            }, { priority: 2, tag: 'options' });
            if (r.ok) {
              const raw = replyText(await r.json());
              const m = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').match(/\{[\s\S]*\}/);
              const opts = (m ? JSON.parse(m[0]).options : []) || [];
              const clean = opts.map((o) => ({ text: String(o.text || '').slice(0, 120).replace(/[.]$/, ''),
                trait: findTrait(traits, o.trait)?.name || seg.rollRequest.trait,
                difficulty: ['easy', 'normal', 'hard', 'extreme'].includes(String(o.difficulty).toLowerCase()) ? String(o.difficulty).toLowerCase() : seg.rollRequest.difficulty }))
                .filter((o) => o.text);
              if (clean.length) seg.rollRequest.options = [...(seg.rollRequest.options || []), ...clean].slice(0, 4);
            }
          } catch (e) { if (upstream.signal.aborted) return; }
          if (!(seg.rollRequest.options || []).length && seg.rollRequest.reason) {
            seg.rollRequest.options = [{ text: seg.rollRequest.reason, trait: seg.rollRequest.trait, difficulty: seg.rollRequest.difficulty }];
          }
        }
        if (reward?.trait) { const t = findTrait(traits, reward.trait); if (t) traitChanges = { ...traitChanges, [t.name]: Math.max(1, Number(traitChanges[t.name]) || 0) }; }
        if (reward?.npc) { const st = lore.find((l) => l.npc === reward.npc)?.stats || {}; const k = Object.keys(st).find((x) => /affection|trust|friend/i.test(x)) || 'affection';
          npcChanges[reward.npc] = { ...(npcChanges[reward.npc] || {}), [k]: Math.max(1, Number(npcChanges[reward.npc]?.[k]) || 0) }; }
        // a character's own traits only shift from what they did HERE: in the scene during this passage (there at the start or
        // arrived during it), or the one you spoke to directly — never someone merely mentioned or remembered
        const inScene = new Set([...cast.filter((c) => c.present).map((c) => c.name), ...(seg.scene?.present || []), ...(castUpdate.entered || []), ...(talkTo ? [talkTo] : [])]);
        for (const n of Object.keys(npcTraitChanges)) if (!inScene.has(n)) delete npcTraitChanges[n];
        // continuity: clear contradictions fixed sentence by sentence before the passage is saved
        seg.narrative = scrubWords(seg.narrative, avoid); // 🚫 words you don't want, rewritten before it's saved
        let continuityFixed = [];
        if (continuityP) { const cj = await continuityP; if (cj) { const fx = applyFixes(seg.narrative, cj); if (fx.fixed.length) { seg.narrative = fx.text; continuityFixed = fx.fixed; } } }
        // “Where were you?” demanded. → the name goes back in, from the passage itself or, when that's not clear, by asking
        const nameless = namelessTags(seg.narrative);
        if (nameless.length) {
          const names = [...new Set([...inScene, ...cast.map((c) => c.name).filter((n) => seg.narrative.includes(n.split(/\s+/)[0]))])], ctx = { people: names, present: [...inScene], said: actionText || '' };
          const got = nameless.map((t) => speakerOf(t, ctx)), open = got.map((x, i) => (x ? -1 : i)).filter((i) => i >= 0);
          if (open.length) try {
            const q = whoSaid(seg.narrative, open.map((i) => nameless[i]), names, character.name);
            const r = await naiChat({ method: 'POST', headers: naiHeaders(), signal: deadline(6000), body: JSON.stringify({ model: trackerModel(), max_tokens: 200, temperature: 0,
              messages: [{ role: 'system', content: q.system }, { role: 'user', content: q.user }] }) }, { priority: 3, tag: 'speakers' });
            const m = r.ok ? replyText(await r.json()).replace(/<think>[\s\S]*?<\/think>/gi, '').match(/\{[\s\S]*\}/) : null;
            if (m) readWho(JSON.parse(m[0]), names).forEach((x, k) => { if (x && open[k] != null) got[open[k]] = x; });
          } catch { if (upstream.signal.aborted) return; }
          seg.narrative = putNames(seg.narrative, (t, i) => got[i]);
        }
        send({ type: 'done', narrative: seg.narrative, ...(continuityFixed.length ? { continuity: continuityFixed } : {}), ...(cut ? { cut: true } : {}), ...(reward ? { reward } : {}), ...(roll?.luck ? { usedLuck: true } : {}), rollRequest: seg.rollRequest, traitChanges, npcChanges, ...(Object.keys(npcTraitChanges).length ? { npcTraitChanges } : {}), involved: affected, source,
          cast: castUpdate, scene, outfits: seg.outfits, ...(spice && spice.heat !== 'fade' && seg.moment ? { moment: seg.moment } : {}), ...(spice && spice.heat !== 'fade' && seg.actions?.length ? { actions: seg.actions } : {}) });
      } catch (e) {
        if (upstream.signal.aborted) return; // player cancelled
        send({ type: 'error', error: String(e?.message || e) });
      }
      try { controller.close(); } catch { /* already closed */ }
    },
  });
  return new Response(stream, {
    headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', 'x-accel-buffering': 'no' },
  });
};

export const config = { path: '/api/turn' };
