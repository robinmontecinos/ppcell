-- PPCell: esquema inicial
-- Lectura pública (anon) de pois / celdas_escaneadas / planificados.
-- Escritura SOLO mediante funciones RPC que validan una clave de extensión (hash bcrypt).

-- ---------- Claves de extensión (una por persona, revocable) ----------
create table if not exists public.claves_extension (
  id          bigint generated always as identity primary key,
  nombre      text not null,
  hash        text not null,
  activa      boolean not null default true,
  creada      timestamptz not null default now(),
  ultimo_uso  timestamptz
);
alter table public.claves_extension enable row level security;
revoke all on public.claves_extension from anon, authenticated;
-- sin políticas: nadie la lee vía API

-- ---------- POIs importados del mapa oficial ----------
create table if not exists public.pois (
  id            text primary key,                 -- id del mapa oficial (base64)
  tipo          text not null check (tipo in ('pokeparada','gimnasio','nodo','ruta')),
  lat           double precision not null check (lat between -90 and 90),
  lng           double precision not null check (lng between -180 and 180),
  nombre        text,
  imagen        text,
  primera_vez   timestamptz not null default now(),
  ultima_vez    timestamptz not null default now(),   -- última vez visto (no dispara sincronización)
  updated_at    timestamptz not null default now(),   -- cambia solo si cambian datos relevantes
  deleted_at    timestamptz,
  importado_por bigint references public.claves_extension(id)
);
create index if not exists pois_updated_at_idx on public.pois (updated_at);
alter table public.pois enable row level security;
drop policy if exists "lectura publica pois" on public.pois;
create policy "lectura publica pois" on public.pois for select to anon, authenticated using (true);
revoke all on public.pois from anon, authenticated;
grant select (id, tipo, lat, lng, nombre, imagen, primera_vez, updated_at, deleted_at) on public.pois to anon, authenticated;

