// 💞 Romance between two adults: how fast this particular person moves, where the two of you stand, how desire rises and
// cools, and what a big night leaves behind. Only ever used for characters confirmed as 18+ (checked by the app and again by the server).
export const PACES = {
  fast: { label: 'Moves fast', how: 'They know what they want and go for it. They flirt openly, make the first move and see no reason to wait; no invented obstacles, no shy hesitation that isn’t them. If the protagonist hangs back they tease, dare them, or start looking elsewhere.' },
  easy: { label: 'Easygoing', how: 'They let it happen when it feels right: warm, playful, neither chasing nor stalling. A few good moments are enough.' },
  slow: { label: 'Takes their time', how: 'It builds over many scenes: looks held too long, small touches that mean a lot, things nearly said. They want it and still wait, and the waiting is the pleasure. One step at a time, and never two in one scene.' },
  guarded: { label: 'Guarded', how: 'They have to be won, and flirting alone doesn’t do it. They deflect, change the subject, joke, go cold after getting close. Trust opens the door: kept promises, being seen at a bad moment, patience.' },
};
export const PACE_KEYS = ['fast', 'easy', 'slow', 'guarded'];
export const STAGES = {
  none: { label: 'Nothing yet', how: '' },
  flirting: { label: 'Flirting', how: 'They flirt and both could still pretend it means nothing.' },
  unspoken: { label: 'Something unspoken', how: 'Something real is there that neither has said out loud; it shows in what they avoid, remember and get jealous about.' },
  casual: { label: 'No strings', how: 'It’s physical and easy, with no promises made. That is what they agreed; whether it stays true for both of them is another matter.' },
  together: { label: 'Together', how: 'They are a couple and act like one: habits, shorthand, expectations, small fights. Flirting elsewhere would hurt.' },
  complicated: { label: 'It’s complicated', how: 'Something between them is unresolved and both know it. Closeness comes with an edge; one of them wants an answer.' },
  over: { label: 'Over', how: 'It ended. They are too polite, too sharp or too careful with each other, and the history is in the room.' },
};
export const STAGE_KEYS = Object.keys(STAGES);
const LOVERS = new Set(['casual', 'together']);
export const stageOf = (e) => (STAGES[e?.bond?.stage] ? e.bond.stage : 'none');
export const stageLabel = (e) => `${STAGES[stageOf(e)].label}${e?.secret && stageOf(e) !== 'none' ? ', in secret' : ''}`;

// ---------- their pace, from who they are ----------
const OPEN = /flirt|charm|charis|confiden|bold|courage|seduc|daring|playful|passion|impuls/i, FLIRT = /flirt|seduc/i, CAREFUL = /\bshy|modest|cauti|pruden|restrain|disciplin|guard|reserv/i;
const FAST_WORDS = /\b(flirt\w*|forward|bold\w*|brazen|shameless|seductive|teas(?:es|ing|e)|outgoing|impulsive|reckless|thrill\w*|confident|adventurous)\b/gi;
const SLOW_WORDS = /\b(shy|timid|reserved|guarded|cautious|distant|aloof|strict|private|closed[- ]off|proper|inexperienced|cold|stoic|wary|mistrust\w*|distrust\w*|betray\w*|heartbr\w*|married|engaged|devout|awkward)\b/gi;
const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 10);
const uniq = (t, re) => new Set((String(t).match(re) || []).map((x) => x.toLowerCase())).size;
export function naturalPace({ text = '', traits = {}, dominance = 5 } = {}) {
  const t = Object.entries(traits).map(([k, v]) => [k, Number(v)]).filter(([, v]) => Number.isFinite(v));
  const open = t.filter(([k]) => OPEN.test(k)).flatMap(([k, v]) => (FLIRT.test(k) ? [v, v, v] : [v])), careful = t.filter(([k]) => CAREFUL.test(k)).map(([, v]) => v);
  const s = 50 + (avg(open) - 10) * 4 - (avg(careful) - 10) * 3 + (Math.min(10, Number(dominance) || 0) - 5) * 2 + Math.min(3, uniq(text, FAST_WORDS)) * 9 - Math.min(3, uniq(text, SLOW_WORDS)) * 9;
  return s >= 68 ? 'fast' : s >= 56 ? 'easy' : s >= 34 ? 'slow' : 'guarded';
}
// How fast they are with YOU right now: trust opens people up, losing it closes them, and lovers no longer start from zero.
export function paceWith(pace, { trust = 5, stage = 'none' } = {}) {
  let i = Math.max(0, PACE_KEYS.indexOf(pace)); if (!PACE_KEYS.includes(pace)) i = 2;
  if (i >= 2 && trust >= 8) i--; else if (trust <= 2 && i < 3) i++;
  if (LOVERS.has(stage) && i > 1) i = 1;
  if (stage === 'over' && i < 3) i++;
  return PACE_KEYS[i];
}

