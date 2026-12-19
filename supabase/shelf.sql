begin;

create table if not exists public.day_by_slice_cakes (
  user_id uuid not null references auth.users(id) on delete cascade,
  cake_id text not null check (length(cake_id) between 1 and 512),
  slot_id text check (slot_id ~ '^[0-4]-[0-4]-[01]$'),
  presentation jsonb check (presentation is null or jsonb_typeof(presentation) = 'object'),
  notes jsonb not null default '{}' check (jsonb_typeof(notes) = 'object'),
  deleted boolean not null default false,
  primary key (user_id, cake_id),
  unique (user_id, slot_id),
  check (not deleted or slot_id is null)
);

create table if not exists public.day_by_slice_labels (
  user_id uuid not null references auth.users(id) on delete cascade,
  slot_id text not null check (slot_id ~ '^[0-4]-[0-4]-[01]$'),
  note text not null check (length(note) <= 300),
  primary key (user_id, slot_id)
);

alter table public.day_by_slice_cakes enable row level security;
alter table public.day_by_slice_labels enable row level security;
revoke all on public.day_by_slice_cakes, public.day_by_slice_labels from public, anon, authenticated;
grant select, insert, update on public.day_by_slice_cakes, public.day_by_slice_labels to authenticated;

drop policy if exists "Own cakes" on public.day_by_slice_cakes;
create policy "Own cakes" on public.day_by_slice_cakes
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Own tray labels" on public.day_by_slice_labels;
create policy "Own tray labels" on public.day_by_slice_labels
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

commit;
