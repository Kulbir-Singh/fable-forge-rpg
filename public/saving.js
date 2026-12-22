// Loading long stories completely, and saving a finished passage so that it can't be lost or saved twice.

// The database hands out a limited number of rows per request (usually 1,000), so ask again until everything is here.
// page(from, to) → a query for those rows, made with { count: 'exact' }. It needs a fixed order (created_at, then id).
export async function loadAll(page, size = 1000) {
  const rows = [], seen = new Set();
  for (let from = 0; ;) {
    const { data, error, count } = await page(from, from + size - 1);
    if (error?.code === 'PGRST103' && rows.length) return rows; // the list got shorter meanwhile: that was the end
    if (error) throw error;
    for (const r of data) if (!seen.has(r.id)) { seen.add(r.id); rows.push(r); }
    from += data.length; // the server may hand out fewer than asked for, so go by what really came
    if (!data.length || (Number.isFinite(count) ? from >= count : data.length < size)) return rows;
  }
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// no connection, a timeout, or a server hiccup: worth trying again (anything else would only fail the same way)
export const passing = (status) => !status || status === 408 || status === 429 || status >= 500;

// Insert a row whose id was chosen beforehand. If an earlier try did arrive but its answer got lost, the row is already
// there: that counts as saved, so trying again never makes a second copy.
export async function insertOnce(sb, table, row, { delays = [800, 2500], timeout = 20000 } = {}) {
  const limit = () => AbortSignal.timeout(timeout);
  for (let i = 0; ; i++) {
    let res = await sb.from(table).insert(row).select().abortSignal(limit()).single();
    if (res.error?.code === '23505') {
      const there = await sb.from(table).select('*').eq('id', row.id).abortSignal(limit()).maybeSingle();
      if (there.data || there.error) res = there; // (no row with this id: it clashed with something else, so keep that error)
    }
    if (!res.error) return res.data;
    if (i >= delays.length || !passing(res.status)) throw res.error;
    await wait(delays[i]);
  }
}
