// 🚫 Words to avoid. "God" is rewritten into natural alternatives (so "Oh my God" reads "Oh my gosh", not a gap);
// any other listed word is replaced with a dash. Shared by the server (saved passages) and the app (display).
const GOD = [
  [/\bgod[\s-]*damn(?:ed|it|n)?\b/gi, (m) => (/^G/.test(m) ? 'Damn' : 'damn')],
  [/\bgodd(?:am|\*)n\w*/gi, (m) => (/^G/.test(m) ? 'Damn' : 'damn')],
  [/\bgod[\s-]*awful\b/gi, (m) => (/^G/.test(m) ? 'Awful' : 'awful')],
  [/\bgod[\s-]*forsaken\b/gi, (m) => (/^G/.test(m) ? 'Forsaken' : 'forsaken')],
  [/\bfor\s+god['’]?s\s+sake\b/gi, (m) => (/^F/.test(m) ? 'For crying out loud' : 'for crying out loud')],
  [/\bthank\s+god\b/gi, (m) => (/^T/.test(m) ? 'Thank goodness' : 'thank goodness')],
  [/\bgod\s+knows\b/gi, (m) => (/^G/.test(m) ? 'Who knows' : 'who knows')],
  [/\bgod\s+help\s+(me|us|you|him|her|them)\b/gi, (m, w) => (/^G/.test(m) ? `Heaven help ${w}` : `heaven help ${w}`)],
  [/\bswear\s+to\s+god\b/gi, 'swear'],
  [/\b(oh\s+)?my\s+god\b/gi, (m, oh) => `${oh ? (/^O/.test(m) ? 'Oh ' : 'oh ') : ''}${/^M/.test(m.replace(/^oh\s+/i, '')) ? 'My' : 'my'} gosh`],
  [/\boh\s+god\b/gi, (m) => (/^O/.test(m) ? 'Oh gosh' : 'oh gosh')],
  [/(^|[.!?…]\s+|["“]\s*|,\s+)god\b(?=\s*[,.!?…—–]|\s*["”]|\s*$)/gi, (m, pre) => `${pre}${/G/.test(m.slice(pre.length, pre.length + 1)) && !/,\s+$/.test(pre) ? 'Gosh' : 'gosh'}`], // "God, you're…" / "…oh, God."
  [/(^|[.!?…]\s+|["“]\s*)god(?=\s+[a-z])/g, '$1gosh'], // texting: "god i miss u"
  [/\bGod\b/g, 'Heaven'], // the name, anywhere else ("God is watching"); a lowercase god of war is left alone
];
const esc = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export function scrubWords(text, { god = true, words = [] } = {}) {
  let t = String(text ?? '');
  if (god) for (const [re, to] of GOD) t = t.replace(re, to);
  for (const w of words) {
    const k = String(w || '').trim();
    if (k.length < 2) continue;
    t = t.replace(new RegExp(`\\b${esc(k)}\\b`, 'gi'), '—');
  }
  return t;
}
export function avoidInstruction({ god = true, words = [] } = {}) {
  const list = [...(god ? ['God (including "oh God", "my God", "thank God", "goddamn", "God knows")'] : []), ...words.filter((w) => String(w).trim().length > 1).map((w) => `"${String(w).trim()}"`)];
  return list.length ? `Words never to use, in narration or dialogue — rephrase instead (e.g. "oh gosh", "thank goodness", "damn"): ${list.join(', ')}.` : '';
}

// A photo described as revealing or sexual. Photos sent to someone who isn't an adult (or with spice off) must not be.
export const REVEALING = /\b(nudes?|naked|topless|bottomless|lingerie|underwear|bra|panties|thong|bikini|nsfw|explicit|sexy|lewd|boobs?|tits?|breasts?|nipples?|cleavage|ass|butt|pussy|dick|cock|penis|undress\w*|strip(?:ped|ping|tease|s)?|seductive|sensual|erotic|in the shower|in bed|towel)\b/i;
export const revealing = (t) => REVEALING.test(String(t || ''));
