-- ============================================================================
-- 233_partner_malaysia.sql — 말레이시아 상품: 권한 영역 · 상품 구분 · 기본 설정(호텔·골프장·차량·요금) 분리 (2026-12-22)
--  적용 2026-12-22(MCP apply_migration · Min 승인 「SQL 233 적용」). 적용 전 되돌림 시험 통과.
--  Min 2026-12-22 「말레이시아 상품 메뉴도 새로 만들어줘. 구마모토 시내 상품처럼 일단 만들면 돼.」
--  화면은 구마모토 시내와 같은 파일을 쓴다(partner_ops.html?brand=malaysia · staychart.html?brand=malaysia).
--   ① 예약의 상품 구분(brand)에 malaysia 추가
--   ② area_tree: partner_malaysia → malaysia (구마모토·트라이얼의 부모 partner 와 따로 — 서로의 호텔·요금을 보거나 고치지 못한다)
--   ③ 기본 설정 표 5개(호텔·골프장·차량·요금·담당자)에 grp 열: 'jp'=구마모토 시내·트라이얼(지금 있는 줄 전부) · 'my'=말레이시아.
--      읽기·쓰기 정책을 grp 로 가른다. 이름 유일 제약은 묶음 안에서만.
--   ④ 비고 자동 채움·수배서 올리기·네임택 코드 함수가 말레이시아를 받는다(호텔·코스는 같은 묶음 것만).
--   ⑤ 변경 이력: 표 이름 뒤에 '@my' 를 붙이면 말레이시아 줄만, 붙이지 않으면 말레이시아를 뺀 줄만.
--  손대지 않는 것: 예약·명단·수배·골프·배차·비고 표의 정책('partner_'||brand 를 그대로 쓴다) · LGC 번호 · partner_settings(옛 공통 요금표, 시내·트라이얼 전용).
--  멱등. 되돌리기: malaysia 예약과 grp='my' 줄을 지운 뒤 정책·제약을 159/161 의 것으로 되돌리고 grp 열·area_tree 줄·함수를 지운다.
-- ============================================================================

--  ① 상품 구분
alter table public.partner_bookings drop constraint if exists partner_bookings_brand_check;
alter table public.partner_bookings add constraint partner_bookings_brand_check check (brand in ('kumamoto','trial','malaysia'));

--  ② 권한 영역
insert into public.area_tree(child, parent) values ('partner_malaysia','malaysia')
on conflict (child) do update set parent = excluded.parent;

create or replace function public.partner_brand_grp(p_brand text) returns text language sql immutable set search_path = public as $fn$
  select case when p_brand = 'malaysia' then 'my' else 'jp' end;
$fn$;
create or replace function public.partner_grp_area(p_grp text) returns text language sql immutable set search_path = public as $fn$
  select case when p_grp = 'my' then 'malaysia' else 'partner' end;
$fn$;
revoke all on function public.partner_brand_grp(text), public.partner_grp_area(text) from public, anon;
grant execute on function public.partner_brand_grp(text), public.partner_grp_area(text) to authenticated;

