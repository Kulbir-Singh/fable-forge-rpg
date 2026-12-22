// 🎬 The scene's director: reads the passage a picture belongs to and writes what should MOVE in it, second by second —
// what each person does, the one camera move, what the place does (rain, fire, crowd), how it sounds, and at most one
// line that is really spoken in the passage. The picture is the clip's first frame, so looks are never described again:
// video models follow a prompt best when it is only motion, camera and sound.
import { cut } from '../../public/emoji.js';
import { safeProse, naturalMoment, placePeople, cutUnsafe, characterCaption } from './art.mjs';

const clip = (s, n) => cut(String(s ?? '').replace(/\s+/g, ' ').trim(), n);
const UNDRESSED = ['underwear', 'topless', 'bottomless', 'towel', 'nude', 'covered'];
export const CAMERAS = {
  auto: '', still: 'Completely still, locked in place', push: 'Slow, steady push-in toward the faces', pull: 'Slow pull-back revealing the whole place',
  orbit: 'Slow quarter orbit around them', handheld: 'Gentle handheld sway, close to them',
};
export const clipSeconds = (n) => { const x = Math.round(Number(n)); return Number.isFinite(x) ? Math.min(15, Math.max(3, x)) : 5; };

export function motionRequest({ passage = '', moment = '', plan = {}, seconds = 5, wish = '', before = '', sound = false, loop = false, adults = true, last = '' } = {}) {
  const s = clipSeconds(seconds), beats = s <= 5 ? 2 : s <= 8 ? 3 : 4;
  const people = (plan.people || []).slice(0, 6).map((p) => `- ${p.name}: ${[p.position, p.pose, p.does, p.expression && `looks ${p.expression}`].filter(Boolean).map((x) => clip(x, 200)).join('; ')}`).join('\n');
  const system = `You direct a ${s}-second anime shot made from ONE finished illustration. The illustration is the first frame. Say what happens NEXT in that frame so the shot plays out what the passage tells.
Reply with JSON only:
{"beats": ["what moves first", "then…"], "camera": "one camera move, or that it stays still", "place": "what moves around them", "sound": "what is heard", "line": {"who": "name", "text": "exact words"} or null, "title": "3-6 word name for the shot"}
How to direct:
- Exactly ${beats} beats, in order, each one plain sentence under 28 words. Each says WHO does WHAT, with direction, speed and force ("turns her head slowly to the left and lets out a breath").
- Take the action from the passage: the gesture, the step, the look, the reaction that belongs to this moment. Never generic filler like "subtle natural motion".
- Start from the pose they are in. Only what a body can do in ${s} seconds without a cut: one main action, one reaction. Nobody enters, leaves, vanishes, changes clothes or grows new limbs. No scene change.
- Whoever isn't acting still lives: a blink, a breath, a shift of weight, hair or cloth stirring.
- Match the feeling: a quarrel is sharp and quick, grief is slow and heavy, a chase is fast.
- "camera": exactly one move, or still. Never two.
- "place": rain, wind, fire, dust, traffic, water, light — only what the passage or picture has there.
- "sound": ${sound ? 'the sounds of the place and the action, no music, under 20 words.' : 'leave empty.'}
- "line": ${sound ? 'only if somebody in the picture says something in this moment: their exact words from the passage, 12 words at most. Otherwise null.' : 'null.'}
- Don't describe hair colour, faces, clothes or art style. The picture already has them. Use people's names.
${loop ? '- The shot must LOOP: the last beat brings everyone back to exactly the pose and place they started in.\n' : '- The last beat ends on a clear held pose or look.\n'}- ${adults ? 'Keep it tasteful: closeness is a look, a touch, a breath, never graphic.' : 'Keep it innocent: no kissing, no sensual touching.'}`;
  const user = [
    before ? `Just before: ${clip(before, 500)}` : '',
    `Passage: ${clip(passage, 2600)}`,
    moment || plan.moment || plan.summary ? `The illustration shows: ${clip([moment || plan.moment, plan.summary].filter(Boolean).join(' '), 900)}` : '',
    people ? `Who is where in it:\n${people}` : 'Nobody in particular is in it: direct the place itself.',
    plan.setting ? `Place: ${clip(plan.setting, 200)}` : '',
    last ? `Your last version (do something clearly different): ${clip(last, 600)}` : '',
    wish ? `The player asks for: ${clip(wish, 300)} — do that, starting from this frame.` : '',
  ].filter(Boolean).join('\n\n');
  return { system, user };
}

