// Turns an imported JSON file into one normalized shape the app can save.
// Understands: Fable Forge (this app's own format and its export), NovelAI .lorebook and .scenario,
// and SillyTavern / TavernAI character cards (v1, v2, v3, including their embedded lorebook).
//
// Normalized result:
// { format, protagonist: {name, genre, appearance, backstory} , memory, authorsNote,
//   traits: [{name, value, description, keywords}], lore: [{name, kind, keys, text, alwaysOn, enabled}],
//   story: [{role:'narrator'|'player', kind?:'story', text}], warnings: [] }

export const EXAMPLE = {
  format: 'fable-forge/1',
  character: {
    name: 'Ash',
    genre: 'Dark fantasy',
    appearance: 'Tall, silver hair tied back, a scar over the left eye, weathered grey cloak',
    backstory: 'A disgraced knight of the Ashen Court, exiled after refusing an order to burn a village.',
  },
  memory: 'Ash is hunting the man who framed them. Captain Vale owes Ash 40 gold.',
  authorsNote: 'Grim, grounded and tense. Short paragraphs. Show emotion through action.',
  traits: [
    { name: 'Courage', value: 13, description: 'Faces danger head-on.', keywords: ['fight', 'protect'] },
    { name: 'Vengeance', value: 12, description: 'Driven by the betrayal.', keywords: ['revenge', 'hunt', 'make him pay'] },
  ],
  characters: [
    { name: 'Captain Vale', keys: ['vale', 'captain'], description: 'Sardonic smuggler captain in a red coat. Owes Ash money, secretly fond of them, fiercely protective of her crew.' },
  ],
  lorebook: [
    { name: 'The Ashen Court', kind: 'faction', keys: ['ashen court', 'the court'], text: 'A ruthless order of knights ruling the northern marches through fear.' },
    { name: 'Greyhaven', kind: 'place', keys: ['greyhaven', 'harbor'], text: 'A rain-soaked smugglers\' port where nobody asks questions.', alwaysOn: false },
  ],
  story: [
    { role: 'narrator', text: 'Rain hammers the slate roofs of Greyhaven. Somewhere below, a ship bell tolls twice.' },
    { role: 'player', text: '> You push open the door of the Drowned Lantern.' },
    { role: 'narrator', text: 'Smoke and lamplight. In the far corner, a woman in a red coat looks up from her cards.' },
  ],
};

const str = (v, n = 20000) => (v == null ? '' : String(v)).replace(/\r\n/g, '\n').trim().slice(0, n);
const arr = (v) => (Array.isArray(v) ? v : v == null ? [] : [v]);
const keysOf = (v) => arr(typeof v === 'string' ? v.split(',') : v).map((k) => str(k, 80)).filter(Boolean).slice(0, 40);
const KINDS = ['character', 'place', 'item', 'faction', 'other'];
const kindOf = (k) => { const s = str(k).toLowerCase(); return KINDS.includes(s) ? s : s.startsWith('char') || s === 'npc' || s === 'person' ? 'character' : s === 'location' ? 'place' : 'other'; };

