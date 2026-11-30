import test from 'node:test';
import assert from 'node:assert/strict';
import { deriveKey, newSalt, makeKeyCheck, encrypt, decrypt, openDataKey, rewrapForPassphrase } from '../public/crypto.js';

test('changing the passphrase keeps every story readable and retires the old passphrase', async () => {
  const enc_salt = newSalt(), k0 = await deriveKey('old passphrase', enc_salt), chk = await makeKeyCheck(k0);
  let profile = { enc_salt, key_check: chk.ct, key_check_iv: chk.iv };
  const story = await encrypt(k0, 'Once upon a time…');
  assert.ok(await openDataKey('old passphrase', profile));
  assert.equal(await openDataKey('nope nope', profile), null);
  assert.equal(await rewrapForPassphrase('wrong one', 'new passphrase', profile), null);
  profile = { ...profile, ...(await rewrapForPassphrase('old passphrase', 'new passphrase', profile)) };
  assert.equal(await openDataKey('old passphrase', profile), null, 'old passphrase no longer opens it');
  const k1 = await openDataKey('new passphrase', profile);
  assert.equal(await decrypt(k1, story.ct, story.iv), 'Once upon a time…');
  // and again: a second change works from a wrapped key
  profile = { ...profile, ...(await rewrapForPassphrase('new passphrase', 'third passphrase', profile)) };
  assert.equal(await openDataKey('new passphrase', profile), null);
  assert.equal(await decrypt(await openDataKey('third passphrase', profile), story.ct, story.iv), 'Once upon a time…');
});
