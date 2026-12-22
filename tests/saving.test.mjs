import test from 'node:test';
import assert from 'node:assert/strict';
import { loadAll, insertOnce, passing } from '../public/saving.js';

const table = (n, cap, { count = true } = {}) => {
  const all = Array.from({ length: n }, (_, i) => ({ id: `m${i}` })), asked = [];
  return { all, asked, page: async (from, to) => { asked.push([from, to]);
    return { data: all.slice(from, Math.min(to + 1, from + cap)), error: null, count: count ? n : null }; } };
};

test('a long story loads completely, newest passages included, whatever the database hands out at a time', async () => {
  for (const [n, cap] of [[0, 1000], [3, 1000], [1000, 1000], [1001, 1000], [2503, 1000], [2503, 400]]) {
    const t = table(n, cap);
    assert.deepEqual(await loadAll(t.page), t.all, `${n} rows, ${cap} at a time`);
    assert.equal(t.asked.length, Math.max(1, Math.ceil(n / cap)), 'no needless requests');
  }
  const t = table(2000, 1000, { count: false });
  assert.equal((await loadAll(t.page)).length, 2000);
});

test('loading stops with the error instead of quietly showing half a story', async () => {
  const page = async (from) => (from ? { data: null, error: new Error('offline') } : { data: Array.from({ length: 1000 }, (_, i) => ({ id: i })), error: null, count: 1500 });
  await assert.rejects(loadAll(page), /offline/);
});

// a tiny database: `plan` says what happens to each insert — 'ok', 'down' (never arrives), 'lost' (arrives, answer lost), 'denied'
function db(plan) {
  const rows = new Map(); let tries = 0;
  const run = (op) => { const b = { select: () => b, abortSignal: () => b, eq: () => b, single: () => op(), maybeSingle: () => op() }; return b; };
  return { rows, get tries() { return tries; }, from: () => ({
    insert: (row) => run(async () => {
      const what = plan[tries++] || 'ok';
      if (what === 'down') return { data: null, error: { message: 'Failed to fetch', code: '' }, status: 0 };
      if (what === 'denied') return { data: null, error: { message: 'denied', code: '42501' }, status: 403 };
      if (rows.has(row.id)) return { data: null, error: { message: 'duplicate key', code: '23505' }, status: 409 };
      rows.set(row.id, row);
      return what === 'lost' ? { data: null, error: { message: 'Failed to fetch', code: '' }, status: 0 } : { data: row, error: null, status: 201 };
    }),
    select: () => { let id; const b = { eq: (_c, v) => { id = v; return b; }, abortSignal: () => b, maybeSingle: async () => ({ data: rows.get(id) || null, error: null, status: 200 }) }; return b; },
  }) };
}
const row = { id: 'a1', text: 'The door opens.' }, fast = { delays: [1, 1] };

test('a dropped connection is tried again, and never saves the same passage twice', async () => {
  let d = db(['down', 'ok']);
  assert.deepEqual(await insertOnce(d, 'messages', row, fast), row); assert.equal(d.tries, 2);
  d = db(['lost', 'ok']);
  assert.deepEqual(await insertOnce(d, 'messages', row, fast), row); assert.equal(d.rows.size, 1);
});

test('still offline: the error comes back, and a later try with the same id works', async () => {
  const d = db(['down', 'down', 'down']);
  await assert.rejects(insertOnce(d, 'messages', row, fast), (e) => /fetch/.test(e.message));
  assert.equal(d.tries, 3);
  assert.deepEqual(await insertOnce(d, 'messages', row, fast), row); assert.equal(d.rows.size, 1);
});

test('a refusal is reported at once, not repeated', async () => {
  const d = db(['denied']);
  await assert.rejects(insertOnce(d, 'messages', row, fast), (e) => e.code === '42501'); assert.equal(d.tries, 1);
  assert.deepEqual([0, 408, 429, 500, 503, 400, 403, 409].map(passing), [true, true, true, true, true, false, false, false]);
});
