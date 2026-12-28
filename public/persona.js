// 🧠 Who a character is underneath: built once from their traits and story, shown (and editable) on their card, played by
// the narrator, their texts, the chapter plans and their life off-screen. Big moments can shift it, one thing at a time.
export const PERSONA_FIELDS = [
  ['core', 'Underneath', 'who they are when nobody is performing, in one line'],
  ['want', 'Wants', 'one concrete thing they are after right now, for their own reasons'],
  ['fear', 'Afraid of', 'what they would do almost anything to avoid'],
  ['flaw', 'Flaw', 'what they keep getting wrong, and who pays for it'],
  ['clash', 'Contradiction', 'two sides of them that pull against each other'],
  ['past', 'What made them this way', 'one specific thing that happened'],
  ['hides', 'Hides', 'something true they don’t want known'],
  ['ease', 'When relaxed', 'how they act when nothing is at stake'],
  ['pressed', 'Under pressure', 'how they act when cornered or stressed'],
  ['hurt', 'When hurt', 'what they do with it'],
  ['close', 'With people they trust', 'what only a few people get to see'],
  ['ties', 'Someone in their life', 'a person besides the protagonist who matters to them, and why it’s complicated'],
];
export const PERSONA_KEYS = PERSONA_FIELDS.map(([k]) => k);
export const SIDES = ['ease', 'pressed', 'hurt', 'close'];
export const hasPersona = (e) => !!e?.persona && PERSONA_KEYS.some((k) => e.persona[k]);

const end = (s) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t && !/[.!?…]$/.test(t) ? `${t}.` : t; };
// What the narrator reads about one person. brief: when the scene is full, the heart of it.
export function personaNote(p, { brief = false } = {}) {
  if (!p) return '';
  const say = (k, label) => (p[k] ? `${label}: ${end(p[k])}` : '');
  const main = [say('core', 'Underneath'), say('want', 'Wants'), say('fear', 'Afraid of'), say('clash', 'Contradiction')];
  if (brief) return main.filter(Boolean).join(' ');
  const sides = [['ease', 'relaxed'], ['pressed', 'under pressure'], ['hurt', 'when hurt'], ['close', 'with people they trust']].filter(([k]) => p[k]).map(([k, l]) => `${l}: ${end(p[k])}`);
  return [...main, say('flaw', 'Flaw'), say('past', 'What made them this way'), p.hides ? (p.out ? `Used to hide, now known: ${end(p.hides)}` : say('hides', 'Hides (never announce it; it shows in what they avoid)')) : '', say('ties', 'In their life'),
    sides.length ? `Their different sides — ${sides.join(' ')}` : ''].filter(Boolean).join(' ');
}
// Now and then one person in the scene shows something other than their usual self. Every third passage, someone else's turn,
// a different part of them each time. Same passage, same answer (so a retry doesn't change it).
const NUDGE = { clash: 'the contradiction in them shows', fear: 'something brushes against what they’re afraid of, and it changes how they act', want: 'they go after what they want, whether or not it suits the protagonist',
  past: 'something small touches what made them this way', ties: 'the other person who matters to them comes up', hides: 'they steer away from something a little too fast (don’t say what it is)', flaw: 'their flaw gets the better of them for a moment' };
export function personaNudge(people = [], n = 0) {
  const who = people.filter((e) => hasPersona(e)); if (!who.length || n % 3 !== 2) return '';
  const turn = Math.floor(n / 3), e = who[turn % who.length], can = Object.keys(NUDGE).filter((k) => e.persona[k] && !(k === 'hides' && e.persona.out)); if (!can.length) return '';
  const k = can[Math.floor(turn / who.length) % can.length];
  return `If it fits this passage, let ${e.name} be more than their usual self: ${NUDGE[k]}. Through what they do or say, never explained.`;
}

// ---------- growing ----------
const line = (s) => String(s || '').replace(/\s+/g, ' ').trim();
// One change after a big moment. What it was is kept, so undoing the chapter brings it back.
export function growPersona(p, g, ch) {
  if (!p || !g || !PERSONA_KEYS.includes(g.field) || !line(g.now) || (p.grown || []).some((x) => x.ch === ch)) return p;
  if (g.field !== 'hides' && line(g.now) === line(p[g.field])) return p;
  return { ...p, [g.field]: line(g.now), ...(g.field === 'hides' ? { out: false } : {}), mine: (p.mine || []).filter((k) => k !== g.field),
    grown: [...(p.grown || []), { ch, field: g.field, was: p[g.field] || '', why: line(g.why), ...(g.field === 'hides' && p.out ? { wasOut: true } : {}), ...((p.mine || []).includes(g.field) ? { wasMine: true } : {}) }].slice(-12) };
}
export const secretOut = (p, ch) => (p?.hides && !p.out ? { ...p, out: true, outAt: ch } : p);
export function shrinkPersona(p, ch) {
  if (!p) return p;
  let q = p.outAt === ch ? { ...p, out: false, outAt: undefined } : p;
  const last = (q.grown || []).at(-1);
  if (last?.ch === ch) q = { ...q, [last.field]: last.was, ...(last.wasOut ? { out: true } : {}), ...(last.wasMine ? { mine: [...new Set([...(q.mine || []), last.field])] } : {}), grown: q.grown.slice(0, -1) };
  return q;
}
