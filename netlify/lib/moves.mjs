// 💡 Ideas: four things the player could do next, each a different way to move this chapter's arc.
// The planner's secrets (coming events, the twist, the climax) are never sent here, so an idea can't give them away.
import { cut } from '../../public/emoji.js';
import { looseJson } from './common.mjs';
import { scrubWords, avoidInstruction, revealing } from '../../public/wordfilter.js';

const clip = (s, n) => cut(String(s ?? '').replace(/\s+/g, ' ').trim(), n);
const list = (a, n) => (Array.isArray(a) ? a : []).slice(0, n);
export const MOVE_KINDS = ['goal', 'people', 'risk', 'side'];
export const ROMANCE = /\b(?:kiss\w*|flirt\w*|seduc\w*|make out|making out|cuddl\w*|undress\w*|strip\w*|naked|nude|sex\w*|intima\w*|make love|in(?:to)? bed with|sleep with|lust\w*|arous\w*|erotic|caress\w*|grop\w*|date night|on a date|love you|in love)\b/i;
const grown = (b, c) => b.spicy === true && Number(b.protagonistAge ?? 18) >= 18 && Number(c?.age) >= 18;

export function movesRequest(b = {}) {
  const you = clip(b.protagonist, 60) || 'the protagonist', cast = list(b.cast, 20).filter((c) => c?.name);
  const here = cast.filter((c) => c.present), away = cast.filter((c) => !c.present), adults = cast.filter((c) => grown(b, c)).map((c) => clip(c.name, 60));
  const row = (c) => `- ${clip(c.name, 60)}${c.about ? `: ${clip(c.about, 160)}` : ''}${c.feelings ? ` | toward ${you}: ${clip(c.feelings, 120)}` : ''}`;
  const done = list(b.done, 6).map((x) => clip(x, 240)).filter(Boolean), threads = list(b.threads, 6).map((x) => clip(x, 160)).filter(Boolean), avoidIdeas = list(b.not, 12).map((x) => clip(x, 160)).filter(Boolean);
  return {
    system: `You suggest what the player could do next in an interactive story. They play ${you}. Give exactly 4 options that are really different from each other, one of each kind:\n` +
      '"goal": the most direct step toward the chapter goal from where they stand right now.\n"people": work on it through someone — ask, confront, convince, confide, team up.\n' +
      '"risk": a bold or sneaky move that could win a lot or go wrong.\n"side": a smaller or unexpected step that still feeds this chapter: look into an open question, prepare, repair something, follow a detail everyone overlooked.\n' +
      `Each option is something ${you} can start doing THIS moment, in this place, with the people and things at hand. Tie it to concrete details from the story (names, objects, what was just said). Call people by name, never only "her", "him" or "them". It should matter for the chapter goal or an open question, never be filler.\n` +
      'Write only what they try, never how it turns out or how others react. Never reveal or guess secrets, future events or facts the player hasn\'t learned; no meta talk (no "chapter", "plot", "goal").\n' +
      '"mode" is "do" for an action: one sentence starting with "I", under 25 words. "mode" is "say" for speech: only the exact words spoken, under 25 words, with "with" = the person in the scene they say it to.\n' +
      (adults.length ? `Romance or flirting only if it fits the moment, and only with: ${adults.join(', ')}. Nothing explicit. Keep everything with anyone else strictly non-romantic.\n` : 'Nothing romantic or sexual.\n') +
      `${avoidInstruction(b.avoid)}\nReply with JSON only: {"moves": [{"kind": "goal|people|risk|side", "mode": "do|say", "with": "name or empty", "text": ""}]}`,
    user: `Story: ${clip(b.genre, 100) || 'drama'}\n${b.arc ? `The story's main goal: ${clip(b.arc, 300)}\n` : ''}${b.goal ? `What ${you} is trying to do in this chapter: ${clip(b.goal, 240)}\n` : ''}` +
      `${done.length ? `What has happened in this chapter:\n${done.map((x) => `- ${x}`).join('\n')}\n` : ''}${b.decisive ? 'This is the decisive moment of the chapter: make every option count.\n' : ''}` +
      `${threads.length ? `Still unresolved:\n${threads.map((x) => `- ${x}`).join('\n')}\n` : ''}${b.memory ? `What matters so far: ${clip(b.memory, 1200)}\n` : ''}${b.where ? `Where they are: ${clip(b.where, 200)}\n` : ''}` +
      `In the scene:\n${here.map(row).join('\n') || '(nobody else)'}\n${away.length ? `Not here: ${away.map((c) => clip(c.name, 60)).join(', ')}\n` : ''}` +
      `${avoidIdeas.length ? `Already suggested, give different ones:\n${avoidIdeas.map((x) => `- ${x}`).join('\n')}\n` : ''}\nThe latest passages:\n${cut(String(b.recent ?? '').slice(-3500), 3500)}\n\nJSON: /nothink`,
  };
}

