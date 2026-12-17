-- ============================================================================
-- 230_audit_who_seen.sql — 변경 이력: 이름으로 · 어디를 · 계정마다 「아직 안 본 수정」 (2026-12-17)
--  Min 2026-12-17 「ops 안에서 직접 수정한 내용이 있으면 표시 · 적은 사람 이름과 시각이 남게 · 모든 곳에 동일하게」
--               「작은 빨간 원 · 계정마다」「기본 설정을 마스터가 고쳐도 누가 어디 수정했는지」.
--  이미 있는 것: audit_log(트리거 audit_row 가 서버에서 남긴다 — 화면이 이름을 보내는 방식이 아니라 속일 수 없다) · audit_feed(누가·무엇·언제).
--  모자란 것: ① 직접 고치는 표 가운데 트리거가 없는 곳(수배 기본 설정·메모류) ② 이름 대신 메일 주소가 보임 · 어느 줄인지 번호뿐 ③ 「내가 아직 안 본 것」 표시.
--   ① 트리거를 붙인다 — 수배 기본 설정(호텔·골프장·차량·요금·설정·담당자)·현장 운영 비고·팀 비고·숙소 팀 메모·석식 장소/제외·객실 쪽지·카트·배차·외출·안내 문구·메뉴·확인 항목·라운딩 제외.
--      붙이지 않는 곳: 자동으로 채워지는 표(partner_ops·partner_golf·partner_dispatch·dinner_team_venue — 화면을 연 사람 이름으로 잡음이 쌓인다. 수배는 자체 변경 이력이 있다) ·
--      워크인(손님 이름·연락처가 이력에 복사된다) · 엑셀 등록 표(bookings 등 — 양이 많고 import_log 가 있다).
--   ② audit_feed_named — 이름(user_access.name, 없으면 메일)·어느 줄(호텔 이름·행사번호 등 정해 둔 표의 정해 둔 칸만. 값은 여전히 내보내지 않는다)·fresh(내가 안 본 남의 수정).
--   ③ seen_marks(계정·범위·본 시각) · seen_mark(범위) · audit_unseen({범위: 표 목록}) → 범위마다 안 본 건수.
--      처음 쓰는 계정은 그 순간이 기준이 된다(지난 이력 전부에 점이 붙지 않는다). 내가 고친 것은 세지 않는다.
--  권한: 세 함수 모두 활성 직원만(is_active_staff) · anon 실행 불가 · seen_marks 는 자기 줄만 읽고 쓰기는 함수만 · RESTRICTIVE active_staff_only.
--  멱등. 되돌리기: 새 트리거 drop · 함수 3개 drop · drop table seen_marks.
-- ============================================================================
do $$
declare r record;
begin
  for r in select * from (values
    ('partner_hotels','id'),('partner_courses','id'),('partner_vehicles','id'),('partner_rates','id'),('partner_settings','key'),('partner_staff','id'),
    ('partner_notes','id'),('event_notes','event_seq'),('shizu_team_memo','event_seq'),('lodge_team_memo','event_seq'),
    ('dinner_venue','dinner_date'),('dinner_skip','event_seq'),('room_notes','id'),('cart_bookings','id'),('transfer_dispatch','id'),
    ('outings','id'),('signage_texts','key'),('menu_items','id'),('followups','id'),('golf_skips','event_seq')
  ) as t(tbl,pk) loop
    if to_regclass('public.'||r.tbl) is null then continue; end if;
    execute format('drop trigger if exists trg_audit_%I on public.%I', r.tbl, r.tbl);
    execute format('create trigger trg_audit_%I after insert or update or delete on public.%I for each row execute function audit_row(%L)', r.tbl, r.tbl, r.pk);
  end loop;
end $$;

create table if not exists public.seen_marks (
  user_id uuid not null references auth.users(id) on delete cascade,
  scope   text not null check (length(scope) between 1 and 80),
  seen_at timestamptz not null default now(),
  primary key (user_id, scope)
);
alter table public.seen_marks enable row level security;
revoke all on public.seen_marks from anon, authenticated;
grant select on public.seen_marks to authenticated;
drop policy if exists seen_marks_sel on public.seen_marks;
create policy seen_marks_sel on public.seen_marks for select to authenticated using (user_id = auth.uid());
drop policy if exists active_staff_only on public.seen_marks;
create policy active_staff_only on public.seen_marks as restrictive for all to authenticated
  using ((select public.is_active_staff())) with check ((select public.is_active_staff()));

-- 그 범위를 내가 마지막으로 본 시각. 없으면 내 기준 시각(처음 부를 때 만든다).
create or replace function public._seen_at(p_scope text) returns timestamptz
language plpgsql security definer set search_path = public as $fn$
declare v timestamptz; v_uid uuid := auth.uid();
begin
  if v_uid is null then return now(); end if;
  select seen_at into v from seen_marks where user_id = v_uid and scope = p_scope;
  if v is not null then return v; end if;
  insert into seen_marks(user_id, scope) values (v_uid, '*') on conflict do nothing;
  select seen_at into v from seen_marks where user_id = v_uid and scope = '*';
  return v;
