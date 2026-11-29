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

const clip = (s, n) => String(s ?? '').slice(0, n);
const tags = (s) => String(s || '').split(',').map((t) => t.trim()).filter(Boolean);
// NovelAI's position grid is 5×5: x/y ∈ {0.1, 0.3, 0.5, 0.7, 0.9}
export const POSITIONS = { 'far left': 0.1, left: 0.3, center: 0.5, middle: 0.5, right: 0.7, 'far right': 0.9 };
const ROLES = ['source', 'target', 'mutual'];

// Spread people who share a spot so nobody is stacked on top of each other.
export function placePeople(people) {
  const xs = [0.1, 0.3, 0.5, 0.7, 0.9];
  const used = new Set();
  return people.map((p, i) => {
    let x = POSITIONS[String(p.position || '').toLowerCase()] ?? xs[Math.round(((i + 1) / (people.length + 1)) * 4)];
    if (used.has(x)) x = xs.filter((v) => !used.has(v)).sort((a, b) => Math.abs(a - x) - Math.abs(b - x))[0] ?? x;
    used.add(x);
    return { ...p, x };
  });
}

// ---- state of dress: what someone is (not) wearing in THIS moment ----
export const DRESS = ['dressed', 'partly', 'underwear', 'topless', 'nude', 'covered'];
const UPPER = 'shirt|t-shirt|tee|blouse|top|crop top|tank top|camisole|sweater|jumper|hoodie|cardigan|jacket|coat|blazer|vest|waistcoat|tunic|bodice|corset|robe|cloak|cape|kimono|uniform|serafuku|sailor collar|necktie|tie|bow tie|collared shirt|dress shirt|turtleneck|sweatshirt|armor|armour|breastplate|bra|sports bra|bikini top|dress|gown|sundress|jumpsuit|overalls|leotard|bodysuit|apron|scarf|shawl|sleeves|collar|neckline';
const LOWER = 'skirt|miniskirt|pleated skirt|pants|trousers|jeans|shorts|leggings|tights|pantyhose|stockings|thighhighs|thigh highs|socks|kneehighs|panties|underwear|briefs|boxers|bikini bottom|garter belt|belt|dress|gown|sundress|jumpsuit|overalls|leotard|bodysuit|uniform';
const FEET = 'shoes|boots|sneakers|heels|high heels|sandals|loafers|slippers';
const WORN = new RegExp(`\\b(?:${[UPPER, LOWER, FEET].join('|')})s?\\b|^wearing\\b|\\bclothes\\b|\\bclothing\\b|\\boutfit\\b|\\battire\\b`, 'i');
const UPPER_RE = new RegExp(`\\b(?:${UPPER})s?\\b`, 'i');
const UNDER = /\b(?:bra|panties|underwear|lingerie|briefs|boxers|thong|bikini)\b/i;
// The look minus the clothes they've taken off; jewellery, glasses, hair ribbons and the like stay.
export function undress(look, dress) {
  const parts = String(look || '').split(',').map((x) => x.trim()).filter(Boolean);
  if (!['partly', 'underwear', 'topless', 'nude', 'covered'].includes(dress)) return parts.join(', ');
  return parts.filter((t) => {
    if (dress === 'partly') return true; // their clothing tags say what's open/off
    if (dress === 'topless') return !UPPER_RE.test(t) || /\b(skirt|pants|jeans|shorts|trousers)\b/i.test(t);
    if (dress === 'underwear') return !WORN.test(t) || UNDER.test(t);
    return !WORN.test(t); // nude / covered
  }).join(', ');
}
// Tags that say how they're dressed. Explicit only when allowed; otherwise a modest version that still reads true.
export function dressTags(dress, { explicit = false } = {}) {
  if (explicit) return { nude: 'completely nude, nude', topless: 'topless', underwear: 'underwear only', covered: 'naked sheet, bare shoulders', partly: '' }[dress] || '';
  return { nude: 'under covers, blanket, bare shoulders', topless: 'covering with blanket, bare shoulders', underwear: 'wrapped in blanket, bare shoulders',
    covered: 'under covers, bare shoulders', partly: '' }[dress] || '';
}