// Whatever shape the answer came back in: the asked-for object, a bare list, another label for the list or the words,
// or a reply that was cut off partway (every option that was finished still counts).
const LISTS = ['moves', 'options', 'choices', 'ideas', 'suggestions', 'actions'], WORDS = ['text', 'action', 'line', 'option', 'description', 'move'];
export function readMoves(t) {
  const s = String(t || '').replace(/```(?:json)?/gi, ''), j = looseJson(s);
  let rows = Array.isArray(j) ? j : LISTS.map((k) => j?.[k]).find((x) => Array.isArray(x) && x.length);
  if (!rows) rows = (s.match(/\{[^{}]*\}/g) || []).map(looseJson).filter(Boolean);
  return { moves: rows.map((m) => (m && typeof m === 'object' ? { kind: m.kind || m.type, mode: m.mode, with: m.with ?? m.to, text: WORDS.map((k) => m[k]).find((x) => typeof x === 'string' && x.trim()) } : null)).filter((m) => m?.text) };
}

export function cleanMoves(j, b = {}) {
  const cast = list(b.cast, 20).filter((c) => c?.name), low = (x) => String(x || '').toLowerCase().trim(), first = (x) => low(x).split(/\s+/)[0];
  const find = (n) => (low(n) ? cast.find((c) => low(c.name) === low(n)) || cast.find((c) => first(c.name) === first(n)) : null);
  const old = new Set(list(b.not, 12).map((x) => low(x).replace(/[^\p{L}\p{N}]+/gu, ''))), out = [];
  const here = cast.filter((c) => c.present);
  for (const m of list(Array.isArray(j) ? j : j?.moves, 12)) {
    let text = clip(m?.text, 220).replace(/^>\s*/, ''); if (text.length < 6) continue;
    const speech = low(m.mode) === 'say', who = find(m.with) || (speech && !low(m.with) && here.length === 1 ? here[0] : null), say = speech && !!who?.present; // nobody named, one person there: it's them
    if (speech && !say) continue; // you can only say something to someone who's there
    if (say) text = text.replace(/^["“”']+|["“”']+$/g, '').trim();
    text = scrubWords(text, { god: b.avoid?.god !== false, words: list(b.avoid?.words, 20) });
    const key = low(text).replace(/[^\p{L}\p{N}]+/gu, ''); if (old.has(key)) continue;
    // romance only with confirmed adults and spicy on; anything explicit stays out of suggestions altogether
    if (revealing(text)) continue;
    if (ROMANCE.test(text)) {
      const named = cast.filter((c) => c === who || new RegExp(`(^|[^\\p{L}])${first(c.name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}])`, 'iu').test(text));
      if (!named.length || !named.every((c) => grown(b, c))) continue;
    }
    old.add(key);
    out.push({ kind: MOVE_KINDS.includes(low(m.kind)) ? low(m.kind) : 'side', mode: say ? 'say' : 'do', ...(who ? { with: who.name } : {}), text });
  }
  return out.slice(0, 4);
}