// {"Mindy": {...}, "Bianca": {...}} → [{name:"Mindy", ...}, ...]
export function listOf(v) {
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    const vals = Object.values(v);
    if (vals.length && vals.every((x) => x && typeof x === 'object' && !Array.isArray(x)) && !('text' in v) && !('name' in v)) {
      return Object.entries(v).map(([name, x]) => ({ name, ...x }));
    }
  }
  return arr(v);
}
// how a character talks: sample lines / example dialogue (SillyTavern calls it mes_example)
const SPEECH_KEYS = ['speech', 'sample_lines', 'sampleLines', 'example_dialogue', 'exampleDialogue', 'mes_example', 'dialogue', 'voice_lines', 'how_they_talk', 'speech_style', 'speechStyle', 'quotes', 'catchphrases', 'lines'];
export function speechOf(e) {
  for (const k of SPEECH_KEYS) {
    const v = e?.[k];
    const t = Array.isArray(v) ? v.map((x) => str(x, 400)).filter(Boolean).join('\n') : str(v, 1500);
    if (t && t.trim()) return t.replace(/<START>/gi, '').replace(/{{char}}:\s*/gi, '').replace(/{{user}}:[^\n]*\n?/gi, '').trim().slice(0, 1500);
  }
  return '';
}
const KNOWN = new Set(['name', 'displayName', 'comment', 'title', 'text', 'content', 'description', 'summary', 'entry', 'kind', 'type',
  'category', 'keys', 'key', 'triggers', 'alwaysOn', 'forceActivation', 'constant', 'enabled', 'disable', 'stats', 'attributes',
  'image_prompt', 'imagePrompt', 'portrait_prompt', 'id', 'insertion_order', 'priority', 'position', 'extensions', 'selective',
  'secondary_keys', 'case_sensitive', 'use_regex', 'lastUpdatedAt', 'contextConfig', 'searchRange', 'nonStoryActivatable',
  'keyRelative', 'loreBiasGroups', 'category', 'portrait', 'age', ...SPEECH_KEYS]);
const label = (k) => k.replace(/[_-]+/g, ' ').replace(/^\w/, (c) => c.toUpperCase());

export function statsOf(v) {
  const out = {};
  if (!v || typeof v !== 'object') return out;
  for (const [k, x] of Object.entries(v).slice(0, 30)) {
    const n = Number(x);
    if (Number.isFinite(n) && String(k).trim()) out[str(k, 40)] = Math.max(-100, Math.min(100, Math.round(n)));
  }
  return out;
}

function loreEntry(e) {
  const name = str(e.name ?? e.displayName ?? e.comment ?? e.title ?? (keysOf(e.keys ?? e.key)[0] || ''), 120);
  const kind = kindOf(e.kind ?? e.type ?? e.category ?? (e.stats || e.image_prompt || e.summary ? 'character' : ''));
  // fold any extra descriptive fields (age, personality, likes…) into the text
  const extras = Object.entries(e).filter(([k, v]) => !KNOWN.has(k) && (typeof v === 'string' || typeof v === 'number') && String(v).trim())
    .map(([k, v]) => `${label(k)}: ${str(v, 2000)}`);
  const text = [str(e.text ?? e.content ?? e.description ?? e.summary ?? e.entry, 12000),
    e.summary && (e.description || e.text) ? str(e.summary, 4000) : '', ...extras].filter(Boolean).join('\n');
  if (!name || (!text && !e.stats)) return null;
  const keys = keysOf(e.keys ?? e.key ?? e.triggers);
  if (kind === 'character' && !keys.length) {
    keys.push(name, ...name.split(/\s+/).filter((w) => w.length > 2 && w !== name));
  }
  const out = {
    name, text: text || `${name}.`, kind, keys: [...new Set(keys)],
    alwaysOn: !!(e.alwaysOn ?? e.forceActivation ?? e.constant ?? false),
    enabled: e.enabled !== false && e.disable !== true,
  };
  const stats = statsOf(e.stats ?? e.attributes);
  if (Object.keys(stats).length) out.stats = stats;
  const ip = str(e.image_prompt ?? e.imagePrompt ?? e.portrait_prompt, 1500);
  if (ip) out.imagePrompt = ip;
  const sp = speechOf(e);
  if (sp && kind === 'character') out.speech = sp;
  const age = parseInt(String(e.age ?? e.stats?.age ?? '').match(/\d+/)?.[0] || '', 10);
  if (kind === 'character' && age > 0 && age < 1000) out.age = age;
  return out;
}

function storyEntry(s) {
  if (typeof s === 'string') return { role: 'narrator', text: str(s) };
  let role = str(s.role ?? s.type ?? (s.is_user ? 'player' : 'narrator')).toLowerCase();
  const text = str(s.text ?? s.content ?? s.mes);
  if (!text) return null;
  if (['user', 'player', 'you', 'action'].includes(role)) {
    // A player line without the "> " action marker is prose they wrote themselves.
    return text.startsWith('>') || role === 'action' ? { role: 'player', text: text.startsWith('>') ? text : `> ${text}` } : { role: 'player', kind: 'story', text };
  }
  if (['story', 'prose', 'mine'].includes(role) || s.kind === 'story') return { role: 'player', kind: 'story', text };
  return { role: 'narrator', text };
}

