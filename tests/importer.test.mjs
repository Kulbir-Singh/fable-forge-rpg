import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeImport, summarize, EXAMPLE, fillNames } from '../public/importer.js';
import { parseSegment, buildSystem } from '../netlify/lib/game.mjs';

test('Fable Forge example file', () => {
  const n = normalizeImport(JSON.stringify(EXAMPLE));
  assert.equal(n.format, 'Fable Forge');
  assert.equal(n.protagonist.name, 'Ash');
  assert.equal(n.traits.length, 2);
  assert.equal(n.lore.find((l) => l.name === 'Captain Vale').kind, 'character');
  assert.equal(n.lore.find((l) => l.name === 'Greyhaven').kind, 'place');
  assert.deepEqual(n.story.map((s) => s.role), ['narrator', 'player', 'narrator']);
  assert.match(summarize(n).join(' | '), /Protagonist: Ash \| 2 traits \| 1 character \| 2 lore entries \| memory \| author's note \| 3 story passages/);
});

test('minimal hand-written file: story as text, NPC as plain list, trait as string, player prose', () => {
  const n = normalizeImport({
    character: { name: 'Mira' },
    characters: [{ name: 'Old Tom', description: 'A grumpy ferryman.' }],
    traits: ['Stubborn'],
    story: 'The fog rolls in.\n\nA lantern sways on the dock.',
    memory: 'Mira is looking for her brother.',
  });
  assert.equal(n.story.length, 2);
  assert.equal(n.lore[0].kind, 'character'); assert.equal(n.lore[0].text, 'A grumpy ferryman.');
  assert.deepEqual(n.traits[0], { name: 'Stubborn', value: 10, description: '', keywords: [] });
  const n2 = normalizeImport({ story: [{ role: 'user', text: 'I wait.' }, { role: 'user', text: '> I run.' }, { role: 'story', text: 'Night falls.' }] });
  assert.deepEqual(n2.story, [{ role: 'player', kind: 'story', text: 'I wait.' }, { role: 'player', text: '> I run.' }, { role: 'player', kind: 'story', text: 'Night falls.' }]);
});

test('re-imports the app’s own export', () => {
  const exported = {
    format: 'fable-forge/1', character: { name: 'Ash', genre: 'Dark fantasy', appearance: 'scar', backstory: 'exile' },
    memory: 'm', authorsNote: 'grim',
    traits: [{ name: 'Courage', value: 15, description: 'd', keywords: ['fight'] }],
    lorebook: [{ name: 'Vale', kind: 'character', keys: ['vale'], text: 'smuggler', alwaysOn: false, enabled: true }],
    story: [{ role: 'narrator', text: 'Rain.', roll: null }, { role: 'player', text: '> You wait.' }, { role: 'story', text: 'Mine.' }],
    decisions: [],
  };
  const n = normalizeImport(exported);
  assert.equal(n.traits[0].value, 15);
  assert.equal(n.lore[0].kind, 'character');
  assert.deepEqual(n.story.map((s) => [s.role, s.kind]), [['narrator', undefined], ['player', undefined], ['player', 'story']]);
});

test('NovelAI lorebook', () => {
  const n = normalizeImport({ lorebookVersion: 5, entries: [
    { text: 'The capital, built on a dead god.', displayName: 'Vhal', keys: ['vhal', 'capital'], forceActivation: false, enabled: true },
    { text: 'Always relevant.', displayName: 'Magic', keys: [], forceActivation: true },
    { text: 'Off', displayName: 'Old', keys: ['old'], enabled: false },
  ] });
  assert.equal(n.format, 'NovelAI lorebook');
  assert.equal(n.lore.length, 3);
  assert.equal(n.lore[1].alwaysOn, true); assert.equal(n.lore[2].enabled, false);
});

test('NovelAI scenario', () => {
  const n = normalizeImport({ scenarioVersion: 3, title: 'Sky Pirates', prompt: 'The airship lurched.',
    context: [{ text: 'You are a deckhand.' }, { text: '[ Style: swashbuckling ]' }],
    lorebook: { lorebookVersion: 5, entries: [{ text: 'Captain of the Gale', displayName: 'Rook', keys: ['rook'] }] } });
  assert.equal(n.format, 'NovelAI scenario');
  assert.equal(n.memory, 'You are a deckhand.'); assert.equal(n.authorsNote, '[ Style: swashbuckling ]');
  assert.deepEqual(n.story, [{ role: 'player', kind: 'story', text: 'The airship lurched.' }]);
  assert.equal(n.protagonist.genre, 'Sky Pirates');
});

test('SillyTavern v2 card becomes a talkable character with its lorebook', () => {
  const n = normalizeImport({ spec: 'chara_card_v2', spec_version: '2.0', data: {
    name: 'Seraphina', description: '{{char}} is a forest guardian who protects {{user}}.', personality: 'gentle, fierce when needed',
    scenario: '{{user}} wakes in {{char}}\'s glade.', first_mes: '*{{char}} kneels beside you.* You\'re awake.',
    character_book: { entries: [{ keys: ['glade'], content: 'A hidden clearing.', comment: 'The Glade', enabled: true }] } } });
  assert.equal(n.format, 'SillyTavern character card');
  const s = n.lore.find((l) => l.name === 'Seraphina');
  assert.equal(s.kind, 'character'); assert.match(s.text, /Seraphina is a forest guardian who protects \{\{user\}\}/);
  assert.equal(n.memory, "{{user}} wakes in Seraphina's glade.");
  assert.equal(n.lore.find((l) => l.name === 'The Glade').text, 'A hidden clearing.');
  assert.match(n.story[0].text, /Seraphina kneels/);
  assert.ok(n.warnings.length);
});

test('bad input gives friendly errors', () => {
  assert.throws(() => normalizeImport('{oops'), /isn't valid JSON/);
  assert.throws(() => normalizeImport('[1,2]'), /JSON object/);
  assert.throws(() => normalizeImport({ hello: 'world' }), /Nothing to import/);
});

const USER_PASTE = `Here's each character:

\`\`\`json
"characters": {
  "Mindy Knowles": {
    "summary": "21-year-old campus sweetheart. She's decided {{user}} is her forever boyfriend after borrowing a pen.",
    "image_prompt": "1girl, solo, adult woman, 21 years old, long wavy blonde hair, pastel cardigan, college campus",
    "stats": { "charm": 10, "confidence": 8, "loyalty": 7, "jealousy": 2, "hostility": 1, "obsession_with_user": 9 }
  },
  "Bianca Ruiz": {
    "summary": "Mindy's fiercely loyal protector. Promised to hurt {{user}} if Mindy gets her heart broken.",
    "image_prompt": "1girl, solo, adult woman, long black hair, high ponytail, black leather jacket",
    "stats": { "dominance": 10, "loyalty": 10, "hostility": 8, "obsession_with_user": 3 }
  }
}
\`\`\``;

test("the user's pasted character block (fenced fragment with prose before it)", () => {
  const body = USER_PASTE.slice(USER_PASTE.indexOf('```'));
  const n = normalizeImport(body);
  assert.equal(n.lore.length, 2);
  const m = n.lore[0];
  assert.equal(m.name, 'Mindy Knowles'); assert.equal(m.kind, 'character');
  assert.deepEqual(m.keys, ['Mindy Knowles', 'Mindy', 'Knowles']);
  assert.equal(m.stats.obsession_with_user, 9); assert.match(m.imagePrompt, /blonde hair/);
  assert.equal(fillNames(m.text, 'Jake', m.name).includes('decided Jake is her forever boyfriend'), true);
  assert.deepEqual(summarize(n), ['2 characters', 'stats for 2', '2 image prompts']);
});

test('the whole chat message pasted, prose and all', () => {
  assert.equal(normalizeImport(USER_PASTE).lore.length, 2);
  assert.equal(normalizeImport('Sure! Here you go:\n{"characters": {"Tom": {"summary": "A ferryman."}}}').lore[0].name, 'Tom');
  assert.equal(normalizeImport('Characters below\n"characters": {"Tom": {"summary": "A ferryman."}},').lore[0].name, 'Tom');
});

test('narrator sees NPC stats and can shift them', () => {
  const lore = [{ name: 'Bianca Ruiz (character)', npc: 'Bianca Ruiz', text: 'Protector.', stats: { hostility: 8, obsession_with_user: 3 } }];
  assert.match(buildSystem({ lore }), /Stats \(0 = none, 10 = extreme\): hostility 8, obsession_with_user 3/);
  const seg = parseSegment('She lowers her fist.\n[[NPC: Bianca Ruiz hostility -2, Bianca Ruiz obsession_with_user +1]]', [], lore);
  assert.equal(seg.narrative, 'She lowers her fist.');
  assert.deepEqual(seg.npcChanges, { 'Bianca Ruiz': { hostility: -2, obsession_with_user: 1 } });
});

test('how a character talks: sample lines come through every import format', async () => {
  const { normalizeImport } = await import('../public/importer.js');
  const a = normalizeImport(JSON.stringify({ characters: { 'Mindy Knowles': { summary: 'Bubbly.', speech: ['Oh my gosh, hi!', 'Two cookies. Obviously.'] } } }));
  assert.equal(a.lore[0].speech, 'Oh my gosh, hi!\nTwo cookies. Obviously.');
  assert.ok(!a.lore[0].text.includes('cookies'), 'not folded into the description');
  const b = normalizeImport(JSON.stringify({ spec: 'chara_card_v2', data: { name: 'Bianca Ruiz', description: 'Sharp.', first_mes: 'Hey.', mes_example: '<START>\n{{user}}: hi\n{{char}}: Ugh, you again? Fine. Sit.' } }));
  assert.equal(b.lore[0].speech, 'Ugh, you again? Fine. Sit.');
});
