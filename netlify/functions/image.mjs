// POST /api/image — portraits and scene art with NovelAI Diffusion.
//  action 'tags'   → the protagonist's Appearance as image tags (the app saves these so you look the same every time)
//  action 'plan'   → a shot plan for a moment: setting, camera, lighting, and per person position/pose/expression/action
//  action 'motion' → ✨ Animate: what should move in a finished picture, written from the passage it belongs to
//  action 'render' → draws a plan (or, for portraits, a character) and returns the PNG
// V5 (default) is described in plain sentences plus tags; V4.5 gets tags. Both use one prompt per person with positions
// on, and source#/target#/mutual# action tags so people actually interact.
// References (people's portraits) keep a face and outfit the same: for one person, or — V5, opt-in — two. Never in a
// picture where anyone is undressed or anything sexual happens.
import { lookRequest, settleLook } from '../../public/look.js';
import { cut } from '../../public/emoji.js';
import { env, json, verifyUser, naiHeaders, firstFileFromZip, naiChat, replyText, trackerModel } from '../lib/common.mjs';
import { stripThink, sceneLine } from '../lib/game.mjs';
import { consentRequest, whoAgreed } from '../lib/consent.mjs';
import { revealing } from '../../public/wordfilter.js';
import { motionRequest, motionPrompt } from '../lib/motion.mjs';
import { characterCaption, countTags, planToPrompt, cleanPlan, SEX_TAGS, cleanPromptText, undress, cleanTags, isClose, applyFigure, DRESS_RANK, undressClothing } from '../lib/art.mjs';

// NovelAI's V4.5 Full "Human Focus" preset (the API doesn't add presets itself), plus hands/anatomy/text
const NEGATIVE = 'lowres, artistic error, film grain, scan artifacts, worst quality, bad quality, jpeg artifacts, very displeasing, chromatic aberration, dithering, halftone, screentone, ' +
  'multiple views, logo, too many watermarks, negative space, blank page, @_@, mismatched pupils, glowing eyes, bad anatomy, bad hands, missing fingers, extra digits, fewer digits, ' +
  'text, signature, watermark, username, blurry, poorly drawn face, merged bodies, extra arms';
// a photo through the protagonist's own eyes: they're the one holding the phone, so they're never in it
// `bare`: everyone in it is a confirmed adult who agreed to it, so they keep the state of dress the story gives them
export function povPlan(plan, name, { bare = false } = {}) {
  const say = (t) => String(t || '').replace(new RegExp(`\\b(?:${[name, String(name).split(/\s+/)[0]].filter((x) => x && x.length > 1).map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') || '\\b\\B'})\\b`, 'g'), 'the viewer').replace(/\byour\b/gi, "the viewer's").replace(/\byou\b/gi, 'the viewer');
  plan.people = (plan.people || []).filter((p) => p.name !== name).map((p) => ({ ...p, ...(bare ? {} : { dress: 'dressed' }), ...(p.does ? { does: say(p.does) } : {}) }));
  for (const k of ['summary', 'moment', 'natural']) if (plan[k]) plan[k] = say(plan[k]);
  delete plan.sex; plan.lines = [];
  const cam = String(plan.camera || '').split(',').map((x) => x.trim()).filter((x) => x && !/^(?:pov|selfie|solo focus|from behind)$/i.test(x));
  plan.camera = ['pov', ...cam].slice(0, 4).join(', ');
  return plan;
}
const SFW_NEG = 'nsfw, nude, nudity, nipples, explicit, sex, ';
const ADULT_NEG = 'loli, shota, child, kid, toddler, teenage, young child, petite child body, aged down, school uniform, ';
const NSFW_NEG = 'censored, mosaic censoring, bar censor, convenient censoring, mutation, bad hands, extra digit, fewer digits, bad proportions, deformed, disfigured, extra limbs, fused fingers, ';
const QUALITY = 'very aesthetic, masterpiece, no text'; // V4.5 Full's own quality tags ("location" is added when there's a setting)
// Art styles (Settings → Art style). Anime by default.
export const ART_STYLES = {
  anime: { tags: 'anime coloring, cel shading, official art, clean lineart, vibrant colors, detailed eyes, beautiful detailed face', neg: 'realistic, photorealistic, photo, 3d, western cartoon, ' },
  screencap: { tags: 'anime screencap, anime coloring, cel shading, flat color, detailed eyes', neg: 'realistic, photorealistic, photo, 3d, painting, ' },
  soft: { tags: 'anime, illustration, soft shading, pastel colors, light particles, detailed eyes, dreamy', neg: 'realistic, photorealistic, photo, 3d, ' },
  vivid: { tags: 'anime, game cg, dramatic lighting, rim lighting, depth of field, vibrant colors, highly detailed', neg: 'realistic, photorealistic, photo, flat color, ' },
  manga: { tags: 'manga, monochrome, greyscale, screentones, ink lineart', neg: 'color, realistic, photo, 3d, ' },
  semireal: { tags: 'semi-realistic, detailed shading, realistic lighting, painterly', neg: '3d render, ' },
};
// The wardrobe: a known outfit replaces whatever clothes are in someone's usual look (so the two never mix).
// An outfit note only counts if it names actual clothes.
export const CLOTHES = /\b(shirt|t-shirt|blouse|top|tank|hoodie|sweater|jumper|cardigan|jacket|coat|blazer|vest|dress|gown|skirt|jeans|pants|trousers|shorts|leggings|tights|stockings|socks|uniform|suit|robe|kimono|yukata|armor|armour|cloak|cape|tunic|apron|overalls|jumpsuit|bodysuit|swimsuit|bikini|pajamas|pyjamas|nightgown|sundress|boots|shoes|sneakers|heels|sandals|hat|cap|scarf|gloves|corset|camisole|crop top|polo|sweatshirt|tracksuit|leotard|lingerie|bra|panties|underwear|towel|apron|sarong|toga|hakama|cheongsam|qipao)\b/i;
export function wearOutfit(look, outfit) {
  const o = String(outfit || '').trim();
  if (!o || dressFromOutfit(o) || !CLOTHES.test(o)) return look; // nude / towel / underwear: the state of dress handles it; vague notes: keep the usual look
  return [undress(look, 'nude'), o.replace(/^wearing\s+/i, '')].filter(Boolean).join(', ');
}
// what an outfit note means for the picture
export function dressFromOutfit(o) {
  const t = String(o || '').toLowerCase().replace(/\s+/g, ' ').trim();
  if (!t) return null;
  const COVER = /\b(?:towel|bath towel|bedsheet|sheets?|blanket|covers)\b/, UND = /\b(?:underwear|lingerie|bra|panties|boxers|briefs|thong|undies)\b/;
  // "nothing but a towel", "naked except for her panties": the exception decides
  const but = t.match(/\b(?:nothing|naked|nude)\s+(?:but|except(?: for)?|apart from|save for|other than)\s+(.+)$/);
  if (but) return /\btowel\b/.test(but[1]) ? 'towel' : COVER.test(but[1]) ? 'covered' : UND.test(but[1]) && !/\b(?:shirt|skirt|pants|jeans|dress)\b/.test(but[1]) ? 'underwear' : 'nude';
  if (/^nothing$|\b(?:nude|naked|unclothed|undressed|in the nude|birthday suit|stripped|nothing on|wearing nothing|completely bare|bare skin)\b/.test(t)) return 'nude';
  if (/\btowel\b/.test(t)) return 'towel';
  if (COVER.test(t)) return 'covered';
  if (/\b(?:bottomless|pants off|panties off|naked from the waist down)\b/.test(t)) return 'bottomless';
  if (/\b(?:topless|shirtless|bare[- ]chested|bare[- ]breasted|top off|shirt off|naked from the waist up)\b/.test(t)) return 'topless';
  // underwear only when that's all they have on ("jeans and a bra" is described by its own tags)
  if (UND.test(t) && !/\b(?:shirt|t-shirt|blouse|sweater|hoodie|jacket|coat|skirt|pants|trousers|jeans|shorts|dress|gown|uniform|suit)\b/.test(t)) return 'underwear';
  if (/\b(?:unbuttoned|half[- ]dressed|half[- ]undressed|disheveled|dishevelled|shirt open|open shirt|hiked up|pulled down|undone)\b/.test(t)) return 'partly';
  return null;
}
const styleOf = (k) => ART_STYLES[k] || ART_STYLES.anime;
const MODELS = { v45: 'nai-diffusion-4-5-full', v5: 'nai-diffusion-5-full' };
const clip = (s, n) => cut(s, n);

