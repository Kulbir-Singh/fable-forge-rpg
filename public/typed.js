// What you typed, read the way you meant it. The story box is usually on "Do", but people type speech there all the time
// ("what are you doing here?"), or a line of story ("She turns around."). None of that may be turned into something you didn't say.
const QUOTED = /["“”]/;
const ME = /^(?:I|I['’](?:m|ve|ll|d)|my|me|myself|let me|let['’]s|we|we['’](?:re|ve|ll|d)|our)\b/i;
// "you draw your sword": an old way of writing your own action. Only plain actions count; "you look beautiful" is something you say.
const YOU_ACT = /^you\s+(?:slowly |quietly |quickly |carefully |gently )?(?:draw|walk|go|run|grab|take|open|close|step|sit|stand|turn|reach|pull|push|kiss|touch|follow|leave|enter|hide|attack|pick|put|climb|jump|nod|lean|move|head|drink|eat|throw|hold|hug|knock|search|wake|lie|kneel|look (?:at|around|up|down|over|away|for|through|out|behind))\b/i;
const HELLO = /^(?:hey+|hi+|hello|yo|yes|yeah|yep|no(?! one)|nope|nah|ok(?:ay)?|sure|thanks|thank you|sorry|please|oh|ah|well|wow|um+|uh+|hmm+|haha\w*|lol|good (?:morning|evening|night|afternoon)|goodnight|bye|goodbye|excuse me|really|seriously|of course|come on|shut up|fuck you|damn|god)\b(?=\s*(?:[,.!?…]|$|\w))/i;
const STOP_IT = /^(?:wait|stop|listen|look|stay|relax|careful)\s*(?:[,.!…]|$)/i;
const TELL_ME = /^(?:come (?:with me|here|to me|over|closer|back|home)|(?:tell|show|give|kiss|touch|trust|help|leave|call|text|forgive|hold|follow|believe|promise|answer|ask) me|look at me|talk to me|stay with me|stay here|marry me|let me go|(?:don['’]?t|do not) (?:go|leave|move|worry|stop|cry|lie|say|be|you|do|tell|touch|look|come|even)|be (?:honest|careful|quiet|nice|mine)|get out)\b/i;
const ASKING = /^(?:who|what|when|where|why|how|which|whose|do|does|did|are|is|am|was|were|can|could|will|would|should|have|has|had|may|shall|isn['’]?t|aren['’]?t|don['’]?t|didn['’]?t|won['’]?t|can['’]?t)\b/i;
// a line of story about somebody or something else: left exactly as it is
const TOLD = /^(?:he|she|they|it|the|a|an|there|this|that|these|those|his|her|their|its|then|after|before|when|while|as|suddenly|meanwhile|later|outside|inside|everyone|everybody|someone|somebody|nobody|no one|both|one|in|on|at|by|with|without|from|under|behind|next)\b/i;
// "I missed you" is said; "I pull you closer" is done
const I_SAY = /^(?:(?:I|we)['’](?:m|re|ve|ll|d)\b|my\b|(?:I|we)\s+(?:(?:just|really|still|always|also|only|so|do|kinda|honestly|never|actually|already)\s+)*(?:want(?:ed)?|need(?:ed)?|love[d]?|miss(?:ed)?|like[d]?|hate[d]?|think|thought|know|knew|trust(?:ed)?|believe[d]?|promise[d]?|hope[d]?|wish|swear|saw|see what|heard|remember|understand|forgive|owe|guess|bet|mean|meant|dream(?:ed|t)? (?:of|about)|feel like|was|were|am|are|have|had|can|can['’]?t|cannot|could(?:n['’]?t)?|will|won['’]?t|would(?:n['’]?t)?|should(?:n['’]?t)?|don['’]?t|do not|did(?:n['’]?t)?|got you|never)\b)/i;
const TO_YOU = /\b(?:you|your|yours|yourself|u|ur|you['’](?:re|ve|ll|d))\b/i;

// → { kind: 'say' | 'do' | 'told', to } : to = someone you called by name, if you did
export function readTyped(raw, names = []) {
  const s = String(raw || '').trim(), first = (n) => String(n).split(/\s+/)[0];
  const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), called = names.find((n) => new RegExp(`^(?:(?:hey+|hi+|hello|ok(?:ay)?|no|yes|sorry|please|thanks?|oh|well|wait)[\\s,]+)?${esc(first(n))}\\s*(?:[,!?…]|$)|,\\s*${esc(first(n))}\\s*[.!?…]*$`, 'i').test(s));
  const say = { kind: 'say', ...(called ? { to: called } : {}) };
  if (!s || QUOTED.test(s) || /^\*|\*$/.test(s)) return { kind: 'do' };
  if (called) return say;
  if (/^you\b/i.test(s)) return YOU_ACT.test(s) && !/\?/.test(s) ? { kind: 'do' } : say;
  if (HELLO.test(s) || STOP_IT.test(s) || TELL_ME.test(s)) return say;
  if (/^(?:I|I['’](?:m|ve|ll|d)|we|we['’](?:re|ve|ll|d)|my)\b/i.test(s)) return TO_YOU.test(s) && I_SAY.test(s) && !/\b(?:tell|ask|say|whisper|shout|reply|answer|text)\b/i.test(s.split(/\s+/).slice(1, 4).join(' ')) ? say : { kind: 'do' }; // "I missed you"
  if (/^let['’]s\b/i.test(s)) return say;
  if (/^let me\b/i.test(s)) return TO_YOU.test(s) ? say : { kind: 'do' };
  if (ASKING.test(s) && (/\?/.test(s) || TO_YOU.test(s))) return TO_YOU.test(s) || /\?\s*$/.test(s) ? say : { kind: 'told' };
  if (TOLD.test(s) || names.some((n) => new RegExp(`^${esc(first(n))}(?:['’]s)?\\s`, 'i').test(s))) return TO_YOU.test(s) ? say : { kind: 'told' };
  return { kind: 'do' };
}
export function typedInput(mode, raw, { talkTo = '', names = [] } = {}) {
  let s = String(raw || '').trim(); const r = mode === 'say' ? { kind: 'say', to: '' } : readTyped(s, names);
  const to = mode === 'say' ? talkTo : r.to || talkTo || (names.length === 1 ? names[0] : '');
  if (r.kind === 'say') { const words = s.replace(/^["“]|["”]$/g, ''); return { input: to ? `> I say to ${to}, "${words}"` : `> I say, "${words}"`, said: true, to }; }
  if (r.kind === 'do') {
    if (YOU_ACT.test(s)) s = s.replace(/^you\b/i, 'I');
    else if (!ME.test(s) && !/^["“*]/.test(s)) s = `I ${s[0].toLowerCase()}${s.slice(1)}`;
  }
  if (!/[.!?…"”*]$/.test(s)) s += '.';
  return { input: `> ${s}`, said: false, to: '' };
}
