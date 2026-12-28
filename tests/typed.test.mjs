// What you type is what the story gets.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readTyped, typedInput } from '../public/typed.js';
const go = (s, names = ['Mindy Lee'], o = {}) => typedInput(o.mode || 'do', s, { names, ...o }).input;

test('typed on Do: speech stays speech, word for word', () => {
  for (const s of ['you look beautiful', 'what are you doing here?', 'come with me', 'I missed you', 'no', "don't go", 'can I kiss you', 'I want you to stay', 'wait!', 'thanks', "you're late", 'why?', 'yes', 'let me help you', "let's go", 'you forgot your keys', 'hey', 'fuck you', 'is that yours', "I'll call you", "I can't stop thinking about you", 'I really like you', 'I never lied to you', 'my mom likes you'])
    assert.equal(go(s), `> I say to Mindy Lee, "${s}"`, s);
  assert.equal(go('hey Rook, what now?', ['Mindy Lee', 'Rook Hale']), '> I say to Rook Hale, "hey Rook, what now?"'); assert.equal(go('what now?', ['A B', 'C D']), '> I say, "what now?"', 'two people there: it doesn’t guess'); assert.equal(go('what now?', ['A B', 'C D'], { talkTo: 'C D' }), '> I say to C D, "what now?"');
});

test('typed on Do: actions and story lines stay what they are', () => {
  for (const [s, want] of [['kiss her', 'I kiss her.'], ['open the door', 'I open the door.'], ['stop the car', 'I stop the car.'], ['wait for her outside', 'I wait for her outside.'], ['you draw your sword', 'I draw your sword.'], ['I walk over', 'I walk over.'], ['I tell her I missed you', 'I tell her I missed you.'], ['ask Mindy what she wants', 'I ask Mindy what she wants.'], ['look at her hands', 'I look at her hands.'], ['thank the waiter', 'I thank the waiter.'], ['She smiles at me', 'She smiles at me.'], ['Mindy laughs', 'Mindy laughs.'], ['the lights go out', 'the lights go out.'], ['no one answers the door', 'no one answers the door.'], ['"Hi," I say and wave', '"Hi," I say and wave.'], ['walk in and say "hey you"', 'I walk in and say "hey you"'], ['let me see the map', 'let me see the map.'], ['run!', 'I run!'], ['*waves*', '*waves*'], ['hide', 'I hide.'], ['I pull you closer', 'I pull you closer.'], ['I take your hand', 'I take your hand.'], ['we walk to your car', 'we walk to your car.'], ['kiss your neck', 'I kiss your neck.'], ['I just look at you', 'I just look at you.']]) assert.equal(go(s), `> ${want}`, s);
});

test('typed on Talk: always said; nothing is ever lost', () => {
  assert.equal(go('open the door', [], { mode: 'say', talkTo: 'Rook Hale' }), '> I say to Rook Hale, "open the door"'); assert.equal(go('“hi”', [], { mode: 'say' }), '> I say, "hi"');
  for (const s of ['a', '?', '...', '😂', 'x'.repeat(900), 'line one\nline two you', '(whispers) you', "it's you", 'O.K. (you)']) { const t = go(s, ['A(b C', 'M.']); assert.ok(t.toLowerCase().includes(s.toLowerCase()), s); } assert.doesNotThrow(() => readTyped());
});
