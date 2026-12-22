# Fable Forge — encrypted, dice-driven interactive fiction (Netlify + Supabase + NovelAI)

## How it plays
- **The story writes itself out**, streaming word by word like NovelAI's editor. Act with **Do**, **Say** or **Story**, or press **Continue** to let the narrator keep going.
- **Crucial moments ask for a d20.** When something important could go either way (a fight, a leap, a persuasion), the narrator builds up to it, stops, and asks you to roll. The server rolls with secure RNG and adds your trait modifier, `(value − 10) ÷ 2`. You can pick a different trait before rolling. The DC is set by difficulty (easy 8, normal 12, hard 16, extreme 20) and shifts by up to ±2. Results are critical success, success, partial success, failure or critical failure. The narrator must honor the result.
- **Rolls are signed**, so **↻ Retry** rewrites the passage but keeps the same dice. Retrying can't be used to reroll.
- **Random events**: a 10% chance per action.
- **Retry / Edit / Undo** on the latest passage. Undo also reverses any trait changes it caused.
- **Traits change with your choices**: the narrator tags them (max ±2 per trait per turn), and keywords you set on a trait raise it too. Add custom traits any time on the Character tab.
- **World tab**:
  - **Author's Note**: tone and style. It's placed just before each new passage, so it has the strongest effect.
  - **Memory**: key facts, always sent.
  - **Lorebook**: entries with trigger words. An entry is added only when its triggers appear in the recent story, or always if you mark it "always on".
  - **Voice**: the narration voice and auto-read setting.
- **Context**: the server fills about 26k tokens of GLM-4.6's context with as much recent story as fits. The size is estimated, not counted exactly.
- **Art** (NovelAI Diffusion V4.5): 🎨 Illustrate on any passage, and a character portrait on the Character tab. GLM writes the image prompt from the scene and your Appearance field. The default size and steps are meant to stay within what Opus gets free.
- **Read aloud** (NovelAI TTS v2): 🔊 on any passage, or turn on auto-read.
- **Journal**: every decision and roll, with outcomes, trait changes and running totals. You can export the whole story decrypted as JSON.

## Cast tracking
After each passage, one quick bookkeeping step:
- notices who **enters** or **leaves** the scene and updates the in-scene list
- creates a **profile** for any new named character: a summary, 4–7 stats (always including trust and hostility), an image prompt and trigger words. They join your Cast already in the scene.
- fills in any trait or character-stat changes the narrator forgot, using the same request

Passages show "✦ Jonah is new · → Mindy enters · ← Grace leaves". Each character card shows their scene history, and the Journal has a Scene log. Undo, Retry, Rewind and Branch all respect these changes. Turn it off, or turn on automatic portraits for new characters, in ⚙ Settings → Characters.

## Pictures
- **Your portrait** is drawn from your **Appearance** (Character tab). If you change your appearance, tap ↻ Regenerate portrait.
- **Scene pictures** (tap a passage → 🎨 Illustrate) include the characters in the scene and anyone named in the passage. Each person gets their own NovelAI V4.5 character prompt: you from your Appearance, cast members from their `image_prompt` (or their description). This keeps faces and outfits from blending together.
- **Make a picture** (Journal → Gallery): choose who's in it and describe the moment.
- The protagonist's portrait is used as a precise reference only when you're the only person in the picture, because a reference changes everyone's face. Those pictures cost Anlas. Pictures with several people don't use the reference.

