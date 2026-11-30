-- Lets you change your encryption passphrase without re-encrypting every story.
-- Your stories stay encrypted with the same data key; that key is stored here locked ("wrapped")
-- under your current passphrase. Changing the passphrase just re-locks it. Nothing readable is stored.
alter table public.profiles add column if not exists wrap_salt      text;  -- PBKDF2 salt for the current passphrase
alter table public.profiles add column if not exists wrapped_key    text;  -- the data key, AES-GCM encrypted with the passphrase key
alter table public.profiles add column if not exists wrapped_key_iv text;