// ---------- desire: up with what happens, down with time ----------
const REST = { fast: 4, easy: 3, slow: 3, guarded: 2 };
// how high it can climb before trust has been earned
export const ceiling = (pace, trust = 5, stage = 'none') => (LOVERS.has(stage) || pace === 'fast' || pace === 'easy' ? 10 : pace === 'slow' ? Math.min(10, 5 + Math.floor(trust / 3)) : Math.min(10, 3 + Math.floor(trust / 2.5)));
// The change to make to someone's tension after a passage (0 = leave it). moved: the story itself just changed it.
export function settle({ tension = 0, trust = 5, pace = 'slow', stage = 'none', n = 0, heatAt, moved = false, present = false, ended = false } = {}) {
  const k = tension > 10 ? 10 : 1, t = tension / k, cap = ceiling(pace, trust > 10 ? trust / 10 : trust, stage); let to = t;
  if (ended) to = Math.min(t, 3);
  else if (t > cap) to = cap;
  else if (!moved && t > REST[pace] && heatAt != null && n - heatAt >= (present ? 3 : 2)) to = Math.max(REST[pace], t - 1);
  return Math.round((to - t) * k);
}
// When someone makes the first move by themselves: how much they must want it, and how long since the last time.
export const MOVE_AT = { fast: [60, 5], easy: [75, 8], slow: [65, 10], guarded: [60, 12] };
export const readyFor = ({ pace, desire, trust = 5, stage = 'none', since = 99 }) => {
  const [want, wait] = MOVE_AT[pace] || MOVE_AT.easy;
  return desire >= want && since >= wait && (pace === 'fast' || pace === 'easy' || trust >= 7 || LOVERS.has(stage));
};

// ---------- the slow part of slow burn ----------
const NEARLY = ['they come close, and something small stops it: a door, a phone, someone laughing down the hall', 'they catch themselves enjoying it too much and make a joke to get out of it', 'one ordinary touch lasts a second too long and neither mentions it',
  'they remember something the protagonist said long ago, and give away how closely they listen', 'they pull back a step after getting close last time, and it is about what they’re afraid of, not about the protagonist', 'bad timing: somebody or something else needs them right now, and they clearly mind',
  'they start to say it and say something else instead', 'they show a side of themselves almost nobody sees, then watch what the protagonist does with it'];
const FORWARD = ['they say what they want out loud, with no way to misread it', 'they close the distance themselves', 'they make it a dare and wait for the answer'];
const hash = (s) => [...String(s)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
export function burnBeat({ name = '', pace, stage = 'none', attraction = 0, tension = 0, n = 0, moment = false } = {}) {
  if (moment || Math.max(attraction, tension) < 4) return '';
  if (pace === 'fast') return n % 3 === 1 && !LOVERS.has(stage) ? FORWARD[(Math.floor(n / 3) + hash(name)) % FORWARD.length] : '';
  if ((pace === 'slow' || pace === 'guarded') && !LOVERS.has(stage) && stage !== 'over' && n % 4 === 1) return NEARLY[(Math.floor(n / 4) + hash(name)) % NEARLY.length];
  return '';
}

// ---------- what it leaves behind ----------
export const ECHOES = { closeness: 'Closer than before', awkward: 'Awkward now', regret: 'Second thoughts', gossip: 'People are talking', feelings: 'Catching feelings', jealousy: 'Someone minds' };
export const openEchoes = (e) => (e?.echoes || []).filter((x) => x.done == null);
export const dueEcho = (e, n) => openEchoes(e).find((x) => n >= x.due) || null;

// One verdict after something real happened (from the server), added to the person. Same passage twice changes nothing.
export function applyVerdict(e, v, n, { rand = Math.random } = {}) {
  if (!v) return e;
  const log = e.bond?.log || [], from = stageOf(e), next = { ...e, bondAt: n };
  if (!log.some((x) => x.n === n)) {
    const to = STAGES[v.stage] ? v.stage : from, secret = typeof v.secret === 'boolean' && v.secret !== !!e.secret ? v.secret : null;
    if (to !== from || secret != null) {
      next.bond = { ...(e.bond || {}), stage: to, log: [...log, { n, from, to, why: v.why || '', ...(secret != null ? { wasSecret: !!e.secret } : {}) }].slice(-20) };
      if (secret != null) next.secret = secret || undefined;
    }
  }
  if (v.echo && ECHOES[v.echo.kind] && v.echo.what && !(e.echoes || []).some((x) => x.n === n) && openEchoes(e).length < 3)
    next.echoes = [...(e.echoes || []), { n, kind: v.echo.kind, what: v.echo.what, due: n + 2 + Math.floor(rand() * 3) }].slice(-12);
  if (v.scene && !(e.scenes || []).some((x) => x.n === n)) next.scenes = [...(e.scenes || []), { n, ...v.scene }].slice(-8);
  return next;
}

// ⏮ The same, backwards: how this person stood after `keep` passages. drop = tension to give back.
export function rewindRomance(e, keep) {
  const next = { ...e }, late = (x) => Number(x) > keep; let give = 0;
  const gone = (e.bond?.log || []).filter((x) => late(x.n));
  if (gone.length) {
    next.bond = { ...e.bond, stage: gone[0].from, log: e.bond.log.filter((x) => !late(x.n)) };
    const s = gone.find((x) => 'wasSecret' in x); if (s) next.secret = s.wasSecret || undefined;
  }
  if (e.echoes?.length) next.echoes = e.echoes.filter((x) => !late(x.n)).map((x) => { if (!late(x.done)) return x; const { done, ...rest } = x; return rest; });
  if (e.scenes?.length) next.scenes = e.scenes.filter((x) => !late(x.n));
  if (e.ebbs?.length) { give = e.ebbs.filter((x) => late(x.n)).reduce((a, x) => a + x.d, 0); next.ebbs = e.ebbs.filter((x) => !late(x.n)); }
  for (const k of ['heatAt', 'bondAt']) if (late(e[k])) next[k] = keep;
  return { entry: next, give };
}
