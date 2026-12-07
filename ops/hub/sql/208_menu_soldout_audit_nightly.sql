-- ============================================================================
-- 208_menu_soldout_audit_nightly.sql — 주방 「오늘 품절」 · 밤마다 데이터 검수 기록 (2026-12-07)
--
--  Min 2026-12-07 「권장안대로 진행해」(손이 많이 가는 자리 줄이기 — SQL 이 필요한 두 가지).
--
--  ① 오늘 품절: menu_items.soldout_date(date). 그 날짜(JST)가 오늘이면 POS 가 그 품목을 회색으로 두고 담지 않는다.
--     날짜라서 다음 날 저절로 풀린다(되돌릴 일이 없다). 바꾸는 길 = menu_soldout_set(p_id, p_on) 하나 —
--     주방·POS·메뉴 영역 계정이 이 열만 바꾼다(메뉴 전체 수정 권한을 주지 않는다).
--  ② 밤마다 검수: audit_runs(실행 시각 · 확인 필요 항목 수 · 항목별 건수). 표본(행사번호·이름)은 저장하지 않는다 — 건수만.
--     audit_snapshot_take() 가 data_audit() 를 돌려 한 줄 남기고 60일 지난 줄을 지운다. pg_cron 00:30 JST(15:30 UTC).
--     data_audit() 는 관리자 전용이라 예약 실행(로그인 없음)에서 막힌다 → DB 소유 세션(session_user postgres·supabase_admin)도 통과시킨다.
--     화면(API)에서 오는 호출의 session_user 는 authenticator 라 이 길로는 들어오지 못한다 — 관리자 검사는 그대로다.
--     「확인 필요」 = 건수 > 0 인 항목 수(참고 항목 charge_future 제외 — 검수 화면 REF_KEYS 와 같은 규칙).
--  권한: audit_runs 읽기 = 관리자 · 쓰기 정책 없음(함수만 쓴다) · RESTRICTIVE active_staff_only. audit_snapshot_take 는 API 에서 실행 불가.
--  멱등 · 지우는 문장 없음. 00_VERIFY 208.
-- ============================================================================

-- ① ------------------------------------------------------------------------
alter table public.menu_items add column if not exists soldout_date date;

create or replace function public.menu_soldout_set(p_id bigint, p_on boolean)
returns date
language plpgsql
security definer
set search_path to 'public'
as $function$
declare v date;
begin
  if not coalesce(has_any_area(array['kitchen','pos','menu']), false) then
    raise exception '권한 없음(주방·POS·메뉴)' using errcode = '42501';
  end if;
  update menu_items set soldout_date = case when coalesce(p_on, false) then (now() at time zone 'Asia/Tokyo')::date else null end
   where id = p_id returning soldout_date into v;
  if not found then raise exception '없는 품목(%)', p_id using errcode = 'P0002'; end if;
  return v;
end $function$;
revoke all on function public.menu_soldout_set(bigint, boolean) from public, anon;
grant execute on function public.menu_soldout_set(bigint, boolean) to authenticated;

-- ② ------------------------------------------------------------------------
do $do$
declare d text; a text := E'  if not coalesce(is_admin(), false) then\n    raise exception ''admin only'';';
begin
  if to_regprocedure('public.data_audit()') is null then raise notice '208: data_audit() 없음 — 건너뜀'; return; end if;
  d := pg_get_functiondef('public.data_audit()'::regprocedure);
  if position('⟪208⟫' in d) > 0 then raise notice '208: data_audit 이미 고쳐짐'; return; end if;
  if (length(d) - length(replace(d, a, ''))) / length(a) <> 1 then raise exception '208: data_audit 의 관리자 검사 표지가 하나가 아니다 — 본문을 먼저 확인'; end if;
  d := replace(d, a, E'  if not (coalesce(is_admin(), false) or session_user in (''postgres'', ''supabase_admin'')) then   -- ⟪208⟫ 예약 실행(DB 소유 세션)도 통과\n    raise exception ''admin only'';');
  execute d;
end $do$;

create table if not exists public.audit_runs (
  id      bigserial primary key,
  run_at  timestamptz not null default now(),
  need_n  integer     not null default 0,
  items   jsonb       not null default '[]'::jsonb
);
create index if not exists idx_audit_runs_at on public.audit_runs (run_at desc);
alter table public.audit_runs enable row level security;
do $do$
begin
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='audit_runs' and policyname='active_staff_only') then
    create policy active_staff_only on public.audit_runs as restrictive for all to authenticated
      using ((select public.is_active_staff())) with check ((select public.is_active_staff()));
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='audit_runs' and policyname='audit_runs_sel') then
    create policy audit_runs_sel on public.audit_runs for select to authenticated using (coalesce(is_admin(), false));
  end if;
end $do$;
revoke all on public.audit_runs from anon;
grant select on public.audit_runs to authenticated;

create or replace function public.audit_snapshot_take()
returns integer
language plpgsql
security definer
set search_path to 'public'
as $function$
declare v jsonb; v_items jsonb; v_need integer; v_admin uuid;
begin
  --  data_audit() 가 안에서 부르는 집계 함수(dept_sales 등)도 저마다 권한을 본다 → 이 실행 동안만 활성 관리자 한 명의 자격으로 돈다(트랜잭션 한정).
  --   (처음에는 data_audit 의 관리자 검사만 풀었으나 dept_sales 에서 막혔다 — 2026-12-07 적용 직후 확인해 이 꼴로 고침. 이 함수는 API 에서 실행할 수 없다.)
  select user_id into v_admin from user_access where role = 'admin' and active order by user_id limit 1;
  if v_admin is null then raise exception 'audit_snapshot_take: 활성 관리자 계정이 없다'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  v := data_audit();
  select coalesce(jsonb_agg(jsonb_build_object('key', e->>'key', 'sev', e->>'sev', 'count', (e->>'count')::bigint) order by e->>'key'), '[]'::jsonb),
         count(*) filter (where (e->>'count')::bigint > 0 and e->>'key' <> 'charge_future')
    into v_items, v_need
    from jsonb_array_elements(v) e
   where e ? 'key' and (e->>'count') ~ '^[0-9]+$';
  insert into audit_runs(need_n, items) values (coalesce(v_need, 0), v_items);
  delete from audit_runs where run_at < now() - interval '60 days';
  return coalesce(v_need, 0);
end $function$;
revoke all on function public.audit_snapshot_take() from public, anon, authenticated;

select cron.schedule('data_audit_nightly', '30 15 * * *', $$select public.audit_snapshot_take()$$);
