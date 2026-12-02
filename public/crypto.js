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

// ---- changing the passphrase ----
// Stories are encrypted with a data key. Accounts made before passphrase changes existed use the key derived
// from the passphrase itself; after the first change, that same key is kept "wrapped" (encrypted) under the newest
// passphrase. So changing the passphrase never re-encrypts stories, and the old passphrase stops working.
async function rawFromPassphrase(passphrase, saltB64) {
  const base = await crypto.subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: fromB64(saltB64), iterations: ITERATIONS, hash: 'SHA-256' }, base, 256));
}
const dataKeyFrom = (raw) => crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);

// The raw data key behind a profile, if this passphrase opens it (null when it doesn't).
async function rawDataKey(passphrase, profile) {
  try {
    let raw;
    if (profile.wrapped_key) {
      const kek = await deriveKey(passphrase, profile.wrap_salt);
      raw = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(profile.wrapped_key_iv) }, kek, fromB64(profile.wrapped_key)));
    } else raw = await rawFromPassphrase(passphrase, profile.enc_salt);
    return (await verifyKeyCheck(await dataKeyFrom(raw), profile.key_check, profile.key_check_iv)) ? raw : null;
  } catch { return null; }
}
// Unlock: the data key for this passphrase, or null.
export async function openDataKey(passphrase, profile) {
  const raw = await rawDataKey(passphrase, profile);
  return raw ? dataKeyFrom(raw) : null;
}
// Re-lock the data key under a new passphrase. Returns the profile fields to save, or null if the current one is wrong.
// enc_salt is replaced with fresh random bytes, so the old passphrase can no longer rebuild the key.
export async function rewrapForPassphrase(current, next, profile) {
  const raw = await rawDataKey(current, profile);
  if (!raw) return null;
  const wrap_salt = newSalt(), kek = await deriveKey(next, wrap_salt), iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, kek, raw);
  raw.fill(0);
  return { wrap_salt, wrapped_key: toB64(ct), wrapped_key_iv: toB64(iv), enc_salt: newSalt() };
}

// ---- binary (pictures): the bytes themselves are encrypted, not a text copy of them (about 25% smaller) ----
export async function encryptBytes(key, bytes) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes);
  return { ct: toB64(ct), iv: toB64(iv) };
}
export async function decryptBytes(key, ctB64, ivB64) {
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(ivB64) }, key, fromB64(ctB64)));
}