// Turn a shot plan into a V4.5 base prompt + one caption per person (appearance, then pose/expression/role#action).
// looks: { name → appearance tags }
export function planToPrompt(plan, looks = {}, { nsfw = false } = {}) {
  const people = placePeople((plan.people || []).filter((p) => p && p.name).slice(0, 6));
  const chars = people.map((p) => {
    const look = characterCaption(undress(looks[p.name] || p.look || '', p.dress));
    const act = p.action && p.action.tag ? `${ROLES.includes(p.action.role) ? p.action.role : 'mutual'}#${clip(p.action.tag, 40).trim()}` : null;
    // order that works best: who (adult) → look → state of dress → pose → expression → interaction
    const caption = [look.caption.replace(/^(girl|boy|other)(,\s*|$)/, (m0, sx, sep) => (nsfw ? `${sx}, adult${sep}` : m0)),
      ...tags(dressTags(p.dress, { explicit: nsfw })), ...tags(p.clothing), ...tags(p.pose), ...tags(p.expression), act].filter(Boolean).join(', ').slice(0, 900);
    return { name: p.name, sex: look.sex, caption, x: p.x, y: 0.5 };
  });
  const actionTags = [...new Set(people.map((p) => p.action?.tag && clip(p.action.tag, 40).trim()).filter(Boolean))];
  const base = [
    chars.length ? countTags(chars.map((c) => c.sex)) : 'no humans',
    ...tags(plan.setting), ...tags(plan.camera), ...tags(plan.lighting), ...tags(plan.mood), ...actionTags,
  ].filter(Boolean).join(', ');
  const natural = clip(plan.natural || plan.moment || '', 300).replace(/\s+/g, ' ').trim();
  return { base: natural ? `${base}. ${natural}` : base, chars };
}

// Never in any picture: anything child-like or non-consensual (stripped from every plan, whatever the planner wrote).
const BANNED = /\b(?:loli\w*|shota\w*|child\w*|kids?|toddler|infant|underage|minors?|preteen|teen\w*|young (?:girl|boy)|little (?:girl|boy)|schoolgirl|school uniform|elementary|aged down|petite child|rape\w*|non-?con\w*|forced|unwilling|unconscious|asleep sex|sleep sex|drugged|crying|tears|struggling|restrained against will)\b/i;
const cleanTags = (t, n) => String(t ?? '').split(',').map((x) => x.trim()).filter((x) => x && !BANNED.test(x)).join(', ').slice(0, n);

export function cleanPlan(raw, allowed = []) {
  const p = raw && typeof raw === 'object' ? raw : {};
  const names = new Map(allowed.map((n) => [String(n).toLowerCase(), n]));
  const firstNames = new Map(allowed.map((n) => [String(n).split(/\s+/)[0].toLowerCase(), n]));
  const people = [];
  for (const x of Array.isArray(p.people) ? p.people : []) {
    const key = String(x?.name || '').toLowerCase().trim();
    const name = names.get(key) || firstNames.get(key.split(/\s+/)[0]);
    if (!name || people.some((q) => q.name === name)) continue;
    const a = x.action && typeof x.action === 'object' ? x.action : null;
    people.push({
      name, position: Object.keys(POSITIONS).includes(String(x.position).toLowerCase()) ? String(x.position).toLowerCase() : 'center',
      pose: cleanTags(x.pose, 200), expression: cleanTags(x.expression, 120), clothing: cleanTags(x.clothing, 160),
      dress: DRESS.includes(String(x.dress || '').toLowerCase()) ? String(x.dress).toLowerCase() : 'dressed',
      action: a?.tag && !BANNED.test(a.tag) ? { tag: clip(a.tag, 40), role: ROLES.includes(a.role) ? a.role : 'mutual', with: clip(a.with, 60) } : null,
    });
    if (people.length >= 4) break;
  }
  return {
    moment: clip(p.moment, 300), setting: cleanTags(p.setting, 300), camera: cleanTags(p.camera, 120), lighting: cleanTags(p.lighting, 120),
    mood: cleanTags(p.mood, 120), natural: BANNED.test(p.natural || '') ? '' : clip(p.natural, 300), people,
  };
}
