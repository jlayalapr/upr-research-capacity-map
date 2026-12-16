-- Varios administradores + gestión de contraseñas. Ejecutar en Supabase → SQL Editor.
-- 1) Credenciales: de una fila por tipo a una fila por usuario
alter table private.credentials drop constraint if exists credentials_pkey;
alter table private.credentials add column if not exists id uuid default gen_random_uuid();
update private.credentials set id = gen_random_uuid() where id is null;
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'private.credentials'::regclass and contype = 'p') then
    alter table private.credentials add primary key (id);
  end if;
end $$;
alter table private.credentials add column if not exists full_name text;
alter table private.credentials add column if not exists email text;
alter table private.credentials add column if not exists created_at timestamptz default now();
alter table private.credentials add column if not exists last_login timestamptz;
create unique index if not exists credentials_kind_user on private.credentials (kind, lower(coalesce(username, '')));
alter table private.sessions add column if not exists username text;

-- 2) Inicio de sesión: busca al administrador por su usuario
create or replace function public.api_login(p_kind text, p_user text, p_password text)
 returns jsonb language plpgsql security definer set search_path to '' as $function$
declare c record; v_token text; v_exp timestamptz;
begin
  delete from private.login_failures where at < now() - interval '10 minutes';
  if (select count(*) from private.login_failures) >= 20 then
    raise exception 'too_many_attempts' using errcode = '28000';
  end if;
  if p_kind = 'admin' then
    select * into c from private.credentials where kind = 'admin' and lower(username) = lower(coalesce(p_user, ''));
  else
    select * into c from private.credentials where kind = 'viewer' limit 1;
  end if;
  if c is null or c.password_hash <> extensions.crypt(coalesce(p_password, ''), c.password_hash) then
    insert into private.login_failures default values;
    perform pg_sleep(0.8);
    raise exception 'invalid_credentials' using errcode = '28000';
  end if;
  delete from private.sessions where expires_at < now();
  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  v_exp := now() + case when p_kind = 'admin' then interval '8 hours' else interval '12 hours' end;
  insert into private.sessions(token_hash, role, expires_at, username)
    values (encode(extensions.digest(v_token, 'sha256'), 'hex'), p_kind, v_exp, case when p_kind = 'admin' then lower(c.username) end);
  update private.credentials set last_login = now() where id = c.id;
  return jsonb_build_object('token', v_token, 'role', p_kind, 'expires_at', v_exp, 'user', case when p_kind = 'admin' then c.username end, 'name', c.full_name);
end $function$;

create or replace function private.session_username(p_session text)
 returns text language sql security definer set search_path to '' as $function$
  select username from private.sessions where token_hash = encode(extensions.digest(coalesce(p_session, ''), 'sha256'), 'hex') and expires_at > now();
$function$;

-- 3) Gestión de administradores (solo administradores)
create or replace function public.api_admin_users(p_session text)
 returns jsonb language plpgsql security definer set search_path to '' as $function$
declare me text;
begin
  perform private.require_role(p_session, 'admin');
  me := private.session_username(p_session);
  return coalesce((select jsonb_agg(jsonb_build_object('username', username, 'full_name', full_name, 'email', email, 'created_at', created_at,
    'last_login', last_login, 'is_me', lower(username) = me) order by created_at) from private.credentials where kind = 'admin'), '[]');
end $function$;

create or replace function public.api_admin_add(p_session text, p_user text, p_password text, p_name text, p_email text)
 returns void language plpgsql security definer set search_path to '' as $function$
begin
  perform private.require_role(p_session, 'admin');
  if coalesce(p_user, '') !~ '^[A-Za-z0-9._-]{3,40}$' then raise exception 'Usuario inválido: 3 a 40 letras, números, punto, guion o subrayado.'; end if;
  if length(coalesce(p_password, '')) < 10 then raise exception 'La contraseña debe tener al menos 10 caracteres.'; end if;
  if exists (select 1 from private.credentials where kind = 'admin' and lower(username) = lower(p_user)) then raise exception 'Ya existe un administrador con ese usuario.'; end if;
  insert into private.credentials(kind, username, password_hash, full_name, email)
    values ('admin', p_user, extensions.crypt(p_password, extensions.gen_salt('bf')), left(nullif(trim(p_name), ''), 120), left(nullif(trim(p_email), ''), 200));
end $function$;

create or replace function public.api_admin_set_password(p_session text, p_user text, p_password text)
 returns void language plpgsql security definer set search_path to '' as $function$
begin
  perform private.require_role(p_session, 'admin');
  if length(coalesce(p_password, '')) < 10 then raise exception 'La contraseña debe tener al menos 10 caracteres.'; end if;
  update private.credentials set password_hash = extensions.crypt(p_password, extensions.gen_salt('bf')) where kind = 'admin' and lower(username) = lower(p_user);
  if not found then raise exception 'No existe ese administrador.'; end if;
  -- cierra las sesiones abiertas de ese usuario, salvo la propia
  delete from private.sessions where username = lower(p_user) and token_hash <> encode(extensions.digest(p_session, 'sha256'), 'hex');
end $function$;

create or replace function public.api_admin_remove(p_session text, p_user text)
 returns void language plpgsql security definer set search_path to '' as $function$
begin
  perform private.require_role(p_session, 'admin');
  if lower(p_user) = private.session_username(p_session) then raise exception 'No puedes quitarte a ti mismo.'; end if;
  if (select count(*) from private.credentials where kind = 'admin') <= 1 then raise exception 'Debe quedar al menos un administrador.'; end if;
  delete from private.credentials where kind = 'admin' and lower(username) = lower(p_user);
  delete from private.sessions where username = lower(p_user);
end $function$;

create or replace function public.api_set_viewer_password(p_session text, p_password text)
 returns void language plpgsql security definer set search_path to '' as $function$
begin
  perform private.require_role(p_session, 'admin');
  if length(coalesce(p_password, '')) < 6 then raise exception 'La contraseña de visitantes debe tener al menos 6 caracteres.'; end if;
  update private.credentials set password_hash = extensions.crypt(p_password, extensions.gen_salt('bf')) where kind = 'viewer';
  delete from private.sessions where role = 'viewer';
end $function$;

revoke all on function private.session_username(text) from public, anon, authenticated;
revoke all on function public.api_admin_users(text) from public;
revoke all on function public.api_admin_add(text, text, text, text, text) from public;
revoke all on function public.api_admin_set_password(text, text, text) from public;
revoke all on function public.api_admin_remove(text, text) from public;
revoke all on function public.api_set_viewer_password(text, text) from public;
grant execute on function public.api_admin_users(text) to anon, authenticated;
grant execute on function public.api_admin_add(text, text, text, text, text) to anon, authenticated;
grant execute on function public.api_admin_set_password(text, text, text) to anon, authenticated;
grant execute on function public.api_admin_remove(text, text) to anon, authenticated;
grant execute on function public.api_set_viewer_password(text, text) to anon, authenticated;
notify pgrst, 'reload schema';
