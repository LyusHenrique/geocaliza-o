-- Execute no SQL Editor do seu projeto Supabase.
create table if not exists public.location_sessions (
  id uuid primary key default gen_random_uuid(),
  owner_hash text not null,
  viewer_hash text not null unique,
  latitude double precision,
  longitude double precision,
  accuracy double precision,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  expires_at timestamptz not null
);

create index if not exists location_sessions_expires_at_idx
  on public.location_sessions (expires_at);

-- Bloqueia acesso direto pelo navegador. Somente a API server-side usa a service role.
alter table public.location_sessions enable row level security;
revoke all on public.location_sessions from anon, authenticated;
-- A service_role do Supabase ignora RLS. Nunca coloque sua service role no frontend.

-- Limpeza opcional diária: configure uma rotina no Supabase para apagar sessões expiradas.
-- delete from public.location_sessions where expires_at < now();
