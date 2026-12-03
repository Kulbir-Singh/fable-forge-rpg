// Scenario corpus for the rule-based scene reader: realistic passages in the story's own style, each with the
// expected result. The reader must be PRECISE (never invent an entrance or exit); the AI checks cover the rest.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readScene } from '../netlify/lib/scene.mjs';

const ALL = [
  { name: 'Mindy Knowles', sex: 'f' }, { name: 'Delilah Moreau', sex: 'f' },
  { name: 'Bianca Ruiz', sex: 'f' }, { name: 'Grace Whitfield', sex: 'f' }, { name: 'Ethan Cole', sex: 'm' },
];
const short = (n) => n.split(' ')[0];
// here: first names of who is present before the passage
const run = (here, text) => {
  const cast = ALL.map((c) => ({ ...c, present: here.includes(short(c.name)) }));
  const r = readScene(text, cast);
  return { in: r.entered.map(short).sort(), out: r.left.map(short).sort() };
};
const C = (title, here, text, expectIn = [], expectOut = []) => ({ title, here, text, expectIn, expectOut });

const cases = [
  // ---- things that are NOT exits ----
  C('clothing: takes off', ['Mindy'], 'Mindy takes off her cardigan and drapes it over the chair.'),
  C('clothing: slips out of heels', ['Bianca'], 'Bianca slips out of her heels and curls up on the couch.'),
  C('goes back to an activity', ['Grace'], 'Grace goes back to her book, pretending not to listen.'),
  C('leaves an object', ['Delilah'], 'Delilah leaves her scarf on the table and reaches for her coffee.'),
  C('hangs up a coat', ['Mindy'], 'Mindy hangs up her coat by the door and turns to you.'),
  C('walks away from the window', ['Bianca'], 'Bianca walks away from the window and sits beside you.'),
  C('storms out of the bathroom (into your room)', ['Bianca'], 'Bianca storms out of the bathroom and flops onto the bed beside you.'),
  C('negated exit', ['Mindy'], 'Mindy doesn\'t leave. She just stands there, arms crossed.'),
  C('nearly leaves', ['Mindy'], 'Mindy nearly leaves, then thinks better of it and sits back down.'),
  C('threatens to leave', ['Delilah'], 'Delilah threatens to leave if you don\'t start talking.'),
  C('a future exit in dialogue', ['Mindy'], '"I have to leave at nine," Mindy says, checking her watch.'),
  C('hypothetical exit', ['Grace'], 'You could just leave. Grace would understand.'),
  C('before you leave', ['Mindy'], 'Before you leave, Mindy presses a cookie into your hand.'),
  C('backs away a step', ['Bianca'], 'Bianca backs away, hands raised in mock surrender.'),
  C('leaves you a note (protagonist object)', ['Grace'], 'You leave Grace a voicemail she will never listen to.'),

  // ---- things that are NOT arrivals ----
  C('memory: looked', [], 'You think about how Delilah looked at you in the coffee shop.'),
  C('memory: walked into a party', [], 'You remember Grace walked into the party last week like she owned it.'),
  C('reported speech', [], 'Mindy said she would text you later, but your phone stays dark.'),
  C('a text message', [], 'Your phone buzzes. Bianca texts you a single word: "Where?"'),
  C('a phone call with dialogue', [], 'You answer on the second ring. "Where are you?" Bianca asks over the phone.'),
  C('voice through the speaker', [], 'Grace\'s voice crackles through the speaker, thin and impatient.'),
  C('arrival mentioned inside dialogue', ['Mindy'], '"Delilah comes in at nine," Mindy explains.'),
  C('hypothetical arrival', [], 'If Delilah walked in right now, you would die of embarrassment.'),
  C('appears + adjective', ['Grace'], 'Grace appears nervous, twisting her ring.'),
  C('returns your smile (already here)', ['Bianca'], 'Bianca returns your smile, a little too sweetly.'),
  C('an unseen voice in the hallway', [], 'Somewhere down the hall, you think you hear Bianca laugh.'),

  // ---- real exits ----
  C('leaves without a word', ['Grace'], 'Grace leaves without another word.', [], ['Grace']),
  C('bare leaves', ['Grace', 'Mindy'], 'Grace stands. Grace leaves.', [], ['Grace']),
  C('leaves the café', ['Grace'], 'Without a word, Grace leaves the café.', [], ['Grace']),
  C('leaves you standing there', ['Grace'], 'Grace leaves you standing there with two cold coffees.', [], ['Grace']),
  C('disappears into the crowd', ['Delilah'], 'Delilah disappears into the crowd before you can answer.', [], ['Delilah']),
  C('walks off', ['Delilah'], 'Delilah walks off without looking back.', [], ['Delilah']),
  C('heads out the door', ['Mindy'], 'Mindy heads out the door, waving over her shoulder.', [], ['Mindy']),
  C('storms out of the room', ['Bianca'], 'Bianca storms out of the room, slamming the door behind her.', [], ['Bianca']),
  C('chain: rolls her eyes and leaves', ['Bianca'], 'Bianca rolls her eyes, grabs her bag, and leaves.', [], ['Bianca']),
  C('pronoun exit', ['Bianca', 'Mindy'], 'Bianca glares at you. She grabs her bag and storms out.', [], ['Bianca']),
  C('pronoun: nearest antecedent', ['Bianca', 'Mindy'], 'Mindy laughs. Bianca rolls her eyes. She grabs her bag and storms out.', [], ['Bianca']),
  C('he/she picks the right person', ['Mindy', 'Ethan'], 'Ethan shrugs at Mindy. He grabs his jacket and walks out.', [], ['Ethan']),
  C('hangs up (phone)', ['Bianca'], 'Bianca hangs up.', [], ['Bianca']),
  C('watch her storm off', ['Bianca'], 'You watch Bianca storm off across the quad.', [], ['Bianca']),
  C('is gone', ['Mindy'], 'When you look up again, Mindy is gone.', [], ['Mindy']),
  C('car pulls away', ['Delilah'], 'Delilah\'s car pulls away from the curb.', [], ['Delilah']),
  C('gets into her car and drives off', ['Bianca'], 'Bianca gets into her car and drives off.', [], ['Bianca']),
  C('two leave together', ['Mindy', 'Grace', 'Bianca'], 'Mindy and Grace leave together, giggling.', [], ['Grace', 'Mindy']),

  // ---- real arrivals ----
  C('door opens, strolls in', [], 'The door opens and Bianca strolls in, sunglasses perched on her head.', ['Bianca']),
  C('steps inside, closes door behind her', [], 'Mindy steps inside and closes the door behind her.', ['Mindy']),
  C('slides into the booth across from you', [], 'Delilah slides into the booth across from you.', ['Delilah']),
  C('sits down next to you', [], 'Grace sits down next to you without asking.', ['Grace']),
  C('joins you', [], 'Mindy joins you at the table, breathless.', ['Mindy']),
  C('speech in person', [], '"Hey," Bianca says, dropping into the chair beside you.', ['Bianca']),
  C('there she is, doorframe', [], 'There she is: Grace, leaning against the doorframe.', ['Grace']),
  C('pokes her head in', [], 'Mindy pokes her head into the carrel.', ['Mindy']),
  C('two arrive together', [], 'Mindy and Grace walk in together.', ['Grace', 'Mindy']),
  C('comes back after leaving', ['Mindy'], 'Mindy walks out. Ten minutes later, she comes back with two coffees.'),
  C('leaves then a new one arrives', ['Mindy'], 'Mindy leaves. A moment later Bianca walks in.', ['Bianca'], ['Mindy']),
  C('physically hands you something', [], 'Delilah hands you a folded note.', ['Delilah']),

  // ---- you leave ----
  C('you leave: everyone stays behind', ['Delilah', 'Mindy'], 'You grab your bag and leave the café.', [], ['Delilah', 'Mindy']),
  C('you leave with someone trailing', ['Delilah', 'Mindy'], 'You grab your bag and leave the café, Mindy trailing behind you.', [], ['Delilah']),
  C('you and Mindy head out', ['Delilah', 'Mindy'], 'You and Mindy head to the library.', [], ['Delilah']),
  C('you leave with Grace at your side', ['Bianca', 'Grace'], 'You leave the party with Grace at your side.', [], ['Bianca']),
  C('you leave, then she follows', ['Delilah', 'Mindy'], 'You leave the café. Mindy follows you out.', [], ['Delilah']),

  // ---- past-tense narration ----
  C('past tense: walked in / left', ['Bianca'], 'The door opened and Mindy walked in. She smiled at you. Bianca left without a word.', ['Mindy'], ['Bianca']),
  C('past tense: memory inside present narration is ignored', ['Mindy'], 'Mindy smiles at you. Bianca left an hour ago, she says.'),
];

