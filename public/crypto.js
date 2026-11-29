// Client-side encryption. The key is derived from your passphrase in the browser and never leaves it.
// AES-256-GCM, PBKDF2-SHA256 with 310,000 iterations and a random per-account salt.
const enc = new TextEncoder();
const dec = new TextDecoder();
export const ITERATIONS = 310000;
const CHECK_TEXT = 'fable-forge-key-check-v1';

export function toB64(buf) {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
export function fromB64(str) {
  const bin = atob(str);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export const newSalt = () => toB64(crypto.getRandomValues(new Uint8Array(16)));

export async function deriveKey(passphrase, saltB64) {
  const base = await crypto.subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: fromB64(saltB64), iterations: ITERATIONS, hash: 'SHA-256' },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export async function encrypt(key, plaintext) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(String(plaintext ?? '')));
  return { ct: toB64(ct), iv: toB64(iv) };
}

export async function decrypt(key, ctB64, ivB64) {
  if (!ctB64 || !ivB64) return '';
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(ivB64) }, key, fromB64(ctB64));
  return dec.decode(pt);
}

export const makeKeyCheck = (key) => encrypt(key, CHECK_TEXT);
export async function verifyKeyCheck(key, ct, iv) {
  try { return (await decrypt(key, ct, iv)) === CHECK_TEXT; } catch { return false; }
}