end $fn$;
revoke all on function public._seen_at(text) from public, anon, authenticated;

create or replace function public.seen_mark(p_scope text) returns timestamptz
language plpgsql security definer set search_path = public as $fn$
declare v timestamptz := now();
begin
  if auth.uid() is null or not coalesce(is_active_staff(), false) then raise exception '권한 없음' using errcode = '42501'; end if;
  if p_scope is null or length(p_scope) not between 1 and 80 or p_scope = '*' then raise exception 'bad scope'; end if;
  perform _seen_at(p_scope);   -- 기준 줄이 없으면 먼저 만든다
  insert into seen_marks(user_id, scope, seen_at) values (auth.uid(), p_scope, v)
    on conflict (user_id, scope) do update set seen_at = excluded.seen_at;
  return v;
end $fn$;
revoke all on function public.seen_mark(text) from public, anon;
grant execute on function public.seen_mark(text) to authenticated;

-- {범위: '표,표'} → {범위: 안 본 남의 수정 건수(99 까지만 센다)}
create or replace function public.audit_unseen(p_groups jsonb) returns jsonb
language plpgsql security definer set search_path = public as $fn$
declare res jsonb := '{}'::jsonb; k text; v text; n int; v_me text; v_at timestamptz;
begin
  if auth.uid() is null or not coalesce(is_active_staff(), false) then raise exception '권한 없음' using errcode = '42501'; end if;
  if p_groups is null or jsonb_typeof(p_groups) <> 'object' then return res; end if;
  v_me := nullif(current_setting('request.jwt.claims', true),'')::json->>'email';
  for k, v in select key, value from jsonb_each_text(p_groups) limit 80 loop
    if length(k) not between 1 and 80 or k = '*' or coalesce(v,'') = '' then continue; end if;
    v_at := _seen_at(k);
    select count(*) into n from (
      select 1 from audit_log a
       where a.table_name = any(string_to_array(v, ',')) and a.changed_at > v_at and a.changed_by is distinct from v_me
       limit 99) s;
    res := res || jsonb_build_object(k, n);
  end loop;
  return res;
end $fn$;
revoke all on function public.audit_unseen(jsonb) from public, anon;
grant execute on function public.audit_unseen(jsonb) to authenticated;

create or replace function public.audit_feed_named(p_table text default null, p_row_pk text default null, p_limit int default 40, p_offset int default 0, p_scope text default null)
returns table(id bigint, table_name text, op text, row_pk text, by_name text, changed_at timestamptz, changed_fields text[], label text, fresh boolean)
language plpgsql security definer set search_path = public as $fn$
declare v_me text; v_at timestamptz;
begin
  if auth.uid() is null or not coalesce(is_active_staff(), false) then raise exception '권한 없음' using errcode = '42501'; end if;
  v_me := nullif(current_setting('request.jwt.claims', true),'')::json->>'email';
  v_at := case when p_scope is null or p_scope = '*' then null else _seen_at(p_scope) end;
  return query
  select a.id, a.table_name, a.op, a.row_pk,
    coalesce((select nullif(btrim(ua.name),'') from auth.users u join user_access ua on ua.user_id = u.id where u.email = a.changed_by limit 1), a.changed_by) as by_name,
    a.changed_at, a.changed_fields,
    --  어느 줄인지 — 정해 둔 표의 정해 둔 칸만(손님 이름·금액·메모 글은 내보내지 않는다)
    (case
      when a.table_name in ('partner_hotels','partner_courses','menu_items') then coalesce(d.j->>'name_ko', d.j->>'name_ja')
      when a.table_name in ('partner_vehicles','partner_staff','inv_items') then d.j->>'name'
      when a.table_name in ('partner_settings','signage_texts') then d.j->>'key'
      when a.table_name = 'partner_rates' then concat_ws(' ', d.j->>'kind', d.j->>'from_date')
      when a.table_name = 'outings' then concat_ws(' ', d.j->>'outing_date', d.j->>'title')
      when a.table_name in ('room_closures','rooms','room_notes') then d.j->>'room_no'
      when a.table_name = 'dinner_venue' then d.j->>'dinner_date'
      when d.j ? 'event_seq' then coalesce(
        (select b.event_no from bookings b where b.event_seq = (d.j->>'event_seq')::bigint),
        (select pb.event_no from partner_bookings pb where pb.event_seq = (d.j->>'event_seq')::bigint))
      else null end)::text as label,
    (v_at is not null and a.changed_at > v_at and a.changed_by is distinct from v_me) as fresh
  from audit_log a
  cross join lateral (select coalesce(a.new_data, a.old_data, '{}'::jsonb) as j) d
  where (p_table is null or a.table_name = any(string_to_array(p_table, ',')))
    and (p_row_pk is null or a.row_pk = p_row_pk)
  order by a.changed_at desc, a.id desc
  limit greatest(1, least(p_limit, 200)) offset greatest(0, p_offset);
end $fn$;
revoke all on function public.audit_feed_named(text,text,int,int,text) from public, anon;
grant execute on function public.audit_feed_named(text,text,int,int,text) to authenticated;
