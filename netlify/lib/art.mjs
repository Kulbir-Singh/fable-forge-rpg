import { cut } from '../../public/emoji.js';
// Helpers for NovelAI V4.5/V5 multi-character prompts: captions, counts, shot plans → prompts.

// "1girl, solo, adult woman, blonde hair" → { sex: 'girl', caption: 'girl, adult woman, blonde hair' }
export function characterCaption(prompt) {
  let sex = null;
  const rest = [];
  for (const raw of String(prompt || '').split(',')) {
    const t = raw.trim();
    if (!t) continue;
    const lo = t.toLowerCase();
    const m = lo.match(/^1\s*(girl|boy|other)$/) || lo.match(/^(girl|boy|other)$/);
    if (m) { sex ||= m[1]; continue; }
    if (/^(\d+\s*(girls?|boys?|others?)|solo|solo focus|multiple (girls|boys))$/.test(lo)) continue;
    if (!sex && /\b(woman|female|girl)\b/.test(lo)) sex = 'girl';
    if (!sex && /\b(man|male|boy)\b/.test(lo)) sex = 'boy';
    rest.push(t);
  }
  sex ||= 'other';
  return { sex, caption: [sex, ...rest].join(', ').slice(0, 900) };
}
export function countTags(sexes) {
  const c = { girl: 0, boy: 0, other: 0 };
  for (const s of sexes) c[s] = (c[s] || 0) + 1;
  return ['girl', 'boy', 'other'].filter((k) => c[k]).map((k) => `${c[k]}${k}${c[k] > 1 ? 's' : ''}`).join(', ');
}

const clip = (s, n) => cut(s, n);
const tags = (s) => String(s || '').split(',').map((t) => t.trim()).filter(Boolean);
// ---- tag cleanup: the planner writes near-tags ("smiling softly", "hand on his chest", "looking at Mindy"); NovelAI
// only really knows danbooru tags ("gentle smile", "hand on another's chest", "looking at another"). Fix the common slips.
const VERB = { smiling: 'smile', 'smiling softly': 'gentle smile', 'soft smile': 'gentle smile', 'smiling gently': 'gentle smile', blushing: 'blush', 'blushing deeply': 'full-face blush',
  frowning: 'frown', grinning: 'grin', 'grinning widely': 'grin', smirking: 'smirk', pouting: 'pout', winking: 'one eye closed', wink: 'one eye closed', sweating: 'sweat',
  'eyes closed': 'closed eyes', 'eyes half-closed': 'half-closed eyes', 'eyes half closed': 'half-closed eyes', 'mouth open': 'open mouth', 'lips parted': 'parted lips',
  hugging: 'hug', embracing: 'hug', kissing: 'kiss', 'holding hand': 'holding hands', 'eyes wide': 'wide-eyed', 'wide eyes': 'wide-eyed',
  'arms folded': 'crossed arms', 'arms crossed': 'crossed arms', 'legs crossed': 'crossed legs', 'raising eyebrow': 'raised eyebrow', 'raising an eyebrow': 'raised eyebrow',
  'tilting head': 'head tilt', 'tilted head': 'head tilt', 'leaning in': 'leaning forward', 'leaning toward': 'leaning forward', 'leaning towards': 'leaning forward',
  'looking down': 'looking down', 'looking away': 'looking away', staring: 'staring', 'teary-eyed': 'teary eyes', 'tearing up': 'teary eyes', yawning: 'yawning', nodding: 'nodding',
  'sitting down': 'sitting', 'standing up': 'standing', 'lying down': 'lying', 'walking away': 'walking', 'running away': 'running', 'eating food': 'eating', 'drinking coffee': 'holding cup, drinking',
  'holding a cup': 'holding cup', 'holding a mug': 'holding cup', 'holding coffee': 'holding cup', 'holding phone': 'holding phone', 'looking at phone': 'looking at phone',
  'holding umbrella': 'holding umbrella', 'leaning against wall': 'against wall', 'leaning against the wall': 'against wall',
  'kneeling down': 'kneeling', 'crouching down': 'squatting',
  'reaching out': 'reaching towards viewer', 'grabbing wrist': "grabbing another's wrist", 'holding hand': 'holding hands', 'whispering': 'whispering', 'crying': 'crying, tears',
  'sobbing': 'crying, tears', 'laughing out loud': 'laughing', 'glaring': 'glare', 'looking back': 'looking back', 'turning around': 'looking back' };