// A picture's place in the one-at-a-time text queue: one you asked for goes right behind the story itself; an automatic one
// waits for the story, its bookkeeping and people's replies, but not for background jobs (personalities, what others are up to).
export const pictureTurn = (when) => (when === 'asked' ? 2.5 : when === 'auto' ? 0.5 : 0);
async function glm(system, user, maxTokens = 400, temperature = 0.5, turn = {}) { // turn: its place in the queue, and who to tell when it gets there
  const res = await naiChat({
    method: 'POST', headers: naiHeaders(),
    body: JSON.stringify({ model: trackerModel(), max_tokens: maxTokens, temperature,
      messages: [{ role: 'system', content: system }, { role: 'user', content: `${user} /nothink` }] }),
  }, { priority: 0, ...turn, tag: 'picture' });
  if (!res.ok) throw new Error(`NovelAI text error ${res.status}`);
  const j = await res.json();
  return replyText(j).trim();
}
const parseJson = (t) => { const m = String(t).match(/\{[\s\S]*\}/); try { return m ? JSON.parse(m[0]) : null; } catch { return null; } };

async function appearanceTags(character, turn) {
  const out = await glm(
    'Convert a character description into NovelAI Diffusion tags. Output ONLY comma-separated tags: start with exactly one of girl / boy / other, then every visual detail given (age range, build and figure — including chest size such as flat chest, small breasts, medium breasts, large breasts or huge breasts when the description says it — hair colour/length/style, eyes, skin, face, scars, clothing, accessories). Keep every detail. No names, no quotes. Under 45 tags.',
    `Name: ${clip(character.name, 60)}\nSetting: ${clip(character.genre, 80)}\nAppearance: ${clip(character.appearance, 1200) || 'not specified — invent something fitting the setting'}\nBackstory hint: ${clip(character.backstory, 300)}`, 250, 0.3, turn);
  return out.replace(/^["'\s]+|["'\s]+$/g, '');
}

// The quick plan says things once: its two-sentence summary also serves as the caption ("moment") and as the sentence V4.5
// draws from ("natural"). Filled in after the plan is cleaned, so nothing that was taken out comes back.
const fromSummary = (t) => { const all = String(t || '').match(/[^.!?]+[.!?]+["”’]?\s*|[^.!?]+$/g) || []; let out = ''; for (const x of all) { if (out && (out + x).length > 300) break; out += x; }
  return { moment: clip((all[0] || '').trim(), 300), natural: clip(out.trim(), 300) }; };
export function fullPlan(plan) { if (!plan?.summary) return plan; const f = fromSummary(plan.summary); return { ...plan, moment: plan.moment || f.moment, natural: plan.natural || f.natural }; }
export function shortPlan(plan) { const f = fromSummary(plan?.summary), out = { ...plan }; for (const k of ['moment', 'natural']) if (out[k] && out[k] === f[k]) delete out[k]; return out; }

// ✏️ Quick edit: "make it night", "she's laughing now", "closer, from behind" — change just that in the shot plan.
async function revisePlan({ plan, instruction, character, cast, adults = null, sexes = {}, quick = false, turn }) {
  const names = [character.name, ...cast.map((c) => c.name)].filter(Boolean);
  const WHO = { girl: 'woman', boy: 'man' };
  const roster = names.map((n) => `${n}${sexes[n] && WHO[sexes[n]] ? ` (${WHO[sexes[n]]})` : ''}${n === character.name ? ' — the protagonist, "me"/"I"/"you" in the request' : ''}`).join('; ');
  const out = await glm(
    'You edit the shot plan of ONE anime-style illustration for NovelAI Diffusion. Apply the requested change and keep everything else exactly as it is — same people, place, positions, clothes, ' +
    'camera and mood — unless the change says otherwise or needs it (e.g. "make it night" changes lighting and setting time; "she sits on his lap" changes both poses and positions). ' +
    'Update "summary", "moment", "natural" and each person\'s "does" so they describe the new picture. You may add someone only from the allowed list (max 4 people) and remove someone if asked. ' +
    (Array.isArray(adults) && adults.length ? `Only these adults may be undressed or intimate: ${adults.join(', ')}; everyone else stays fully clothed and non-sexual. ` : 'Everyone stays fully clothed and non-sexual. ') +
    'Tags are danbooru-style and concrete (no sentences); faces get 4-6 expression tags; hands do at most one or two things. Reply with the COMPLETE plan as JSON in exactly the same format, nothing else.',
    `Allowed people: ${roster}\nCurrent plan:\n${clip(JSON.stringify(quick ? shortPlan(plan) : plan), 6000)}\n\nChange: ${clip(instruction, 400)}`, 1100, 0.35, turn);
  const parsed = parseJson(out);
  if (!parsed || !Array.isArray(parsed.people) || !parsed.people.length) throw new Error('Couldn’t work out that change — try saying it another way.');
  const made = cleanPlan({ ...parsed, lines: parsed.lines ?? plan.lines }, names);
  return quick ? fullPlan(made) : made;
}

async function planShot({ character, moment, passage, cast, only, present = null, adults = null, explicit = false, place = '', record = '', sexes = {}, pov = false, bare = false, quick = false, turn }) {
  const outfits = [character.outfit ? `${character.name}: ${clip(character.outfit, 120)}` : '', ...cast.filter((c) => c.outfit).map((c) => `${c.name}: ${clip(c.outfit, 120)}`)].filter(Boolean).join('; ');
  const names = [character.name, ...cast.map((c) => c.name)].filter(Boolean);
  // who's who, so "she" and "he" in the passage resolve to the right person
  const WHO = { girl: 'woman', boy: 'man' };
  const roster = names.map((n) => `${n}${sexes[n] && WHO[sexes[n]] ? ` (${WHO[sexes[n]]}${n === character.name ? ', the protagonist — "you"/"I" in the story' : ''})` : n === character.name ? ' (the protagonist — "you"/"I" in the story)' : ''}`).join('; ');
  const spicy = (!pov || bare) && Array.isArray(adults) && adults.length;
  const nsfwGuide = spicy ? '\nThis picture may be sensual or explicit. Only these people may be shown undressed or intimate: ' + adults.join(', ') +
    ' (all adults); everyone else stays fully clothed and non-sexual. Only consensual, affectionate or passionate moments. Add to each person "clothing": tags for their state of dress ' +
    '(e.g. fully clothed, lingerie, open shirt, topless, nude, towel). Use pose tags (e.g. lying on bed, on back, straddling, kneeling, sitting on lap, embrace), expression tags ' +
    '(e.g. blush, seductive smile, parted lips, half-closed eyes, embarrassed) and a camera angle (e.g. from above, from below, from behind, pov, close-up).' +
    (explicit ? '\nIf in this moment they are having sex or are sexually intimate, add "sex": {"act": "tags", "position": "tags", "details": "tags", "camera": "tags"} describing exactly what the passage shows, ' +
      'using the closest tags from these lists — act: ' + SEX_TAGS.acts.join(', ') + '; position: ' + SEX_TAGS.positions.join(', ') + '; details: ' + SEX_TAGS.details.join(', ') + '; camera: ' + SEX_TAGS.camera.join(', ') +
      '. The story is explicit: draw sexual moments as they are, undressed as described, with explicit, uncensored tags (nipples, pussy, penis, motion lines and the like where they would show) — do not tone them down, cover them up or cut away. Give the two people involved one shared action tag for it (e.g. "sex", "fellatio", "cunnilingus", "kissing") with source/target as fits. Set their "dress" to match (often nude or partly). Leave "sex" out if nothing sexual is happening.' : '') : '';
  const out = await glm(
    'You are a storyboard artist planning ONE anime-style illustration of a story moment for NovelAI Diffusion. Fidelity to the passage is everything — draw the EXACT beat described in the text, never a generic pose. Work in two steps inside one JSON reply.\n' +
    (quick ? 'Step 1 — "summary": re-read the passage carefully, then describe the exact frozen frame in TWO plain sentences, under 45 words in all. First: who is doing what, who is where (left/right, standing, sitting, lying) and who touches or holds what. Second: the room and the light. '
      : 'Step 1 — "summary": re-read the passage carefully and describe the exact frozen frame in 3-5 concrete, visual sentences: the exact room/place, time of day, weather, light source, furniture, and key objects mentioned in the text; ' +
    'who is visible and their exact spatial relationship (who is standing vs sitting vs lying, leaning over, on the left/right, how close they are); every physical touch and object held in which hand; what each person is wearing at this exact instant; their exact facial reaction; and where the camera sits. ') +
    'Be strictly literal to the passage — never invent props, costumes or poses the text contradicts. Draw the scene AS IT STANDS at the closing instant: someone who sat down is sitting, a door that opened is open, an object handed over is now in the receiver\'s hand, someone who left is gone.\n' +
    'Step 2 — turn that exact summary into precise danbooru tags that NovelAI knows, field by field. Reply with JSON only:\n' +
    '{"summary": "step 1", ' + (quick ? '' : '"moment": "one sentence: exactly what is happening at this instant", ') + '"props": "tags: every concrete object mentioned in the passage (held, on table, or focal in the frame, e.g. coffee mug, folded letter, phone, rain-streaked window) or empty", "setting": "tags: place, room details, time of day, weather, key furniture", "camera": "tags: shot type and angle matching the intimacy/scale of the beat (e.g. cowboy shot, close-up, from side, over-the-shoulder)", ' +
    '"moved": false, "lighting": "tags: exact light sources and atmosphere from the text (e.g. warm lamp light, neon glow, moonlight through window, overcast daylight)", "mood": "tags", "motion": "tags: visible movement in the frame (e.g. rain, wind, floating hair, steam, falling petals) or empty", ' + (quick ? '' : '"natural": "one plain sentence describing the exact composition, spatial layout, props and who does what", ') +
    '"lines": [{"who": "name from people", "text": "their exact words", "how": "talk|shout|whisper|thought|shaky"}], ' +
    '"people": [{"name": "", "position": "far left|left|center|right|far right", "vertical": "top|middle|bottom", "gaze": "tags: where they look (e.g. looking at another, looking at viewer, looking away, looking down, closed eyes)", "dress": "dressed|partly|underwear|topless|bottomless|towel|nude|covered", "clothing": "tags: what they are wearing right now (empty if nude)", "does": "one concrete plain sentence, under ' + (quick ? 14 : 28) + ' words: exact body posture, hands/objects held, physical contact with others, and visible emotion", "pose": "tags: exact posture, hand placement, held objects, contact", "expression": "tags: the face — emotion, eyes, eyebrows, mouth, cheeks", "action": {"tag": "hug", "role": "source|target|mutual", "with": "name"} or null}]}\n' +
    'Spatial fidelity: use "vertical" ("top" if standing over someone / elevated, "bottom" if kneeling / sitting low / lying down, otherwise "middle"). Set "moved": true whenever the passage is in a DIFFERENT room or place than the previous picture.\n' +
    'State of dress: read the passage carefully — if someone has taken clothes off, been undressed, is in the shower, in bed under the sheets, in a towel or only in underwear, say so ("dress"), and list only what they still wear ("clothing"). Otherwise "dressed", with their current outfit. Keep track of what came off earlier in the passage. ' +
    (quick ? 'Write it compactly: all on one line, no line breaks or indentation. Leave a field out when it has nothing to say ("props", "motion", "gaze", "lines" and "sex" when empty, "vertical" when "middle", "moved" when false, "action" when null) — but always give "dress", "pose" and "expression". ' : '') + 'Rules: only people from the allowed list, max 4, only those actually visible in this moment. Interactions use one shared action tag (e.g. hug, holding hands, pointing at another, grabbing another\'s wrist, slapping, kissing cheek, looking at another): the one doing it is "source", the one receiving it is "target", both doing it is "mutual". Put characters who face each other on opposite sides. FACES AND LIFE — this matters most: give every person a specific, vivid face that matches exactly what they feel at this instant in the passage, never a neutral one. "expression" = 4-6 tags covering the emotion plus eyes, eyebrows, mouth and cheeks, e.g. happy: smile, :d, open mouth, sparkling eyes, laughing; shy: blush, averting eyes, embarrassed, closed-mouth smile, nose blush; angry: furrowed brow, glaring, clenched teeth, v-shaped eyebrows, angry; sad: frown, downturned eyes, teary eyes, tears, trembling lips; surprised: wide-eyed, open mouth, raised eyebrows, surprised, constricted pupils; smug: smirk, half-closed eyes, raised eyebrow; nervous: sweatdrop, nervous smile, wavy mouth, flustered; tender: gentle smile, soft eyes, light blush; determined: serious, narrowed eyes, determined; aroused: heavy breathing, half-closed eyes, parted lips, blush, drooling. "pose" = 3-6 tags of exact body language from the text: what the hands hold or touch, posture (sitting, leaning forward, leaning against wall, head tilt, slouching, turning around, mid-stride, looking back), and contact with others. Prefer candid, mid-action moments and dynamic angles over people standing stiffly facing the camera. "lines": the last one or two things said out loud (or clearly thought) at this moment, in story order, each by someone in "people" — use the exact words from the passage (trim to under 90 characters), and work out carefully who actually said each one ("you"/"I" lines belong to the protagonist); "how" is shout for yelling, whisper for whispering or murmuring, thought for unspoken thoughts, shaky for gasping/stammering/sobbing, otherwise talk. Empty list if nobody speaks. No physical appearance details (hair, eyes, body) — those are added separately. Tags are danbooru-style: specific, concrete, no sentences (e.g. "sitting on bed", "hand on another\'s cheek", "holding umbrella", "rain", "classroom", "night", "window"). Every tag must match the summary. Before answering, verify against the passage: right people present (nobody who left or is only mentioned), exact props held, exact posture and contact, exact clothing state, exact room and lighting.',
    (pov ? `THIS IS A PHOTO TAKEN BY ${character.name}, seen through their eyes. ${character.name} is NOT in the picture and never in "people" (at most their own hands at the bottom edge). The camera is where ${character.name} stands. ` +
      `In every sentence call them "the viewer", never by name and never "you". Show only who and what the description says is in front of them; ${bare ? 'each person wears exactly what the passage says they are wearing (or not) right now, and nobody is having sex' : 'everyone in it is fully dressed'}. "camera" starts with "pov". No people at all is fine: a view, a room, a thing. ` : '') +
    nsfwGuide.trim() + (nsfwGuide ? '\n' : '') + (outfits ? `What they were last wearing: ${outfits}\n` : '') +
    (record ? `The scene record (where things stand — place, time, what each person is doing and holding; draw consistently with it unless the passage clearly changes it): ${clip(record, 700)}\n` : '') +
    (place ? `Where the last picture was (keep the SAME place — same room, furniture, props, colours — and reuse these tags in "setting"; set "moved": true only if the passage clearly goes somewhere else): ${clip(place, 300)}\n` : '') + `Setting of the story: ${clip(character.genre, 80)}\nThe protagonist is ${clip(character.name, 60)} (refer to them by that name).\nAllowed people: ${names.join(', ')}\n` +
    (only?.length ? `The picture MUST show exactly: ${only.join(', ')}\n` : '') +
    (!only?.length && present?.length ? `In the scene right now: ${present.join(', ')}. Show those visible at this instant (usually everyone who is together there); leave out anyone who has left or is only talked about.\n` : '') +
    `Who's who: ${roster}\n` +
    `Moment to draw: ${clip(moment, 800) || '(the moment the passage ends on — where everyone is and what they are doing as it closes)'}\n${passage ? `Passage for context:\n${clip(passage, 3800)}` : ''}`, 1650, 0.3, turn);
  const parsed = parseJson(out);
  if (!parsed || !Array.isArray(parsed.people)) {
    // the planner's reply couldn't be read: draw who the scene is about (the protagonist and whoever was asked for)
    const fallback = (pov ? (only || []) : only?.length ? only : present?.length ? present : [character.name]).filter(Boolean).slice(0, 3);
    return cleanPlan({ ...(parsed || {}), moment: clip(moment || passage, 300), people: fallback.map((name, i) => ({ name, position: fallback.length === 1 ? 'center' : i ? 'right' : 'left' })) }, names);
  }
  return quick ? fullPlan(cleanPlan(parsed, names)) : cleanPlan(parsed, names);
}

// Same place → same scenery: the remembered place's tags lead the setting (a locked place always wins), new details are added after.
export function keepPlace(plan, scene = {}) {
  if (!plan || !scene.setting) return plan;
  if (scene.locked) { plan.setting = scene.setting; plan.moved = false; return plan; }
  if (plan.moved) return plan;
  const seen = new Set(), out = [];
  for (const t of `${scene.setting}, ${plan.setting || ''}`.split(',').map((x) => x.trim()).filter(Boolean)) { const k = t.toLowerCase(); if (!seen.has(k)) { seen.add(k); out.push(t); } }
  plan.setting = cleanTags(out.join(', '), 300);
  return plan;
}

// One person, or two in a close shot: a tall picture. Groups and wide shots: a wide one.
export const tallShot = (plan) => !!plan && ((plan.people || []).length <= 1 || ((plan.people || []).length === 2 && isClose(plan.camera)));
// V4.5 reads ~512 T5 tokens over the base and all characters together; past that it silently drops the end.
// Keep well inside: first the scene sentence goes, then the extra style words, then the least important look tags.
const estTok = (t) => Math.ceil(String(t || '').length / 3.2);
export function fitBudget(input, chars, budget = 480, { keepProse = false } = {}) {
  const total = () => estTok(input) + chars.reduce((n, c) => n + estTok(c.caption), 0);
  if (total() <= budget) return input;
  if (!keepProse) input = input.replace(/\.\s[^,]*?(?=, )/, ''); // the natural-language sentence
  for (let guard = 0; total() > budget && guard < 200; guard++) {
    const c = [...chars].sort((a, b) => b.caption.length - a.caption.length)[0];
    if (!c) break;
    const groups = [];
    const parts = c.caption.replace(/-?\d+(?:\.\d+)?::[\s\S]*?::/g, (m) => `\u0000${groups.push(m) - 1}\u0000`).split(',')
      .map((x) => x.trim().replace(/\u0000(\d+)\u0000/g, (_, k) => groups[k]));
    // drop the last plain (unweighted, non-interaction) tag after the first six, i.e. accessories before hair/eyes
    const i = parts.map((x, k) => (k >= 6 && !/::|#/.test(x) ? k : -1)).filter((k) => k >= 0).pop();
    if (i == null) break;
    parts.splice(i, 1); c.caption = parts.join(', ');
  }
  return input;
}

async function render({ input, chars, kind, refs = [], v45 = null, model, positions, nsfw = false, style = 'anime', seed: fixed = null, tall = false }) {
  // lifeless faces and mannequin poses are what make pictures feel dead (kept off unless a picture asks for a blank face)
  const lifeless = chars.some((c) => /expressionless|blank stare|empty eyes/i.test(c.caption || '')) ? '' : 'expressionless, blank stare, empty eyes, stiff pose, mannequin, ';
  // manga deliberately uses screentones/halftone: don't forbid them there
  const base = style === 'manga' ? NEGATIVE.replace(/, halftone, screentone/, '') : NEGATIVE;
  const NEG = (nsfw ? ADULT_NEG + NSFW_NEG : SFW_NEG + ADULT_NEG) + lifeless + styleOf(style).neg + base;
  // tall for one person or a close two-shot (faces fill a phone screen), wide for groups and wide shots — both free on Opus
  const [width, height] = kind === 'portrait' || tall ? [832, 1216] : [1216, 832];
  const seed = fixed ?? Math.floor(Math.random() * 4294967295);
  const useCoords = !!positions && chars.length > 1;
  const isV5 = (id) => /diffusion-5/.test(id);
  const body = (withRef, modelId) => {
    // V4.5 gets its own tag-only prompt when a V5 picture falls back to it
    const v5 = isV5(modelId), use = !v5 && v45 ? v45 : { input, chars };
    const cs = use.chars.map((c) => ({ c, at: { x: c.x ?? 0.5, y: c.y ?? 0.5 } }));
    return JSON.stringify({
      input: use.input, model: modelId, action: 'generate',
      parameters: {
        params_version: v5 ? 4 : 3, width, height, scale: 5, sampler: 'k_euler_ancestral', steps: 28, seed, // 28 = the most Opus generates for free at this size: cleaner faces and hands
        n_samples: 1, noise_schedule: 'karras', cfg_rescale: 0, dynamic_thresholding: false, use_coords: useCoords,
        ...(v5 ? { legacy_uc: false, prefer_brownian: true, deliberate_euler_ancestral_bug: false, normalize_reference_strength_multiple: true, image_format: 'png' }
          : { ucPreset: 0, qualityToggle: true, sm: false, sm_dyn: false }),
        negative_prompt: NEG,
        characterPrompts: cs.map(({ c, at }) => ({ prompt: c.caption, uc: c.uc || '', center: at, enabled: true })),
        v4_prompt: { caption: { base_caption: use.input, char_captions: cs.map(({ c, at }) => ({ char_caption: c.caption, centers: [at] })) }, use_coords: useCoords, use_order: true },
        v4_negative_prompt: { caption: { base_caption: NEG, char_captions: cs.map(({ c, at }) => ({ char_caption: c.uc || '', centers: [at] })) }, legacy_uc: false },
        ...(withRef ? {
          director_reference_images: refs.map((r) => r.image),
          director_reference_descriptions: refs.map((r) => ({ caption: { base_caption: v5 ? (r.sameOutfit ? 'character_mainoutfit' : 'character') : 'character&style', char_captions: [] }, legacy_uc: false })),
          director_reference_information_extracted: refs.map(() => 1),
          director_reference_strength_values: refs.map(() => 1),
          director_reference_secondary_strength_values: refs.map(() => 0), // 1 − fidelity: 0 = stay as close to the portrait as possible
        } : {}),
      },
    });
  };
  const call = (withRef, modelId) => fetch('https://image.novelai.net/ai/generate-image', { method: 'POST', headers: naiHeaders(), body: body(withRef, modelId) });
  const notes = [];
  let modelId = model === 'v5' ? env('NOVELAI_IMAGE_MODEL_V5', MODELS.v5) : env('NOVELAI_IMAGE_MODEL', MODELS.v45);
  let usedRef = refs.length > 0;
  let res = await call(usedRef, modelId);
  if (!res.ok && usedRef) { // not enough Anlas, or this model won't take it: draw without
    notes.push(`Reference skipped (NovelAI ${res.status}: ${(await res.text()).slice(0, 120)})`);
    usedRef = false;
    res = await call(false, modelId);
  }
  if (!res.ok && model === 'v5') { // V5 used up for now, or refused: V4.5 draws it (from its own kind of prompt)
    notes.push(`V5 unavailable (NovelAI ${res.status}: ${(await res.text()).slice(0, 120)}) — used V4.5`);
    modelId = env('NOVELAI_IMAGE_MODEL', MODELS.v45);
    res = await call(false, modelId);
  }
  if (!res.ok) throw Object.assign(new Error(`NovelAI image error ${res.status}`), { detail: (await res.text()).slice(0, 300) });
  const png = firstFileFromZip(await res.arrayBuffer());
  return { image: `data:image/png;base64,${png.toString('base64')}`, model: modelId, usedReference: usedRef, notes, seed };
}

// The app asks for a stream when it's showing what a picture is waiting for: “wait” (in the queue), “busy” (NovelAI said try
// again), “plan” (it's being written), then the ordinary answer.
export default async (req) => {
  if (!/event-stream/.test(req.headers.get('accept') || '')) return handle(req);
  const enc = new TextEncoder();
  return new Response(new ReadableStream({ async start(c) {
    const send = (o) => { try { c.enqueue(enc.encode(`data: ${JSON.stringify(o)}\n\n`)); } catch { /* they left */ } };
    send({ step: 'sent' });
    let out;
    try { const r = await handle(req, (step) => send({ step })); out = { status: r.status, body: await r.json() }; }
    catch (e) { out = { status: 500, body: { error: String(e?.message || e) } }; }
    send({ done: true, ...out }); try { c.close(); } catch { /* they left */ }
  } }), { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', 'x-accel-buffering': 'no' } });
};
async function handle(req, onStep = null) {
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  if (!env('NOVELAI_API_KEY')) return json({ error: 'NOVELAI_API_KEY is not set on the server.' }, 500);
  const user = await verifyUser(req);
  if (!user?.id) return json({ error: user?.blocked ? 'This account isn’t allowed to use this storyteller.' : 'Not signed in' }, user?.blocked ? 403 : 401);
  let b;
  try { b = await req.json(); } catch { return json({ error: 'Bad JSON' }, 400); }
  const { action = 'render', kind = 'scene', character = {}, text = '', prompt: given, description = '', model = 'v45' } = b;
  const cast = (Array.isArray(b.cast) ? b.cast : []).slice(0, 12)
    .map((c) => ({ name: clip(c.name, 80), prompt: clip(c.imagePrompt || c.prompt || '', 1200), text: clip(c.text, 400), outfit: clip(c.outfit || '', 160), figure: clip(c.figure || '', 30), about: clip(c.about || '', 600) })).filter((c) => c.name);
  const only = Array.isArray(b.only) ? b.only.map((n) => clip(n, 80)) : null;
  const okImage = (x) => typeof x === 'string' && x.length > 0 && x.length < 5_000_000;
  let refs = (Array.isArray(b.references) ? b.references : okImage(b.reference) ? [{ name: character.name, image: b.reference }] : [])
    .filter((r) => r && okImage(r.image)).slice(0, 4).map((r) => ({ name: clip(r.name, 80), image: r.image.replace(/^data:[^,]+,/, '') }));
  const v5 = model === 'v5', turn = { priority: pictureTurn(b.when), onStep }, quick = b.quick === true && !b.pov; // (photos through your eyes always get the full plan: what may be shown is read from it)

  try {
    if (action === 'tags') return json({ tags: await appearanceTags(character, turn) });
    if (action === 'look') { // before a main picture: settle whatever the look leaves open, so story pictures show the same person
      const base = clip(b.look, 1200), ask = lookRequest({ look: base, about: character.appearance, genre: character.genre, before: clip(b.before, 200) });
      return json(ask.need.length ? settleLook(base, parseJson(await glm(ask.system, ask.user, 220, 0.9, turn))) : { look: base, fill: '' });
    }
    // who counts as an adult (the player's own character always does); explicit content only ever involves them
    const ages = { ...(b.ages || {}) };
    if (b.protagonist && String(b.protagonist) === character.name) ages[character.name] = Number(b.protagonistAge) || ages[character.name] || 18;
    const adults = b.nsfw ? [character.name, ...cast.map((c) => c.name)].filter((n) => Number(ages[n]) >= 18) : null;
    const scene = b.scene && typeof b.scene === 'object' ? { setting: cleanTags(b.scene.setting, 300), seed: Number.isInteger(b.scene.seed) && b.scene.seed >= 0 && b.scene.seed < 4294967295 ? b.scene.seed : null, locked: !!b.scene.locked } : {};
    const record = b.sceneState && typeof b.sceneState === 'object' ? sceneLine(b.sceneState) : '';
    const present = Array.isArray(b.present) ? b.present.map((n) => clip(n, 80)).filter(Boolean).slice(0, 8) : null;
    const sexes = {};
    for (const [n, t] of Object.entries(b.looks || {})) if (typeof t === 'string' && t) sexes[n] = characterCaption(t).sex;
    for (const c of cast) if (!sexes[c.name] && c.prompt && !/^wearing /i.test(c.prompt)) sexes[c.name] = characterCaption(c.prompt).sex;
    if (action === 'revise') {
      const instruction = clip(b.instruction, 400).trim();
      if (!instruction || !b.plan || typeof b.plan !== 'object') return json({ error: 'Say what to change.' }, 400);
      const sexes = {};
      for (const [n, t] of Object.entries(b.looks || {})) if (typeof t === 'string' && t) sexes[n] = characterCaption(t).sex;
      for (const c of cast) if (!sexes[c.name] && c.prompt && !/^wearing /i.test(c.prompt)) sexes[c.name] = characterCaption(c.prompt).sex;
      const names = [character.name, ...cast.map((c) => c.name)];
      return json({ plan: await revisePlan({ plan: cleanPlan(b.plan, names), instruction, character, cast, adults, sexes, quick, turn }) });
    }
    if (action === 'motion') { // the picture is painted already: direct what happens in it
      const names = [character.name, ...cast.map((c) => c.name)].filter(Boolean);
      const shot = cleanPlan(b.plan || {}, names), looks = { ...(b.looks || {}) };
      for (const c of cast) if (!looks[c.name] && c.prompt) looks[c.name] = c.prompt;
      // nobody confirmed as an adult → nothing beyond an innocent shot
      const grown = shot.people.length > 0 && shot.people.every((p) => Number(ages[p.name]) >= 18);
      const o = { passage: clip(text, 4000), before: b.before, moment: b.moment, plan: shot, looks, protagonist: character.name, seconds: b.seconds, wish: b.wish, last: b.last,
        sound: b.sound === true, loop: b.loop === true, camera: String(b.camera || 'auto'), adults: grown };
      const ask = motionRequest(o);
      for (let i = 0; i < 2; i++) {
        const made = motionPrompt(parseJson(await glm(ask.system, ask.user, i ? 1400 : 700, i ? 0.5 : 0.75)), o);
        if (made) return json(made);
      }
      return json({ error: 'The director came back with nothing usable. Try again, or write the motion yourself.' }, 502);
    }
    const pov = b.pov === true;
    // a photo through your eyes is fully clothed, unless spicy is on and you, whoever it's sent to and everyone in it are confirmed adults — and they agreed (below)
    const grown = (n) => Number(ages[n]) >= 18;
    const mayBare = (names) => pov && b.spicy === true && !!character.name && b.protagonist === character.name && grown(character.name) && !!b.recipient && grown(clip(b.recipient, 80)) && names.length > 0 && names.every((n) => n !== character.name && grown(n));
    if (action === 'plan' && pov) {
      const shoot = async (bare) => keepPlace(povPlan(await planShot({ turn, character, moment: b.moment || description, passage: text, cast, only, present, place: scene.setting, record, sexes, pov,
        ...(bare ? { bare, adults: b.nsfw ? only.filter(grown) : null } : {}) }), character.name, { bare }), scene);
      if (!mayBare(only || [])) return json({ plan: await shoot(false) });
      const c = b.consent && typeof b.consent === 'object' ? b.consent : {}, o = { names: only, you: character.name, recipient: clip(b.recipient, 80), story: c.story, texts: c.texts || {}, limits: c.limits || {} }, ask = consentRequest(o);
      const [seen, said] = await Promise.all([shoot(true), glm(ask.system, ask.user, 500, 0).catch(() => '')]);
      const agreed = whoAgreed(parseJson(said), o), wish = revealing(b.wish);
      const shows = wish || seen.people.some((p) => (p.dress && p.dress !== 'dressed') || dressFromOutfit(cast.find((x) => x.name === p.name)?.outfit) || revealing([p.clothing, p.does, p.pose].join(' '))) || revealing([seen.summary, seen.moment, seen.natural].join(' '));
      if (!shows) return json({ plan: povPlan(seen, character.name) }); // nothing to ask about: an ordinary photo
      if (only.every((n) => agreed.includes(n))) return json({ plan: seen, agreed });
      const held = only.filter((n) => !agreed.includes(n));
      return json({ held, plan: wish ? null : await shoot(false) }); // drawn afresh, so nothing of the other version is left in it
    }
    if (action === 'plan') return json({ plan: keepPlace(await planShot({ quick, turn, character, moment: b.moment || description, passage: text, cast, only, present, adults, explicit: !!b.nsfw, place: scene.setting, record, sexes }), scene) });

    let input, chars = [], plan = null, heldBack = null, v45 = null;
    if (kind === 'portrait') {
      const t = given ? clip(given, 1200) : (b.looks?.[character.name] || await appearanceTags(character, turn));
      const c = characterCaption(applyFigure(t, { figure: b.figure, text: `${character.appearance || ''}`, adult: Number(ages[character.name]) >= 18 }));
      input = `${countTags([c.sex])}, solo, portrait, upper body, looking at viewer, ${c.caption.replace(/^(girl|boy|other),\s*/, '')}, ${styleOf(b.artStyle).tags}, very aesthetic, masterpiece, no text`;
      refs = [];
    } else {
      plan = b.plan ? cleanPlan(b.plan, [character.name, ...cast.map((c) => c.name)])
        : await planShot({ turn, character, moment: (b.moment || description) + (b.intimate && b.nsfw ? ' (an intimate, sexual moment is under way — draw it explicitly)' : ''), passage: text, cast, only, present, adults, explicit: !!b.nsfw, place: scene.setting, record, sexes });
      if (pov) { // other people, photographed: dressed, unless every one of them is a confirmed adult who agreed
        const inIt = plan.people.map((p) => p.name).filter((n) => n !== character.name), agreed = Array.isArray(b.agreed) ? b.agreed : [];
        const bare = mayBare(inIt) && inIt.every((n) => agreed.includes(n));
        povPlan(plan, character.name, { bare });
        if (!bare) { b.nsfw = false; b.spicy = false; }
        b.intimate = false;
      }
      keepPlace(plan, scene);
      const looks = { ...(b.looks || {}) };
      if (character.outfit && looks[character.name]) looks[character.name] = wearOutfit(looks[character.name], character.outfit);
      const shown = new Set(plan.people.map((p) => p.name));
      // a character with only a prose description gets it turned into picture tags first (prose makes the model guess)
      await Promise.all(cast.filter((c) => !looks[c.name] && shown.has(c.name)).map(async (c) => {
        const outfitOnly = /^wearing /i.test(c.prompt);
        if (c.prompt && !outfitOnly) { looks[c.name] = wearOutfit(c.prompt, c.outfit); return; }
        const t = c.text ? await appearanceTags({ name: c.name, genre: character.genre, appearance: c.text }, turn).catch(() => c.text) : '';
        looks[c.name] = [t, outfitOnly ? c.prompt : ''].filter(Boolean).join(', ');
      }));
      if (plan.people.some((p) => p.name === character.name) && !looks[character.name]) looks[character.name] = await appearanceTags(character, turn);
      // chest size: the card's picker wins, then what the look or description says; adults only
      for (const n of Object.keys(looks)) {
        const c = n === character.name ? { figure: b.figure, about: `${character.appearance || ''} ${character.backstory || ''}` } : cast.find((x) => x.name === n) || {};
        looks[n] = applyFigure(looks[n], { figure: c.figure, text: `${c.about || ''} ${c.text || ''}`, adult: Number(ages[n]) >= 18 });
      }
      // explicit pictures only when asked for AND everyone in them is a confirmed adult
      const explicitOk = !!b.nsfw && plan.people.length > 0 && plan.people.every((p) => Number(ages[p.name]) >= 18);
      if (!explicitOk) delete plan.sex; // sex tags only when every person shown is a confirmed adult and explicit pictures are on
      // an intimate moment is under way but the planner played it safe: draw what the stage says
      if (explicitOk && b.intimate && !b.plan && plan.people.length >= 1) {
        const st = String(b.stage || 'heated');
        if (!plan.sex && st !== 'building') plan.sex = st === 'afterglow' ? { act: 'after sex', position: 'lying', details: 'on bed, messy sheets, sweat' }
          : plan.people.length >= 2 ? { act: 'sex', position: '', details: 'sweat, blush, heavy breathing' + (st === 'peak' ? ', orgasm' : '') } : null;
        if (!plan.sex) delete plan.sex;
        if (st !== 'building') for (const p of plan.people) if (!p.dress || p.dress === 'dressed') p.dress = st === 'afterglow' ? 'covered' : 'nude';
      }
      // who the story says is out of their clothes stays that way, even if the planner forgot
      const outfitOf = (n) => n === character.name ? character.outfit : cast.find((c) => c.name === n)?.outfit;
      for (const p of plan.people) {
        const d = dressFromOutfit(outfitOf(p.name));
        const now = p.dress || 'dressed';
        if (d && (DRESS_RANK[d] ?? 0) > (DRESS_RANK[now] ?? 0) && !(['covered', 'towel'].includes(now) && d === 'nude')) { p.dress = d; if (d !== 'partly') p.clothing = undressClothing(p.clothing, d); }
        else if (!d && CLOTHES.test(outfitOf(p.name) || '') && now === 'dressed') p.clothing = ''; // the wardrobe already says what they wear
      }
      const wantedBare = plan.people.filter((p) => p.dress && !['dressed', 'partly'].includes(p.dress)).map((p) => p.name);
      for (const p of plan.people) if (!(Number(ages[p.name]) >= 18)) p.dress = 'dressed'; // anyone not a confirmed adult is always fully dressed
      if (!explicitOk) for (const p of plan.people) { // keep it safe: no undressing or sexual poses (adults out of their clothes are shown covered)
        const safe = (t) => String(t || '').split(',').map((x) => x.trim()).filter((x) => x && !/\b(?:nude|naked|topless|bottomless|lingerie|underwear|panties|bra|nipples?|sex|straddl\w*|spread legs|undress\w*|towel)\b/i.test(x)).join(', ');
        p.clothing = safe(p.clothing); p.pose = safe(p.pose);
        if (p.dress !== 'dressed' && !(b.spicy && Number(ages[p.name]) >= 18)) p.dress = 'dressed';
      }
      if (plan.extra) plan.extra = cleanPromptText(plan.extra, { explicit: explicitOk, max: 400 });
      if (wantedBare.length && !explicitOk) heldBack = !b.nsfw ? (b.spicy ? 'pictures-off' : 'not-spicy') : 'age';
      const allAdult = plan.people.every((p) => Number(ages[p.name]) >= 18);
      if (!allAdult) for (const p of plan.people) if (p.action && /\b(?:kiss\w*|french|grop\w*|caress\w*|lap|straddl\w*|undress\w*|sex\w*|breast|ass|thigh)\b/i.test(p.action.tag)) p.action = null; // romance between people shown needs every age confirmed
      const built = planToPrompt(plan, looks, { nsfw: explicitOk, protagonist: character.name, allAdult });
      chars = built.chars;
      // rating first, then who/what, then quality (the order NovelAI responds to best)
      const quality = `${plan.setting ? 'location, ' : ''}${QUALITY}`;
      // explicit: the state of dress goes in the base prompt too (V4.5 weighs the base heavily), and "official art"
      // — almost always clothed promo art in its training data — is left out
      const bareTag = !explicitOk ? '' : plan.people.some((p) => p.dress === 'nude') ? 'nude' : plan.people.some((p) => p.dress === 'topless') ? 'topless'
        : plan.people.some((p) => p.dress === 'bottomless') ? 'bottomless' : plan.people.some((p) => p.dress === 'underwear') ? 'underwear' : '';
      const styleTags = explicitOk ? styleOf(b.artStyle).tags.replace(/,?\s*official art/g, '') : styleOf(b.artStyle).tags;
      // after "1girl, 1boy" (who's in it comes first), before the rest
      const withBare = bareTag ? built.base.replace(/^((?:(?:\d\+?(?:girls?|boys?|others?)|solo|no humans),\s*)*)/i, `$1${bareTag}, `) : built.base;
      const lead = (base) => (explicitOk ? `nsfw, ${bareTag ? base.replace(/^((?:(?:\d\+?(?:girls?|boys?|others?)|solo|no humans),\s*)*)/i, `$1${bareTag}, `) : base}` : base);
      input = fitBudget(explicitOk ? `nsfw, ${withBare}, ${styleTags}, ${quality}` : `${built.base}, ${styleTags}, ${quality}`, chars);
      if (v5) { // V5 gets the scene in plain sentences; the tag version is kept in case V4.5 has to step in
        v45 = { input, chars };
        const five = planToPrompt(plan, looks, { nsfw: explicitOk, protagonist: character.name, v5: true, allAdult });
        chars = five.chars;
        input = fitBudget(`${lead(five.base)}, ${styleTags}, ${QUALITY}${five.prose ? `. ${five.prose}` : ''}`, chars, 1100, { keepProse: true });
      }
      // whose portrait helps: one person alone — or, on V5 when asked for, up to two people (their looks can still mix)
      const clothed = !plan.sex && plan.people.every((p) => !p.dress || p.dress === 'dressed'); // never for anyone undressed or anything sexual
      const inShot = refs.filter((r) => chars.some((c) => c.name === r.name)).slice(0, 2);
      refs = !clothed || !(chars.length === 1 || (v5 && b.refEveryone && chars.length === 2)) ? []
        : inShot.map((r) => ({ ...r, sameOutfit: !outfitOf(r.name) }));
      // the player edited the full prompt: use their text (still adults-only, still no banned tags)
      if (b.edited && typeof b.edited === 'object') {
        const base = cleanPromptText(b.edited.base, { explicit: explicitOk, max: 2400 });
        if (base) { input = base; v45 = null; }
        for (const c of chars) {
          const e = (Array.isArray(b.edited.characters) ? b.edited.characters : []).find((x) => x && x.name === c.name);
          if (e && typeof e.caption === 'string') c.caption = cleanPromptText(e.caption, { explicit: explicitOk, max: 1300 }) || c.caption;
        }
      }
      if (action === 'build') return json({ prompt: input, nsfw: explicitOk, plan, tall: tallShot(plan), characters: chars.map((c) => ({ name: c.name, caption: c.caption, x: c.x })) });
    }
    const shown = kind === 'portrait' ? [character.name] : chars.map((c) => c.name);
    const nsfw = !!b.nsfw && kind !== 'portrait' && shown.length > 0 && shown.every((n) => Number(ages[n]) >= 18);
    const out = await render({ input, chars, kind, refs, v45, model, positions: true, nsfw, style: b.artStyle, seed: kind === 'portrait' ? null : Number.isInteger(b.seed) && b.seed >= 0 && b.seed < 4294967295 ? b.seed : scene.seed, tall: kind !== 'portrait' && tallShot(plan) });
    const notAdult = b.nsfw && kind !== 'portrait' ? shown.filter((n) => !(Number(ages[n]) >= 18)) : [];
    return json({ ...out, nsfw, ...(notAdult.length ? { notAdult } : {}), ...(heldBack ? { heldBack } : {}), prompt: input, plan, characters: chars.map((c) => ({ name: c.name, caption: c.caption, x: c.x })),
      who: kind === 'portrait' ? [character.name] : chars.map((c) => c.name),
      referenceNote: out.notes.find((n) => n.startsWith('Reference')) || null, modelNote: out.notes.find((n) => n.startsWith('V5')) || null });
  } catch (e) {
    return json({ error: String(e?.message || e), detail: e?.detail }, 502);
  }
}

export const config = { path: '/api/image' };
