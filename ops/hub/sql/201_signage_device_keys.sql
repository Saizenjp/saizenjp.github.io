-- ============================================================================
--  201_signage_device_keys.sql — 안내 모니터 TV 전용 키
--  상태: 적용 완료(2026-12-01, MCP · Min 「TV 전용 키 방식으로 진행해」) — 롤백 드라이런: 키 없는 외부 = {ok:false,reason:key} · 키 있는 TV·로그인 직원 = 통과(로비 안 석식 부분 같음) · 끈 키·틀린 키 막힘 · 내부 본문 직접 호출 막힘 · 도착 항공편 빠짐 · 데이터 검수 로비·직원용·석식·코스 검산 0 그대로 · 00_VERIFY 201
-- ----------------------------------------------------------------------------
--  Min 2026-12-01 「TV 전용 키 방식으로 진행해」 — 로비·코스·석식·직원용 모니터 데이터는 등록된 TV(주소의 ?k=키) 또는 로그인한 직원만 받는다.
--  TV 에 보이는 내용은 그대로(이름 그대로). 안내·광고(signage_guide)는 개인 정보가 없어 그대로 둔다.
--  ① signage_devices — TV 한 대 = 한 줄(이름·키 해시·사용 여부·마지막 접속). 키 원문은 저장하지 않는다(발급할 때 한 번만 보인다).
--  ② 기존 signage_lobby/course/dinner/office(p_date) 본문은 이름만 _signage_*_core 로 바꿔 그대로 쓰고(내부 전용),
--     같은 이름의 새 함수(p_date, p_key default null)가 문을 지킨다: 활성 직원 · 유효한 키 · 이미 이 요청에서 키를 통과(로비가 석식을 부를 때).
--     통과 못 하면 {ok:false, reason:'key'}. 로비의 「오늘 도착」 줄에서 TV 가 쓰지 않는 항공편(flight)은 뺀다.
--  ③ 키 발급·끄기 = 마스터(admin)만(signage_device_create · signage_device_set_active). 목록은 표를 마스터만 읽는다.
--  멱등(이미 바뀌었으면 건너뜀). 되돌리기: 새 함수 drop → _signage_*_core 이름을 되돌리고 anon·authenticated 에 execute.
-- ============================================================================

create table if not exists public.signage_devices (
  id           bigserial primary key,
  name         text not null check (length(btrim(name)) between 1 and 60),
  key_hash     text not null unique,
  active       boolean not null default true,
  created_by   text,
  created_at   timestamptz not null default now(),
  last_seen_at timestamptz,
  revoked_at   timestamptz
);
comment on table public.signage_devices is '201 — 안내 모니터 TV 전용 키(해시만). 발급·끄기는 signage_device_create/set_active(마스터).';
alter table public.signage_devices enable row level security;
drop policy if exists signage_devices_sel on public.signage_devices;
create policy signage_devices_sel on public.signage_devices for select to authenticated using (is_admin());
drop policy if exists active_staff_only on public.signage_devices;
create policy active_staff_only on public.signage_devices as restrictive for all to authenticated using ((select public.is_active_staff())) with check ((select public.is_active_staff()));
revoke all on public.signage_devices from anon;

-- 키 확인 — 맞으면 이 요청(트랜잭션) 안에서는 통과로 기억하고, 마지막 접속을 10분마다 한 번 남긴다
create or replace function public._signage_gate(p_key text)
returns boolean language plpgsql security definer set search_path = public as $fn$
declare v_id bigint; v_seen timestamptz;
begin
  if current_setting('saizen.signage_ok', true) = '1' then return true; end if;
  if coalesce(is_active_staff(), false) then return true; end if;
  if p_key is null or length(p_key) < 16 or length(p_key) > 100 then return false; end if;
  select id, last_seen_at into v_id, v_seen from signage_devices
   where active and key_hash = encode(extensions.digest(p_key, 'sha256'), 'hex');
  if v_id is null then return false; end if;
  if v_seen is null or v_seen < now() - interval '10 minutes' then
    update signage_devices set last_seen_at = now() where id = v_id;
  end if;
  perform set_config('saizen.signage_ok', '1', true);
  return true;
end $fn$;
revoke all on function public._signage_gate(text) from public, anon, authenticated;

-- 기존 본문 → _signage_*_core (이름만 바꾼다 · 내부 전용)
do $ren$
declare s text;
begin
  foreach s in array array['lobby', 'course', 'dinner', 'office'] loop
    if to_regprocedure('public._signage_' || s || '_core(date)') is null then
      execute format('alter function public.signage_%s(date) rename to _signage_%s_core', s, s);
    end if;
    execute format('revoke all on function public._signage_%s_core(date) from public, anon, authenticated', s);
  end loop;