const flat = (s) => String(s || '').toLowerCase().replace(/[’‘]/g, "'").replace(/[^\p{L}\p{N}']+/gu, ' ').trim();
// a line is only spoken if it really is in the passage, by somebody who is in the picture
export function spokenLine(line, { passage = '', plan = {} } = {}) {
  const text = clip(String(line?.text || '').replace(/["“”]/g, ''), 120), who = String(line?.who || '').trim();
  if (!text || !who || text.split(/\s+/).length > 16 || !flat(text) || !(` ${flat(passage)} `).includes(` ${flat(text)} `)) return null;
  const p = (plan.people || []).find((x) => x.name === who || x.name.split(/\s+/)[0].toLowerCase() === who.split(/\s+/)[0].toLowerCase());
  return p ? { who: p.name, text: text.replace(/[,;:\s–—-]+$/, '.') } : null;
}

// the director's notes → the words the video model gets (no names: it can't know who "Mindy" is)
export function motionPrompt(raw, { passage = '', plan = {}, looks = {}, protagonist = '', seconds = 5, sound = false, loop = false, adults = true, camera = 'auto' } = {}) {
  const r = raw && typeof raw === 'object' ? raw : {}, s = clipSeconds(seconds);
  const placed = placePeople((plan.people || []).filter((p) => p?.name).slice(0, 6));
  const who = placed.map((p) => { const c = characterCaption(looks[p.name] || ''); return { name: p.name, sex: c.sex, look: c.caption, x: p.x }; });
  const bare = (plan.people || []).some((p) => UNDRESSED.includes(p.dress));
  const tidy = (t, max) => { const x = naturalMoment(safeProse(clip(t, 400), { explicit: false, bare, allAdult: adults, tender: !!plan.sex || bare, max }), who, protagonist); return x && !/[.!?]$/.test(x) ? `${x}.` : x; };
  const beats = (Array.isArray(r.beats) ? r.beats : []).map((b) => tidy(typeof b === 'string' ? b : b?.motion || b?.text, 260)).filter(Boolean).slice(0, 4);
  if (!beats.length) return null;
  const step = s / beats.length, at = (n) => { const x = Math.round(n * 2) / 2; return Number.isInteger(x) ? String(x) : x.toFixed(1); };
  const timed = beats.map((b, i) => `[${at(i * step)}-${at((i + 1) * step)}s] ${b}`).join(' ');
  const cam = CAMERAS[camera] || naturalMoment(cutUnsafe(clip(String(r.camera || '').split(/[.;]|,? (?:and )?then /i)[0].replace(/[\s,]+$/, ''), 140), { adults }), who, protagonist) || CAMERAS.still;
  const line = sound ? spokenLine(r.line, { passage, plan }) : null;
  const speaker = line ? naturalMoment(line.who, who, protagonist) : '';
  const lineOk = line && cutUnsafe(line.text, { explicit: false, adults });
  return {
    title: clip(cutUnsafe(r.title || '', { explicit: false, adults }), 60),
    prompt: [timed, tidy(r.place, 200), `Camera: ${cam.replace(/[.,\s]+$/, '')}.`,
      sound && r.sound ? `Sound: ${tidy(r.sound, 160)}` : '',
      lineOk ? `${speaker} says: "${line.text}" Lips move only for those words, then the mouth closes.` : sound ? 'Nobody speaks.' : 'Mouths stay closed.',
      loop ? 'The last frame matches the first.' : ''].filter(Boolean).join(' ').slice(0, 1400),
  };
}

// said to the model every time, whatever the player typed: the picture stays the picture
export const KEEP = 'Same anime art style, faces, hair, clothes and number of people as the first frame, from start to end; no cuts, no text.';