function fromFableForge(j) {
  const c = j.character || j.protagonist || {};
  const out = {
    format: 'Fable Forge',
    protagonist: { name: str(c.name, 80), genre: str(c.genre, 80), appearance: str(c.appearance, 2000), backstory: str(c.backstory, 6000) },
    memory: str(j.memory ?? c.memory, 8000),
    authorsNote: str(j.authorsNote ?? j.authors_note ?? c.authorsNote, 2000),
    traits: (j.traits && !Array.isArray(j.traits) && typeof j.traits === 'object'
      ? Object.entries(j.traits).map(([name, v]) => (typeof v === 'object' ? { name, ...v } : { name, value: v })) : arr(j.traits)).map((t) => (typeof t === 'string' ? { name: t } : t)).map((t) => ({
      name: str(t.name, 40), value: Math.max(0, Math.min(20, Math.round(Number(t.value ?? 10)) || 10)),
      description: str(t.description, 200), keywords: keysOf(t.keywords).map((k) => k.toLowerCase()).slice(0, 20),
    })).filter((t) => t.name),
    lore: [
      ...listOf(j.characters ?? j.npcs ?? j.cast).map((n) => loreEntry({ ...n, kind: 'character' })),
      ...listOf(j.lorebook ?? j.lore ?? j.world).map(loreEntry),
    ].filter(Boolean),
    story: (typeof j.story === 'string' ? j.story.split(/\n{2,}/) : arr(j.story ?? j.messages)).map(storyEntry).filter(Boolean),
    warnings: [],
  };
  return out;
}

function fromNovelAILorebook(j) {
  return { format: 'NovelAI lorebook', protagonist: {}, memory: '', authorsNote: '', traits: [], story: [], warnings: [],
    lore: arr(j.entries).map(loreEntry).filter(Boolean) };
}

function fromNovelAIScenario(j) {
  const ctx = arr(j.context);
  return {
    format: 'NovelAI scenario',
    protagonist: { genre: str(j.title, 80) },
    memory: str(ctx[0]?.text, 8000),
    authorsNote: str(ctx[1]?.text, 2000),
    traits: [],
    lore: arr(j.lorebook?.entries).map(loreEntry).filter(Boolean),
    story: j.prompt ? [{ role: 'player', kind: 'story', text: str(j.prompt) }] : [],
    warnings: (j.placeholders?.length ? ['This scenario has ${placeholders}; they were imported as-is.'] : []),
  };
}

function fromTavernCard(j) {
  const d = j.data && (j.spec || j.data.name) ? j.data : j;
  const name = str(d.name, 80);
  const user = (s) => str(s).replace(/\{\{char\}\}/gi, name);
  const profile = [d.description && user(d.description), d.personality && `Personality: ${user(d.personality)}`]
    .filter(Boolean).join('\n\n');
  return {
    format: 'SillyTavern character card',
    protagonist: {},
    memory: user(d.scenario),
    authorsNote: '',
    traits: [],
    lore: [
      loreEntry({ name, kind: 'character', keys: [name, ...name.split(/\s+/).filter((w) => w.length > 2)], text: profile || `${name}.`, mes_example: d.mes_example || undefined }),
      ...arr(d.character_book?.entries).map((e) => loreEntry({ ...e, name: e.name || e.comment, text: user(e.content) })),
    ].filter(Boolean),
    story: d.first_mes ? [{ role: 'narrator', text: user(d.first_mes) }] : [],
    warnings: [`“${name || 'This card'}” was imported as a character you can talk to (Talk menu), not as your protagonist.`],
  };
}

