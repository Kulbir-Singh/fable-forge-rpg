// A character's look, complete enough that every picture draws the same person. A description like "brown hair, tall" leaves
// the rest to the art model, which makes up something new each time. When the main picture is painted, whatever is missing is
// decided first and kept with the look: the portrait and every story picture after it are drawn from the same words.
const COLOUR = '(?:black|dark|brown|light|blonde?|platinum|golden|honey|red|auburn|ginger|copper|chestnut|orange|white|silver|gr[ea]y|pink|blue|purple|violet|lavender|green|teal|aqua|turquoise|hazel|amber|yellow|gold|burgundy|crimson|streaked|two-tone|multicolored|gradient|ash|strawberry|raven|sandy)';
const PARTS = [
  ['hair colour', new RegExp(`\\b${COLOUR}(?:[ -]\\p{L}+){0,3} hair\\b|\\bblonde?\\b|\\bbrunette\\b|\\bredhead\\b`, 'iu')],
  ['hair length', /\b(?:very long|long|medium|short|very short|shoulder-length|chin-length|waist-length|cropped)(?:[ -]\p{L}+){0,3} hair\b|\b(?:pixie|bob|buzz) cut\b/iu],
  ['hair style', /\b(?:straight|wavy|curly|messy|spiked|slicked(?:-back)?|loose|layered|frizzy|tousled|fluffy) hair\b|\bhair (?:down|up|bun|tied|over)\b|\b(?:pony|twin|pig)[ -]?tails?\b|\bbraids?\b|\bbraided\b|\bbun\b|\bhalf updo\b|\bupdo\b|\bdreadlocks\b|\bafro\b|\bundercut\b|\bbob cut\b|\bpixie cut\b|\bbuzz cut\b|\bcrew cut\b|\bcornrows\b|\bmohawk\b/iu],
  ['fringe', /\bbangs\b|\bhair between eyes\b|\bparted hair\b|\bforehead\b|\bmiddle part\b|\bside part\b/iu],
  ['eye colour', new RegExp(`\\b${COLOUR}(?:[ -]\\p{L}+)? eyes\\b|\\bheterochromia\\b`, 'iu')],
  ['skin', /\bskin\b|\btan(?:ned|lines)?\b/iu],
  ['mark', /\bfreckles\b|\bmole\b|\bbeauty mark\b|\bdimples?\b|\bscars?\b|\bstubble\b|\bbeard\b|\bmustache\b|\bgoatee\b|\bfacial hair\b|\bthick eyebrows\b|\bthin eyebrows\b|\bfacial mark\b|\btattoos?\b/iu],
];
const BALD = /\bbald\b|\bshaved head\b/i, NO_HAIR = new Set(['hair colour', 'hair length', 'hair style', 'fringe']);
const NOT_HERE = /\b(?:loli\w*|shota\w*|child\w*|kids?|teen\w*|young|little|girl|boy|breasts?|nude|naked|nipples?|sexy|erotic|chest)\b/i;
const tags = (s) => String(s || '').split(',').map((x) => x.trim()).filter(Boolean);
const same = (a, b) => a.toLowerCase() === b.toLowerCase();

// what a look doesn't say yet
export function missingParts(look) {
  const t = String(look || ''), bald = BALD.test(t);
  return PARTS.filter(([k, re]) => !re.test(t) && !(bald && NO_HAIR.has(k))).map(([k]) => k);
}
// the look without what was decided last time, so painting a new main picture can come out different
export function withoutFill(look, fill) {
  const f = tags(fill); return f.length ? tags(look).filter((t) => !f.some((x) => same(x, t))).join(', ') : String(look || '');
}
export function lookRequest({ look = '', about = '', genre = '', before = '' } = {}) {
  const need = missingParts(look);
  return { need, system: 'You settle the missing details of ONE character\'s face and hair for an illustrator, so that every picture shows the same person. ' +
      'Reply with JSON only, one short danbooru-style tag for each detail asked for, e.g. {"hair colour": "dark brown hair", "hair length": "long hair", "hair style": "wavy hair", "fringe": "side-swept bangs", "eye colour": "green eyes", "skin": "tan skin", "mark": "freckles"}. ' +
      'Follow the description wherever it says anything; otherwise choose something specific that suits them. Never contradict what is given. Use "" for a detail that can\'t apply (an animal, a covered face). Face and hair only: no clothes, no body, no age, no expression.',
    user: `Setting: ${String(genre).slice(0, 80)}\nAlready settled: ${String(look).slice(0, 800) || 'nothing'}\nDescription: ${String(about).slice(0, 1200) || 'none'}${before ? `\nThe last picture had: ${String(before).slice(0, 200)}. Try something else where the description leaves it open.` : ''}\nDetails needed: ${need.join(', ')}\n\nJSON:` };
}
// → { look, fill }: only the missing details, only as what they are
export function settleLook(look, reply) {
  const need = missingParts(look), fill = [];
  if (reply && typeof reply === 'object') for (const [k, re] of PARTS) {
    if (!need.includes(k)) continue;
    const t = String(reply[k] ?? '').split(',')[0].replace(/["*_:.()[\]{}]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
    if (!t || t.length > 40 || !re.test(t) || NOT_HERE.test(t) || fill.some((x) => same(x, t))) continue;
    if (tags(look).some((x) => same(x, t))) continue;
    fill.push(t);
  }
  return { look: [...tags(look), ...fill].join(', '), fill: fill.join(', ') };
}
