// 💞 What the narrator is told about each romance, and the verdict after something real happened. Adults only: every name is
// checked against the confirmed ages before it gets here.
import { cut } from '../../public/emoji.js';
import { revealing } from '../../public/wordfilter.js';
import { PACES, STAGES, STAGE_KEYS, ECHOES } from '../../public/romance.js';
const clip = (s, n) => cut(String(s ?? '').replace(/\s+/g, ' ').trim(), n);
const MOODS = ['tender', 'playful', 'urgent', 'shy', 'teasing', 'emotional', 'quiet'];

const past = (scenes = []) => (Array.isArray(scenes) ? scenes : []).slice(-6).map((s) => `- ${clip(s?.name, 60)}: ${[s?.began && `began with ${clip(s.began, 120)}`, s?.mood && `mood ${clip(s.mood, 20)}`, s?.led && `${s.led === 'you' ? 'the protagonist' : s.led === 'both' ? 'both' : clip(s?.name, 30).split(' ')[0]} led`, s?.place && clip(s.place, 60)].filter(Boolean).join('; ')}`);
// Not like last time: what earlier romantic scenes were like, and a mood that hasn't been used lately.
export function contrastNote(scenes = []) {
  const lines = past(scenes); if (!lines.length) return '';
  const used = new Set(scenes.slice(-4).map((s) => String(s?.mood || '').toLowerCase())), fresh = MOODS.filter((m) => !used.has(m));
  const led = scenes.slice(-2).map((s) => s?.led), same = led.length === 2 && led[0] && led[0] === led[1];
  return `\nROMANTIC SCENES SO FAR — this one must feel different in how it starts, its mood, its place and its rhythm, and share no signature gesture, line or order of events with them:\n${lines.join('\n')}\n${fresh.length ? `Moods not used lately: ${fresh.slice(0, 4).join(', ')} (only if it fits them). ` : ''}${same ? `The last two were led the same way (${led[0] === 'you' ? 'by the protagonist' : led[0] === 'both' ? 'by both' : 'by the other person'}): change that. ` : ''}`.trimEnd();
}

export function romanceNote(rows = [], { moment = false, scenes = [], charged = false } = {}) {
  const lines = rows.slice(0, 4).map((r) => {
    const p = PACES[r.pace] || PACES.slow, s = STAGES[r.stage] || STAGES.none, first = clip(r.name, 60).split(' ')[0];
    return `- ${clip(r.name, 60)}: ${p.how}${s.how ? ` Where they and the protagonist stand (${s.label.toLowerCase()}${r.secret ? ', in secret' : ''}): ${s.how}` : ''}${r.why ? ` Latest: ${clip(r.why, 120)}.` : ''}` +
      `${r.self ? ` How ${first} is up close: ${clip(r.self, 420)}` : ''}${r.beat ? ` If it fits this passage: ${clip(r.beat, 200)}.` : ''}` +
      `${r.echo ? ` STILL IN THE AIR, let it come out now in a natural way, through behaviour, a remark or someone else: ${clip(r.echo, 220)}` : ''}`;
  });
  const contrast = moment || charged ? contrastNote(scenes) : '';
  if (!lines.length && !contrast) return '';
  return (lines.length ? `ROMANCE, PERSON BY PERSON (their own pace outranks any general rule about attraction or tension, and only matters when the scene has room for it):\n${lines.join('\n')}\n` +
    'Desire is weather, not a bar that fills: it climbs when something real happens, cools with distance, doubt or a wrong word, and comes back changed. What holds someone back is personal (what they fear, who they are loyal to, how it went last time), never a random obstacle.\n' +
    'If the protagonist pushes past what a slow or guarded person is ready for, they step back and it costs something ([[NPC]]: tension -2, trust -1): a real no, and it is respected. If the protagonist is patient or keeps their word, that is what moves them. Two people never want, show or say it the same way.' : '') + contrast;
}

