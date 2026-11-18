-- Convocatorias propias (fundaciones, industria, SPIN). Pegar y ejecutar en Supabase → SQL Editor.
create table if not exists public.custom_opps (
  id uuid primary key default gen_random_uuid(),
  dedupe_key text unique not null,
  source text not null default 'Manual',
  title text not null,
  sponsor text,
  sponsor_type text,
  number text,
  deadline text,
  open_date text,
  amount text,
  url text,
  description text,
  keywords text,
  areas text[] not null default '{}',
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.custom_opps enable row level security;
revoke all on public.custom_opps from anon, authenticated;

create or replace function public.api_get_custom_opps(p_session text)
 returns jsonb language plpgsql security definer set search_path to '' as $function$
declare v jsonb;
begin
  perform private.require_role(p_session, 'viewer');
  select coalesce(jsonb_agg(to_jsonb(o) - 'dedupe_key' order by o.deadline nulls last), '[]') into v from public.custom_opps o where not o.archived;
  return v;
end $function$;

create or replace function public.api_upsert_custom_opps(p_session text, p_rows jsonb)
 returns jsonb language plpgsql security definer set search_path to '' as $function$
declare n_ins int := 0; n_upd int := 0; r jsonb; k text; was boolean;
begin
  perform private.require_role(p_session, 'admin');
  if jsonb_typeof(p_rows) <> 'array' then raise exception 'datos inválidos'; end if;
  if jsonb_array_length(p_rows) > 2000 then raise exception 'máximo 2000 por lote'; end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    if coalesce(trim(r->>'title'), '') = '' then continue; end if;
    k := lower(coalesce(nullif(r->>'source',''),'Manual')) || '|' ||
         coalesce(nullif(lower(regexp_replace(coalesce(r->>'number',''), '\s', '', 'g')), ''), lower(left(r->>'title',200)) || '|' || lower(coalesce(r->>'sponsor','')));
    if r ? 'id' and nullif(r->>'id','') is not null then
      update public.custom_opps set title = left(r->>'title',400), sponsor = left(r->>'sponsor',300), sponsor_type = left(r->>'sponsor_type',80),
        number = left(r->>'number',120), deadline = left(r->>'deadline',20), open_date = left(r->>'open_date',20), amount = left(r->>'amount',120),
        url = left(r->>'url',600), description = left(r->>'description',4000), keywords = left(r->>'keywords',1000),
        areas = coalesce((select array_agg(left(x,120)) from jsonb_array_elements_text(r->'areas') x), '{}'), archived = coalesce((r->>'archived')::boolean, false), updated_at = now()
       where id = (r->>'id')::uuid;
      n_upd := n_upd + 1; continue;
    end if;
    select true into was from public.custom_opps where dedupe_key = k;
    insert into public.custom_opps(dedupe_key, source, title, sponsor, sponsor_type, number, deadline, open_date, amount, url, description, keywords, areas)
    values (k, left(coalesce(nullif(r->>'source',''),'Manual'),40), left(r->>'title',400), left(r->>'sponsor',300), left(r->>'sponsor_type',80), left(r->>'number',120),
            left(r->>'deadline',20), left(r->>'open_date',20), left(r->>'amount',120), left(r->>'url',600), left(r->>'description',4000), left(r->>'keywords',1000),
            coalesce((select array_agg(left(x,120)) from jsonb_array_elements_text(r->'areas') x), '{}'))
    on conflict (dedupe_key) do update set title = excluded.title, sponsor = excluded.sponsor, sponsor_type = excluded.sponsor_type, number = excluded.number,
      deadline = excluded.deadline, open_date = excluded.open_date, amount = excluded.amount, url = excluded.url, description = excluded.description,
      keywords = excluded.keywords, areas = excluded.areas, archived = false, updated_at = now();
    if coalesce(was, false) then n_upd := n_upd + 1; else n_ins := n_ins + 1; end if;
    was := null;
  end loop;
  return jsonb_build_object('inserted', n_ins, 'updated', n_upd);
end $function$;

create or replace function public.api_delete_custom_opps(p_session text, p_ids uuid[])
 returns int language plpgsql security definer set search_path to '' as $function$
declare n int;
begin
  perform private.require_role(p_session, 'admin');
  delete from public.custom_opps where id = any(p_ids);
  get diagnostics n = row_count;
  return n;
end $function$;

revoke all on function public.api_get_custom_opps(text) from public;
revoke all on function public.api_upsert_custom_opps(text, jsonb) from public;
revoke all on function public.api_delete_custom_opps(text, uuid[]) from public;
grant execute on function public.api_get_custom_opps(text) to anon, authenticated;
grant execute on function public.api_upsert_custom_opps(text, jsonb) to anon, authenticated;
grant execute on function public.api_delete_custom_opps(text, uuid[]) to anon, authenticated;
notify pgrst, 'reload schema';
