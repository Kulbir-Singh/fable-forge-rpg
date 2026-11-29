// Rule-based scene reader: who arrives and who leaves in a passage, read in order.
// Precision first — it only acts on unambiguous narration (never dialogue, memories, hypotheticals, phone calls
// or "takes off her cardigan"-style phrases). The AI checks cover what it can't see.

const esc = (x) => String(x).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// verb lexicon: [base / plural present, 3rd-person singular present, past]
const LEX = {
  leave: ['leave', 'leaves', 'left'], walk: ['walk', 'walks', 'walked'], storm: ['storm', 'storms', 'stormed'],
  stomp: ['stomp', 'stomps', 'stomped'], march: ['march', 'marches', 'marched'], hurry: ['hurry', 'hurries', 'hurried'],
  rush: ['rush', 'rushes', 'rushed'], stride: ['stride', 'strides', 'strode'], stalk: ['stalk', 'stalks', 'stalked'],
  flounce: ['flounce', 'flounces', 'flounced'], slip: ['slip', 'slips', 'slipped'], head: ['head', 'heads', 'headed'],
  sweep: ['sweep', 'sweeps', 'swept'], race: ['race', 'races', 'raced'], run: ['run', 'runs', 'ran'],
  sprint: ['sprint', 'sprints', 'sprinted'], dart: ['dart', 'darts', 'darted'], bolt: ['bolt', 'bolts', 'bolted'],
  duck: ['duck', 'ducks', 'ducked'], step: ['step', 'steps', 'stepped'], wander: ['wander', 'wanders', 'wandered'],
  drift: ['drift', 'drifts', 'drifted'], saunter: ['saunter', 'saunters', 'sauntered'], stumble: ['stumble', 'stumbles', 'stumbled'],
  breeze: ['breeze', 'breezes', 'breezed'], waltz: ['waltz', 'waltzes', 'waltzed'], glide: ['glide', 'glides', 'glided'],
  sneak: ['sneak', 'sneaks', 'snuck|sneaked'], creep: ['creep', 'creeps', 'crept'], tiptoe: ['tiptoe', 'tiptoes', 'tiptoed'],
  burst: ['burst', 'bursts', 'burst'], stroll: ['stroll', 'strolls', 'strolled'], barge: ['barge', 'barges', 'barged'],
  come: ['come', 'comes', 'came'], go: ['go', 'goes', 'went'], take: ['take', 'takes', 'took'], drive: ['drive', 'drives', 'drove'],
  speed: ['speed', 'speeds', 'sped'], peel: ['peel', 'peels', 'peeled'], push: ['push', 'pushes', 'pushed'],
  trudge: ['trudge', 'trudges', 'trudged'], jog: ['jog', 'jogs', 'jogged'], bound: ['bound', 'bounds', 'bounded'],
  disappear: ['disappear', 'disappears', 'disappeared'], vanish: ['vanish', 'vanishes', 'vanished'], hang: ['hang', 'hangs', 'hung'],
  exit: ['exit', 'exits', 'exited'], depart: ['depart', 'departs', 'departed'], get: ['get', 'gets', 'got'], climb: ['climb', 'climbs', 'climbed'],
  slide: ['slide', 'slides', 'slid'], arrive: ['arrive', 'arrives', 'arrived'], reappear: ['reappear', 'reappears', 'reappeared'],
  show: ['show', 'shows', 'showed'], turn: ['turn', 'turns', 'turned'], return: ['return', 'returns', 'returned'],
  appear: ['appear', 'appears', 'appeared'], join: ['join', 'joins', 'joined'], sit: ['sit', 'sits', 'sat'], drop: ['drop', 'drops', 'dropped'],
  plop: ['plop', 'plops', 'plopped'], settle: ['settle', 'settles', 'settled'], perch: ['perch', 'perches', 'perched'],
  squeeze: ['squeeze', 'squeezes', 'squeezed'], sink: ['sink', 'sinks', 'sank'], flop: ['flop', 'flops', 'flopped'], fall: ['fall', 'falls', 'fell'],
  follow: ['follow', 'follows', 'followed'], trail: ['trail', 'trails', 'trailed'], catch: ['catch', 'catches', 'caught'],
  hand: ['hand', 'hands', 'handed'], give: ['give', 'gives', 'gave'], pass: ['pass', 'passes', 'passed'], touch: ['touch', 'touches', 'touched'],
  grab: ['grab', 'grabs', 'grabbed'], pull: ['pull', 'pulls', 'pulled'], tug: ['tug', 'tugs', 'tugged'], nudge: ['nudge', 'nudges', 'nudged'],
  kiss: ['kiss', 'kisses', 'kissed'], hug: ['hug', 'hugs', 'hugged'], hold: ['hold', 'holds', 'held'], brush: ['brush', 'brushes', 'brushed'],
  poke: ['poke', 'pokes', 'poked'], tap: ['tap', 'taps', 'tapped'], elbow: ['elbow', 'elbows', 'elbowed'], shove: ['shove', 'shoves', 'shoved'],
  wrap: ['wrap', 'wraps', 'wrapped'], press: ['press', 'presses', 'pressed'], offer: ['offer', 'offers', 'offered'], reach: ['reach', 'reaches', 'reached'],
  lean: ['lean', 'leans', 'leaned|leant'], toss: ['toss', 'tosses', 'tossed'], throw: ['throw', 'throws', 'threw'], wave: ['wave', 'waves', 'waved'],
  smile: ['smile', 'smiles', 'smiled'], grin: ['grin', 'grins', 'grinned'], wink: ['wink', 'winks', 'winked'], glare: ['glare', 'glares', 'glared'],
  stare: ['stare', 'stares', 'stared'], look: ['look', 'looks', 'looked'], beam: ['beam', 'beams', 'beamed'], scowl: ['scowl', 'scowls', 'scowled'],
  frown: ['frown', 'frowns', 'frowned'], smirk: ['smirk', 'smirks', 'smirked'], blink: ['blink', 'blinks', 'blinked'], nod: ['nod', 'nods', 'nodded'],
  gesture: ['gesture', 'gestures', 'gestured'], laugh: ['laugh', 'laughs', 'laughed'], giggle: ['giggle', 'giggles', 'giggled'],
  glance: ['glance', 'glances', 'glanced'], peer: ['peer', 'peers', 'peered'], gaze: ['gaze', 'gazes', 'gazed'], pout: ['pout', 'pouts', 'pouted'],
  sneer: ['sneer', 'sneers', 'sneered'], stick: ['stick', 'sticks', 'stuck'], stand: ['stand', 'stands', 'stood'], wait: ['wait', 'waits', 'waited'],
  be: ['are', 'is', 'was|were'], have: ['have', 'has', 'had'], make: ['make', 'makes', 'made'], call: ['call', 'calls', 'called'],
};
const VERB_FORMS = { pres1: 1, presP: 0, past: 2, base: 0 };
const V = (keys, mode) => {
  const out = new Set();
  for (const k of keys) {
    const f = LEX[k];
    if (!f) continue;
    if (mode === 'any') f.forEach((x) => x.split('|').forEach((y) => out.add(y)));
    else f[VERB_FORMS[mode]].split('|').forEach((y) => out.add(y));
  }
  return `(?:${[...out].sort((a, b) => b.length - a.length).join('|')})`;
};

