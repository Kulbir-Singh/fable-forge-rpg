-- Fable Forge v2: Lorebook, Author's Note, appearance, encrypted images.
-- Safe to run on top of 001_init.sql (run once in the Supabase SQL Editor).

alter table public.characters
  add column if not exists authors_note_ct text,
  add column if not exists authors_note_iv text,
  add column if not exists appearance_ct   text,
  add column if not exists appearance_iv   text;

-- Lorebook entries: name, trigger keys, text and "always on" are ALL inside the encrypted blob.
create table if not exists public.lore_entries (
  id           uuid primary key default gen_random_uuid(),
  character_id uuid not null references public.characters on delete cascade,
  user_id      uuid not null default auth.uid() references auth.users on delete cascade,
  data_ct      text not null,
  data_iv      text not null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- Generated art, encrypted in the browser (JPEG data URL inside the ciphertext).
create table if not exists public.images (
  id           uuid primary key default gen_random_uuid(),
  character_id uuid not null references public.characters on delete cascade,
  user_id      uuid not null default auth.uid() references auth.users on delete cascade,
  message_id   uuid references public.messages on delete cascade,
  kind         text not null check (kind in ('portrait','scene')),
  data_ct      text not null,
  data_iv      text not null,
  created_at   timestamptz not null default now()
);

create index if not exists lore_character_idx   on public.lore_entries (character_id);
create index if not exists lore_user_idx        on public.lore_entries (user_id);
create index if not exists images_character_idx on public.images (character_id);
create index if not exists images_user_idx      on public.images (user_id);
create index if not exists images_message_idx   on public.images (message_id);

alter table public.lore_entries enable row level security;
alter table public.images       enable row level security;

drop policy if exists "own lore" on public.lore_entries;
create policy "own lore" on public.lore_entries for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and exists (
    select 1 from public.characters c where c.id = character_id and c.user_id = (select auth.uid())));

drop policy if exists "own images" on public.images;
create policy "own images" on public.images for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and exists (
    select 1 from public.characters c where c.id = character_id and c.user_id = (select auth.uid())));