for (const c of cases) {
  test(`scene reader — ${c.title}`, () => {
    const got = run(c.here, c.text);
    assert.deepEqual(got, { in: [...c.expectIn].sort(), out: [...c.expectOut].sort() }, c.text);
  });
}

test('scene reader — the carrel passage: Mindy arrives (and nobody else changes)', () => {
  const passage = readFileSync(new URL('./fixtures/carrel.txt', import.meta.url), 'utf8');
  assert.deepEqual(run([], passage), { in: ['Mindy'], out: [] });
  assert.deepEqual(run(['Mindy'], passage), { in: [], out: [] });
});

test('scene reader — nicknames from keys', () => {
  const cast = [{ name: 'Mindy Knowles', sex: 'f', present: false, keys: ['Mins'] }];
  assert.deepEqual(readScene('Mins waves at you from the doorway.', cast).entered, ['Mindy Knowles']);
});

// ---- more single cases ----
const more = [
  C("contraction: Mindy's gone", ['Mindy'], "You blink, and Mindy's gone.", [], ['Mindy']),
  C("pronoun contraction: then she's gone", ['Bianca'], 'Bianca pauses at the door and looks back at you. Then she\'s gone.', [], ['Bianca']),
  C("she's back", ['Mindy'], 'Mindy slips out to take a breath. Two minutes later, she\'s back.'),
  C('heads off to class', ['Mindy'], 'Mindy waves goodbye and heads off to class.', [], ['Mindy']),
  C('turns on her heel and walks out', ['Bianca'], 'Bianca turns on her heel and walks out.', [], ['Bianca']),
  C('excuses herself and leaves', ['Delilah'], 'Delilah excuses herself and leaves.', [], ['Delilah']),
  C('excuses herself to the restroom (still around)', ['Grace'], 'Grace excuses herself to the restroom.'),
  C('as she leaves', ['Bianca'], 'Bianca doesn\'t look back as she leaves.', [], ['Bianca']),
  C('watches you leave', ['Mindy'], 'Mindy watches you leave.', [], ['Mindy']),
  C("you don't want to leave", ['Mindy'], 'You don\'t want to leave.'),
  C('you and Bianca leave together', ['Bianca', 'Grace'], 'You and Bianca leave together.', [], ['Grace']),
  C('steps outside to take a call', ['Grace'], 'Grace steps outside to take a call.', [], ['Grace']),
  C('steps outside with you', ['Grace'], 'Grace steps outside with you.'),
  C('steps out of the shower', ['Mindy'], 'Mindy steps out of the shower, wrapped in a towel.'),
  C('gets into the car with you', ['Bianca'], 'Bianca gets into the car with you.'),
  C('heads for the door', ['Bianca'], 'Bianca grabs her jacket and heads for the door.', [], ['Bianca']),
  C('walks toward the door (still here)', ['Mindy'], 'Mindy walks toward the door to let the pizza guy in.'),
  C('a phone call', [], 'You call Grace. She picks up on the first ring. "Hey," she says. "I\'m at the library."'),
  C('your phone buzzes, she asks', [], 'Your phone buzzes. It\'s Mindy. "Where are you?" she asks.'),
  C('calls your name from across the room (here)', [], 'Mindy calls your name from across the room, waving both arms.', ['Mindy']),
  C('inverted: sits Grace', [], 'In the corner booth, nursing a milkshake, sits Grace Whitfield.', ['Grace']),
  C('sprawled on the couch', [], 'You find yourself back in your dorm room. Bianca is sprawled on the couch.', ['Bianca']),
  C('arrive, someone is already there', ['Delilah'], 'You arrive at the library. Grace is already there, waving.', ['Grace'], ['Delilah']),
  C('past tense: you left, she followed', ['Delilah', 'Mindy'], 'You left the party. Mindy followed you out.', [], ['Delilah']),
];
for (const c of more) {
  test(`scene reader — ${c.title}`, () => {
    assert.deepEqual(run(c.here, c.text), { in: [...c.expectIn].sort(), out: [...c.expectOut].sort() }, c.text);
  });
}

