// ⏮ The phones go back with the story.
import test from 'node:test';
import assert from 'node:assert/strict';
import { rewindPerson, rewindInbox, closeGap, noteChanges } from '../public/rewind.js';
const T = (from, text, n, o = {}) => ({ from, text, n, t: n * 10, ...o });

test('rewind: texts, and everything they did, go back to that passage', () => {
  const e = { id: 'x', name: 'Mindy Lee', textStyle: 'dry', agenda: 'steal the ledger', textMood: { t: 'giddy', n: 7 }, pinged: 7, hungT: 70, nudge: { kind: 'after', n: 7, due: 9 },
    texts: [T('you', 'old', 5), T('them', 'at the point', 6), T('you', 'later', 7), T('them', 'later too?', 7), T('sys', 'Mindy · trust +2   You · Quick Wit -1', 7), T('sys', '📌 Plan: pier', 7), T('sys', '✓ Kept: the pier   Mindy · trust +1   Mindy · first love +1', 8), T('them', 'no number'.slice(0), undefined)],
    moments: [{ ch: 1, text: 'kiss' }, { ch: 1, text: '📱 a', src: 'text', n: 5 }, { ch: 1, text: '📱 b', src: 'text', n: 7 }, { ch: 1, text: '📱 old one', src: 'text' }, { ch: 2, text: '📱 from a chapter that is open again', src: 'text' }],
    plans: [{ id: 1, what: 'pier at 10', n: 7, status: 'kept', settled: 8, was: { what: 'pier at 9', when: '', n: 4 } }, { id: 2, what: 'dinner', n: 7, status: 'open' }, { id: 3, what: 'done long ago', n: 1, status: 'kept', settled: 3 }],
    offlog: [{ did: 'a', at: 5 }, { did: 'b', at: 7, was: 'find the ledger' }, { did: 'c', at: 8, was: 'hide it' }] };
  const before = JSON.stringify(e), r = rewindPerson(e, 6, { chapter: 1 }), x = r.entry;
  assert.equal(JSON.stringify(e), before, 'nothing changed in place');
  assert.deepEqual(x.texts.map((m) => m.text), ['old', 'at the point', 'no number']); assert.equal(r.texts, 2);
  assert.deepEqual(r.changes, { 'Mindy Lee · trust': 3, 'Quick Wit': -1, 'Mindy Lee · first love': 1 });
  assert.deepEqual(x.moments.map((m) => m.text), ['kiss', '📱 a', '📱 old one']);
  assert.deepEqual(x.plans, [{ id: 1, what: 'pier at 9', when: '', n: 4, status: 'open' }, { id: 3, what: 'done long ago', n: 1, status: 'kept', settled: 3 }]);
  assert.equal(x.agenda, 'find the ledger'); assert.equal(x.offlog.length, 1); assert.equal(x.nudge, null); for (const k of ['textMood', 'pinged', 'hungT']) assert.ok(!(k in x), k); assert.equal(x.textStyle, 'dry'); assert.equal(x.id, 'x');
  // a plan from before plans carried a number goes back to what it was, it isn't lost
  assert.deepEqual(rewindPerson({ name: 'A', plans: [{ id: 9, what: 'new', n: 7, status: 'open', was: { what: 'coffee', when: 'noon' } }] }, 6).entry.plans, [{ id: 9, status: 'open', what: 'coffee', when: 'noon' }]);
  assert.equal(rewindPerson(x, 6), null, 'twice is the same as once'); assert.equal(rewindPerson({ name: 'A' }, 0), null);
  assert.deepEqual(rewindPerson(e, 0).entry.texts.map((m) => m.text), ['no number']);
});

test('rewind: telling a passage again keeps your chats, but not what that passage did', () => {
  const e = { name: 'Mindy Lee', textMood: { t: 'x', n: 8 }, texts: [T('them', 'written in the passage', 8, { story: true }), T('you', 'my own text', 8), T('sys', 'You · Charm +1', 8), T('sys', '✗ Broken: the pier   Mindy · trust -2', 8)],
    plans: [{ id: 1, what: 'the pier', n: 5, status: 'broken', settled: 8 }, { id: 2, what: 'new', n: 8, status: 'open' }], moments: [{ text: '📌 broke', src: 'text', kind: 'promise', n: 8 }, { text: '📱 chat', src: 'text', n: 8 }] };
  const { entry, changes } = rewindPerson(e, 7, { retold: true });
  assert.deepEqual(entry.texts.map((m) => m.text), ['my own text', 'You · Charm +1']); assert.deepEqual(changes, { 'Mindy Lee · trust': -2 }); assert.deepEqual(entry.plans.map((p) => p.status), ['open', 'open']); assert.deepEqual(entry.moments.map((m) => m.text), ['📱 chat']); assert.ok(entry.textMood);
});

test('rewind: the inbox, a passage deleted from the middle, and only real change notes are read back', () => {
  const ch = { chronicle: true, offAt: 8, contactAt: 3, inbox: [{ kind: 'text', at: 3 }, { kind: 'text', at: 8 }, { kind: 'rumor', at: 9 }] }, r = rewindInbox(ch, 7);
  assert.equal(r.entry.inbox.length, 1); assert.equal(r.entry.offAt, 7); assert.equal(r.entry.contactAt, 3); assert.equal(r.texts, 1); assert.equal(rewindInbox(null, 1), null); assert.equal(rewindInbox({ inbox: [] }, 1), null);
  const g = closeGap({ texts: [T('you', 'a', 2), T('you', 'b', 3), T('you', 'c', 4)], plans: [{ n: 2, settled: 4 }], pinged: 4 }, 2); assert.deepEqual(g.texts.map((m) => m.n), [2, 2, 3]); assert.deepEqual(g.plans, [{ n: 2, settled: 3 }]); assert.equal(g.pinged, 3); assert.equal(closeGap({ texts: [T('you', 'a', 2)] }, 5), null);
  assert.deepEqual(noteChanges('📌 Plan: meet · 9 tonight'), {}); assert.deepEqual(noteChanges('✓ Kept: 5 +1 things   Bo · trust +1', 'Mindy Lee'), {}); assert.deepEqual(noteChanges('', 'x'), {});
});