-- ---------- Celdas escaneadas (cobertura) ----------
create table if not exists public.celdas_escaneadas (
  celda       text primary key,      -- id S2 (decimal con signo, como lo entrega el mapa)
  nivel       smallint not null check (nivel between 0 and 30),
  escaneada   timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists celdas_updated_at_idx on public.celdas_escaneadas (updated_at);
alter table public.celdas_escaneadas enable row level security;
drop policy if exists "lectura publica celdas" on public.celdas_escaneadas;
create policy "lectura publica celdas" on public.celdas_escaneadas for select to anon, authenticated using (true);
revoke all on public.celdas_escaneadas from anon, authenticated;
grant select on public.celdas_escaneadas to anon, authenticated;

-- ---------- POIs planificados por la comunidad ----------
create table if not exists public.planificados (
  id          uuid primary key default gen_random_uuid(),
  lat         double precision not null check (lat between -90 and 90),
  lng         double precision not null check (lng between -180 and 180),
  nombre      text not null check (char_length(nombre) between 1 and 120),
  estado      text not null default 'idea' check (estado in ('idea','postulado','aceptado','rechazado')),
  notas       text check (char_length(notas) <= 1000),
  creado      timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz,
  creado_por  bigint references public.claves_extension(id)
);
create index if not exists planificados_updated_at_idx on public.planificados (updated_at);
alter table public.planificados enable row level security;
drop policy if exists "lectura publica planificados" on public.planificados;
create policy "lectura publica planificados" on public.planificados for select to anon, authenticated using (true);
revoke all on public.planificados from anon, authenticated;
grant select (id, lat, lng, nombre, estado, notas, creado, updated_at, deleted_at) on public.planificados to anon, authenticated;

-- ---------- Validación de clave (privada) ----------
create schema if not exists privado;
revoke all on schema privado from public, anon, authenticated;

create or replace function privado.validar_clave(p_clave text)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  if p_clave is null or char_length(p_clave) < 20 then return null; end if;
  select id into v_id from public.claves_extension
   where activa and hash = extensions.crypt(p_clave, hash) limit 1;
  if v_id is not null then
    update public.claves_extension set ultimo_uso = now() where id = v_id;
  end if;
  return v_id;
end $$;
revoke all on function privado.validar_clave(text) from public, anon, authenticated;

-- ---------- RPC: importar POIs desde la extensión ----------
-- p_pois:   [{id, tipo, lat, lng, nombre?, imagen?}, ...]   (máx 3000)
-- p_celdas: [{celda, nivel}, ...]                            (máx 3000)
create or replace function public.importar_pois(p_clave text, p_pois jsonb, p_celdas jsonb default '[]')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_clave bigint; v_nuevos int := 0; v_cambiados int := 0; v_celdas int := 0;
begin
  v_clave := privado.validar_clave(p_clave);
  if v_clave is null then raise exception 'clave inválida' using errcode = '28000'; end if;
  if jsonb_typeof(p_pois) <> 'array' or jsonb_array_length(p_pois) > 3000 then raise exception 'p_pois inválido'; end if;
  if jsonb_typeof(p_celdas) <> 'array' or jsonb_array_length(p_celdas) > 3000 then raise exception 'p_celdas inválido'; end if;

  with entrada as (
    select distinct on (x.id) x.id, x.tipo, x.lat, x.lng,
           nullif(left(x.nombre, 200), '') as nombre, nullif(left(x.imagen, 500), '') as imagen
      from jsonb_to_recordset(p_pois) as x(id text, tipo text, lat double precision, lng double precision, nombre text, imagen text)
     where x.id ~ '^[A-Za-z0-9_\-=.]{10,200}$'
       and x.tipo in ('pokeparada','gimnasio','nodo','ruta')
       and x.lat between -90 and 90 and x.lng between -180 and 180
  ), up as (
    insert into public.pois as p (id, tipo, lat, lng, nombre, imagen, importado_por)
    select id, tipo, lat, lng, nombre, imagen, v_clave from entrada
    on conflict (id) do update set
      tipo   = excluded.tipo,
      lat    = excluded.lat,
      lng    = excluded.lng,
      nombre = coalesce(excluded.nombre, p.nombre),
      imagen = coalesce(excluded.imagen, p.imagen),
      ultima_vez = now(),
      deleted_at = null,
      updated_at = case when p.tipo is distinct from excluded.tipo
                          or p.lat  is distinct from excluded.lat
                          or p.lng  is distinct from excluded.lng
                          or (excluded.nombre is not null and p.nombre is distinct from excluded.nombre)
                          or (excluded.imagen is not null and p.imagen is distinct from excluded.imagen)
                          or p.deleted_at is not null
                        then now() else p.updated_at end
    returning (xmax = 0) as nuevo, (p.updated_at = now()) as cambiado
  )
  select count(*) filter (where nuevo), count(*) filter (where cambiado and not nuevo)
    into v_nuevos, v_cambiados from up;

  insert into public.celdas_escaneadas as c (celda, nivel)
  select distinct on (x.celda) x.celda, x.nivel
    from jsonb_to_recordset(p_celdas) as x(celda text, nivel smallint)
   where x.celda ~ '^-?[0-9]{1,20}$' and x.nivel between 0 and 30
  on conflict (celda) do update set escaneada = now();
  get diagnostics v_celdas = row_count;

  return jsonb_build_object('nuevos', v_nuevos, 'cambiados', v_cambiados, 'celdas', v_celdas);
end $$;
revoke all on function public.importar_pois(text, jsonb, jsonb) from public;
grant execute on function public.importar_pois(text, jsonb, jsonb) to anon, authenticated;

-- ---------- RPC: crear / editar / borrar planificado ----------
create or replace function public.guardar_planificado(
  p_clave text, p_id uuid, p_lat double precision, p_lng double precision,
  p_nombre text, p_estado text, p_notas text default null, p_borrar boolean default false)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_clave bigint; v_id uuid;
begin
  v_clave := privado.validar_clave(p_clave);
  if v_clave is null then raise exception 'clave inválida' using errcode = '28000'; end if;
  if p_id is null then
    insert into public.planificados (lat, lng, nombre, estado, notas, creado_por)
    values (p_lat, p_lng, p_nombre, coalesce(p_estado, 'idea'), p_notas, v_clave) returning id into v_id;
  elsif p_borrar then
    update public.planificados set deleted_at = now(), updated_at = now() where id = p_id returning id into v_id;
  else
    update public.planificados
       set lat = p_lat, lng = p_lng, nombre = p_nombre, estado = p_estado, notas = p_notas, updated_at = now()
     where id = p_id and deleted_at is null returning id into v_id;
  end if;
  return v_id;
end $$;
revoke all on function public.guardar_planificado(text, uuid, double precision, double precision, text, text, text, boolean) from public;
grant execute on function public.guardar_planificado(text, uuid, double precision, double precision, text, text, text, boolean) to anon, authenticated;
