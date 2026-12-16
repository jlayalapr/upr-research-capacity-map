-- CRM de investigadores y propuestas (solo administrador). Ejecutar en Supabase → SQL Editor.
create table if not exists public.crm_interactions (
  id uuid primary key default gen_random_uuid(),
  orcid text not null,
  on_date date not null default current_date,
  kind text not null default 'Reunión',
  summary text,
  next_step text,
  next_date date,
  done boolean not null default false,
  proposal_id uuid,
  created_at timestamptz not null default now()
);
create index if not exists crm_interactions_orcid on public.crm_interactions(orcid);
create table if not exists public.proposals (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  sponsor text,
  sponsor_type text,
  opp_id text,
  opp_number text,
  opp_url text,
  stage text not null default 'Idea' check (stage in ('Idea','Preparando','Sometida','En evaluación','Otorgada','No otorgada','Retirada')),
  pi_orcid text,
  team jsonb not null default '[]',
  campus text,
  deadline text,
  amount_requested numeric,
  amount_awarded numeric,
  submitted_on date,
  decision_on date,
  notes text,
  history jsonb not null default '[]',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.crm_interactions enable row level security;
alter table public.proposals enable row level security;
revoke all on public.crm_interactions from anon, authenticated;
revoke all on public.proposals from anon, authenticated;

create or replace function public.api_crm_get(p_session text)
 returns jsonb language plpgsql security definer set search_path to '' as $function$
begin
  perform private.require_role(p_session, 'admin');
  return jsonb_build_object(
    'interactions', coalesce((select jsonb_agg(to_jsonb(i) order by i.on_date desc, i.created_at desc) from public.crm_interactions i), '[]'),
    'proposals', coalesce((select jsonb_agg(to_jsonb(p) order by p.updated_at desc) from public.proposals p), '[]'));
end $function$;

create or replace function public.api_crm_save_interaction(p_session text, p_row jsonb)
 returns jsonb language plpgsql security definer set search_path to '' as $function$
declare v public.crm_interactions;
begin
  perform private.require_role(p_session, 'admin');
  if coalesce(p_row->>'orcid','') !~ '^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$' then raise exception 'ORCID inválido'; end if;
  if nullif(p_row->>'id','') is not null then
    update public.crm_interactions set on_date = coalesce(nullif(p_row->>'on_date','')::date, on_date), kind = left(coalesce(p_row->>'kind', kind),40),
      summary = left(p_row->>'summary',4000), next_step = left(p_row->>'next_step',1000), next_date = nullif(p_row->>'next_date','')::date,
      done = coalesce((p_row->>'done')::boolean, false), proposal_id = nullif(p_row->>'proposal_id','')::uuid
     where id = (p_row->>'id')::uuid returning * into v;
  else
    insert into public.crm_interactions(orcid, on_date, kind, summary, next_step, next_date, done, proposal_id)
    values (p_row->>'orcid', coalesce(nullif(p_row->>'on_date','')::date, current_date), left(coalesce(nullif(p_row->>'kind',''),'Reunión'),40),
      left(p_row->>'summary',4000), left(p_row->>'next_step',1000), nullif(p_row->>'next_date','')::date, coalesce((p_row->>'done')::boolean, false), nullif(p_row->>'proposal_id','')::uuid)
    returning * into v;
  end if;
  return to_jsonb(v);
end $function$;

create or replace function public.api_crm_delete_interaction(p_session text, p_id uuid)
 returns void language plpgsql security definer set search_path to '' as $function$
begin
  perform private.require_role(p_session, 'admin');
  delete from public.crm_interactions where id = p_id;
end $function$;

create or replace function public.api_save_proposal(p_session text, p_row jsonb)
 returns jsonb language plpgsql security definer set search_path to '' as $function$
declare v public.proposals; old_stage text;
begin
  perform private.require_role(p_session, 'admin');
  if coalesce(trim(p_row->>'title'),'') = '' then raise exception 'El título es obligatorio'; end if;
  if nullif(p_row->>'id','') is not null then
    select stage into old_stage from public.proposals where id = (p_row->>'id')::uuid;
    update public.proposals set title = left(p_row->>'title',400), sponsor = left(p_row->>'sponsor',300), sponsor_type = left(p_row->>'sponsor_type',80),
      opp_id = left(p_row->>'opp_id',80), opp_number = left(p_row->>'opp_number',120), opp_url = left(p_row->>'opp_url',600),
      stage = coalesce(nullif(p_row->>'stage',''), stage), pi_orcid = nullif(p_row->>'pi_orcid',''), team = coalesce(p_row->'team','[]'),
      campus = left(p_row->>'campus',120), deadline = left(p_row->>'deadline',20),
      amount_requested = nullif(regexp_replace(coalesce(p_row->>'amount_requested',''), '[^0-9.]', '', 'g'),'')::numeric,
      amount_awarded = nullif(regexp_replace(coalesce(p_row->>'amount_awarded',''), '[^0-9.]', '', 'g'),'')::numeric,
      submitted_on = nullif(p_row->>'submitted_on','')::date, decision_on = nullif(p_row->>'decision_on','')::date, notes = left(p_row->>'notes',8000),
      history = case when old_stage is distinct from coalesce(nullif(p_row->>'stage',''), old_stage)
                then history || jsonb_build_array(jsonb_build_object('stage', p_row->>'stage', 'at', now())) else history end,
      updated_at = now()
     where id = (p_row->>'id')::uuid returning * into v;
  else
    insert into public.proposals(title, sponsor, sponsor_type, opp_id, opp_number, opp_url, stage, pi_orcid, team, campus, deadline, amount_requested, amount_awarded, submitted_on, decision_on, notes, history)
    values (left(p_row->>'title',400), left(p_row->>'sponsor',300), left(p_row->>'sponsor_type',80), left(p_row->>'opp_id',80), left(p_row->>'opp_number',120), left(p_row->>'opp_url',600),
      coalesce(nullif(p_row->>'stage',''),'Idea'), nullif(p_row->>'pi_orcid',''), coalesce(p_row->'team','[]'), left(p_row->>'campus',120), left(p_row->>'deadline',20),
      nullif(regexp_replace(coalesce(p_row->>'amount_requested',''), '[^0-9.]', '', 'g'),'')::numeric, nullif(regexp_replace(coalesce(p_row->>'amount_awarded',''), '[^0-9.]', '', 'g'),'')::numeric,
      nullif(p_row->>'submitted_on','')::date, nullif(p_row->>'decision_on','')::date, left(p_row->>'notes',8000),
      jsonb_build_array(jsonb_build_object('stage', coalesce(nullif(p_row->>'stage',''),'Idea'), 'at', now())))
    returning * into v;
  end if;
  return to_jsonb(v);
end $function$;

create or replace function public.api_delete_proposal(p_session text, p_id uuid)
 returns void language plpgsql security definer set search_path to '' as $function$
begin
  perform private.require_role(p_session, 'admin');
  delete from public.proposals where id = p_id;
end $function$;

revoke all on function public.api_crm_get(text) from public;
revoke all on function public.api_crm_save_interaction(text, jsonb) from public;
revoke all on function public.api_crm_delete_interaction(text, uuid) from public;
revoke all on function public.api_save_proposal(text, jsonb) from public;
revoke all on function public.api_delete_proposal(text, uuid) from public;
grant execute on function public.api_crm_get(text) to anon, authenticated;
grant execute on function public.api_crm_save_interaction(text, jsonb) to anon, authenticated;
grant execute on function public.api_crm_delete_interaction(text, uuid) to anon, authenticated;
grant execute on function public.api_save_proposal(text, jsonb) to anon, authenticated;
grant execute on function public.api_delete_proposal(text, uuid) to anon, authenticated;
notify pgrst, 'reload schema';