export function verdictRequest(b = {}) {
  const c = b.character || {}, name = clip(c.name, 60), you = clip(b.protagonist, 60) || 'the protagonist', stage = STAGES[b.stage] ? b.stage : 'none';
  const passages = (Array.isArray(b.passages) ? b.passages : []).slice(-6).map((t) => cut(String(t || '').trim(), 1300)).join('\n---\n');
  return {
    system: `You keep track of the relationship between ${you} and ${name}, two adults in an interactive story. Something has just happened between them. Say where they stand now and what it leaves behind.\n` +
      'Your notes are plain and tasteful: about feelings, choices and consequences, never about what bodies did. Nothing sexual or graphic in any value.\n' +
      `WHERE THEY STAND is one of: ${STAGE_KEYS.map((k) => `"${k}" (${STAGES[k].label.toLowerCase()}${STAGES[k].how ? `: ${STAGES[k].how}` : ''})`).join('; ')}. It moves only when something real was said, done or broken in what you read. One night together does not make a couple: that takes both of them wanting it and showing it. Most of the time the answer is "same".\n` +
      `WHAT IT LEAVES BEHIND ("echo") is one consequence that will show up a few scenes from now, or null when nothing would: ${Object.entries(ECHOES).map(([k, l]) => `"${k}" (${l.toLowerCase()})`).join(', ')}. It must follow from this exact scene and from who ${name} is; say concretely who does or feels what. Not every night has a price: sometimes it is a private joke or a softness that wasn't there before. ${(Array.isArray(b.open) ? b.open : []).length ? 'Never the same as what is already in the air.' : ''}\n` +
      `Never decide what ${you} feels.\n` +
      `Reply with JSON only: {"stage": "same or one of the names", "secret": true, false or null (true only if they clearly agreed to hide it, false if it is now known), "why": "what changed it, under 14 words, past tense", "echo": {"kind": "one of the names", "what": "one plain sentence, 8-28 words"} or null${b.moment ? `, "scene": {"began": "how it started, under 14 words", "mood": "one of ${MOODS.join(', ')}", "led": "them, you or both (you = ${you})", "place": "where, 1-5 words"}` : ''}}`,
    user: `${name}: ${clip(c.about, 500) || '(little known)'}\n${c.depth ? `Underneath: ${clip(c.depth, 700)}\n` : ''}Their pace: ${(PACES[b.pace] || PACES.slow).label.toLowerCase()}\nWhere they stood until now: ${stage} (${STAGES[stage].label.toLowerCase()}${b.secret ? ', in secret' : ''})\n` +
      `${b.feelings ? `${name}'s feelings now (0-10): ${clip(b.feelings, 200)}\n` : ''}${(Array.isArray(b.open) ? b.open : []).length ? `Already in the air: ${b.open.slice(0, 3).map((x) => clip(x, 160)).join('; ')}\n` : ''}${(Array.isArray(b.others) ? b.others : []).length ? `Others in the story: ${b.others.slice(0, 10).map((x) => clip(x, 60)).join(', ')}\n` : ''}` +
      `\nWhat happened:\n${passages}\n\nJSON: /nothink`,
  };
}
const tidy = (v, n) => { const t = clip(String(v ?? '').replace(/^["“\s]+|["”\s]+$/g, ''), n); return /^(?:null|none|same|n\/a)?\.?$/i.test(t) || revealing(t) ? '' : t; };
export function cleanVerdict(j, { moment = false } = {}) {
  if (!j || typeof j !== 'object' || Array.isArray(j)) return null;
  const st = String(j.stage || '').trim().toLowerCase(), out = {};
  if (STAGES[st]) out.stage = st;
  if (typeof j.secret === 'boolean') out.secret = j.secret;
  const why = tidy(j.why, 120); if (why) out.why = why.replace(/\.$/, '');
  const kind = String(j.echo?.kind || '').trim().toLowerCase(), what = tidy(j.echo?.what, 220); if (ECHOES[kind] && what.length > 8) out.echo = { kind, what };
  if (moment && j.scene && typeof j.scene === 'object') {
    const s = { began: tidy(j.scene.began, 120), mood: MOODS.includes(String(j.scene.mood || '').toLowerCase()) ? String(j.scene.mood).toLowerCase() : '', led: ['them', 'you', 'both'].includes(String(j.scene.led || '').toLowerCase()) ? String(j.scene.led).toLowerCase() : '', place: tidy(j.scene.place, 60) };
    for (const k of Object.keys(s)) if (!s[k]) delete s[k];
    if (Object.keys(s).length) out.scene = s;
  }
  return STAGES[st] || st === 'same' || out.echo || out.scene ? out : null;
}