// Places you leave or walk into (not rooms someone comes OUT of into yours, like a bathroom).
const PLACE = String.raw`(?:dorm\s+room|dorm|room|house|apartment|flat|building|caf[eé]|coffee\s+shop|coffeehouse|library|restaurant|diner|bar|club|office|classroom|lecture\s+hall|dining\s+hall|hall|party|table|booth|carrel|study|store|shop|bookstore|courtyard|quad|lobby|gym|lounge|common\s+room|studio|theat(?:er|re)|auditorium|cafeteria|bakery|pub|lab|garden|pool|parking\s+lot|car|scene|meeting|class|lecture|gathering|house\s+party)`;
const PLACE_IN = String.raw`(?:${PLACE.slice(3, -1)}|kitchen|living\s+room|bedroom|seat|chair|hallway|elevator|room)`;
const DEST = String.raw`(?:${PLACE.slice(3, -1)}|campus|west\s+wing|east\s+wing|parking\s+garage|bus\s+stop|station|dorms|residence\s+hall|stacks|car|your\s+(?:dorm|room|car|apartment|place)|her\s+(?:dorm|room|car|apartment|place)|his\s+(?:dorm|room|car|apartment|place)|home)`;

const CLAUSE_END = String.raw`(?=\s*(?:[.,;:!?…—–)\]"”]|$)|\s+(?:and|then|before|as|without|while|but|leaving|with|until|after|so|because|into|toward|towards|down|across|through|out)\b)`;
const NO_ADV = 'nearly|hardly|barely|scarcely|only|really|likely|probably|supposedly|apparently|reportedly|clearly|usually|rarely|seldom|never|almost|already|actually|literally|possibly|merely|simply';
const ADV = String.raw`(?:\s+(?:(?!(?:${NO_ADV})\b)\p{L}+ly|just|then|soon|instead|too|finally|suddenly|abruptly|promptly|silently|quietly|quickly|immediately))?`;

// Context that turns a sentence into a memory, a hypothetical or reported speech.
const UNREAL = /\b(?:remember(?:s|ed|ing)?|recall(?:s|ed|ing)?|imagin(?:e|es|ed|ing)|pictur(?:e|es|ed|ing)|dream(?:s|ed|t|ing)?|fantasi[sz](?:e|es|ed|ing)|wish(?:es|ed|ing)?|hop(?:e|es|ed|ing)|wonder(?:s|ed|ing)?|if|unless|whether|as\s+though|as\s+if|in\s+case|suppose|supposing|what\s+if|last\s+(?:night|week|month|year|time|semester|weekend)|yesterday|the\s+other\s+day|used\s+to|tomorrow|someday|next\s+(?:week|time)|think(?:s|ing)?\s+(?:about|of)|thought\s+(?:about|of)|know(?:s)?\s+that|knew\s+that|realiz(?:e|es|ed)\s+that|said\s+that|says\s+that|told\s+you|tells\s+you\s+that|promis(?:e|es|ed)|plan(?:s|ned)?\s+to|going\s+to|about\s+to|every\s+(?:day|night|week|morning|evening|afternoon|time|weekend|monday|tuesday|wednesday|thursday|friday|saturday|sunday|semester)|whenever|usually|often|sometimes|most\s+(?:days|nights|mornings|weekends))\b/i;
// Being on the phone or texting is not being in the scene.
const PHONE = /\b(?:texts?|texted|texting|messages?|messaged|voicemail|facetime|video\s*call|on\s+the\s+(?:phone|line)|over\s+the\s+phone|through\s+the\s+(?:phone|speaker|screen)|on\s+speaker|the\s+line|crackles|your\s+phone|(?:her|his)\s+phone\s+(?:buzzes|rings|lights)|answer(?:s|ed)?\s+(?:the|your|her|his)?\s*(?:phone|call)|calls?\s+you|called\s+you|calling\s+you|the\s+call|on\s+(?:the|your|her|his)\s+screen|the\s+screen)\b/i;
const CALL_START = /\b(?:you\s+(?:call|dial|phone|ring|facetime|text)\b|(?:your|the|her|his)\s+phone\s+(?:rings|buzzes|vibrates|lights\s+up|chimes|pings)|picks\s+up\s+on\s+the\s+\w+\s+ring|on\s+the\s+(?:first|second|third|fourth|fifth)\s+ring|answer(?:s|ed)?\s+(?:the|your|her|his)\s+(?:phone|call)|you\s+answer\b|the\s+call\s+connects|incoming\s+call|video\s+call|facetime)/gi;
const CALL_END = /\b(?:hangs?\s+up|hung\s+up|the\s+line\s+(?:goes|went)\s+dead|(?:end|ends|ended)\s+the\s+call|the\s+call\s+(?:ends|ended|drops|dropped|cuts\s+out)|click\s+of\s+the\s+line)\b/gi;
const PERSON_NOUN = 'girl|woman|lady|barista|waitress|waiter|server|bartender|librarian|professor|teacher|stranger|clerk|cashier|receptionist|nurse|officer|guard|roommate|guy|man|boy|student|freshman|sophomore|junior|senior|tutor|mother|father|mom|dad|sister|brother|girlfriend|boyfriend|redhead|blonde|brunette';
const BLOCKER = new RegExp(String.raw`\b(?:Mr|Mrs|Ms|Miss|Mx|Dr|Professor|Prof|Coach|Officer|Detective|Dean|Nurse|Mom|Mum|Dad|Aunt|Uncle|Grandma|Grandpa)\.?\s+\p{Lu}\p{L}+|\b(?:the|a|an|another|some|this|that)\s+(?:\p{L}+\s+){0,2}?(?:${PERSON_NOUN})\b`, 'giu');

