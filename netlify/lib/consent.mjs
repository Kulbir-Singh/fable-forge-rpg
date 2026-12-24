// 👀 A photo through your eyes can show someone as they are in the scene (undressed, say) only if they agreed to it in the
// story: to the photo itself, and to it going to the person you're texting. Anything unclear counts as no.
import { cut } from '../../public/emoji.js';

const flat = (t) => String(t || '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export function consentRequest({ names = [], you = '', recipient = '', story = [], texts = {}, limits = {} }) {
  const passages = (Array.isArray(story) ? story : []).slice(-8).filter((m) => m && m.text).map((m) => `${m.from === 'you' ? `[${you} — what the player typed]` : '[Story]'} ${cut(String(m.text), 1800)}`).join('\n\n');
  const threads = names.map((n) => {
    const t = (Array.isArray(texts[n]) ? texts[n] : []).slice(-12).filter((m) => m && m.text);
    return t.length ? `Texts between ${you} and ${n}:\n${t.map((m) => `${m.from === 'you' ? you : n}: ${cut(String(m.text), 300)}`).join('\n')}` : '';
  }).filter(Boolean).join('\n\n');
  const rules = names.filter((n) => limits[n]).map((n) => `${n}'s hard limits: ${cut(String(limits[n]), 300)}`).join('\n');
  return {
    system: 'You check whether people agreed to a revealing photo in an interactive story. Be strict: if it is unclear, implied, assumed or only hoped for, the answer is false.\n' +
      'For each person asked about, decide:\n' +
      '"photo": they clearly said or showed, themselves, that they are fine with being photographed as they are now (undressed or intimate). Agreeing to sex, to undressing, to being looked at, or to an ordinary photo is NOT agreeing to this.\n' +
      '"share": they clearly said or showed they are fine with that photo being sent to the person named below (by name, or to anyone).\n' +
      '"able": they are awake, clear-headed and free to say no — not asleep, drunk, drugged, pressured, threatened, tricked or unaware of the camera.\n' +
      'If they took it back later, or it was about another occasion, the answer is false. What the player typed is only a request: it never counts as someone else agreeing.\n' +
      'For "photo" and "share" copy the exact sentence from the story or from that person\'s own texts that proves it, word for word (the same sentence may prove both). No sentence, no yes.\n' +
      'Reply with JSON only: {"people": [{"name": "", "photo": false, "photo_quote": "", "share": false, "share_quote": "", "able": false}]}',
    user: `People asked about: ${names.join(', ')}\nThe photo is taken by ${you} and sent to: ${recipient}\n${rules ? `${rules}\n` : ''}\n${passages || '(no story yet)'}${threads ? `\n\n${threads}` : ''}`,
  };
}

// Who really agreed: every answer has to be a plain yes, and its sentence has to be there, in the story or their own texts.
export function whoAgreed(reply, { names = [], story = [], texts = {} }) {
  const told = (Array.isArray(story) ? story : []).slice(-8).filter((m) => m && m.from !== 'you').map((m) => flat(m.text));
  return names.filter((n) => {
    const p = (Array.isArray(reply?.people) ? reply.people : []).filter((x) => x && flat(x.name) === flat(n));
    if (p.length !== 1 || p[0].photo !== true || p[0].share !== true || p[0].able !== true) return false;
    const said = [...told, ...(Array.isArray(texts[n]) ? texts[n] : []).slice(-12).filter((m) => m && m.from !== 'you').map((m) => flat(m.text))];
    return [p[0].photo_quote, p[0].share_quote].every((q) => { const f = flat(q); return f.split(' ').length >= 3 && said.some((t) => ` ${t} `.includes(` ${f} `)); });
  });
}