--  ③ 기본 설정 표 — grp 열·정책·이름 유일
do $do$
declare t text; k text;
begin
  foreach t in array array['partner_hotels','partner_courses','partner_vehicles','partner_rates','partner_staff'] loop
    execute format('alter table public.%I add column if not exists grp text not null default ''jp''', t);
    execute format('alter table public.%I drop constraint if exists %I', t, t || '_grp_chk');
    execute format('alter table public.%I add constraint %I check (grp in (''jp'',''my''))', t, t || '_grp_chk');
    execute format('drop policy if exists %I on public.%I', t || '_sel', t);
    execute format('drop policy if exists %I on public.%I', t || '_ins', t);
    execute format('drop policy if exists %I on public.%I', t || '_upd', t);
    execute format('drop policy if exists %I on public.%I', t || '_del', t);
    execute format('create policy %I on public.%I for select to authenticated using (is_admin() or has_any_read_area(array[partner_grp_area(grp)]))', t || '_sel', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (is_admin() or has_any_area(array[partner_grp_area(grp)]))', t || '_ins', t);
    execute format('create policy %I on public.%I for update to authenticated using (is_admin() or has_any_area(array[partner_grp_area(grp)])) with check (is_admin() or has_any_area(array[partner_grp_area(grp)]))', t || '_upd', t);
    execute format('create policy %I on public.%I for delete to authenticated using (is_admin() or has_any_area(array[partner_grp_area(grp)]))', t || '_del', t);
  end loop;
  foreach t in array array['partner_hotels','partner_courses','partner_vehicles','partner_staff'] loop
    k := case when t in ('partner_hotels','partner_courses') then 'name_ja' else 'name' end;
    execute format('alter table public.%I drop constraint if exists %I', t, t || '_' || k || '_key');
    execute format('create unique index if not exists %I on public.%I (grp, %I)', t || '_grp_name_uq', t, k);
  end loop;
end $do$;

--  ④ 함수 — 지금 정의에서 필요한 곳만 바꾼다(⟪233⟫ 표식이 있으면 건너뛴다)
do $do$
declare d text; o text;
begin
  --  비고 자동 채움
  d := pg_get_functiondef('public.partner_autofill(jsonb)'::regprocedure);
  if position('⟪233⟫' in d) = 0 then
    o := d;
    d := replace(d, $a$array['partner','partner_kumamoto','partner_trial'])$a$, $b$array['partner','partner_kumamoto','partner_trial','partner_malaysia'])$b$);
    if d = o then raise exception '233: partner_autofill 권한 자리를 찾지 못함'; end if; o := d;
    d := replace(d, $a$where h.id = v_hotel)$a$, $b$where h.id = v_hotel and h.grp = partner_brand_grp(b.brand) /* ⟪233⟫ */)$b$);
    if d = o then raise exception '233: partner_autofill 호텔 자리를 찾지 못함'; end if; o := d;
    d := replace(d, $a$where c.id = v_course)$a$, $b$where c.id = v_course and c.grp = partner_brand_grp(b.brand))$b$);
    if d = o then raise exception '233: partner_autofill 코스 자리를 찾지 못함'; end if;
    execute d;
  end if;

  --  자동 채움이 읽는 호텔·코스 목록 — grp 를 함께 주고, 읽을 권한이 있는 묶음만
  d := pg_get_functiondef('public.partner_autofill_refs()'::regprocedure);
  if position('⟪233⟫' in d) = 0 then
    o := d;
    d := replace(d, $a$array['step1','partner','partner_kumamoto','partner_trial'])$a$, $b$array['step1','partner','partner_kumamoto','partner_trial','partner_malaysia'])$b$);
    if d = o then raise exception '233: partner_autofill_refs 권한 자리를 찾지 못함'; end if; o := d;
    d := replace(d, $a$'active', h.active)$a$, $b$'active', h.active, 'grp', h.grp)$b$);
    d := replace(d, $a$'active', c.active)$a$, $b$'active', c.active, 'grp', c.grp)$b$);
    if d = o then raise exception '233: partner_autofill_refs 목록 자리를 찾지 못함'; end if; o := d;
    d := replace(d, $a$from public.partner_hotels h)$a$, $b$from public.partner_hotels h where /* ⟪233⟫ */ public.is_admin() or public.has_any_area(array['step1', partner_grp_area(h.grp)]))$b$);
    if d = o then raise exception '233: partner_autofill_refs 호텔 조건 자리를 찾지 못함'; end if; o := d;
    d := replace(d, $a$from public.partner_courses c)$a$, $b$from public.partner_courses c where public.is_admin() or public.has_any_area(array['step1', partner_grp_area(c.grp)]))$b$);
    if d = o then raise exception '233: partner_autofill_refs 코스 조건 자리를 찾지 못함'; end if;
    execute d;
  end if;

  --  수배서 올리기
  d := pg_get_functiondef('public.partner_form_import(jsonb)'::regprocedure);
  if position('⟪233⟫' in d) = 0 then
    o := d;
    d := replace(d, $a$v_brand not in ('kumamoto', 'trial')$a$, $b$v_brand not in ('kumamoto', 'trial', 'malaysia') /* ⟪233⟫ */$b$);
    if d = o then raise exception '233: partner_form_import 상품 자리를 찾지 못함'; end if; o := d;
    d := replace(d, $a$if v_old.source <> 'form' then$a$, $b$if partner_brand_grp(v_old.brand) <> partner_brand_grp(v_brand) then raise exception '다른 상품 묶음의 팀은 덮어쓸 수 없습니다'; end if;
    if v_old.source <> 'form' then$b$);
    if d = o then raise exception '233: partner_form_import 덮어쓰기 자리를 찾지 못함'; end if;
    execute d;
  end if;

  --  네임택 코드 앞글자 M
  d := pg_get_functiondef('public.partner_tag_ensure(bigint[])'::regprocedure);
  if position('⟪233⟫' in d) = 0 then
    o := d;
    d := replace(d, $a$case r.brand when 'trial' then 'T' else 'K' end$a$, $b$case r.brand when 'trial' then 'T' when 'malaysia' then 'M' /* ⟪233⟫ */ else 'K' end$b$);
    if d = o then raise exception '233: partner_tag_ensure 앞글자 자리를 찾지 못함'; end if;
    execute d;
  end if;