// ---- whole passages in the narrator's style ----
const PARTY = `The music thumps through the floorboards of Delilah's apartment, a bassline you feel in your teeth. Delilah holds court by the kitchen island, laughing at something Bianca said, her hand resting possessively on your arm whenever you drift too close.

"You're quiet tonight," Mindy says, materializing at your elbow with two red cups. She presses one into your hand. "Grace said she'd come, but you know Grace."

You do know Grace. You remember the last party, how she walked in an hour late and owned the room in five minutes.

Bianca rolls her eyes at something on her phone, then shoves it into her back pocket. "I'm out," she announces to no one in particular. She grabs her jacket from the pile on the couch and heads for the door. The door slams behind her.

Delilah barely notices. Mindy leans closer, her breath warm against your ear. "Finally," she whispers.`;
const DINER = `You can't take another minute of it. You set your cup down, catch Mindy's eye, and nod toward the door. She's at your side before you've finished the gesture.

The two of you slip out into the cold night air, leaving the music and Delilah's watchful stare behind. Mindy hooks her arm through yours as you walk, her sneakers scuffing the sidewalk.

Twenty minutes later, you push open the door of the all-night diner on Fifth. The bell above it jingles. In the corner booth, nursing a milkshake and scrolling through her phone, sits Grace Whitfield. She looks up, and her eyes narrow when she sees Mindy's arm linked with yours.`;
const QUAD_PAST = `Bianca was already waiting when you got to the quad, perched on the edge of the fountain with her sunglasses pushed up into her hair. "You're late," she said. Delilah, who had promised to come, never showed. After ten minutes of small talk, Bianca stood, brushed off her skirt, and walked away without a goodbye.`;
const BROODING = `You can't stop thinking about Delilah — the way her voice dropped when she said your name, the way she leaned in like the two of you shared a secret. Mindy would hate that. Mindy hates anything she can't control.`;
test('passage — the party: Bianca storms off, Grace only talked about', () => {
  assert.deepEqual(run(['Delilah', 'Bianca', 'Mindy'], PARTY), { in: [], out: ['Bianca'] });
});
test('passage — slipping out with Mindy, finding Grace at the diner', () => {
  assert.deepEqual(run(['Delilah', 'Mindy'], DINER), { in: ['Grace'], out: ['Delilah'] });
});
test('passage — past tense: Bianca comes and goes, Delilah never shows', () => {
  assert.deepEqual(run([], QUAD_PAST), { in: [], out: [] });
});
test('passage — brooding about people who are not there', () => {
  assert.deepEqual(run([], BROODING), { in: [], out: [] });
  assert.deepEqual(run(['Mindy'], BROODING), { in: [], out: [] });
});

