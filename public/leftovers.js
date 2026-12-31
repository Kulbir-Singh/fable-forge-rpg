// 🧹 Which pictures and clips belong to nothing any more. Pure, so it can be tested: the app does the asking and deleting.
// pics: every picture there is ({ id, character_id }); stories: ids of the stories that exist; cached: clips kept on this
// device; others: clips that belong to another account on the same device; keep: pictures an Undo could still bring back.
export function findLeftovers({ pics = [], stories = [], cached = [], others = [], keep = [] } = {}) {
  const alive = new Set(stories), held = new Set(keep), theirs = new Set(others);
  const gone = pics.filter((p) => p?.id && p.character_id && !alive.has(p.character_id));
  const here = new Set(pics.filter((p) => alive.has(p?.character_id)).map((p) => p.id));
  return { pics: gone.map((p) => p.id), stories: [...new Set(gone.map((p) => p.character_id))], clips: [...new Set(cached)].filter((id) => !here.has(id) && !theirs.has(id) && !held.has(id)) };
}