end $do$;

--  ⑤ 변경 이력 — '표이름@my' = 말레이시아 줄만 · '표이름' = 말레이시아를 뺀 줄만(수배 표에만 해당, 다른 표는 그대로)
create or replace function public._audit_hit(p_table text, p_row jsonb, p_spec text[]) returns boolean
language sql stable security definer set search_path = public as $fn$
  select case
    when p_table = 'partner_notes' then
      (case when exists (select 1 from partner_bookings b where b.event_seq = (p_row->>'event_seq')::bigint and b.brand = 'malaysia') then 'partner_notes@my' else 'partner_notes' end) = any(p_spec)
    when p_table in ('partner_hotels','partner_courses','partner_vehicles','partner_rates','partner_staff') then
      (p_table || case when p_row->>'grp' = 'my' then '@my' else '' end) = any(p_spec)
    else p_table = any(p_spec) end;
$fn$;
revoke all on function public._audit_hit(text, jsonb, text[]) from public, anon, authenticated;

do $do$
declare d text; o text;
begin
  d := pg_get_functiondef('public.audit_unseen(jsonb)'::regprocedure);
  if position('⟪233⟫' in d) = 0 then
    o := d;
    d := replace(d, $a$where a.table_name = any(string_to_array(v, ','))$a$, $b$where a.table_name = any(string_to_array(replace(v, '@my', ''), ',')) /* ⟪233⟫ */ and _audit_hit(a.table_name, coalesce(a.new_data, a.old_data), string_to_array(v, ','))$b$);
    if d = o then raise exception '233: audit_unseen 조건 자리를 찾지 못함'; end if;
    execute d;
  end if;
  d := pg_get_functiondef('public.audit_feed_named(text,text,integer,integer,text)'::regprocedure);
  if position('⟪233⟫' in d) = 0 then
    o := d;
    d := replace(d, $a$(p_table is null or a.table_name = any(string_to_array(p_table, ',')))$a$, $b$(p_table is null or (a.table_name = any(string_to_array(replace(p_table, '@my', ''), ',')) /* ⟪233⟫ */ and _audit_hit(a.table_name, d.j, string_to_array(p_table, ','))))$b$);
    if d = o then raise exception '233: audit_feed_named 조건 자리를 찾지 못함'; end if;
    execute d;
  end if;
end $do$;