// ---- precision: none of these should change anything ----
const quiet = [
  C("someone's laugh follows you", ['Delilah'], "Delilah's laugh follows you down the hallway."),
  C('would never walk out', ['Mindy'], 'Mindy would never walk out on you.'),
  C("isn't going anywhere", ['Grace'], "Grace isn't going anywhere."),
  C('picturing an arrival', [], 'You picture Bianca walking in right now, and the thought makes you smile.'),
  C('arrives tomorrow', [], 'Delilah arrives tomorrow, and you still have nothing to wear.'),
  C('arrives in an hour', [], 'Delilah arrives in an hour.'),
  C('arrives at eight', [], 'According to the group chat, Grace arrives at eight.'),
  C('supposed to arrive', [], 'Grace is supposed to arrive at eight.'),
  C('habit: every Friday', [], 'Every Friday, Bianca shows up at the café with a new boyfriend.'),
  C('the barista smiles', ['Mindy'], 'Mindy sips her latte. The barista hands you your change. She smiles at you and walks away.'),
  C('a professor leaves first', ['Mindy'], 'Mindy taps her pen against the desk. Professor Hart dismisses the class. She leaves first.'),
  C('left you a voicemail (past)', [], 'Mindy left you a voicemail, which you never played.'),
  C('a name inside a long quote', ['Mindy'], '"Bianca walked out on me, Grace walked in, and Delilah left the party," Mindy says, counting on her fingers.'),
];
for (const c of quiet) {
  test(`scene reader (no change) — ${c.title}`, () => {
    assert.deepEqual(run(c.here, c.text), { in: [], out: [] }, c.text);
  });
}

