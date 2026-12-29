// Who said it. The writer sometimes leaves the name out: “Where were you?” demanded. Here the name goes back in when the
// passage makes it clear who is talking. Used by the server before a passage is saved, and by the app for older ones.
const SAY = 'demand|say|ask|repl(?:y|ie)|whisper|murmur|mutter|answer|snap|purr|hiss|call|add|continue|growl|yell|shout|scream|cr(?:y|ie)|gasp|moan|breathe?|plead|beg|tease|groan|sigh|exclaim|insist|blurt|stammer|sob|pant|roar|bellow|shriek|squeal|chuckle|laugh|giggle|warn|admit|agree|announce|confess|joke|offer|promise|protest|remark|repeat|respond|state|suggest|urge|retort|scoff|mumble|grumble|croak|drawl|declare|interrupt|observe|order|press|prompt|quip|rasp|snarl|snort|swear|taunt|coo|correct|counter|challenge|manage|echo|explain|finish|concede|tell';
const SAYS = `(?:said|told|swore|begged|(?:${SAY})(?:s|es|d|ed|ged|ped|med|ted)?)`;
// what can follow when nobody is named: a stop, the end, “softly”, “with a grin”, “crossing her arms”. Never “said Rook” or “said the guard”.
const AFTER = `(?=\\s*(?:[.,;:!?…—–-]|$|\\n)|\\s+(?:\\p{Ll}+ly|back|again|aloud|quietly|out|low|and|then|as|while|with|without|in|into|from|over|through|under|between|at|before|after|around|across|against|to|when|voice|eyes|arms)(?![\\p{L}]))`;
const NOT_TAG = /^\s*(?:called|told|ordered|pressed|added|repeated|answered|echoed|finished)\s+(?:by|to\s+(?:say|do|go))\b/iu; // “Closed,” added to say…
const TAG = new RegExp(`([.,!?…—–-]["”])(\\s+)((?:\\p{L}+ly\\s+)?${SAYS})${AFTER}`, 'giu');
const LEAD = new RegExp(`(^|[.!?…]["”’)]*\\s+)((?:\\p{L}+ly\\s+)?${SAYS})(?=(?:\\s+\\p{Ll}+){0,4}\\s*[,:]\\s*["“])`, 'giu'); // Demanded, “Where were you?”
const STRANGER = /\b(?:the|an?|one of the|another|some)\s+(?:[\p{Ll}-]+\s+){0,2}(?:man|woman|guard|waiter|waitress|driver|clerk|officer|cop|nurse|doctor|bartender|barman|stranger|voice|boy|girl|kid|child|guy|teacher|boss|receptionist|soldier|captain|servant|maid|merchant|vendor|bouncer|agent|cashier|host|hostess|bouncers|neighbou?r|mother|father|sister|brother|person|someone|figure)\b/iu;
const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), firstOf = (n) => String(n).trim().split(/\s+/)[0];
const norm = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const bare = (s) => s.replace(/["“][^"“”]*["”]/g, ' “” ');
const lastSentence = (s) => s.split(/(?<=[.!?…”"])\s+/).map((x) => x.trim()).filter((x) => /\p{L}/u.test(x)).at(-1) || '';

// where names are missing: [{ para, at, end, verb, quote, before, after }]
export function namelessTags(text) {
  const out = []; let base = 0;
  for (const para of String(text || '').split('\n')) {
    for (const [re, lead] of [[TAG, false], [LEAD, true]]) for (const m of para.matchAll(re)) {
      const verb = lead ? m[2] : m[3], at = m.index + (lead ? m[1].length : m[1].length + m[2].length), rest = para.slice(at + verb.length);
      if (NOT_TAG.test(para.slice(at))) continue;
      if (lead && !/^\p{Lu}/u.test(verb)) continue; // “she said, "hi"” has its subject; only a sentence that starts with the verb is missing one
      const quote = lead ? rest.match(/["“]([^"“”]+)/)?.[1] : para.slice(0, m.index + m[1].length).match(/["“]([^"“”]*)["”]$/)?.[1];
      if (!quote) continue;
      const open = lead ? at : para.lastIndexOf(/”/.test(m[1]) ? '“' : '"', m.index + m[1].length - 2);
      out.push({ at: base + at, verb, quote, before: para.slice(0, Math.max(0, open)), after: rest });
    }
    base += para.length + 1;
  }
  return out.sort((a, b) => a.at - b.at);
}
// → a name from `people`, '__you__', or '' when it isn't clear
export function speakerOf(tag, { people = [], present = null, said = '' } = {}) {
  if (said && norm(tag.quote).length > 1 && ` ${norm(said)} `.includes(` ${norm(tag.quote)} `)) return '__you__';
  const find = (s, last) => { const hits = people.flatMap((n) => [...s.matchAll(new RegExp(`(?<![\\p{L}])${esc(firstOf(n))}(?![\\p{L}])`, 'gu'))].map((m) => [m.index, n])).sort((a, b) => a[0] - b[0]); return hits.length ? (last ? hits.at(-1) : hits[0])[1] : ''; };
  const starts = (s) => people.find((n) => new RegExp(`^${esc(firstOf(n))}(?:['’]s)?(?![\\p{L}])`, 'u').test(s)) || '';
  const lead = lastSentence(bare(tag.before)), next = bare(tag.after).replace(/^[^.!?…]*[.!?…]+\s*/, '').trim();
  const pair = /^\p{Lu}[\p{L}'’-]*(?:\s\p{Lu}[\p{L}'’-]*)?(?:,| and| &)\s+\p{Lu}/u; // “Rook and Chloe argue.” doesn't say which of them
  if (pair.test(lead)) return '';
  if (starts(lead)) return starts(lead); // Chloe folds her arms. “…”
  if (/^you\b/i.test(lead) && !/^you\s+(?:\p{L}+ly\s+)?(?:hear|see|notice|watch|catch|feel|look at)\b/iu.test(lead)) return '__you__';
  if (STRANGER.test(bare(tag.before)) || STRANGER.test(next.slice(0, 80))) return ''; // the waiter might be talking
  if (starts(next)) return starts(next); // “…” demanded. Chloe folds her arms.
  const here = [...new Set(people.filter((n) => new RegExp(`(?<![\\p{L}])${esc(firstOf(n))}(?![\\p{L}])`, 'u').test(bare(tag.before))))];
  if (here.length === 1) return here[0];
  if (here.length > 1) return /^(?:she|he|they)\b/i.test(lead) ? find(bare(tag.before), true) : '';
  const around = present || people;
  return around.length === 1 ? around[0] : '';
}
const plain = (verb) => verb.replace(/(\p{L}+)$/u, (w) => { const l = w.toLowerCase(); return { says: 'say', cries: 'cry', replies: 'reply', begs: 'beg' }[l] || (/(?:sses|shes|ches)$/.test(l) ? l.slice(0, -2) : /[^s]s$/.test(l) ? l.slice(0, -1) : l); });
// who: (tag, i) → name, '__you__' or a few words such as “the guard”; '' leaves it as it is
export function putNames(text, who) {
  let t = String(text ?? '');
  for (const [i, tag] of [...namelessTags(t).entries()].reverse()) {
    const name = who(tag, i); if (!name) continue;
    const lead = /^\p{Lu}/u.test(tag.verb) && (tag.at === 0 || !/["”]\s+$/.test(t.slice(0, tag.at))), low = tag.verb[0].toLowerCase() + tag.verb.slice(1);
    let subject = name === '__you__' ? 'you' : /^(?:the|an?|one|someone|another)\b/i.test(name) ? name.toLowerCase() : firstOf(name);
    if (lead) subject = subject[0].toUpperCase() + subject.slice(1);
    t = `${t.slice(0, tag.at)}${subject} ${name === '__you__' ? plain(low) : low}${t.slice(tag.at + tag.verb.length)}`;
  }
  return t;
}
export const nameSpeakers = (text, ctx) => putNames(text, (tag) => speakerOf(tag, ctx));
// for the ones the passage alone doesn't settle: a quick question to the bookkeeping model
export function whoSaid(text, tags, names, you) {
  return { system: 'You read one passage of a story and say who speaks certain lines. Use the passage only. Reply with JSON only: {"who": ["name for line 1", "name for line 2"]}. ' +
      `Allowed answers: ${names.map((n) => `"${n}"`).join(', ')}${names.length ? ', ' : ''}"you" (that is ${you || 'the protagonist'}), or for someone unnamed "the" and one or two words from the passage, such as "the guard". Use "" when it can't be told.`,
  user: `The passage:\n${String(text).slice(0, 6000)}\n\nWho says each of these?\n${tags.map((t, i) => `${i + 1}. "${t.quote.slice(0, 200)}"`).join('\n')}\n\nJSON: /nothink` };
}
export function readWho(j, names) {
  return (Array.isArray(j?.who) ? j.who : []).map((x) => { const s = String(x || '').trim(); if (/^you$/i.test(s)) return '__you__';
    const n = names.find((k) => k.toLowerCase() === s.toLowerCase() || firstOf(k).toLowerCase() === firstOf(s).toLowerCase()); return n || (/^the [\p{Ll}' -]{2,30}$/u.test(s) ? s : ''); });
}
