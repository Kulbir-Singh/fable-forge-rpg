// POST /api/traits — proposes protagonist traits that fit THIS story (genre, backstory, cast, what has happened),
// mapping each new trait to the old one it replaces so earned progress carries over.
import { cut } from '../../public/emoji.js';
import { env, json, verifyUser, naiHeaders, naiChat, replyText } from '../lib/common.mjs';
import { stripThink } from '../lib/game.mjs';

const clip = (s, n) => cut(s, n);

function cleanTraits(raw, current = [], max = 7) {
  const names = new Map(current.map((t) => [String(t.name).toLowerCase(), t.name]));
  const out = [];
  const usedFrom = new Set();
  for (const t of Array.isArray(raw?.traits) ? raw.traits : []) {
    const name = clip(String(t?.name || '').replace(/[^\p{L}\p{N} '\-]/gu, '').trim(), 24);
    if (!name || out.some((o) => o.name.toLowerCase() === name.toLowerCase())) continue;
    let from = t.from ? names.get(String(t.from).toLowerCase()) || null : null;
    if (!from && names.has(name.toLowerCase())) from = names.get(name.toLowerCase()); // kept as-is
    if (from && usedFrom.has(from)) from = null;
    if (from) usedFrom.add(from);
    const v = Math.round(Number(t.value));
    out.push({
      name, from, covers: clip(t.covers, 80),
      description: clip(t.description, 160),
      keywords: [...new Set((Array.isArray(t.keywords) ? t.keywords : String(t.keywords || '').split(','))
        .map((k) => clip(String(k).trim().toLowerCase(), 30)).filter((k) => k && k.split(/\s+/).length <= 3))].slice(0, 8),
      value: Number.isFinite(v) ? Math.max(4, Math.min(16, v)) : 10,
    });
    if (out.length >= max) break;
  }
  return out;
}

export default async (req) => {
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  if (!env('NOVELAI_API_KEY')) return json({ error: 'NOVELAI_API_KEY is not set on the server.' }, 500);
  const user = await verifyUser(req);
  if (!user?.id) return json({ error: user?.blocked ? 'This account isn’t allowed to use this storyteller.' : 'Not signed in' }, user?.blocked ? 403 : 401);
  let b;
  try { b = await req.json(); } catch { return json({ error: 'Bad JSON' }, 400); }
  const current = (Array.isArray(b.current) ? b.current : []).slice(0, 20).map((t) => ({ name: clip(t.name, 40), value: Number(t.value) || 10, description: clip(t.description, 160) }));
  const cast = (Array.isArray(b.cast) ? b.cast : []).slice(0, 12).map((c) => `- ${clip(c.name, 60)}: ${clip(c.summary, 220)}`).join('\n');
  const recent = (Array.isArray(b.recent) ? b.recent : []).map((t) => clip(t, 1200)).join('\n\n').slice(-5000);
  const opening = (Array.isArray(b.opening) ? b.opening : []).map((t) => clip(t, 1200)).join('\n\n').slice(0, 2200);
  const actions = (Array.isArray(b.actions) ? b.actions : []).slice(-40).map((t) => `- ${clip(t, 160)}`).join('\n');
  const asked = (Array.isArray(b.asked) ? b.asked : []).slice(0, 15).map((r) => `- ${clip(r.trait, 40)} ×${Number(r.count) || 1}${r.reason ? ` (e.g. ${clip(r.reason, 80)})` : ''}`).join('\n');
  const decisions = (Array.isArray(b.decisions) ? b.decisions : []).slice(-20).map((t) => `- ${clip(t, 140)}`).join('\n');
  const focus = clip(b.focus, 300);
  const titled = (n) => n.replace(/\b\p{L}/gu, (c) => c.toUpperCase());
  const names = [...new Set((Array.isArray(b.names) ? b.names : []).map((n) => titled(clip(String(n).replace(/[^\p{L}\p{N} '\-]/gu, '').trim(), 24))).filter(Boolean))].slice(0, 12);
  const hasStory = !!(recent || actions || opening);

  const res = await naiChat({
    method: 'POST', headers: naiHeaders(),
    body: JSON.stringify({
      model: env('NOVELAI_MODEL', 'glm-4-6'), max_tokens: 1500, temperature: 0.5,
      messages: [
        { role: 'system', content: 'You design the protagonist\'s traits for an interactive story game. Traits run 0-20 (10 = average) and change with the player\'s choices; the trait used in a dice roll adds (value-10)/2, and the narrator picks a trait whenever it asks for a roll.\n' +
          'Work from the evidence, not from genre clichés. First, list the 4-7 kinds of situation that keep coming up in THIS story — what the player actually tries to do, what the narrator rolls for, what the other characters push on (e.g. "lying to cover for a friend", "keeping cool when Bianca provokes", "sneaking past the night guard"). Then design one trait per situation (merge near-duplicates).\n' +
          'Reply with JSON only: {"situations": ["..."], "traits": [{"name": "", "covers": "which situation", "description": "", "keywords": [], "value": 10, "from": "old trait name or null"}]}\n' +
          'Rules: 5-7 traits. Every trait must be something that has come up or clearly will in this story; drop any current trait that never matters here. Never pad with generic RPG stats (Strength, Courage, Wisdom, Intelligence…) unless the story really turns on them. ' +
          'If the narrator has been rolling for a trait name the protagonist does not have, that is a strong sign the trait is needed. Each trait covers a different kind of choice, so every roll has a fitting trait. ' +
          'name: 1-2 plain words a reader instantly understands. description: what high vs low means in this story, under 15 words. keywords: 3-8 single words or short phrases the player actually uses or would type when acting this way (borrow from their own actions). ' +
          'value: where the protagonist stands now, judged from the backstory and especially from how they have actually behaved (4-16). ' +
          'from: if this trait replaces or renames a current trait (same idea), give that current trait\'s exact name so progress carries over; keep a current trait (from = its own name) only if it still fits. ' +
          'If the player gives guidance, follow it.' },
        ...(names.length ? [{ role: 'system', content: `ADD MODE: the player has chosen these exact traits: ${names.join(', ')}. Skip "situations" design: return exactly these traits, with these exact names, in this order, and nothing else. For each, write a description and keywords that fit THIS story, and set value from the backstory and how the protagonist has behaved so far. "from" is null unless a current trait has the same name. "covers" is the kind of moment in this story where it matters.` }] : []),
        { role: 'user', content: `Genre/setting: ${clip(b.genre, 100)}\nProtagonist: ${clip(b.name, 60)}\nBackstory: ${clip(b.backstory, 1200) || '(none)'}\nAppearance: ${clip(b.appearance, 300) || '(none)'}\n` +
          `Memory: ${clip(b.memory, 1500) || '(none)'}\nCast:\n${cast || '(none yet)'}\n` +
          `Current traits: ${current.map((t) => `${t.name} ${t.value}`).join(', ') || '(none)'}\n` +
          (opening ? `\nHow the story began:\n${opening}\n` : '') +
          (actions ? `\nWhat the player has done and said (in order):\n${actions}\n` : '') +
          (asked ? `\nRolls the narrator asked for (trait ×times):\n${asked}\n` : '') +
          (decisions ? `\nKey decisions so far:\n${decisions}\n` : '') +
          (recent ? `\nMost recent story:\n${recent}\n` : '') +
          (!hasStory ? '\n(The story has not started yet — design traits for the situations this backstory and setting will produce.)\n' : '') +
          (focus ? `\nPlayer's guidance: ${focus}\n` : '') + '\nJSON: /nothink' },
      ],
    }),
  });
  if (!res.ok) return json({ error: `NovelAI error ${res.status}`, detail: (await res.text()).slice(0, 300) }, 502);
  const raw = replyText(await res.json());
  const m = raw.match(/\{[\s\S]*\}/);
  let parsed = null;
  try { parsed = m ? JSON.parse(m[0]) : null; } catch { parsed = null; }
  let traits = cleanTraits(parsed, current, names.length || 7);
  if (names.length) { // exactly the chosen names, in order; anything the model dropped gets a plain default
    const by = new Map(traits.map((t) => [t.name.toLowerCase(), t]));
    const cur = new Map(current.map((t) => [t.name.toLowerCase(), t.name]));
    traits = names.map((n) => ({ ...(by.get(n.toLowerCase()) || { description: '', keywords: [n.toLowerCase()], value: 10, covers: '' }),
      name: n, from: cur.get(n.toLowerCase()) || null }));
    return json({ traits });
  }
  if (traits.length < 3) return json({ error: 'The suggestion came back incomplete. Try again.' }, 502);
  return json({ traits });
};

export const config = { path: '/api/traits' };