## Importing from JSON
- **New story:** go to the story list → *Import a story from JSON*. **Into the current story:** go to World → *Import into this story*, then tick which parts to bring in.
- Reads this app's own format (including its exports), NovelAI `.lorebook` and `.scenario` files, and SillyTavern/TavernAI character cards (JSON, v1–v3, including their lorebooks).
- Tap *Example file* for a template. The layout:
```json
{
  "character": { "name": "Ash", "genre": "Dark fantasy", "appearance": "…", "backstory": "…" },
  "memory": "Key facts…",
  "authorsNote": "Tone and style…",
  "traits": [{ "name": "Vengeance", "value": 12, "description": "…", "keywords": ["revenge"] }],
  "characters": [{ "name": "Captain Vale", "keys": ["vale"], "description": "Personality, goals, secrets…" }],
  "lorebook": [{ "name": "Greyhaven", "kind": "place", "keys": ["greyhaven"], "text": "…", "alwaysOn": false }],
  "story": [{ "role": "narrator", "text": "…" }, { "role": "player", "text": "> You open the door." }, { "role": "story", "text": "Prose you wrote." }]
}
```
`characters` can also be an object keyed by name, e.g. `{"Mindy Knowles": {"summary": "…", "image_prompt": "…", "stats": {"hostility": 1}}}`. Extra fields like `age` or `personality` are added to the character's notes. **Stats** (0–10) shift with your choices, just like traits. **image_prompt** is used for that character's portrait and to keep them looking the same in scene art. `{{user}}` is replaced with your protagonist's name.
**Paste:** each import card has a *📋 Or paste JSON* box. You can paste a fragment like `"characters": {…}`, a ```json code block, or a whole chat message with the JSON inside it.
Every part is optional. `story` can also be plain text, with passages separated by blank lines. When importing into an existing story, lore with the same name is updated, not duplicated. Traits you already have keep their earned values.

## Encryption
Your story, inputs, backstory, appearance, Author's Note, Memory, Lorebook entries and images are encrypted **in your browser** with AES-256-GCM before saving. The key is derived from your passphrase (PBKDF2-SHA256, 310k iterations). Supabase stores only ciphertext, and Row Level Security limits each account to its own rows. Lorebook matching happens in the browser for the same reason.
Limits: (1) NovelAI must read the relevant text to write, illustrate or speak it, so that text passes through the Netlify Functions in memory. It isn't logged or stored. (2) A lost passphrase can't be recovered. (3) Trait names and values and dice numbers are stored unencrypted.

## Setup
1. Supabase SQL Editor: run `supabase/migrations/001_init.sql` (if it isn't already run), then `002_story_engine.sql`.
2. Netlify environment variables: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `NOVELAI_API_KEY` (the persistent `pst-…` token). Then redeploy.
3. Optional: `NOVELAI_WRITER_MODEL` (xialong-v1: writes the story and texts), `NOVELAI_MODEL` (glm-4-6: stats, scenes, picture plans), `NOVELAI_MAX_TOKENS` (900), `NOVELAI_CONTEXT_TOKENS` (26000), `NOVELAI_TEMPERATURE` (0.9), `NOVELAI_IMAGE_MODEL` (nai-diffusion-4-5-full), `ROLL_SECRET` (defaults to a hash of your NovelAI key).

## Files
- `public/app.js`: the app (plain JS, no build step). `public/crypto.js`: all the encryption.
- `netlify/functions/turn.mjs`: streaming narration and server-side dice. `image.mjs`: art. `tts.mjs`: voice. `config.mjs`: public Supabase config.
- `netlify/lib/game.mjs`: rules, prompt, context budget, parsing. `netlify/lib/common.mjs`: auth, signing, zip reader.
- `tests/`: `npm test` (rules, signed rolls, parsing, context trimming, zip, encryption, and the functions end to end with NovelAI and Supabase mocked).

## Running on Render (or any Node host)

`server.mjs` serves `public/` and runs the same `/api` handlers as Netlify, with no 30-second limit.

1. Put this folder in a GitHub repository.
2. On Render: **New → Blueprint**, pick the repo (it reads `render.yaml`), or **New → Web Service** with
   start command `node server.mjs` and no build command.
3. Add the environment variables `NOVELAI_API_KEY`, `SUPABASE_URL`, `SUPABASE_ANON_KEY` (same values as on Netlify).
4. Locally: `PORT=3000 NOVELAI_API_KEY=… SUPABASE_URL=… SUPABASE_ANON_KEY=… npm start`.
