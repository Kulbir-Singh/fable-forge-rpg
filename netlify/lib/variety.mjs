// Keeping passages fresh. Language models fall into grooves: the same pet phrases ("her breath hitches", "a beat
// passes"), the same openings, the same shape every time (action → line of dialogue → reaction). This looks at the
// recent passages and tells the narrator what it has already worn out, bans the classic clichés, and nudges each
// passage toward a different shape.

// worn-out phrases language models lean on: banned outright
export const CLICHES = [
  [/\bbreath (?:hitch|catch)e?s?\b|\b(?:hitch|catch)(?:es|ed)? (?:in )?(?:her|his|their|your) (?:breath|throat)\b/i, 'breath hitching / catching'],
  [/\ba beat (?:passes|later)\b|\bfor a (?:long )?beat\b|\bafter a beat\b/i, '"a beat passes"'],
  [/\bsomething (?:shifts|flickers|softens|darkens) in (?:her|his|their) (?:eyes|expression|gaze|face)\b/i, '"something flickers in their eyes"'],
  [/\b(?:eyes|gaze) (?:darken|darkens|darkened)\b/i, 'eyes darkening'],
  [/\bthe air (?:between (?:you|them|us)|in the room)? ?(?:is |grows |feels )?(?:thick|heavy|charged|electric)\b/i, 'the air being thick / charged'],
  [/\b(?:a )?mix(?:ture)? of [a-z]+ and [a-z]+\b/i, '"a mix of X and Y"'],
  [/\bsend(?:s|ing)? (?:a )?(?:shiver|shivers|jolt|chill)s? (?:down|up|through)\b/i, 'sending shivers / jolts'],
  [/\b(?:a )?smirk(?:s|ed|ing)? (?:plays|playing|tugs|tugging) at\b|\bthe corner of (?:her|his|their) (?:mouth|lips) (?:quirks|twitches|lifts|curves)\b/i, 'smirks tugging at the corner of the mouth'],
  [/\bdespite (?:herself|himself|themselves|yourself)\b/i, '"despite herself"'],
  [/\bbarely above a whisper\b|\bvoice (?:low|soft) and\b/i, '"barely above a whisper"'],
  [/\bcan'?t help but\b/i, '"can\'t help but"'],
  [/\b(?:a )?(?:testament|tapestry) (?:to|of)\b/i, '"a testament / tapestry of"'],
  [/\b(?:heart|pulse) (?:pounds|races|hammers|thunders) (?:in|against)\b/i, 'heart pounding / racing'],
  [/\bthe weight of (?:it|the moment|her words|his words|their words|everything)\b/i, '"the weight of the moment"'],
  [/\bcomes out (?:more|softer|rougher) than (?:she|he|they|you) (?:intended|meant)\b/i, '"comes out softer than intended"'],
  [/\bsomething (?:unspoken|unreadable)\b|\ban unreadable (?:expression|look)\b/i, '"something unspoken / unreadable expression"'],
];

const STOP = new Set('a an the and or but of to in on at for with from by as is are was were be been it its it\'s that this these those you your yours he him his she her hers they them their theirs i me my we us our not no so if then than too very just into onto out up down over under about'.split(' '));
const words = (t) => String(t || '').toLowerCase().replace(/[“”"’‘]/g, "'").replace(/[^a-z0-9'\s-]/g, ' ').split(/\s+/).filter(Boolean);

// phrases (3-6 words) that have turned up in two or more recent passages, or twice in one
export function repeatedPhrases(passages = [], { names = [], max = 12 } = {}) {
  const nameWords = new Set(names.flatMap((n) => words(n)));
  const seen = new Map(); // phrase -> Set of passage indexes / count
  passages.forEach((p, idx) => {
    const w = words(p);
    for (const n of [6, 5, 4, 3]) for (let i = 0; i + n <= w.length; i++) {
      const g = w.slice(i, i + n);
      const content = g.filter((x) => !STOP.has(x) && !nameWords.has(x) && x.length > 2);
      if (content.length < 2) continue; // all glue words or names: not a "phrase"
      const k = g.join(' ');
      const e = seen.get(k) || { passages: new Set(), count: 0, n };
      e.passages.add(idx); e.count++;
      seen.set(k, e);
    }
  });
  // 3-word phrases only count when they recur across passages; longer ones also when doubled inside one
  const hits = [...seen.entries()].filter(([, e]) => e.passages.size >= 2 || (e.n > 3 && e.count >= 2))
    .sort((a, b) => b[1].passages.size - a[1].passages.size || b[0].length - a[0].length).map(([k]) => k);
  // drop phrases contained in a longer phrase already kept
  const out = [];
  for (const k of hits) if (!out.some((o) => o.includes(k))) out.push(k);
  return out.slice(0, max);
}

export const clichesIn = (passages = []) => CLICHES.filter(([re]) => passages.some((p) => re.test(p))).map(([, label]) => label);

// how recent passages began: their first few words, and what kind of opening it was
export function openingOf(p = '') {
  const t = String(p).trim();
  const first = t.split(/\n/)[0] || '';
  const kind = /^["“]/.test(first) ? 'dialogue' : /^(you|your)\b/i.test(first) ? 'you' : /^(the|a|an)\b/i.test(first) ? 'description' : 'other';
  return { words: words(first).slice(0, 5).join(' '), kind };
}

// different ways a passage can open; one is suggested each turn, never the shape the last passage used
export const SHAPES = [
  ['dialogue', 'Open in the middle of someone speaking — a line of dialogue first, no lead-in.'],
  ['consequence', 'Open right on the consequence of what the protagonist just did — the reaction, the result — no recap.'],
  ['detail', 'Open on one small, specific, concrete detail of this exact place or moment (not the weather, not "the air").'],
  ['other', 'Open on what someone else is doing or thinking — let another character drive the first beat.'],
  ['sense', 'Open on a sound, a smell or a touch, then pull out to the scene.'],
  ['cut', 'Open with a quick cut — a moment later, somewhere slightly different — and let it land fast.'],
];
export function pickShape(lastKind = '', rand = Math.random) {
  const pool = SHAPES.filter(([k]) => !(k === 'dialogue' && lastKind === 'dialogue') && !(k === 'detail' && lastKind === 'description'));
  return pool[Math.floor(rand() * pool.length)];
}

export function varietyInstruction(passages = [], { names = [], rand = Math.random } = {}) {
  const recent = passages.filter(Boolean).slice(-6);
  const reused = repeatedPhrases(recent, { names });
  const tired = clichesIn(recent);
  const opens = recent.slice(-4).map(openingOf);
  const sameOpen = opens.length >= 2 && opens.slice(-2).every((o) => o.kind === opens.at(-1).kind);
  const [, shape] = pickShape(opens.at(-1)?.kind, rand);
  return [
    'FRESH WRITING (this matters): every passage should read differently from the last ones.',
    `- ${shape}`,
    reused.length ? `- Already used in recent passages — do NOT reuse these phrases or close variants: ${reused.map((x) => `"${x}"`).join(', ')}.` : '',
    opens.length ? `- Recent passages opened with: ${opens.map((o) => `"${o.words}…"`).join(', ')}${sameOpen ? ' — the same kind of opening twice in a row' : ''}. Start this one differently.` : '',
    `- Banned clichés (never use them): ${CLICHES.map(([, l]) => l).join('; ')}.${tired.length ? ` You've slipped into ${tired.join(', ')} lately — especially avoid those.` : ''}`,
    '- Vary the rhythm: mix short punchy sentences with longer ones; don\'t run every paragraph as action → line of dialogue → reaction. Not every passage needs a physical reaction to an emotion.',
    '- Be specific to THIS scene: details only this place, these people and this moment would have. Let surprise come from what characters choose to do and say.',
  ].filter(Boolean).join('\n');
}
