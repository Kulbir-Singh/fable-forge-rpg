// “Where were you?” demanded. — who did? The name goes back in.
import test from 'node:test';
import assert from 'node:assert/strict';
import { nameSpeakers, namelessTags, putNames, whoSaid, readWho } from '../public/speakers.js';
const P = ['Chloe Vance', 'Rook Hale'], go = (t, o = {}) => nameSpeakers(t, { people: P, present: ['Chloe Vance'], ...o });

test('a speech tag with nobody in it gets its speaker back', () => {
  for (const [t, want] of [
    ['“Where were you?” demanded.', '“Where were you?” Chloe demanded.'], ['“Where were you?” Demanded.', '“Where were you?” Chloe demanded.'], ['"Fine," said softly.', '"Fine," Chloe said softly.'],
    ['“Fine,” demands, crossing her arms.', '“Fine,” Chloe demands, crossing her arms.'], ['The door opens. Demanded, “Where?”', 'The door opens. Chloe demanded, “Where?”'], ['Rook laughs. “Sure,” said.', 'Rook laughs. “Sure,” Rook said.'],
    ['You step closer. “Sure,” says.', 'You step closer. “Sure,” you say.'], ['“Sure,” said. Rook drops the bag.', '“Sure,” Rook said. Rook drops the bag.'], ['One.\n\n“Two,” said.\n\n“Three,” asked with a grin.', 'One.\n\n“Two,” Chloe said.\n\n“Three,” Chloe asked with a grin.'],
  ]) { assert.equal(go(t), want); assert.equal(go(want), want, 'once is enough'); }
  assert.equal(go('“I missed you,” says.', { said: '> I say, "I missed you"' }), '“I missed you,” you say.');
});
test('lines that already say who, or aren’t speech, are never touched', () => {
  for (const t of ['“Fine,” said Rook.', '“Fine,” said the guard.', '“Fine,” she said.', '“Fine,” said she.', '“Fine,” Chloe Vance said, and asked again.', 'The sign reads “closed” said in red.', 'She calls it “love,” and laughs.', 'He asked, “why?” and laughed.', '“Oh.” Laughter follows.', '“Go,” ordered by the captain.',
    '“Good.” Presses a kiss to your neck.', 'She said, “Hi.” Then nothing.', '“No.” The word hangs there.', '“Hey,” Chloe says. “You came,” she adds.', 'No talk here at all.', '']) { assert.equal(namelessTags(t).length, 0, t); assert.equal(go(t), t); }
});
test('it never guesses: unclear lines are asked about, and only real answers are used', () => {
  for (const t of ['“Sure,” said.', 'Rook and Chloe argue. “Sure,” said.', 'The waiter leans in. “Anything else?” asked.']) assert.equal(go(t, { present: P }), t);
  const t = 'Rook and Chloe argue. “Sure,” said. “Never,” snapped.', tags = namelessTags(t); assert.equal(tags.length, 2); const q = whoSaid(t, tags, P, 'Jake'); assert.match(q.user, /1\. "Sure,"\n2\. "Never,"/); assert.match(q.system, /"Chloe Vance", "Rook Hale", "you"/);
  assert.deepEqual(readWho({ who: ['Rook', 'the guard', 'you', 'Batman', ''] }, P), ['Rook Hale', 'the guard', '__you__', '', '']); assert.deepEqual(readWho(null, P), []);
  const who = readWho({ who: ['rook', 'Chloe Vance'] }, P); assert.equal(putNames(t, (x, i) => who[i]), 'Rook and Chloe argue. “Sure,” Rook said. “Never,” Chloe snapped.'); assert.equal(putNames(t, () => ''), t);
});
