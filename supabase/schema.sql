create table if not exists public.app_state (
  id text primary key,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.app_state enable row level security;

drop policy if exists "app_state_read_all" on public.app_state;
create policy "app_state_read_all"
on public.app_state
for select
to anon
using (true);

drop policy if exists "app_state_write_all_mvp" on public.app_state;
create policy "app_state_write_all_mvp"
on public.app_state
for all
to anon
using (true)
with check (true);

insert into public.app_state (id, data)
values ('main', '{}'::jsonb)
on conflict (id) do nothing;