// Forgiving parser for pasted text: strips ``` fences, accepts a bare `"key": {...}` fragment, trailing commas, smart quotes.
export function lenientParse(text) {
  let t = String(text).replace(/^\uFEFF/, '').trim().replace(/[\u201C\u201D]/g, '"');
  // JSON inside a ``` code block anywhere in the text (e.g. pasted straight from a chat)
  const fence = t.match(/```[a-zA-Z]*\s*\n?([\s\S]*?)```/);
  if (fence) t = fence[1].trim();
  else if (!/^[{\["]/.test(t)) { // prose before the JSON: start at the first { or "key":
    const i = t.search(/\{|^\s*"[^"\n]+"\s*:/m);
    if (i > 0) t = t.slice(i).trim();
  }
  const attempts = [t];
  if (/^"[^"]+"\s*:/.test(t)) attempts.push(`{${t.replace(/,\s*$/, '')}}`);
  const noTrailing = (x) => x.replace(/,(\s*[}\]])/g, '$1');
  let lastErr;
  for (const a of [...attempts, ...attempts.map(noTrailing)]) {
    try { return JSON.parse(a); } catch (e) { lastErr = e; }
  }
  throw new Error(`That isn't valid JSON (${lastErr.message}). Check for a missing comma or bracket.`);
}

export function normalizeImport(input) {
  let j = input;
  if (typeof j === 'string') j = lenientParse(j);
  if (!j || typeof j !== 'object' || Array.isArray(j)) throw new Error('Expected a JSON object.');
  let out;
  if (j.lorebookVersion != null || (Array.isArray(j.entries) && j.entries.some((e) => 'displayName' in e || 'forceActivation' in e))) out = fromNovelAILorebook(j);
  else if (j.scenarioVersion != null || (j.prompt != null && Array.isArray(j.context))) out = fromNovelAIScenario(j);
  else if (String(j.spec || '').startsWith('chara_card') || 'first_mes' in (j.data || j) || 'mes_example' in (j.data || j)) out = fromTavernCard(j);
  else out = fromFableForge(j);

  // de-duplicate lore and traits by name (later wins)
  const dedupe = (list) => [...new Map(list.map((x) => [x.name.toLowerCase(), x])).values()];
  out.lore = dedupe(out.lore).slice(0, 500);
  out.traits = dedupe(out.traits).slice(0, 40);
  out.story = out.story.slice(0, 3000);
  const nothing = !out.protagonist?.name && !out.lore.length && !out.memory && !out.authorsNote && !out.traits.length && !out.lore.length && !out.story.length
    && !out.protagonist?.backstory && !out.protagonist?.appearance;
  if (nothing) throw new Error('Nothing to import was found in that file. Tap “Example file” to see the expected layout.');
  return out;
}

export function summarize(n) {
  const chars = n.lore.filter((l) => l.kind === 'character').length;
  const withStats = n.lore.filter((l) => l.stats).length, withPics = n.lore.filter((l) => l.imagePrompt).length;
  return [
    n.protagonist?.name && `Protagonist: ${n.protagonist.name}`,
    n.traits.length && `${n.traits.length} trait${n.traits.length > 1 ? 's' : ''}`,
    chars && `${chars} character${chars > 1 ? 's' : ''}`,
    n.lore.length - chars && `${n.lore.length - chars} lore entr${n.lore.length - chars > 1 ? 'ies' : 'y'}`,
    n.memory && 'memory',
    n.authorsNote && "author's note",
    n.story.length && `${n.story.length} story passage${n.story.length > 1 ? 's' : ''}`,
    withStats && `stats for ${withStats}`,
    withPics && `${withPics} image prompt${withPics > 1 ? 's' : ''}`,
  ].filter(Boolean);
}

// {{user}} → protagonist name, {{char}} → the entry's own name
export function fillNames(text, user, char) {
  let t = String(text ?? '');
  if (user) t = t.replace(/\{\{user\}\}/gi, user);
  if (char) t = t.replace(/\{\{char\}\}/gi, char);
  return t;
}
