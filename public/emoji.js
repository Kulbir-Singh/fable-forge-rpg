// 😊 Emoji are several code units long, and some are several emoji glued together. Cut one in half, or get half of one from
// the model, and it shows as "�". Everything that shortens, cleans or stores people's words goes through here.
const ONE = '(?:\\p{RI}\\p{RI}|[0-9#*]\\uFE0F?\\u20E3|\\p{Extended_Pictographic}(?:\\uFE0F|\\p{Emoji_Modifier})?(?:\\u200D\\p{Extended_Pictographic}(?:\\uFE0F|\\p{Emoji_Modifier})?)*)';
const FIRST = new RegExp(ONE, 'u'), ONLY = new RegExp(`^(?:${ONE}|\\s)+$`, 'u'), ALL = new RegExp(ONE, 'gu');
const LONE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
// broken pieces out: half an emoji, the "�" that stands for one, joiners and skin tones left hanging
export const mend = (t) => String(t ?? '').replace(LONE, '').replace(/\uFFFD+/g, '').replace(/([\p{Extended_Pictographic}\p{Emoji_Modifier}\uFE0F])\u200D(?!\p{Extended_Pictographic})/gu, '$1').replace(/(^|[\s\p{L}\p{N}])[\p{Emoji_Modifier}\uFE0F]+(?!\u20E3)/gu, '$1');
// shorten without cutting an emoji in two
export function cut(t, n) {
  const s = String(t ?? ''); if (s.length <= n) return s;
  let end = n;
  for (const m of s.slice(Math.max(0, n - 30), n + 30).matchAll(ALL)) { const at = Math.max(0, n - 30) + m.index; if (at < n && at + m[0].length > n) { end = at; break; } }
  return s.slice(0, end).replace(LONE, '');
}
export const firstEmoji = (t) => (String(t ?? '').match(FIRST) || [''])[0];
export const onlyEmoji = (t) => { const s = String(t ?? '').trim(); return !!s && ONLY.test(s); };
export const noEmoji = (t) => String(t ?? '').replace(ALL, ' ').replace(/\s+/g, ' ').trim();
// ":joy:" is how some models write one; and a bare ❤ is drawn as a small black symbol on phones unless told otherwise
const CODES = { joy: '😂', rofl: '🤣', sob: '😭', cry: '😢', heart: '❤️', broken_heart: '💔', heart_eyes: '😍', smiling_face_with_3_hearts: '🥰', kissing_heart: '😘', smile: '😄', grin: '😁', blush: '😊', wink: '😉', smirk: '😏',
  thinking: '🤔', rolling_eyes: '🙄', eye_roll: '🙄', unamused: '😒', angry: '😠', rage: '😡', flushed: '😳', pleading_face: '🥺', pleading: '🥺', scream: '😱', skull: '💀', fire: '🔥', eyes: '👀', pray: '🙏', clap: '👏',
  thumbsup: '👍', '+1': '👍', thumbsdown: '👎', '-1': '👎', wave: '👋', ok_hand: '👌', sparkles: '✨', tada: '🎉', shrug: '🤷', facepalm: '🤦', sweat_smile: '😅', sleeping: '😴', zzz: '💤', upside_down: '🙃', sunglasses: '😎', kiss: '💋', 100: '💯' };
export const tidyEmoji = (t) => mend(t).replace(/:([a-z0-9_+-]{2,30}):/gi, (all, k) => CODES[k.toLowerCase()] ?? (/[a-z]_[a-z]/i.test(k) ? '' : all))
  .replace(/([\u2600-\u27BF\u2B50\u2B55\u203C\u2049])(?![\uFE0F\u200D\p{Emoji_Modifier}])/gu, (c) => (/\p{Extended_Pictographic}/u.test(c) && !/\p{Emoji_Presentation}/u.test(c) ? `${c}\uFE0F` : c));
// a tapback can be any one emoji, or the name of one of the usual six
const WORDS = [[/^(?:heart|love)/i, '❤️'], [/^(?:ha ?ha|laugh|lol)/i, '😂'], [/^(?:like|thumbs? ?up)/i, '👍'], [/^(?:dislike|thumbs? ?down)/i, '👎'], [/^(?:emphasi\w+|!!)/i, '‼️'], [/^(?:question|\?)/i, '❓'], [/^(?:sad|cry)/i, '😢'], [/^(?:wow|shock)/i, '😮']];
export function tapback(t) { const s = tidyEmoji(t).trim(); return firstEmoji(s) || (WORDS.find(([re]) => re.test(s)) || [])[1] || ''; }