const SPEECH = 'says|said|asks|asked|whispers|whispered|murmurs|murmured|mutters|muttered|replies|replied|adds|added|continues|continued|snaps|snapped|laughs|laughed|teases|teased|calls|called|shouts|shouted|hisses|hissed|breathes|breathed|giggles|giggled|purrs|purred|sighs|sighed|insists|insisted|admits|admitted|offers|offered|announces|announced|chirps|chirped|grumbles|grumbled|drawls|drawled|demands|demanded|explains|explained|answers|answered|counters|countered|protests|protested|pleads|pleaded|groans|groaned|yells|yelled|cries|cried|coos|cooed|quips|quipped|whines|whined|gushes|gushed|squeals|squealed|blurts|blurted|warns|warned|smirks|smirked|grins|grinned|beams|beamed|huffs|huffed|scoffs|scoffed|sniffs|sniffed|snorts|snorted|repeats|repeated|interrupts|interrupted|agrees|agreed|corrects|corrected';

const IRREG_PAST = new Set('went came left took sat stood got made saw knew thought felt told gave ran began kept held brought found heard put set let met sent spent understood wore won wrote said did had was were drove rode spoke broke chose froze woke threw grew drew flew blew ate fell forgot hid bit lit slid struck swung sank sang rang swam became caught taught bought fought sought led fed fled shook stole strode rose dove crept slept swept wept leapt knelt meant lent bent built dreamt learnt spat stuck hung sped'.split(' '));
const NOT_PRESENT_S = new Set('is was has his this its us yes less unless perhaps always sometimes towards afterwards as does'.split(' '));

// Hide what characters SAY (their words aren't narration), keeping every character position.
export function maskQuotes(text) {
  const t = String(text || '');
  let out = '', open = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (ch === '“') { open = true; out += ch; continue; }
    if (ch === '”') { open = false; out += ch; continue; }
    if (ch === '"') { open = !open; out += ch; continue; }
    if (ch === '\n' && t[i + 1] === '\n') open = false; // an unclosed quote doesn't run past its paragraph
    out += open && ch !== '\n' ? ' ' : ch;
  }
  return out;
}

