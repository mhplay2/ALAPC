-- ============================================================================
-- A LA PC — Esquema Supabase (Plan Gratuito / Sin Tarjeta)
-- Ejecuta este script completo en: Supabase Dashboard -> SQL Editor -> New Query
-- ============================================================================

create extension if not exists pgcrypto;

-- 1. Perfiles de usuario (Aislamiento estricto de PII)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null check (char_length(email) between 3 and 254),
  display_name text not null default '' check (char_length(display_name) <= 120),
  avatar_url text not null default '' check (char_length(avatar_url) <= 1024),
  share_token text not null unique check (share_token ~ '^[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. Canales de recepción por token secreto
create table if not exists public.share_channels (
  token text primary key check (token ~ '^[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}$'),
  owner_id uuid not null references auth.users(id) on delete cascade,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 3. Elementos enviados (límite 25 MB por archivo para cuidar la cuota gratuita de 1 GB)
create table if not exists public.drop_items (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  share_token text not null references public.share_channels(token) on delete cascade,
  type text not null check (type in ('text', 'link', 'image', 'file')),
  title text not null check (char_length(title) between 1 and 200),
  content text not null default '' check (char_length(content) <= 50000),
  file_url text not null default '' check (char_length(file_url) <= 2048),
  storage_path text not null default '' check (char_length(storage_path) <= 512),
  file_name text not null default '' check (char_length(file_name) <= 255),
  mime_type text not null default '' check (char_length(mime_type) <= 128),
  file_size bigint not null default 0 check (file_size >= 0 and file_size <= 26214400),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_drop_items_token_created
  on public.drop_items (share_token, created_at desc);

create index if not exists idx_share_channels_owner
  on public.share_channels (owner_id);

-- 4. Activar Row Level Security (RLS)
alter table public.profiles enable row level security;
alter table public.share_channels enable row level security;
alter table public.drop_items enable row level security;

-- Políticas de profiles (solo el propietario)
drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own"
  on public.profiles for select
  using (auth.uid() = id);

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own"
  on public.profiles for insert
  with check (auth.uid() = id);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
  on public.profiles for update
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- Políticas de share_channels (solo el propietario puede listar/editar; sin enumeración pública)
drop policy if exists "channels_owner_all" on public.share_channels;
create policy "channels_owner_all"
  on public.share_channels for all
  using (auth.uid() = owner_id)
  with check (auth.uid() = owner_id);

-- Políticas de drop_items (solo el propietario puede leer directamente, crear o borrar)
drop policy if exists "items_owner_select" on public.drop_items;
create policy "items_owner_select"
  on public.drop_items for select
  using (auth.uid() = owner_id);

drop policy if exists "items_owner_insert" on public.drop_items;
create policy "items_owner_insert"
  on public.drop_items for insert
  with check (
    auth.uid() = owner_id
    and exists (
      select 1 from public.share_channels c
      where c.token = share_token
        and c.owner_id = auth.uid()
        and c.active = true
    )
  );

drop policy if exists "items_owner_delete" on public.drop_items;
create policy "items_owner_delete"
  on public.drop_items for delete
  using (auth.uid() = owner_id);

-- Permisos de tabla para el rol authenticated (necesario en proyectos nuevos de Supabase)
grant usage on schema public to anon, authenticated;
grant select, insert, update on table public.profiles to authenticated;
grant select, insert, update, delete on table public.share_channels to authenticated;
grant select, insert, delete on table public.drop_items to authenticated;

-- 5. RPC segura para la vista de PC (/v/:token) sin login ni enumeración de tablas
create or replace function public.get_public_channel(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_owner uuid;
  v_items jsonb;
begin
  if p_token is null or p_token !~ '^[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}$' then
    return jsonb_build_object('active', false, 'owner_id', null, 'items', '[]'::jsonb);
  end if;

  select owner_id
    into v_owner
  from public.share_channels
  where token = p_token
    and active = true
  limit 1;

  if v_owner is null then
    return jsonb_build_object('active', false, 'owner_id', null, 'items', '[]'::jsonb);
  end if;

  select coalesce(
    jsonb_agg(row_to_json(t)::jsonb order by t.created_at desc),
    '[]'::jsonb
  )
  into v_items
  from (
    select
      id,
      owner_id,
      share_token,
      type,
      title,
      content,
      file_url,
      storage_path,
      file_name,
      mime_type,
      file_size,
      created_at,
      updated_at
    from public.drop_items
    where share_token = p_token
    order by created_at desc
    limit 50
  ) t;

  return jsonb_build_object(
    'active', true,
    'owner_id', v_owner,
    'items', v_items
  );
end;
$$;

revoke all on function public.get_public_channel(text) from public;
grant execute on function public.get_public_channel(text) to anon, authenticated;

-- 6. Bucket de Storage gratuito (máx 25 MB por archivo, sin listado público)
insert into storage.buckets (id, name, public, file_size_limit)
values ('drop-files', 'drop-files', true, 26214400)
on conflict (id) do update
set public = true,
    file_size_limit = 26214400;

drop policy if exists "drop_files_owner_select" on storage.objects;
create policy "drop_files_owner_select"
  on storage.objects for select
  using (
    bucket_id = 'drop-files'
    and auth.uid()::text = (storage.foldername(name))[1]
  );

drop policy if exists "drop_files_owner_insert" on storage.objects;
create policy "drop_files_owner_insert"
  on storage.objects for insert
  with check (
    bucket_id = 'drop-files'
    and auth.role() = 'authenticated'
    and auth.uid()::text = (storage.foldername(name))[1]
  );

drop policy if exists "drop_files_owner_delete" on storage.objects;
create policy "drop_files_owner_delete"
  on storage.objects for delete
  using (
    bucket_id = 'drop-files'
    and auth.role() = 'authenticated'
    and auth.uid()::text = (storage.foldername(name))[1]
  );
