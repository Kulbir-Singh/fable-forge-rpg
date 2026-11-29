-- Fable Forge RPG schema
-- Everything the player writes or the narrator says is stored ENCRYPTED (AES-GCM, key derived
-- in the browser from the player's passphrase). The database only ever sees ciphertext + IV.

create table if not exists public.profiles (
  user_id      uuid primary key default auth.uid() references auth.users on delete cascade,
  enc_salt     text not null,          -- base64 PBKDF2 salt
  key_check    text not null,          -- encrypted known string, used to verify the passphrase
  key_check_iv text not null,
  created_at   timestamptz not null default now()
);

create table if not exists public.characters (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users on delete cascade,
  name          text not null,
  genre         text not null default 'High fantasy',
  backstory_ct  text, backstory_iv text,   -- encrypted
  memory_ct     text, memory_iv    text,   -- encrypted "story so far" notes
  turn_count    int  not null default 0,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create table if not exists public.traits (
  id           uuid primary key default gen_random_uuid(),
  character_id uuid not null references public.characters on delete cascade,
  user_id      uuid not null default auth.uid() references auth.users on delete cascade,
  name         text not null,
  description  text not null default '',
  value        int  not null default 10 check (value between 0 and 20),
  keywords     text[] not null default '{}',
  is_custom    boolean not null default false,
  created_at   timestamptz not null default now(),
  unique (character_id, name)
);

create table if not exists public.messages (
  id           uuid primary key default gen_random_uuid(),
  character_id uuid not null references public.characters on delete cascade,
  user_id      uuid not null default auth.uid() references auth.users on delete cascade,
  role         text not null check (role in ('player','narrator','system')),
  ciphertext   text not null,
  iv           text not null,
  roll         jsonb,
  created_at   timestamptz not null default now()
);

create table if not exists public.decisions (
  id            uuid primary key default gen_random_uuid(),
  character_id  uuid not null references public.characters on delete cascade,
  user_id       uuid not null default auth.uid() references auth.users on delete cascade,
  message_id    uuid references public.messages on delete set null,
  summary_ct    text, summary_iv text,         -- encrypted: what the player decided
  d20           int, modifier int, dc int, total int,
  outcome       text,
  trait_used    text,
  random_event  text,
  trait_changes jsonb not null default '{}',   -- {"Courage": 1, "Honor": -1}
  created_at    timestamptz not null default now()
);

create index if not exists traits_character_idx    on public.traits (character_id);
create index if not exists messages_character_idx  on public.messages (character_id, created_at);
create index if not exists decisions_character_idx on public.decisions (character_id, created_at);
create index if not exists characters_user_idx     on public.characters (user_id);
create index if not exists traits_user_idx         on public.traits (user_id);
create index if not exists messages_user_idx       on public.messages (user_id);
create index if not exists decisions_user_idx      on public.decisions (user_id);
create index if not exists decisions_message_idx   on public.decisions (message_id);

alter table public.profiles   enable row level security;
alter table public.characters enable row level security;
alter table public.traits     enable row level security;
alter table public.messages   enable row level security;
alter table public.decisions  enable row level security;

create policy "own profile" on public.profiles for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy "own characters" on public.characters for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Child rows must belong to the user AND point at one of the user's own characters.
create policy "own traits" on public.traits for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and exists (
    select 1 from public.characters c where c.id = character_id and c.user_id = (select auth.uid())));

create policy "own messages" on public.messages for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and exists (
    select 1 from public.characters c where c.id = character_id and c.user_id = (select auth.uid())));

create policy "own decisions" on public.decisions for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and exists (
    select 1 from public.characters c where c.id = character_id and c.user_id = (select auth.uid())));