const BODY = 'hand|hands|arm|arms|shoulder|shoulders|chest|breast|breasts|cheek|cheeks|face|chin|lips|mouth|neck|hair|head|hip|hips|waist|back|thigh|thighs|leg|legs|lap|knee|knees|wrist|wrists|ear|ears|forehead|stomach|belly|collar|collarbone|shirt|sleeve|tie|jacket|skirt|dress|ass|butt';
export function normTag(raw, { names = [], sex = null } = {}) {
  if (/::|#/.test(String(raw || ''))) return String(raw).trim(); // weighted groups and interactions are already in NovelAI's own syntax
  let t = String(raw || '').replace(/_/g, ' ').replace(/[.;:!]+$/g, '').replace(/\s+/g, ' ').trim();
  if (!t) return t;
  t = t.toLowerCase().replace(/^(?:a|an|the|is|are|she is|he is|they are)\s+/, '');
  for (const n of names) for (const w of [n, String(n).split(/\s+/)[0]]) {
    if (!w || w.length < 2) continue;
    const e = w.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    t = t.replace(new RegExp(`(^|[^\\p{L}])${e}(?:'s|’s)(?=$|[^\\p{L}])`, 'gu'), "$1another's").replace(new RegExp(`(^|[^\\p{L}])${e}(?=$|[^\\p{L}])`, 'gu'), '$1another');
  }
  t = t.replace(/\b(?:his|her|their) own\b/g, 'own').replace(/\b(?:himself|herself|themselves)\b/g, 'self').replace(/\beach other's\b/g, "another's");
  if (sex === 'girl' || sex === 'boy') {
    const mine = sex === 'girl' ? 'her' : 'his', theirs = sex === 'girl' ? 'his' : 'her';
    t = t.replace(new RegExp(`\\b${mine}\\s+(?=(?:${BODY})\\b)`, 'g'), 'own ').replace(new RegExp(`\\b${theirs}\\s+(?=(?:${BODY})\\b)`, 'g'), "another's ");
  }
  t = t.replace(/\bown own\b/g, 'own');
  if (VERB[t]) t = VERB[t];
  else t = t.replace(/^(\w+ing)\s+(softly|gently|slightly|warmly|shyly|nervously|widely|brightly|happily|sadly|quietly)$/, (m, v) => VERB[v] || v);
  return t;
}
export function normTags(text, opts = {}, max = 8) {
  const out = [], seen = new Set();
  for (const x of String(text || '').split(',')) {
    for (const piece of normTag(x, opts).split(',')) {
      const t = piece.trim();
      // sentences aren't tags: NovelAI reads them as noise
      if (!t || seen.has(t) || (!/::/.test(t) && (t.split(/\s+/).length > 6 || /\b(?:while|because|as (?:she|he|they)|and then|who|which)\b/.test(t)))) continue;
      seen.add(t); out.push(t);
    }
  }
  return out.slice(0, max).join(', ');
}

// ---- figure (chest size): a picker on adult characters' cards, or what their description says ----
export const FIGURES = ['flat chest', 'small breasts', 'medium breasts', 'large breasts', 'huge breasts'];
const FIGURE_TAG = /^(?:\d+(?:\.\d+)?::)?\s*(?:flat chest|flat-chested|small breasts|medium breasts|large breasts|huge breasts|gigantic breasts|big breasts|busty|petite chest)\s*(?:::)?$/i;
// "busty", "big boobs", "D cup", "flat-chested" in plain words → the tag NovelAI knows
export function figureFromText(text) {
  const t = String(text || '').toLowerCase();
  if (/\bflat[- ]?chest(?:ed)?\b|\bno chest\b|\b(?:aa|a)[- ]cup\b/.test(t)) return 'flat chest';
  if (/\b(?:huge|enormous|massive|gigantic)\s+(?:breasts|boobs|chest|bust|tits)\b|\b(?:g|h|i|j)[- ]cup\b/.test(t)) return 'huge breasts';
  if (/\b(?:large|big|full|ample|generous|heavy)\s+(?:breasts|boobs|chest|bust|tits)\b|\bbusty\b|\bvoluptuous\b|\bbuxom\b|\b(?:d|dd|e|f)[- ]cup\b/.test(t)) return 'large breasts';
  if (/\b(?:medium|average|modest)\s+(?:breasts|boobs|chest|bust)\b|\bc[- ]cup\b/.test(t)) return 'medium breasts';
  if (/\b(?:small|petite|little|tiny)\s+(?:breasts|boobs|chest|bust|tits)\b|\bb[- ]cup\b/.test(t)) return 'small breasts';
  return '';
}
// Put the figure in the look, weighted so it holds; only for confirmed adults (anyone else gets no chest-size tag at all).
export function applyFigure(look, { figure = '', text = '', adult = false } = {}) {
  const parts = String(look || '').split(',').map((x) => x.trim()).filter(Boolean);
  const found = parts.find((x) => FIGURE_TAG.test(x));
  const rest = parts.filter((x) => !FIGURE_TAG.test(x));
  if (!adult) return rest.join(', ');
  const pick = FIGURES.includes(figure) ? figure : found ? figureFromText(found.replace(/[\d.:]+/g, ' ')) || found.replace(/^[\d.]+::|::$/g, '').trim() : figureFromText(text);
  if (!pick) return rest.join(', ');
  const at = Math.min(rest.length, rest[0] && /^(girl|boy|other)$/i.test(rest[0]) ? (rest[1] && /^adult$/i.test(rest[1]) ? 2 : 1) : 0);
  rest.splice(at, 0, `1.2::${pick}::`);
  return rest.join(', ');
}

// NovelAI's position grid is 5×5: x/y ∈ {0.1, 0.3, 0.5, 0.7, 0.9}
export const POSITIONS = { 'far left': 0.1, left: 0.3, center: 0.5, middle: 0.5, right: 0.7, 'far right': 0.9 };
export const VERTICALS = { top: 0.3, high: 0.3, upper: 0.3, middle: 0.5, center: 0.5, mid: 0.5, bottom: 0.7, low: 0.7, lower: 0.7 };
const ROLES = ['source', 'target', 'mutual'];

// Spread people who share a spot so nobody is stacked on top of each other.
export function placePeople(people) {
  const xs = [0.1, 0.3, 0.5, 0.7, 0.9];
  const used = new Set();
  return people.map((p, i) => {
    let x = POSITIONS[String(p.position || '').toLowerCase()] ?? xs[Math.round(((i + 1) / (people.length + 1)) * 4)];
    if (used.has(x)) x = xs.filter((v) => !used.has(v)).sort((a, b) => Math.abs(a - x) - Math.abs(b - x))[0] ?? x;
    used.add(x);
    const y = VERTICALS[String(p.vertical || '').toLowerCase()] ?? 0.5;
    return { ...p, x, y };
  });
}

// ---- explicit scenes (adults only, explicit pictures on): danbooru tags NovelAI knows ----
export const SEX_TAGS = {
  acts: ['sex', 'vaginal', 'anal', 'penetration', 'implied sex', 'after sex', 'kissing', 'french kiss', 'deep kiss', 'tongue', 'groping', 'breast grab', 'ass grab',
    'fingering', 'handjob', 'fellatio', 'deepthroat', 'cunnilingus', 'paizuri', '69', 'facesitting', 'tribadism', 'scissoring', 'masturbation', 'mutual masturbation',
    'grinding', 'licking', 'nipple licking', 'neck kiss', 'hickey', 'cum', 'cum in pussy', 'cum on body', 'cum on breasts', 'creampie', 'orgasm', 'squirting', 'ejaculation',
    'penis in vagina', 'cowgirl sex', 'missionary sex', 'doggystyle sex', 'pronebone sex',
    'imminent penetration', 'imminent vaginal', 'thigh sex', 'footjob', 'buttjob', 'breast sucking', 'nipple tweak', 'breast press', 'ear licking', 'kissing neck', 'hug', 'grabbing another\'s breast', 'hand on another\'s ass', 'oral', 'licking penis', 'testicle sucking', 'cooperative fellatio', 'double handjob'],
  positions: ['missionary', 'cowgirl position', 'reverse cowgirl position', 'doggystyle', 'sex from behind', 'prone bone', 'spooning', 'standing sex', 'against wall',
    'suspended congress', 'lotus position', 'mating press', 'girl on top', 'boy on top', 'straddling', 'lying on person', 'on back', 'on stomach', 'all fours', 'kneeling',
    'legs up', 'spread legs', 'leg lock', 'sitting on lap', 'bent over', 'face-to-face', 'pov',
    'sit astride', 'upside-down', 'bend down', 'lying', 'wide spread legs', 'wide spread knees', 'leg grab',
    'reverse suspended congress', 'full nelson', 'amazon position', 'upright straddle', 'reverse upright straddle', 'piledriver (sex)', 'folded', 'top-down bottom-up', 'standing split', 'leg up', 'legs over head', 'on side', 'sitting on person', 'reverse spooning', 'squatting cowgirl position', 'reverse standing position', 'standing missionary', 'symmetrical docking', 'head between thighs', 'carrying', 'against glass', 'on desk', 'on table', 'on couch', 'in shower', 'bathtub', 'leg wrap', 'arms around neck', 'hands on another\'s hips', 'holding another\'s wrist', 'pinned', 'face down ass up'],
  details: ['sweat', 'heavy breathing', 'blush', 'ahegao', 'rolling eyes', 'tongue out', 'open mouth', 'moaning', 'trembling', 'saliva', 'saliva trail', 'motion lines',
    'steam', 'torn clothes', 'clothes pull', 'skirt lift', 'shirt lift', 'panties aside', 'clothed sex', 'bedroom', 'on bed', 'messy sheets', 'pillow grab', 'sheet grab', 'hand on another\'s hip', 'holding hands', 'interlocked fingers',
    'nipples', 'pussy', 'penis', 'erection', 'uncensored', 'motion lines', 'motion blur', 'bouncing breasts', 'jiggle', 'trembling legs', 'arched back', 'toes curling', 'cum drip',
    'sweating', 'excited', 'sexual', 'heart-shaped pupils', 'light smile', 'beautiful body', 'midriff', 'bed', 'pillow', 'head on pillow', 'see-through', 'messy hair', 'disheveled hair', 'hyperrealistic lighting',
    'ass', 'thighs', 'looking back', 'looking up', 'looking down', 'looking at another', 'squatting', 'smug', 'seductive smile', 'wet', 'water drop', 'tears', 'drooling', 'half-closed eyes', 'parted lips', 'biting lip', 'covering mouth', 'hand on own chest', 'clenched teeth', 'fucked silly', 'after vaginal', 'pussy juice', 'condom', 'lingerie', 'stockings', 'garter straps', 'nude', 'completely nude', 'topless', 'bottomless', 'undressing', 'couch', 'desk', 'shower', 'window', 'night', 'dim lighting', 'candlelight'],
  camera: ['dynamic angle', 'full body', 'upper body', 'cowboy shot', 'close-up', 'from above', 'from below', 'from side', 'from behind', 'pov', 'dutch angle', 'extreme light and shadow', 'game cg'],
};
// one-tap combinations, built from the example prompts in the guides
export const SEX_PRESETS = {
  Cowgirl: { act: 'sex, penis in vagina', position: 'cowgirl position, girl on top, straddling', details: 'sweating, excited' },
  Missionary: { act: 'sex, penis in vagina', position: 'missionary, on back, spread legs', details: 'bed, pillow, head on pillow, sweating' },
  'From behind': { act: 'sex, penis in vagina', position: 'doggystyle, sex from behind, bent over', details: 'sweating, heavy breathing' },
  'Prone bone': { act: 'sex', position: 'prone bone, lying, on stomach', details: 'bed, head on pillow, sheet grab' },
  Spooning: { act: 'sex', position: 'spooning, lying', details: 'on bed, messy sheets, blush' },
  'Against the wall': { act: 'sex', position: 'standing sex, against wall, leg grab', details: 'sweating, open mouth' },
  'Making out': { act: 'french kiss, groping', position: 'face-to-face', details: 'blush, heavy breathing, saliva trail' },
  Afterglow: { act: 'after sex', position: 'lying, on back', details: 'on bed, messy sheets, sweat, light smile' },
  'Reverse cowgirl': { act: 'sex, penis in vagina', position: 'reverse cowgirl position, girl on top, straddling', details: 'ass, arched back, sweating, looking back' },
  'Squatting cowgirl': { act: 'sex, penis in vagina', position: 'squatting cowgirl position, girl on top, spread legs', details: 'bouncing breasts, motion lines, sweating' },
  Lotus: { act: 'sex', position: 'lotus position, sitting on person, face-to-face, leg wrap, arms around neck', details: 'hug, blush, heavy breathing' },
  'Mating press': { act: 'sex, penis in vagina', position: 'mating press, on back, legs up, boy on top', details: 'sweat, toes curling, sheet grab' },
  'Legs on shoulders': { act: 'sex', position: 'missionary, leg up, legs over head, on back', details: 'bed, sweating, open mouth' },
  'Full nelson': { act: 'sex', position: 'full nelson, standing sex, spread legs', details: 'trembling, sweating, open mouth' },
  'Carried': { act: 'sex', position: 'suspended congress, carrying, leg wrap, arms around neck', details: 'against wall, sweating, heavy breathing' },
  'Standing from behind': { act: 'sex, penis in vagina', position: 'standing sex, sex from behind, bent over, hands on another\'s hips', details: 'against wall, arched back, sweating' },
  'Bent over desk': { act: 'sex', position: 'sex from behind, bent over, on desk', details: 'clothed sex, skirt lift, sweating' },
  'Face down': { act: 'sex', position: 'top-down bottom-up, face down ass up, sex from behind', details: 'pillow grab, arched back, sweating' },
  'On the side': { act: 'sex', position: 'on side, spooning, leg up', details: 'on bed, messy sheets, heavy breathing' },
  'Standing split': { act: 'sex', position: 'standing split, standing sex, leg up, leg grab', details: 'sweating, open mouth' },
  'Amazon': { act: 'sex', position: 'amazon position, girl on top, squatting', details: 'sweating, smug, looking down' },
  'Upright straddle': { act: 'sex', position: 'upright straddle, sitting on lap, face-to-face, straddling', details: 'hug, kissing, blush' },
  'In the shower': { act: 'sex', position: 'standing sex, in shower, sex from behind, against glass', details: 'wet, steam, water drop, sweating' },
  'Riding on the couch': { act: 'sex', position: 'straddling, girl on top, sitting on person, on couch', details: 'clothed sex, blush, heavy breathing' },
  Oral: { act: 'fellatio, oral', position: 'kneeling, pov', details: 'saliva, blush, looking up' },
  'Oral (her)': { act: 'cunnilingus', position: 'head between thighs, spread legs, on back', details: 'trembling, arched back, sheet grab' },
  'Sixty-nine': { act: '69, oral', position: 'lying on person', details: 'on bed, sweating' },
  'Thigh sex': { act: 'thigh sex, grinding', position: 'lying, on side', details: 'thighs, blush, heavy breathing' },
  'Teasing': { act: 'imminent penetration, grinding', position: 'straddling, girl on top', details: 'blush, seductive smile, looking at another' },
  'Pinned to the bed': { act: 'french kiss, groping', position: 'pinned, on back, holding another\'s wrist, boy on top', details: 'blush, heavy breathing, messy hair' },
};
const SEX_VOCAB = new Set([...SEX_TAGS.acts, ...SEX_TAGS.positions, ...SEX_TAGS.details, ...SEX_TAGS.camera].map((x) => x.toLowerCase()));
// pairing tag from who is in it
export function pairingTag(sexes = []) {
  const g = sexes.filter((x) => x === 'girl').length, b = sexes.filter((x) => x === 'boy').length;
  return g && b ? 'hetero' : g >= 2 ? 'yuri' : b >= 2 ? 'yaoi' : '';
}
// keep the planner's sex tags to the known vocabulary (plus nothing on the banned list)
export function cleanSex(x) {
  if (!x || typeof x !== 'object') return null;
  const pick = (t) => String(t || '').split(',').map((y) => y.trim().toLowerCase()).filter((y) => y && SEX_VOCAB.has(y) && !BANNED.test(y));
  const act = pick(x.act), position = pick(x.position), details = pick(x.details), camera = pick(x.camera);
  return act.length || position.length ? { act: act.slice(0, 6).join(', '), position: position.slice(0, 5).join(', '), details: details.slice(0, 8).join(', '), ...(camera.length ? { camera: camera.slice(0, 3).join(', ') } : {}) } : null;
}

// ---- state of dress: what someone is (not) wearing in THIS moment ----
export const DRESS = ['dressed', 'partly', 'underwear', 'topless', 'bottomless', 'towel', 'nude', 'covered'];
// how undressed: the story's record and the picture plan are merged by taking the more undressed of the two
export const DRESS_RANK = { dressed: 0, partly: 1, underwear: 2, topless: 3, bottomless: 3, towel: 4, covered: 4, nude: 5 };
// the planner (or an edit) may say "naked", "shirtless", "in her underwear"… — map it to a state NovelAI is told about
export function normDress(x) {
  const t = String(x || '').toLowerCase().trim();
  if (!t) return 'dressed';
  if (DRESS.includes(t)) return t;
  if (/\btowel\b/.test(t)) return 'towel';
  if (/\b(?:sheets?|blanket|covers|covered)\b/.test(t)) return 'covered';
  if (/\b(?:bottomless|no (?:pants|panties|underwear)|naked from the waist down)\b/.test(t)) return 'bottomless';
  if (/\b(?:topless|shirtless|bare[- ]chested|bare[- ]breasted|naked from the waist up)\b/.test(t)) return 'topless';
  if (/\b(?:underwear|lingerie|bra|panties|boxers|briefs|undies|thong)\b/.test(t)) return 'underwear';
  if (/\b(?:partly|partial|partially|half|disheveled|dishevelled|unbuttoned|open|undressing|loosened)\b/.test(t)) return 'partly';
  if (/\b(?:nude|naked|unclothed|undressed|bare|nothing|birthday suit|stripped)\b/.test(t)) return 'nude';
  return 'dressed';
}
const UPPER = 'suit|polo|polo shirt|parka|poncho|hood|chemise|negligee|babydoll|nightgown|nightie|pajamas|pyjamas|yukata|hakama|qipao|cheongsam|swimsuit|one-piece swimsuit|school swimsuit|lab coat|shirt|t-shirt|tee|blouse|top|crop top|tank top|camisole|sweater|jumper|hoodie|cardigan|jacket|coat|blazer|vest|waistcoat|tunic|bodice|corset|robe|cloak|cape|kimono|uniform|serafuku|sailor collar|necktie|tie|bow tie|collared shirt|dress shirt|turtleneck|sweatshirt|armor|armour|breastplate|bra|sports bra|bikini top|dress|gown|sundress|jumpsuit|overalls|leotard|bodysuit|apron|scarf|shawl|sleeves|collar|neckline';
const LOWER = 'sweatpants|track pants|tracksuit|sarong|garter|garter straps|hakama|skirt|miniskirt|pleated skirt|pants|trousers|jeans|shorts|leggings|tights|pantyhose|stockings|thighhighs|thigh highs|socks|kneehighs|panties|underwear|briefs|boxers|bikini bottom|garter belt|belt|dress|gown|sundress|jumpsuit|overalls|leotard|bodysuit|uniform';
const FEET = 'hat|cap|beanie|gloves|mittens|shoes|boots|sneakers|heels|high heels|sandals|loafers|slippers';
const WORN = new RegExp(`\\b(?:${[UPPER, LOWER, FEET].join('|')})s?\\b|^wearing\\b|\\bclothes\\b|\\bclothing\\b|\\boutfit\\b|\\battire\\b`, 'i');
const UPPER_RE = new RegExp(`\\b(?:${UPPER})s?\\b`, 'i');
const UNDER = /\b(?:bra|panties|underwear|lingerie|briefs|boxers|thong|bikini)\b/i;
// tags that draw a whole outfit by themselves ("maid", "nurse", "bunny girl") — gone when they're out of their clothes
const ROLE_OUTFIT = /^(?:\d+(?:\.\d+)?::)?\s*(?:maid|french maid|maid headdress|nurse|nurse cap|nun|miko|shrine maiden|bunny girl|playboy bunny|cheerleader|waitress|policewoman|police|soldier|military|office lady|knight|stewardess|flight attendant|idol|bride|wedding dress|witch hat|gym uniform|business suit|formal|casual)\s*(?:::)?$/i;
const LOWER_RE = new RegExp(`\\b(?:${LOWER})s?\\b`, 'i');
// The look minus the clothes they've taken off; jewellery, glasses, hair ribbons and the like stay.
export function undress(look, dress) {
  const parts = String(look || '').split(',').map((x) => x.trim()).filter(Boolean);
  if (!['partly', 'underwear', 'topless', 'bottomless', 'towel', 'nude', 'covered'].includes(dress)) return parts.join(', ');
  return parts.filter((t) => {
    if (dress === 'partly') return true; // their clothing tags say what's open/off
    if (ROLE_OUTFIT.test(t)) return false;
    if (dress === 'topless') return !UPPER_RE.test(t) || /\b(skirt|pants|jeans|shorts|trousers)\b/i.test(t);
    if (dress === 'bottomless') return !LOWER_RE.test(t) || (UPPER_RE.test(t) && !/\b(?:dress|gown|sundress|jumpsuit|overalls|leotard|bodysuit|uniform)\b/i.test(t));
    if (dress === 'underwear') return !WORN.test(t) || UNDER.test(t);
    return !WORN.test(t); // nude / covered
  }).join(', ');
}
// Someone out of their clothes: their clothing tags lose everything they took off, and NovelAI is told
// (per person, in their own negative prompt) not to paint clothes back on.
export function undressClothing(clothing, dress) {
  if (!['underwear', 'topless', 'bottomless', 'towel', 'nude', 'covered'].includes(dress)) return String(clothing || '');
  return undress(clothing, dress);
}
export function clothesUc(dress) {
  return { nude: 'clothes, clothing, shirt, jacket, coat, sweater, hoodie, dress, skirt, pants, jeans, shorts, uniform, bra, panties, underwear, socks, shoes, stockings',
    topless: 'shirt, jacket, coat, sweater, hoodie, top, bra, dress', bottomless: 'skirt, pants, jeans, shorts, panties, underwear, dress', underwear: 'shirt, jacket, coat, sweater, hoodie, dress, skirt, pants, jeans, shorts, uniform',
    covered: 'shirt, jacket, coat, sweater, hoodie, dress, skirt, pants, jeans, uniform', towel: 'shirt, jacket, coat, sweater, hoodie, dress, skirt, pants, jeans, uniform, bra, panties' }[dress] || '';
}
// Tags that say how they're dressed. Explicit only when allowed; otherwise a modest version that still reads true.
export function dressTags(dress, { explicit = false, sex = '' } = {}) {
  if (explicit) {
    // don't shy away: what a naked body shows, uncensored (adults only — this path is only taken when everyone shown is a confirmed adult)
    const body = sex === 'girl' ? { nude: 'nipples, pussy', topless: 'nipples', bottomless: 'pussy', partly: '' } : sex === 'boy' ? { nude: 'penis', topless: '', bottomless: 'penis', partly: '' } : {};
    return [{ nude: 'completely nude, nude', topless: 'topless', bottomless: 'bottomless', underwear: 'underwear only', towel: 'naked towel, towel, bare shoulders', covered: 'naked sheet, bare shoulders', partly: '' }[dress] || '', body[dress] || ''].filter(Boolean).join(', ');
  }
  return { nude: 'under covers, blanket, bare shoulders', topless: 'covering with blanket, bare shoulders', bottomless: 'under covers, blanket', towel: 'towel, bare shoulders', underwear: 'wrapped in blanket, bare shoulders',
    covered: 'under covers, bare shoulders', partly: '' }[dress] || '';
}

// Turn a shot plan into a V4.5 base prompt + one caption per person (appearance, then pose/expression/role#action).
// looks: { name → appearance tags }
// Expression words baked into a saved look ("smile", "blush") would freeze every picture into that face — the moment decides.
const FACE_RE = /^(?:light |slight |gentle |soft |big |wide |warm |shy |sad |evil |seductive |closed-mouth |open-mouth )?(?:smile|smiling|grin|grinning|smirk|:d|:\)|;\)|:o|:p|blush|blushing|frown|frowning|pout|pouting|expressionless|happy|sad|angry|annoyed|surprised|open mouth|closed mouth|closed eyes|one eye closed|wink|half-closed eyes|looking at viewer|tongue out|laughing|crying|tears|embarrassed|nervous|serious)$/i;
export const faceless = (look) => String(look || '').split(',').map((x) => x.trim()).filter((x) => x && !FACE_RE.test(x)).join(', ');
// V4.5 weighting: "1.25::tags::" makes the model honour them more strongly
const weigh = (t, w) => (t ? `${w}::${t}::` : '');