function sentencesOf(m) {
  const out = [];
  let start = 0;
  const re = /[.!?…]+["”]?(?=\s|$)|\n+/g;
  let x;
  while ((x = re.exec(m))) {
    const end = x.index + x[0].length;
    if (m.slice(start, end).trim()) out.push({ start, end });
    start = end;
  }
  if (m.slice(start).trim()) out.push({ start, end: m.length });
  return out;
}

// Present- or past-tense narration? (Past forms inside present narration are memories, and vice versa.)
export function narrativeTense(masked) {
  let pres = 0, past = 0;
  const re = /(?:(?:^|[.!?;:,—–]\s*|\b(?:and|then|but|as|when|while|so|until|because|before|after)\s+)you|\b(?:she|he|they))\s+(?:\p{L}+ly\s+)?(\p{L}+)/giu;
  let x;
  while ((x = re.exec(masked))) {
    const w = x[1].toLowerCase();
    if (/^(?:is|are|has|have|does|do|am|isn't|aren't|doesn't|don't|can|will|won't)$/.test(w)) pres++;
    else if (/^(?:was|were|had|did|didn't|wasn't|weren't|could|would)$/.test(w)) past++;
    else if (IRREG_PAST.has(w) || /ed$/.test(w)) past++;
    else if (/s$/.test(w) && !NOT_PRESENT_S.has(w)) pres++;
    else if (/you\s+(?:\p{L}+ly\s+)?\p{L}+$/iu.test(x[0])) pres++; // "you open", "you sink"
  }
  return past > pres * 1.2 ? 'past' : 'present';
}

// The verb rules. Each returns a regex that must match right after the subject.
function buildRules(tense) {
  const one = tense === 'past' ? 'past' : 'pres1';
  const many = tense === 'past' ? 'past' : 'presP';
  const rules = [];
  const add = (kind, keys, tail, why) => rules.push({ kind, why, keys, tail });
  // ---- leaving ----
  add('out', ['leave'], String.raw`(?:\s+(?:without|together|early|first|alone|again|for\s+good|for\s+(?:class|work|home|the\s+night|the\s+day|now))\b|\s+the\s+${PLACE}(?![\p{L}])|\s+(?:her|his|their)\s+(?:dorm|room|apartment|place|house|office|seat|table)\b|\s+you\b(?=\s*(?:[.,;:!?…—–"”]|$|(?:alone|there|standing|sitting|behind|to|with|in\s+the|at\s+the)\b))|${CLAUSE_END})`, 'leaves');
  add('out', ['walk', 'storm', 'stomp', 'march', 'hurry', 'rush', 'stride', 'stalk', 'flounce', 'slip', 'head', 'sweep', 'race', 'run', 'sprint', 'dart', 'bolt', 'duck', 'step', 'wander', 'drift', 'saunter', 'stumble', 'breeze', 'sneak', 'creep', 'tiptoe', 'burst', 'stroll', 'barge', 'go', 'push', 'trudge'],
    String.raw`\s+out(?:\s+of\s+the\s+${PLACE}(?![\p{L}])|\s+(?:the|through\s+the)\s+(?:door|front\s+door|back\s+door|exit|gate|doors)\b|\s+into\s+the\s+(?:hall|hallway|corridor|night|rain|street|crowd|cold|dark|evening|snow|sunlight|sun)\b|\s+without\b|${CLAUSE_END})`, 'walks out');
  add('out', ['walk', 'storm', 'stomp', 'march', 'hurry', 'rush', 'stride', 'stalk', 'flounce', 'head', 'run', 'sprint', 'dart', 'bolt', 'wander', 'drift', 'saunter', 'take', 'race', 'stumble', 'drive', 'speed', 'peel', 'sweep', 'slip', 'trudge', 'jog'],
    String.raw`\s+(?:off|away)(?:${CLAUSE_END}|\s+(?:without|down|into|toward|towards|across|through|up|along|to)\b|\s+in\s+(?:a|her|his|their)\s+(?:huff|car|cab)\b)`, 'walks off');
  add('out', ['step', 'slip', 'walk', 'head', 'go', 'duck', 'wander', 'hurry'], String.raw`\s+outside\b(?!\s+(?:with|beside|after)\s+you)`, 'steps outside');
  add('out', ['head', 'make', 'bolt', 'dart', 'storm', 'march'], String.raw`\s+for\s+the\s+(?:door|exit|stairs|stairwell|elevator|parking\s+lot)(?![\p{L}])`, 'heads for the door');
  add('out', ['disappear', 'vanish'], String.raw`(?:${CLAUSE_END}|\s+(?:into|down|around|round|through|behind|up|inside|from)\b)`, 'disappears');
  add('out', ['hang'], String.raw`\s+up(?:${CLAUSE_END}|\s+on\s+you\b|\s+the\s+phone\b)`, 'hangs up');
  add('out', ['be'], String.raw`(?:\s+(?:already|long|just|finally|suddenly))?\s+gone${CLAUSE_END}`, 'is gone');
  add('out', ['have'], String.raw`\s+(?:already\s+)?(?:gone|left)(?:${CLAUSE_END}|\s+(?:home|for)\b)`, 'has left');
  add('out', ['exit', 'depart'], String.raw`(?:${CLAUSE_END}|\s+the\s+${PLACE}(?![\p{L}]))`, 'exits');
  add('out', ['go'], String.raw`(?:\s+(?:back\s+)?home\b|\s+(?:upstairs|downstairs|outside)\b|\s+back\s+to\s+(?:her|his|their)\s+(?:dorm|room|apartment|place|car|friends|table|seat|house|group)\b)`, 'goes home');
  add('out', ['get', 'climb', 'slide'], String.raw`\s+(?:into|in)\s+(?:her|his|their|a|the)\s+(?:car|cab|taxi|uber|bus|truck|jeep)\b(?!\s+(?:with|beside|next\s+to|after)\s+you)`, 'gets into a car');
  // ---- arriving / being here ----
  add('in', ['walk', 'step', 'stroll', 'come', 'burst', 'slip', 'storm', 'march', 'hurry', 'rush', 'barge', 'saunter', 'wander', 'sweep', 'stride', 'duck', 'breeze', 'waltz', 'stumble', 'creep', 'sneak', 'tiptoe', 'glide', 'run', 'race', 'dart', 'bound', 'push'],
    String.raw`(?:(?:\s+back)?\s+(?:in|inside)\b(?!\s+(?:love|time|handy|line|charge|front|place|touch|contact|person|turn|tears|half|silence))|(?:\s+back)?\s+into\s+the\s+${PLACE_IN}(?![\p{L}])|\s+through\s+the\s+(?:door|doorway|doors|entrance|front\s+door)\b|\s+(?:over|up)\s+to\s+(?:you|your\s+(?:table|booth|desk|side|seat))\b)`, 'walks in');
  const LATER = String.raw`(?!\s+(?:in\s+(?:an?|\d+|a\s+few|two|three|five|ten|fifteen|twenty|thirty)\s+(?:minutes?|hours?|days?|weeks?)|at\s+(?:\d|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|noon|midnight|dawn|dusk|sunset|sunrise)|tomorrow|tonight|later|soon|next))`;
  add('in', ['arrive', 'reappear'], String.raw`${LATER}(?:${CLAUSE_END}|\s+(?:at|in|with|early|late|just|beside|behind|back|breathless|carrying|holding)\b)`, 'arrives');
  add('in', ['show', 'turn'], String.raw`\s+up${LATER}(?:${CLAUSE_END}|\s+(?:at|in|with|early|late|beside|behind|again)\b)`, 'shows up');
  add('in', ['come'], String.raw`\s+back(?:${CLAUSE_END}|\s+(?:with|in|inside|to|from|carrying|holding|later)\b)`, 'comes back');
  add('in', ['be'], String.raw`\s+back${CLAUSE_END}`, 'is back');
  add('in', ['return'], String.raw`(?:${CLAUSE_END}|\s+(?:with|from|carrying|holding)\b|\s+to\s+the\s+(?:table|room|booth|carrel|couch|bench|counter|group|party|library|caf[eé]|dorm|apartment|study|kitchen)(?![\p{L}])|\s+to\s+your\s+(?:side|table|booth)\b)`, 'returns');
  add('in', ['appear'], String.raw`(?:\s+(?:in|at)\s+the\s+(?:door|doorway|doorframe|entrance|threshold|window|table|booth|counter|top\s+of\s+the\s+stairs|end\s+of\s+the\s+aisle)\b|\s+(?:beside|behind|next\s+to|in\s+front\s+of)\s+you\b|\s+at\s+your\s+(?:side|elbow|shoulder|table|door)\b|\s+out\s+of\s+nowhere\b|\s+(?:around|round)\s+the\s+corner\b|(?=\s*(?:[.!—–]|$)))`, 'appears');
  add('in', ['join'], String.raw`\s+(?:you|your\s+(?:table|group|booth)|the\s+(?:two|three|four)\s+of\s+you|you\s+all|you\s+both)\b`, 'joins you');
  add('in', ['sit', 'drop', 'plop', 'slide', 'settle', 'perch', 'squeeze', 'sink', 'flop', 'fall'],
    String.raw`(?:\s+(?:back\s+)?down)?(?:\s+(?:into|onto|in|on)\s+(?:the|a|an|her|his)\s+(?:chair|seat|booth|spot|stool|bench|couch|sofa|cushion|bed|floor)\b)?\s+(?:beside|next\s+to|across\s+from|opposite|in\s+front\s+of|with)\s+you\b`, 'sits with you');
  add('in', ['follow', 'trail'], String.raw`(?:\s+(?:after|behind))?\s+you\b`, 'follows you');
  add('in', ['catch'], String.raw`\s+up\s+(?:with|to)\s+you\b`, 'catches up');
  add('in', ['fall'], String.raw`\s+into\s+step\s+(?:beside|with|next\s+to)\s+you\b`, 'falls into step');
  add('in', ['hand', 'give', 'pass', 'slide', 'push', 'touch', 'grab', 'take', 'squeeze', 'pull', 'tug', 'nudge', 'kiss', 'hug', 'hold', 'brush', 'poke', 'tap', 'elbow', 'shove', 'wrap', 'press', 'offer', 'reach', 'lean', 'toss', 'throw', 'wave'],
    String.raw`(?:\s+(?:your|you)\b|(?:\s+[^.!?;"“”]{1,35}?)?\s+(?:to|toward|towards|into|against|across|at|over\s+to|for)\s+(?:you|your)\b)`, 'touches you');
  add('in', ['smile', 'grin', 'wink', 'glare', 'stare', 'look', 'beam', 'scowl', 'frown', 'smirk', 'blink', 'nod', 'gesture', 'wave', 'laugh', 'giggle', 'glance', 'peer', 'gaze', 'pout', 'sneer'],
    String.raw`(?:\s+(?:up|over|back|down|across|sideways))?\s+(?:at|to|toward|towards)\s+you\b`, 'looks at you');
  add('in', ['call'], String.raw`\s+(?:your\s+name|out\s+to\s+you|after\s+you|you\s+over)\b`, 'calls your name');
  add('in', ['poke', 'stick'], String.raw`\s+(?:her|his|their)\s+head\s+(?:in|into|through|around|round)\b`, 'pokes her head in');
  add('in', ['be'], String.raw`\s+(?:(?:already|still)\s+)?(?:here|there|waiting)(?:${CLAUSE_END}|\s+(?:for\s+you|at|in|by|on|waving)\b)`, 'is here');
  add('in', ['be', 'sit', 'stand', 'wait', 'lean', 'perch'], String.raw`(?:\s+(?:sitting|standing|waiting|leaning|perched|curled\s+up|sprawled|lounging))?\s+(?:at|in|by|on|near|against|behind)\s+the\s+(?:bar|counter|table|booth|desk|door|doorway|window|couch|sofa|bed|bench|stool|wall|bookshelf|shelves|end\s+of\s+the\s+(?:table|bar|couch))\b`, 'is at the table');
  const SOFT = new Set(['looks at you', 'touches you', 'calls your name', 'is here', 'is at the table']);
  return rules.map((r) => ({
    ...r, soft: SOFT.has(r.why),
    one: new RegExp(String.raw`^${ADV}(?:\s+(?:${chainVerb(tense)})\b[^.!?;"“”]{0,70}?(?:,\s*|\s+)(?:and|then)(?:\s+(?:${NO_ADV.replace(/\|?(?:already|simply)\b/g, '')}|then))?)?\s+${V(r.keys, one)}${r.tail}`, 'iu'),
    many: new RegExp(String.raw`^${ADV}\s+${V(r.keys, many)}${r.tail}`, 'iu'),
  }));
}
// a verb that can start a chain ("Bianca rolls her eyes, grabs her bag, and leaves")
const chainVerb = (tense) => (tense === 'past' ? String.raw`\p{L}+ed|${[...IRREG_PAST].join('|')}` : String.raw`(?!(?:is|was|has|his|this|as|us|does)\b)\p{L}+s`);

const YOU_CHAIN = String.raw`(?:\s+(?!(?:want|wants|need|needs|have|has|could|should|would|might|wish|try|tries|decide|decides|consider|almost|nearly)\b)\p{L}+\b(?:(?!\b(?:want|wants|wanted|need|needs|needed|have\s+to|could|should|would|might|wish|try|tried|decide|decided|tempted|urge)\b)[^.!?;"“”]){0,60}?(?:,\s*|\s+)(?:and|then))?`;
function youRules(tense) {
  const v = (keys) => String.raw`${YOU_CHAIN}\s+` + V(keys, tense === "past" ? "past" : "base");
  return [
    new RegExp(String.raw`^${ADV}${v(['leave'])}(?:${CLAUSE_END}|\s+the\s+${PLACE}(?![\p{L}])|\s+(?:her|his|their|your)\s+(?:dorm|room|apartment|place|house|office|car|table)\b|\s+(?:together|early|without)\b|\s+(?:\p{Lu}\p{L}+|her|him|them)\s+(?:standing|there|behind|alone|sitting|to)\b)`, 'iu'),
    new RegExp(String.raw`^${ADV}${v(['walk', 'storm', 'march', 'slip', 'step', 'head', 'hurry', 'rush', 'stride', 'duck', 'stumble', 'sneak', 'push', 'burst'])}\s+out(?:\s+of\s+the\s+${PLACE}(?![\p{L}])|\s+the\s+(?:door|front\s+door|exit)\b|\s+into\s+the\b|\s+without\b|${CLAUSE_END})`, 'iu'),
    new RegExp(String.raw`^${ADV}${v(['head'])}\s+(?:back\s+)?(?:home|to|toward|towards|for|across|down|out|off|over\s+to)\b`, 'iu'),
    new RegExp(String.raw`^${ADV}${v(['go', 'walk', 'hurry', 'rush', 'run', 'drive', 'wander', 'stroll', 'jog', 'trudge', 'race', 'march'])}\s+(?:back\s+)?(?:home\b|(?:back\s+)?(?:to|toward|towards|over\s+to|down\s+to|up\s+to|across)\s+(?:the\s+)?${DEST}(?![\p{L}]))`, 'iu'),
    new RegExp(String.raw`^${ADV}\s+make\s+your\s+way\s+(?:out|back|to|toward|towards|across|through)\b`, 'iu'),
    new RegExp(String.raw`^${ADV}${v(['step', 'slip'])}\s+outside\b`, 'iu'),
    new RegExp(String.raw`^${ADV}${v(['get', 'climb', 'slide'])}\s+into\s+(?:your|the|a)\s+(?:car|cab|taxi|uber|bus)\b`, 'iu'),
    new RegExp(String.raw`^${ADV}${v(['drive'])}\s+(?:home|away|off|back)\b`, 'iu'),
    new RegExp(String.raw`^${ADV}${v(['arrive'])}\s+(?:at|in|home|back)\b`, 'iu'),
    new RegExp(String.raw`^${ADV}\s+(?:find|found)\s+yourself\s+(?:back\s+)?(?:in|at|outside|on)\b`, 'iu'),
    new RegExp(String.raw`^${ADV}\s+(?:escape|escaped|flee|fled|retreat|retreated|withdraw|withdrew)\s+(?:to|into|back\s+to)\b`, 'iu'),
    new RegExp(String.raw`^${ADV}${v(['exit'])}(?:${CLAUSE_END}|\s+the\s+${PLACE}(?![\p{L}]))`, 'iu'),
    new RegExp(String.raw`^(?:'re|’re|\s+are|\s+were)\s+out\s+(?:the\s+door|of\s+there|of\s+the\s+${PLACE})\b`, 'iu'),
  ];
}
const YOU_BLOCK = /\b(?:before|until|unless|if|whether|could|should|would|might|want|wants|wanted|need|needs|have\s+to|has\s+to|decide|decides|try|tries|about|ready|going|planning|plan|wish|hope|wonder|consider|considering|imagine|can't|cannot|won't|don't|didn't|refuse)\s*$/i;
const PERCEIVE_OUT = String.raw`(?:leave|go|walk\s+(?:out|off|away)|storm\s+(?:out|off)|march\s+(?:out|off)|stalk\s+off|flounce\s+off|hurry\s+(?:off|away|out)|run\s+(?:off|away|out)|disappear|vanish|head\s+out|drive\s+(?:off|away)|slip\s+out|stomp\s+(?:out|off))`;
const PERCEIVE_IN = String.raw`(?:walk\s+in|come\s+in|step\s+in|stroll\s+in|burst\s+in|arrive|enter|come\s+back)`;

export function readScene(text, cast = [], { tense } = {}) {
  const raw = String(text || '');
  const m = maskQuotes(raw);
  const T = tense || narrativeTense(m);
  const sents = sentencesOf(m);
  const sentAt = (p) => sents.findIndex((s) => p >= s.start && p < s.end);
  const members = cast.map((c) => ({ ...c, forms: [...new Set([c.name, ...String(c.name).split(/\s+/).filter((w) => w.length >= 3),
    ...(Array.isArray(c.keys) ? c.keys : []).map(String).filter((k) => k.length >= 3)])].sort((a, b) => b.length - a.length) }));
  const formRe = (mb) => mb.forms.map(esc).join('|');
  const ALLN = members.flatMap((mb) => mb.forms.map((f) => [f, mb])).sort((a, b) => b[0].length - a[0].length);
  const ALLRE = ALLN.map(([f]) => esc(f)).join('|');
  const byForm = (f) => ALLN.find(([x]) => x.toLowerCase() === String(f).toLowerCase())?.[1];
  const events = [];
  const add = (at, mb, kind, why) => { if (mb) events.push({ at, name: mb.name, kind, why }); };
  if (!members.length) return { entered: [], left: [], events, final: new Map(), tense: T };

  // every place a character is named (narration only)
  const mentions = [];
  if (ALLRE) {
    const re = new RegExp(`(?<![\\p{L}])(?:${ALLRE})(?![\\p{L}])`, 'giu');
    let x;
    while ((x = re.exec(m))) mentions.push({ at: x.index, end: x.index + x[0].length, mb: byForm(x[0]) });
  }
  const calls = [];
  { CALL_START.lastIndex = 0; let c;
    while ((c = CALL_START.exec(m))) {
      CALL_END.lastIndex = c.index; const e = CALL_END.exec(m);
      calls.push([c.index, e ? e.index + e[0].length : m.length]);
    } }
  const inCall = (at) => calls.some(([a, b]) => at >= a && at <= b);
  const sentenceText = (i) => (i >= 0 ? m.slice(sents[i].start, sents[i].end) : '');
  const unrealBefore = (at) => { const i = sentAt(at); return i >= 0 && UNREAL.test(m.slice(sents[i].start, at)); };
  const phoneNear = (at) => { const i = sentAt(at); return PHONE.test(sentenceText(i)) || (i > 0 && PHONE.test(sentenceText(i - 1))); };

  // "she" / "he" → the character it most likely refers to
  const resolve = (at, pron) => {
    const want = /^s/i.test(pron) ? 'f' : 'm';
    const ok = (mb) => !mb.sex || mb.sex === 'n' || mb.sex === want;
    const pronRe = want === 'f' ? /\b(?:she|her|hers|herself)\b/i : /\b(?:he|him|his|himself)\b/i;
    let i = sentAt(at), quiet = 0, scanned = 0;
    for (; i >= 0 && scanned < 7; i--, scanned++) {
      const from = sents[i].start, to = scanned === 0 ? at : sents[i].end;
      const seg = m.slice(from, to);
      const inSeg = mentions.filter((x) => x.at >= from && x.end <= to && ok(x.mb));
      BLOCKER.lastIndex = 0;
      let blockAt = -1, b;
      while ((b = BLOCKER.exec(seg))) blockAt = from + b.index;
      const after = inSeg.filter((x) => x.at > blockAt);
      if (blockAt >= 0 && !after.length) return null; // someone else (a barista, Professor Hart…) is the likelier "she"
      if (inSeg.length) return (scanned === 0 ? inSeg[0] : inSeg[0]).mb;
      if (pronRe.test(seg)) continue; // still talking about the same person — keep looking back
      if (++quiet > 1) return null;
    }
    return null;
  };

  const rules = buildRules(T);
  const tryRules = (subjAt, subjEnd, mbs, plural) => {
    if (unrealBefore(subjAt)) return;
    const rest = m.slice(subjEnd, sents[sentAt(subjAt)]?.end ?? m.length);
    for (const r of rules) {
      const x = (plural ? r.many : r.one).exec(rest);
      if (!x) continue;
      if (r.kind === 'in' && (phoneNear(subjAt) || (r.soft && inCall(subjAt)))) continue;
      for (const mb of mbs) add(subjEnd + x[0].length, mb, r.kind, r.why);
    }
    // in/at the doorway (unless the same stretch says they're going out)
    const d = rest.match(/^[^.!?;]{0,70}?\b(?:in|at|through|filling|blocking|against|from|by)\s+the\s+(?:doorway|door|doorframe|door\s+frame|threshold|entrance)\b/iu);
    if (d && !/\b(?:out|off|away|leaves?|left|exits?)\b/i.test(d[0]) && !phoneNear(subjAt)) for (const mb of mbs) add(subjEnd + d[0].length, mb, 'in', 'in the doorway');
    // "Mindy's gone" / "Delilah's car pulls away"
    const g = rest.match(/^['’]s\s+(?:already\s+|long\s+|just\s+)?gone(?=\s*(?:[.,;:!?…—–"”]|$))/iu);
    if (g) for (const mb of mbs) add(subjEnd + g[0].length, mb, 'out', "'s gone");
    const bk = rest.match(/^['’]s\s+(?:back|here)(?=\s*(?:[.,;:!?…—–"”]|$))/iu);
    if (bk) for (const mb of mbs) add(subjEnd + bk[0].length, mb, 'in', "'s back");
    const c = rest.match(/^['’]s\s+(?:car|truck|jeep|bike)\s+(?:pulls|pulled|drives|drove|speeds|sped|peels|peeled|roars|roared)\s+(?:away|off|out)\b/iu);
    if (c) for (const mb of mbs) add(subjEnd + c[0].length, mb, 'out', 'car pulls away');
  };

  // groups: "Mindy and Grace walk in"
  if (ALLRE) {
    const gre = new RegExp(`(?<![\\p{L}])((?:${ALLRE})(?:\\s*,\\s*(?:${ALLRE}))*,?\\s+and\\s+(?:${ALLRE}))(?![\\p{L}])`, 'giu');
    let x;
    while ((x = gre.exec(m))) {
      const names = x[1].split(/\s*,\s*|,?\s+and\s+/i).map(byForm).filter(Boolean);
      if (names.length >= 2) tryRules(x.index, x.index + x[0].length, [...new Set(names)], true);
    }
  }
  // single names
  for (const mt of mentions) {
    const before = m.slice(Math.max(0, mt.at - 6), mt.at);
    if (/\band\s+$/i.test(before) || /,\s*$/.test(before) && /\band\b/.test(m.slice(mt.end, mt.end + 40))) { /* part of a group, handled above */ }
    tryRules(mt.at, mt.end, [mt.mb], false);
  }
  // she / he
  {
    const re = /(?<![\p{L}])(she|he)(?![\p{L}])/giu;
    let x;
    while ((x = re.exec(m))) {
      const mb = resolve(x.index, x[1]);
      if (mb) tryRules(x.index, x.index + x[0].length, [mb], false);
    }
  }
  // "there she is: Grace" / "You watch Bianca storm off"
  if (ALLRE) {
    const rv = new RegExp(`\\bthere\\s+(?:she|he|they)\\s+(?:is|are|was|were)\\b[\\s.,!:;—–-]+((?:${ALLRE}))(?![\\p{L}])`, 'giu');
    let x;
    while ((x = rv.exec(m))) add(x.index + x[0].length, byForm(x[1]), 'in', 'there she is');
    const pv = new RegExp(`\\byou\\s+(?:\\p{L}+ly\\s+)?(?:watch|watched|see|saw|let|hear|heard)\\s+((?:${ALLRE})|her|him)\\s+(${PERCEIVE_OUT}|${PERCEIVE_IN})(?=\\s*(?:[.,;:!?…—–"”]|$)|\\s+(?:across|down|into|through|toward|towards|out|up|along|from|in|without)\\b)`, 'giu');
    while ((x = pv.exec(m))) {
      if (unrealBefore(x.index)) continue;
      const who = /^(?:her|him)$/i.test(x[1]) ? resolve(x.index, /^her$/i.test(x[1]) ? 'she' : 'he') : byForm(x[1]);
      add(x.index + x[0].length, who, new RegExp(`^${PERCEIVE_IN}$`, 'i').test(x[2]) ? 'in' : 'out', 'you watch them go');
    }
  }
  if (ALLRE) {
    const inv = new RegExp(`\\b(?:sits|sat|stands|stood|waits|waited|lounges|lounged|perches|perched|sprawls|sprawled|leans|leaned|is|was)\\s+((?:${ALLRE}))(?![\\p{L}])`, 'giu');
    let x;
    while ((x = inv.exec(m))) {
      const si = sentAt(x.index);
      if (si < 0 || unrealBefore(x.index) || phoneNear(x.index)) continue;
      const lead = m.slice(sents[si].start, x.index).trim();
      if (/^(?:in|at|on|by|beside|behind|next\s+to|across|inside|outside|near|there|against|under|beneath|opposite)\b/i.test(lead)) add(x.index + x[0].length, byForm(x[1]), 'in', 'there sits');
    }
  }
  // dialogue: '"Hi," Mindy says' / 'Bianca says, "…"' — speaking in person (not on the phone) means being here
  {
    const SUBJ = `(?:${ALLRE ? `${ALLRE}|` : ''}she|he)`;
    const res = [
      new RegExp(`[”"]\\s*,?\\s*(${SUBJ})\\s+(?:\\p{L}+ly\\s+)?(?:${SPEECH})\\b`, 'giu'),
      new RegExp(`[”"]\\s*,?\\s*(?:${SPEECH})\\s+(${ALLRE || '(?!)'})(?![\\p{L}])`, 'giu'),
      new RegExp(`(?<![\\p{L}])(${SUBJ})\\s+(?:\\p{L}+ly\\s+)?(?:${SPEECH})\\s*[,:]?\\s*[“"]`, 'giu'),
    ];
    for (const re of res) {
      let x;
      while ((x = re.exec(m))) {
        const at = x.index + x[0].indexOf(x[1]);
        if (phoneNear(at) || inCall(at) || unrealBefore(at)) continue;
        const who = /^(?:she|he)$/i.test(x[1]) ? resolve(at, x[1]) : byForm(x[1]);
        add(x.index + x[0].length, who, 'in', 'speaks');
      }
    }
  }
  // you leave — everyone stays behind except whoever comes with you
  {
    const yr = youRules(T);
    const re = new RegExp(`(?<![\\p{L}])(?:you(?:\\s+and\\s+(${ALLRE || '(?!)'}))?|(${ALLRE || '(?!)'})\\s+and\\s+you|the\\s+(?:two|three|four)\\s+of\\s+you|you\\s+(?:both|two)|both\\s+of\\s+you)(?![\\p{L}])`, 'giu');
    let x;
    while ((x = re.exec(m))) {
      const si = sentAt(x.index);
      if (si < 0) continue;
      if (YOU_BLOCK.test(m.slice(Math.max(sents[si].start, x.index - 30), x.index)) || unrealBefore(x.index)) continue;
      const rest = m.slice(x.index + x[0].length, sents[si].end);
      const hit = yr.map((r) => r.exec(rest)).find(Boolean);
      if (!hit) continue;
      const s = sentenceText(si);
      const comp = new Set();
      for (const f of [x[1], x[2]]) if (f) comp.add(byForm(f)?.name);
      if (ALLRE) {
        const cre = new RegExp(`(?:\\bwith\\s+(${ALLRE})(?![\\p{L}])|(?<![\\p{L}])(${ALLRE})(?:,)?\\s+(?:\\p{L}+ly\\s+)?(?:trailing|following|in\\s+tow|at\\s+your\\s+side|beside\\s+you|right\\s+behind\\s+you|close\\s+behind|on\\s+your\\s+heels|on\\s+your\\s+arm|tagging\\s+along|in\\s+step|keeps\\s+pace|kept\\s+pace|falls\\s+into\\s+step|fell\\s+into\\s+step|tags\\s+along|follows|followed|trails|trailed))`, 'giu');
        let c;
        while ((c = cre.exec(s))) comp.add(byForm(c[1] || c[2])?.name);
      }
      const n = (s.match(/\bthe\s+(two|three|four)\s+of\s+you\b/i) || [])[1];
      const together = n ? { two: 1, three: 2, four: 3 }[n.toLowerCase()] : /\b(?:you\s+both|both\s+of\s+you|together)\b/i.test(s) ? 1 : 0;
      events.push({ at: x.index + x[0].length + hit[0].length, kind: 'depart', companions: [...comp].filter(Boolean), together,
        ctx: sents[Math.max(0, si - 2)].start, why: 'you leave' });
    }
  }

  // play the events in order
  events.sort((a, b) => a.at - b.at);
  const state = new Map(members.map((mb) => [mb.name, !!mb.present]));
  const touched = new Map();
  for (const ev of events) {
    if (ev.kind === 'depart') {
      const here = [...state].filter(([, v]) => v).map(([n]) => n);
      // "the two of you": whoever you were just with (the most recently named people who are here)
      const along = new Set(ev.companions);
      if (ev.together && along.size < ev.together) {
        const recent = mentions.filter((x) => x.at >= ev.ctx && x.at < ev.at && state.get(x.mb.name)).map((x) => x.mb.name).reverse();
        for (const n of recent) { if (along.size >= ev.together) break; along.add(n); }
        if (!recent.length && here.length === ev.together) here.forEach((n) => along.add(n));
      }
      for (const n of here) {
        const stays = along.has(n);
        state.set(n, stays); touched.set(n, { at: ev.at, kind: stays ? 'in' : 'out', why: stays ? 'comes with you' : 'left behind' });
      }
      for (const n of ev.companions) if (state.has(n)) { state.set(n, true); touched.set(n, { at: ev.at, kind: 'in', why: 'comes with you' }); }
    } else {
      state.set(ev.name, ev.kind === 'in');
      touched.set(ev.name, { at: ev.at, kind: ev.kind, why: ev.why });
    }
  }
  const entered = members.filter((mb) => !mb.present && state.get(mb.name)).map((mb) => mb.name);
  const left = members.filter((mb) => mb.present && !state.get(mb.name)).map((mb) => mb.name);
  // only reached by phone, text or video in this passage (and never shown in person): not here
  const remote = new Set(mentions.filter((x) => (phoneNear(x.at) || inCall(x.at)) && !touched.has(x.mb.name) && !x.mb.present).map((x) => x.mb.name));
  return { entered, left, events, final: touched, remote, tense: T, length: m.length || 1 };
}