end $ren$;

create or replace function public.signage_lobby(p_date date, p_key text default null)
returns jsonb language plpgsql security definer set search_path = public as $fn$
declare r jsonb;
begin
  if not _signage_gate(p_key) then return jsonb_build_object('ok', false, 'reason', 'key'); end if;
  r := _signage_lobby_core(p_date);
  if jsonb_typeof(r -> 'welcome') = 'array' then   -- TV 가 쓰지 않는 도착 항공편은 내보내지 않는다
    r := jsonb_set(r, '{welcome}', (select coalesce(jsonb_agg(e - 'flight'), '[]'::jsonb) from jsonb_array_elements(r -> 'welcome') e));
  end if;
  return r;
end $fn$;
create or replace function public.signage_course(p_date date, p_key text default null)
returns jsonb language plpgsql security definer set search_path = public as $fn$
begin
  if not _signage_gate(p_key) then return jsonb_build_object('ok', false, 'reason', 'key'); end if;
  return _signage_course_core(p_date);
end $fn$;
create or replace function public.signage_dinner(p_date date, p_key text default null)
returns jsonb language plpgsql security definer set search_path = public as $fn$
begin
  if not _signage_gate(p_key) then return jsonb_build_object('ok', false, 'reason', 'key'); end if;
  return _signage_dinner_core(p_date);
end $fn$;
create or replace function public.signage_office(p_date date, p_key text default null)
returns jsonb language plpgsql security definer set search_path = public as $fn$
begin
  if not _signage_gate(p_key) then return jsonb_build_object('ok', false, 'reason', 'key'); end if;
  return _signage_office_core(p_date);
end $fn$;
do $g$
declare s text;
begin
  foreach s in array array['lobby', 'course', 'dinner', 'office'] loop
    execute format('revoke all on function public.signage_%s(date, text) from public', s);
    execute format('grant execute on function public.signage_%s(date, text) to anon, authenticated', s);
  end loop;
end $g$;

-- 키 발급(원문은 이 응답에서 한 번만) · 끄기/켜기 — 마스터만
create or replace function public.signage_device_create(p_name text)
returns jsonb language plpgsql security definer set search_path = public as $fn$
declare v_key text; v_id bigint; v_by text;
begin
  if not coalesce(is_admin(), false) then raise exception 'signage_device_create: 마스터 전용' using errcode = '42501'; end if;
  if p_name is null or length(btrim(p_name)) not between 1 and 60 then raise exception '이름은 1~60자' using errcode = '22023'; end if;
  v_key := translate(encode(extensions.gen_random_bytes(24), 'base64'), '+/=', '-_');
  v_by := left(coalesce(nullif((nullif(current_setting('request.jwt.claims', true), '')::jsonb) ->> 'email', ''), 'admin'), 100);
  insert into signage_devices(name, key_hash, created_by) values (btrim(p_name), encode(extensions.digest(v_key, 'sha256'), 'hex'), v_by)
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'key', v_key);
end $fn$;
create or replace function public.signage_device_set_active(p_id bigint, p_active boolean)
returns void language plpgsql security definer set search_path = public as $fn$
begin
  if not coalesce(is_admin(), false) then raise exception 'signage_device_set_active: 마스터 전용' using errcode = '42501'; end if;
  update signage_devices set active = p_active, revoked_at = case when p_active then null else now() end where id = p_id;
end $fn$;
revoke all on function public.signage_device_create(text) from public, anon;
revoke all on function public.signage_device_set_active(bigint, boolean) from public, anon;
grant execute on function public.signage_device_create(text) to authenticated;
grant execute on function public.signage_device_set_active(bigint, boolean) to authenticated;

do $post$
begin
  if to_regprocedure('public.signage_lobby(date)') is not null then raise exception '201: 키 없는 옛 signage_lobby(date) 가 남아 있다'; end if;
  if has_function_privilege('anon', 'public._signage_lobby_core(date)', 'execute') then raise exception '201: anon 이 _signage_lobby_core 를 부를 수 있다'; end if;
  if not has_function_privilege('anon', 'public.signage_lobby(date,text)', 'execute') then raise exception '201: anon 이 signage_lobby(date,text) 를 못 부른다(TV 가 키로 못 받는다)'; end if;
  if has_function_privilege('anon', 'public.signage_device_create(text)', 'execute') then raise exception '201: anon 이 키를 발급할 수 있다'; end if;
end $post$;

notify pgrst, 'reload schema';