// ---------- prompt hygiene ----------
// Close framings don't show feet: shoe/sock tags there make the model pull the camera back (smaller faces).
const CLOSE = /\b(portrait|close-up|closeup|upper body|cowboy shot|face focus|bust|headshot|head shot|from chest up|waist up)\b/i;
const FOOTWEAR = /\b(sneakers|boots|shoes|heels|high heels|sandals|socks|stockings|thighhighs|thigh highs|kneehighs|knee highs|loafers|slippers|footwear|barefoot|toes|feet)\b/i;
export const isClose = (camera) => CLOSE.test(String(camera || ''));
// Drop repeated tags (case-insensitive); weighted groups like 1.3::a, b:: stay whole.
export function dedupeTags(text) {
  const groups = [];
  const masked = String(text || '').replace(/-?\d+(?:\.\d+)?::[\s\S]*?::/g, (m) => `\u0000${groups.push(m) - 1}\u0000`);
  const seen = new Set(), out = [];
  for (const part of masked.split(',')) {
    const t = part.trim().replace(/\u0000(\d+)\u0000/g, (_, i) => groups[i]); if (!t) continue;
    const k = t.toLowerCase();
    if (seen.has(k)) continue; seen.add(k); out.push(t);
  }
  return out.join(', ');
}
// The model doesn't know who "Mindy" or "you" is: in the scene sentence, names become short looks ("the blonde-haired woman").
function describe(look, sex) {
  const hair = String(look || '').match(/\b((?:very |extremely )?(?:long|short|medium|shoulder-length)?\s*(?:wavy|curly|straight|messy)?\s*([a-z]+(?:-[a-z]+)?)\s+hair)\b/i);
  const colour = hair ? hair[2].toLowerCase() : '';
  const who = sex === 'boy' ? 'man' : sex === 'girl' ? 'woman' : 'person';
  return colour && !/^(long|short|medium|wavy|curly|straight|messy)$/.test(colour) ? `the ${colour}-haired ${who}` : `the ${who}`;
}
export function naturalMoment(text, people = [], protagonist = '') {
  let s = String(text || '');
  const plain = people.map((p) => describe(p.look, p.sex));
  const side = (x) => (x == null ? '' : x < 0.45 ? ' on the left' : x > 0.55 ? ' on the right' : ' in the middle');
  const nameOf = (p) => { const d = describe(p.look, p.sex); return plain.filter((x) => x === d).length > 1 ? d + side(p.x) : d; };
  for (const p of people) {
    const d = nameOf(p), first = String(p.name).split(/\s+/)[0];
    for (const n of [p.name, first].filter((x) => x && x.length > 1)) s = s.replace(new RegExp(`\\b${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:'s)?\\b`, 'g'), (m) => (m.endsWith("'s") ? `${d}'s` : d));
  }
  const me = people.find((p) => p.name === protagonist);
  const you = me ? nameOf(me) : 'the protagonist';
  const STOP = /^(and|at|in|on|to|with|from|for|as|while|into|onto|by|of|the|a|an|too|both|all|again|back|close|there|here|now)$/i;
  s = s.replace(/\byourself\b/gi, 'themselves').replace(/\byour\b/gi, `${you}'s`)
    .replace(/\byou\s+(are|were|have|do)\b/gi, (m, v) => `${you} ${({ are: 'is', were: 'was', have: 'has', do: 'does' })[v.toLowerCase()]}`)
    .replace(/\byou\s+([a-z]+)\b/gi, (m, v) => (STOP.test(v) || /(?:s|ed|ing|ly)$/i.test(v) ? `${you} ${v}` : `${you} ${v}${/(?:sh|ch|x|z|o)$/i.test(v) ? 'es' : 's'}`))
    .replace(/\byou\b/gi, you);
  return s.replace(/\bthe the\b/gi, 'the').replace(/(^|[.!?]\s+)([a-z])/g, (m, a, c) => a + c.toUpperCase());
}