import { normTags as _normTags, planToPrompt as _planToPrompt, cleanPlan as _cleanPlan } from '../netlify/lib/art.mjs';
test('picture tags: near-tags become danbooru tags, names and pronouns resolve', () => {
  const names = ['Mindy Knowles', 'Jake'];
  assert.equal(_normTags('Smiling softly, blushing, looking at Jake, eyes closed, she is leaning in', { names }), 'gentle smile, blush, looking at another, closed eyes, leaning forward');
  assert.equal(_normTags('hand on his chest, hand on her hip', { sex: 'girl' }), "hand on another's chest, hand on own hip");
  assert.equal(_normTags('hand on his chest, hand on her hip', { sex: 'boy' }), "hand on own chest, hand on another's hip");
  assert.equal(_normTags('1.2::hug::, source#hug'), '1.2::hug::, source#hug');
  assert.equal(_normTags('her hand drifts into her hair while she laughs at his joke, smile'), 'smile');
});
test('picture prompt: the shared action is weighted and pronouns follow each person', () => {
  const plan = _cleanPlan({ setting: 'dorm room', people: [
    { name: 'Mindy', position: 'left', pose: 'hand on his chest', expression: 'blushing', action: { tag: 'hugging', role: 'mutual' } },
    { name: 'Jake', position: 'right', pose: 'hand on her waist', expression: 'smiling' }] }, ['Mindy Knowles', 'Jake']);
  const out = _planToPrompt(plan, { 'Mindy Knowles': 'girl, pink hair', Jake: 'boy, black hair' });
  assert.match(out.base, /1\.15::hug::/);
  assert.match(out.chars[0].caption, /hand on another's chest/);
  assert.match(out.chars[1].caption, /hand on another's waist/);
  assert.match(out.chars[0].caption, /mutual#hug/);
});

import { cleanPlan as _cp2, planToPrompt as _pp2 } from '../netlify/lib/art.mjs';
test('naked means no clothes: look, clothing and the scene sentence all lose them, and clothes are forbidden for that person', () => {
  const plan = _cp2({ setting: 'bedroom', natural: 'Mindy, in her red sweater, lies on the bed.', people: [{ name: 'Mindy', dress: 'nude', clothing: 'red sweater, jeans, white socks', pose: 'lying on bed' }] }, ['Mindy']);
  const { base, chars } = _pp2(plan, { Mindy: 'girl, pink hair, red sweater, blue jeans, sneakers, cap' }, { nsfw: true });
  assert.doesNotMatch(chars[0].caption, /sweater|jeans|socks|sneakers|cap\b/);
  assert.match(chars[0].caption, /1\.3::completely nude/);
  assert.match(chars[0].uc, /clothes, clothing/);
  assert.doesNotMatch(base, /sweater/);
});

import { applyFigure as _af, figureFromText as _fft } from '../netlify/lib/art.mjs';
test('figure: picker wins, plain words are understood, weighted near the front; never for non-adults', () => {
  assert.equal(_fft('a busty redhead'), 'large breasts');
  assert.equal(_fft('petite, small chest'), 'small breasts');
  assert.equal(_fft('flat-chested tomboy'), 'flat chest');
  assert.equal(_af('girl, adult, red hair, small breasts', { figure: 'huge breasts', adult: true }), 'girl, adult, 1.2::huge breasts::, red hair');
  assert.equal(_af('girl, red hair', { text: 'She is busty and tall', adult: true }), 'girl, 1.2::large breasts::, red hair');
  assert.equal(_af('girl, red hair, large breasts', { adult: true }), 'girl, 1.2::large breasts::, red hair');
  assert.equal(_af('girl, red hair, large breasts', { figure: 'huge breasts', adult: false }), 'girl, red hair');
});
