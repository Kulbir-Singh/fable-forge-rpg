// The story so far, as the narrator reads it each turn: every chapter is there, in order. When it gets long, the newest
// chapters keep their whole summary, older ones are shortened to their first sentence, and the oldest to their title.
export const STORY_HEAD = 'The story so far, chapter by chapter (always true; build on it):';
export const STORY_MAX = 6500; // characters (the server takes up to 7,500, names filled in)

const tidy = (t) => String(t ?? '').replace(/\s+/g, ' ').trim();
function gist(summary, max = 180) {
  const s = tidy(summary), first = s.match(/^.{20,}?[.!?…]["”’']?(?=\s|$)/)?.[0] || s;
  return first.length <= max ? first : `${first.slice(0, max).replace(/\s+\S*$/, '')}…`;
}
export function storySoFar(chapters = [], max = STORY_MAX) {
  const list = (Array.isArray(chapters) ? chapters : []).filter((c) => c && (tidy(c.title) || tidy(c.summary)));
  const title = (c) => `${c.n}. ${tidy(c.title) || 'Untitled'}`;
  const forms = list.map((c) => { const t = title(c).slice(0, 120), s = tidy(c.summary).slice(0, 1500); return s ? [t, `${t} — ${gist(s)}`, `${t} — ${s}`] : [t, t, t]; });
  const level = forms.map((_, i) => (i >= forms.length - 3 ? 2 : 0)); // the last three always come whole
  let from = 0, size = STORY_HEAD.length + forms.reduce((n, f, i) => n + f[level[i]].length + 1, 0);
  while (size > max && from < forms.length - 3) size -= forms[from++][0].length + 1; // hundreds of chapters: the oldest titles go
  for (const to of [1, 2]) for (let i = forms.length - 1; i >= from; i--) { // the newest first, until it's full
    if (level[i] >= to) continue;
    const more = forms[i][to].length - forms[i][level[i]].length;
    if (size + more > max) break;
    size += more; level[i] = to;
  }
  return [STORY_HEAD, ...forms.slice(from).map((f, i) => f[level[from + i]])].join('\n');
}