// ---------- V5 reads plain language ----------
// Sentences that may be shown to the picture model: nothing child-like or non-consensual ever; nothing sexual or undressed
// unless explicit is allowed; no kissing or touching when someone shown isn't a confirmed adult; and when somebody is out of
// their clothes, no sentence that puts clothes back on. Spoken lines are cut (V5 would write them into the picture).
const INTIMATE = /\b(?:kiss\w*|make out|making out|caress\w*|fondl\w*|grop\w*|seduc\w*|sensual\w*|lust\w*|arous\w*|moan\w*|cleavage|thighs?|in bed together|on (?:his|her|their) lap)\b/i;
export function safeProse(text, { explicit = false, bare = false, allAdult = true, tender = false, max = 700 } = {}) {
  const t = String(text || '').replace(/["“][^"”]*["”]/g, '').replace(/\s+/g, ' ').replace(/\s+([,.;!?])/g, '$1').trim();
  let out = '';
  for (const raw of t.split(/(?<=[.!?])\s+/)) {
    const x = raw.trim();
    if (!x || /^\W*(?:(?:she|he|they|you|i|[A-Z]\w+) )?(?:says?|asks?|whispers?|murmurs?|shouts?|replies|adds?|mutters?)\W*$/i.test(x) || BANNED.test(x) || (!explicit && NSFW_WORDS.test(x)) || (!allAdult && INTIMATE.test(x)) || (bare && WORN.test(x)) || (tender && (DISTRESS.test(x) || /\b(?:resist\w*|against (?:his|her|their) will|begs?|pleads?|trapped|held down)\b/i.test(x)))) continue;
    if (out && out.length + x.length + 1 > max) break;
    out = `${out} ${x}`.trim().slice(0, max);
  }
  return out;
}

// Words the player typed (or a title, or a spoken line), sentence by sentence: the same limits, but quotes are left in.
export function cutUnsafe(text, { explicit = false, adults = true } = {}) {
  return String(text || '').replace(/\s+/g, ' ').trim().split(/(?<=[.!?])\s+/).filter((x) => x && !BANNED.test(x) && (explicit || !NSFW_WORDS.test(x)) && (adults || !INTIMATE.test(x))).join(' ');
}

export function planToPrompt(plan, looks = {}, { nsfw = false, protagonist = '', v5 = false, allAdult = true } = {}) {
  const people = placePeople((plan.people || []).filter((p) => p && p.name).slice(0, 6));
  const sexual = nsfw && (!!plan.sex || people.some((p) => p.dress && p.dress !== 'dressed')); // nothing that reads as unwilling next to anything intimate
  const chars = people.map((p) => {
    const close = isClose(plan.camera);
    const rawLook = faceless(undress(looks[p.name] || p.look || '', p.dress));
    const look = characterCaption(close ? rawLook.split(',').map((x) => x.trim()).filter((x) => x && !FOOTWEAR.test(x)).join(', ') : rawLook);
    const act = p.action && p.action.tag ? `${ROLES.includes(p.action.role) ? p.action.role : 'mutual'}#${clip(p.action.tag, 40).trim()}` : null;
    // order: who (adult) → look → face (weighted, so it isn't drowned out) → gaze → state of dress → body language → interaction
    const own = (t) => normTags(t, { sex: look.sex }, 12);
    p = { ...p, pose: own(p.pose), expression: own(p.expression), gaze: own(p.gaze) };
    const face = weigh(tags(p.expression).join(', '), 1.3);
    const caption = [look.caption.replace(/^(girl|boy|other)(,\s*|$)/, (m0, sx, sep) => (nsfw ? `${sx}, adult${sep}` : m0)), face, ...tags(p.gaze),
      weigh(dressTags(p.dress, { explicit: nsfw, sex: look.sex }), 1.3), ...tags(undressClothing(p.clothing, p.dress)), weigh(tags(p.pose).join(', '), 1.15), act].filter(Boolean).join(', ');
    // dressed people in an explicit picture keep their clothes on (each character has its own negative prompt)
    const uc = nsfw && (!p.dress || p.dress === 'dressed') ? 'nude, naked, topless, bottomless, nipples, exposed breasts, pussy, penis, undressing' : clothesUc(p.dress);
    // V5: tags for how they look, then a plain sentence for what they're doing
    const doing = v5 ? safeProse(p.does, { tender: sexual, explicit: nsfw, bare: !!p.dress && p.dress !== 'dressed' && p.dress !== 'partly', allAdult, max: 300 }) : '';
    return { name: p.name, sex: look.sex, does: doing, caption: dedupeTags(caption).slice(0, 1000), uc, x: p.x, y: p.y ?? 0.5, look: rawLook };
  });
  const actionTags = [...new Set(people.map((p) => p.action?.tag && clip(p.action.tag, 40).trim()).filter(Boolean))];
  const penetrative = nsfw && plan.sex && /\b(sex|vaginal|anal|penetration|penis in vagina|cowgirl sex|missionary sex|doggystyle sex|pronebone sex)\b/.test(String(plan.sex.act));
  const sexTags = nsfw && plan.sex ? [...new Set([pairingTag(chars.map((c) => c.sex)), ...tags(plan.sex.act), ...tags(plan.sex.position), ...tags(plan.sex.details), ...tags(plan.sex.camera),
    'uncensored', ...(penetrative ? ['penis', 'pussy', 'motion lines'] : [])].filter(Boolean))] : [];
  const extraTags = tags(plan.extra); // tags the player added themselves
  const propTags = tags(plan.props); // concrete objects from the passage
  const base = [
    chars.length ? countTags(chars.map((c) => c.sex)) : 'no humans',
    ...sexTags, ...extraTags,
    // what they're doing together and the concrete props in the passage come right up front so they aren't lost
    ...actionTags.map((t) => weigh(t, 1.15)), ...propTags, ...tags(plan.setting), ...tags(plan.camera), ...tags(plan.lighting), ...tags(plan.mood), ...tags(plan.motion),
  ].filter(Boolean).join(', ');
  const isBareDress = (d) => ['underwear', 'topless', 'bottomless', 'towel', 'nude', 'covered'].includes(d);
  const bare = people.some((p) => isBareDress(p.dress));
  const allBare = people.length > 0 && people.every((p) => isBareDress(p.dress));
  if (v5) {
    const who = chars.map((c) => ({ name: c.name, sex: c.sex, look: c.look, x: c.x }));
    for (const c of chars) { if (c.does) c.caption = `${c.caption}. ${naturalMoment(c.does, who, protagonist)}`.slice(0, 1300); }
    const prose = naturalMoment(safeProse(plan.summary || [plan.natural, plan.moment].filter(Boolean).join(' '), { explicit: nsfw, bare: allBare, allAdult, tender: sexual, max: 800 }), who, protagonist);
    for (const c of chars) { delete c.look; delete c.does; }
    return { base: dedupeTags(base), prose, chars };
  }
  const natural = allBare && WORN.test(plan.natural || plan.moment || '') ? '' : naturalMoment(clip(plan.natural || plan.moment || '', 320).replace(/\s+/g, ' ').trim(), chars.map((c) => ({ name: c.name, sex: c.sex, look: c.look, x: c.x })), protagonist);
  for (const c of chars) { delete c.look; delete c.does; }
  const clean = dedupeTags(base);
  return { base: natural ? `${clean}. ${natural}` : clean, chars };
}

// Never in any picture: anything child-like or non-consensual (stripped from every plan, whatever the planner wrote).
const BANNED = /\b(?:loli\w*|shota\w*|child\w*|kids?|toddler|infant|underage|minors?|preteen|teen\w*|young (?:girl|boy)|little (?:girl|boy)|schoolgirl|school uniform|elementary|aged down|petite child|rape\w*|non-?con\w*|forced|unwilling|unconscious|asleep sex|sleep sex|drugged|restrained against will)\b/i;
// Distress next to anything sexual reads as non-consent, so it is removed there; in ordinary scenes tears are just emotion.
const DISTRESS = /\b(?:crying|cry|tears|tearing up|sobbing|sob|struggling|scared|terrified|fear|afraid|pained expression|in pain)\b/i;
const noDistress = (t) => String(t || '').split(',').map((x) => x.trim()).filter((x) => x && !DISTRESS.test(x)).join(', ');
export const cleanTags = (t, n) => String(t ?? '').split(',').map((x) => x.trim()).filter((x) => x && !BANNED.test(x)).join(', ').slice(0, n);

// A prompt the player typed: drop banned tags always; drop sexual/undressing tags too unless explicit is allowed.
const NSFW_WORDS = /\b(?:nsfw|nude|naked|topless|bottomless|lingerie|underwear|panties|bra|nipples?|areolae|breasts? (?:out|grab)|sex|vaginal|anal|penis|pussy|vagina|cum\w*|creampie|fellatio|cunnilingus|paizuri|handjob|fingering|masturbat\w*|orgasm|ahegao|straddl\w*|spread legs|undress\w*|missionary|doggystyle|cowgirl position|hetero|yuri|yaoi|penetration|erection|testicles|ejaculation|squirting)\b/i;
export function cleanPromptText(text, { explicit = false, max = 1600 } = {}) {
  return String(text || '').split(',').map((x) => x.trim()).filter((x) => x && !BANNED.test(x) && (explicit || !NSFW_WORDS.test(x))).join(', ').slice(0, max);
}

export function cleanPlan(raw, allowed = []) {
  const p = raw && typeof raw === 'object' ? raw : {};
  const sex = cleanSex(p.sex);
  const names = new Map(allowed.map((n) => [String(n).toLowerCase(), n]));
  const firstNames = new Map(allowed.map((n) => [String(n).split(/\s+/)[0].toLowerCase(), n]));
  const people = [];
  for (const x of Array.isArray(p.people) ? p.people : []) {
    const key = String(x?.name || '').toLowerCase().trim();
    const name = names.get(key) || firstNames.get(key.split(/\s+/)[0]);
    if (!name || people.some((q) => q.name === name)) continue;
    const a = x.action && typeof x.action === 'object' ? x.action : null;
    const vPos = Object.keys(VERTICALS).includes(String(x.vertical || '').toLowerCase()) ? String(x.vertical).toLowerCase() : null;
    people.push({
      name, position: Object.keys(POSITIONS).includes(String(x.position).toLowerCase()) ? String(x.position).toLowerCase() : 'center',
      ...(vPos && vPos !== 'middle' && vPos !== 'center' && vPos !== 'mid' ? { vertical: vPos } : {}),
      pose: cleanTags(normTags(x.pose, { names: allowed }, 7), 260), expression: cleanTags(normTags(x.expression, { names: allowed }, 6), 160),
      clothing: cleanTags(normTags(x.clothing, { names: allowed }, 10), 160), gaze: cleanTags(normTags(x.gaze, { names: allowed }, 2), 80),
      dress: normDress(x.dress),
      ...(x.does && !BANNED.test(x.does) ? { does: clip(String(x.does).replace(/\s+/g, ' ').trim(), 280) } : {}),
      action: a?.tag && !BANNED.test(a.tag) ? { tag: clip(normTag(a.tag, { names: allowed }), 40), role: ROLES.includes(a.role) ? a.role : 'mutual', with: clip(a.with, 60) } : null,
    });
    if (people.length >= 4) break;
  }
  const sexual = !!sex || people.some((q) => ['partly', 'underwear', 'topless', 'nude'].includes(q.dress) || NSFW_WORDS.test(`${q.clothing}, ${q.pose}, ${q.expression}, ${q.action?.tag || ''}`) || /\b(kiss\w*|embrac\w*|caress\w*|groping|on bed|lying on|pinned)\b/i.test(`${q.pose}, ${q.action?.tag || ''}`));
  if (sexual) for (const q of people) { q.expression = noDistress(q.expression); q.pose = noDistress(q.pose); }
  const props = cleanTags(normTags(p.props, { names: allowed }, 10), 220);
  return {
    ...(p.summary && !BANNED.test(p.summary) ? { summary: clip(p.summary, 950) } : {}),
    moment: clip(p.moment, 300), moved: p.moved === true || p.moved === 'true',
    ...(props ? { props } : {}),
    setting: cleanTags(normTags(p.setting, { names: allowed }, 12), 340), camera: cleanTags(normTags(p.camera, {}, 3), 120),
    lighting: cleanTags(normTags(p.lighting, {}, 4), 120), mood: cleanTags(normTags(p.mood, {}, 3), 120), motion: cleanTags(normTags(p.motion, {}, 4), 120), natural: BANNED.test(p.natural || '') ? '' : clip(p.natural, 300), people,
    lines: (Array.isArray(p.lines) ? p.lines : []).map((l) => {
      const key = String(l?.who || '').toLowerCase().trim();
      const who = names.get(key) || firstNames.get(key.split(/\s+/)[0]);
      const text = clip(String(l?.text || '').replace(/^\s*["“”']+|["“”']+\s*$/g, '').trim(), 120);
      return who && text && !BANNED.test(text) && people.some((q) => q.name === who) ? { who, text, how: ['talk', 'shout', 'whisper', 'thought', 'shaky'].includes(l?.how) ? l.how : 'talk' } : null;
    }).filter(Boolean).slice(-2),
    ...(sex && people.length ? { sex } : {}),
    ...(p.extra ? { extra: cleanTags(p.extra, 400) } : {}),
  };
}
