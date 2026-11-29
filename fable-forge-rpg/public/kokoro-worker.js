// Natural voices that run on this device: Kokoro-82M (Apache-2.0) via kokoro-js / transformers.js.
// The model (~90 MB) downloads once from Hugging Face and the browser keeps it; after that it works offline.
// Runs in a worker so reading aloud never freezes the page.
import { wav16 } from './voices.js';

const MODEL = 'onnx-community/Kokoro-82M-v1.0-ONNX';
let ready = null;

async function load(opts = {}) {
  const { KokoroTTS, env } = await import('./vendor/kokoro.web.js');
  env.wasmPaths = new URL('./vendor/ort/', self.location.href).href; // the speech engine is served with the app
  const seen = new Map();
  return KokoroTTS.from_pretrained(MODEL, {
    dtype: opts.dtype || 'q8', device: opts.device || 'wasm',
    progress_callback: (p) => {
      if (p.status !== 'progress' || !p.total) return;
      seen.set(p.file, [p.loaded, p.total]);
      let loaded = 0, total = 0;
      for (const [l, t] of seen.values()) { loaded += l; total += t; }
      self.postMessage({ type: 'progress', loaded, total });
    },
  });
}

self.onmessage = async ({ data }) => {
  const { id, op } = data || {};
  try {
    if (!ready) ready = load(data).catch((e) => { ready = null; throw e; });
    const tts = await ready;
    if (op === 'load') { self.postMessage({ id, type: 'ready' }); return; }
    const text = String(data.text || '').trim();
    if (!text) throw new Error('Nothing to read');
    const audio = await tts.generate(text, { voice: data.voice || 'af_heart', speed: Number(data.speed) || 1 });
    const buf = wav16(audio.audio, audio.sampling_rate);
    self.postMessage({ id, type: 'audio', buf, seconds: audio.audio.length / audio.sampling_rate }, [buf]);
  } catch (e) {
    self.postMessage({ id, type: 'error', error: String(e?.message || e) });
  }
};
