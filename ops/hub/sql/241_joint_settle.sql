-- ============================================================================
-- 241_joint_settle.sql — 통합 정산(메리트 ↔ 사이젠) 저장소 (2026-12-24)
--  Min 2026-12-24 「메리트 직원과 사이젠 직원이 정산 관련 같이 보고 … 통합 정산으로 만들어서 서로 크로스체킹이 바로 되게」
--               + 「b2b정산을 바로 없애지말고 이 기능을 만든 이후 정리」 → 기존 정산 표(settle_*)는 건드리지 않는다.
--   ① settle_side()  = 내 계정이 어느 쪽인가: 부서가 메리트 → 'merit' · 그 밖의 부서 → 'saizen' · 부서 없음 → null(확인할 수 없음)
--   ② settle_fx      = 출발월별 적용 환율(100엔당 원, 하나은행 「현찰 살 때」 최초 회차). 한쪽이 넣고 **다른 쪽이 확인**한다. 쓰기는 함수로만.
--   ③ settle_items   = 팀별 추가 비용에 사람이 정한 값(single·cart 는 팀마다 한 줄, manual 은 여러 줄). 자동으로 찾은 값은 저장하지 않는다.
--   ④ settle_checks  = 양쪽 확인 도장(그때의 계산값 sig 와 금액 snap). 자기 쪽 칸만 쓴다. 예약이 취소돼도 남는다(확인했던 팀이 없어진 것을 알리려고 외래키를 두지 않는다).
--   양쪽이 다 확인한 팀의 추가 비용은 잠긴다 — 고치려면 한쪽이 확인을 풀어야 한다.
--  권한: 정산(settle) 영역. anon 불가. 단가는 기존 fee_rules 표를 쓴다(이 파일에 금액을 적지 않는다).
--  멱등. 되돌리기: 함수 5개·트리거·표 3개 drop.
-- ============================================================================
create or replace function public.settle_side() returns text language sql stable security definer set search_path = public as $fn$
  select case when dept = 'merit' then 'merit' when coalesce(dept, '') <> '' then 'saizen' end from user_access where user_id = auth.uid() and active limit 1
$fn$;
create or replace function public._settle_name() returns text language sql stable security definer set search_path = public as $fn$
  select coalesce(nullif(btrim(name), ''), '?') from user_access where user_id = auth.uid() limit 1
$fn$;

create table if not exists public.settle_fx (
  dep_ym text primary key check (dep_ym ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  rate numeric(9,2) not null check (rate between 300 and 3000),
  base_date date not null,
  note text,
  entered_side text not null check (entered_side in ('merit','saizen')), entered_by text, entered_at timestamptz not null default now(),
  confirmed_side text, confirmed_by text, confirmed_at timestamptz,
  check (confirmed_side is null or confirmed_side <> entered_side)
);
create table if not exists public.settle_items (
  id uuid primary key default gen_random_uuid(),
  event_seq bigint not null references public.bookings(event_seq) on delete cascade,
  kind text not null check (kind in ('single','cart','manual')),
  label text check (length(label) <= 60),
  qty numeric(8,1) check (qty >= 0), unit_price integer, amount integer,
  payer text check (payer in ('merit','onsite')),
  waived boolean not null default false,
  note text check (length(note) <= 300),
  updated_by text, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create unique index if not exists settle_items_one on public.settle_items(event_seq, kind) where kind <> 'manual';
create index if not exists settle_items_seq on public.settle_items(event_seq);
create table if not exists public.settle_checks (
  event_seq bigint primary key, dep_ym text not null, event_no text, rep_name text,
  merit_sig text, merit_snap jsonb, merit_by text, merit_at timestamptz,
  saizen_sig text, saizen_snap jsonb, saizen_by text, saizen_at timestamptz
);
create index if not exists settle_checks_ym on public.settle_checks(dep_ym);

do $$ declare t text; begin
  foreach t in array array['settle_fx','settle_items','settle_checks'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('drop policy if exists active_staff_only on public.%I', t);
    execute format('create policy active_staff_only on public.%I as restrictive for all to authenticated using ((select is_active_staff())) with check ((select is_active_staff()))', t);
    execute format('drop policy if exists house_staff_only on public.%I', t);
    execute format('create policy house_staff_only on public.%I as restrictive for all to authenticated using ((select is_house_staff())) with check ((select is_house_staff()))', t);
    execute format('drop policy if exists %I on public.%I', t||'_sel', t);
    execute format('create policy %I on public.%I for select to authenticated using (has_any_read_area(array[''settle'']))', t||'_sel', t);
    execute format('drop trigger if exists trg_audit_%I on public.%I', t, t);
    execute format('create trigger trg_audit_%I after insert or update or delete on public.%I for each row execute function audit_row(%L)', t, t, case t when 'settle_fx' then 'dep_ym' when 'settle_items' then 'id' else 'event_seq' end);
  end loop;
end $$;
grant insert, update, delete on public.settle_items to authenticated;
drop policy if exists settle_items_ins on public.settle_items; create policy settle_items_ins on public.settle_items for insert to authenticated with check (has_any_area(array['settle']));
drop policy if exists settle_items_upd on public.settle_items; create policy settle_items_upd on public.settle_items for update to authenticated using (has_any_area(array['settle'])) with check (has_any_area(array['settle']));
drop policy if exists settle_items_del on public.settle_items; create policy settle_items_del on public.settle_items for delete to authenticated using (has_any_area(array['settle']));

-- 양쪽이 확인한 팀은 잠금. 예약이 지워지며 함께 지워지는 것은 막지 않는다(그때는 bookings 줄이 이미 없다).
create or replace function public._settle_items_guard() returns trigger language plpgsql security definer set search_path = public as $fn$
declare v bigint := case when tg_op = 'DELETE' then old.event_seq else new.event_seq end;
begin
  if exists (select 1 from settle_checks where event_seq = v and merit_at is not null and saizen_at is not null) and exists (select 1 from bookings where event_seq = v) then
    raise exception 'settle_locked' using errcode = 'P0001';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  if tg_op = 'UPDATE' and new.event_seq <> old.event_seq then raise exception 'settle_locked' using errcode = 'P0001'; end if;
  new.updated_at := now(); new.updated_by := coalesce(_settle_name(), new.updated_by); return new;
end $fn$;
drop trigger if exists trg_settle_items_guard on public.settle_items;
create trigger trg_settle_items_guard before insert or update or delete on public.settle_items for each row execute function public._settle_items_guard();

create or replace function public.settle_fx_set(p_ym text, p_rate numeric, p_base date, p_note text default null) returns void
language plpgsql security definer set search_path = public as $fn$
declare v_side text := settle_side();
begin
  if not has_any_area(array['settle']) then raise exception 'forbidden' using errcode = '42501'; end if;
  if v_side is null then raise exception 'no_dept' using errcode = 'P0001'; end if;
  insert into settle_fx as f (dep_ym, rate, base_date, note, entered_side, entered_by) values (p_ym, p_rate, p_base, left(nullif(btrim(p_note), ''), 200), v_side, _settle_name())
  on conflict (dep_ym) do update set rate = excluded.rate, base_date = excluded.base_date, note = excluded.note, entered_side = excluded.entered_side, entered_by = excluded.entered_by, entered_at = now(),
    confirmed_side = null, confirmed_by = null, confirmed_at = null;   -- 고치면 다시 확인받는다
end $fn$;
create or replace function public.settle_fx_confirm(p_ym text, p_rate numeric, p_base date) returns void
language plpgsql security definer set search_path = public as $fn$
declare v_side text := settle_side(); n int;
begin
  if not has_any_area(array['settle']) then raise exception 'forbidden' using errcode = '42501'; end if;
  if v_side is null then raise exception 'no_dept' using errcode = 'P0001'; end if;
  if exists (select 1 from settle_fx where dep_ym = p_ym and entered_side = v_side) then raise exception 'same_side' using errcode = 'P0001'; end if;
  update settle_fx set confirmed_side = v_side, confirmed_by = _settle_name(), confirmed_at = now() where dep_ym = p_ym and rate = p_rate and base_date = p_base;   -- 화면에서 본 값과 같을 때만
  get diagnostics n = row_count; if n = 0 then raise exception 'changed' using errcode = 'P0001'; end if;
end $fn$;

-- p_rows = [{seq,sig,snap}] · p_on=false 면 내 쪽 확인을 푼다. 상대 쪽 칸은 쓰지 않는다. 돌려주는 값 = 처리한 팀 수
create or replace function public.settle_check(p_rows jsonb, p_on boolean) returns integer
language plpgsql security definer set search_path = public as $fn$
declare v_side text := settle_side(); v_name text := _settle_name(); n int;
begin
  if not has_any_area(array['settle']) then raise exception 'forbidden' using errcode = '42501'; end if;
  if v_side is null then raise exception 'no_dept' using errcode = 'P0001'; end if;
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) > 1000 then raise exception 'bad_rows' using errcode = 'P0001'; end if;
  if p_on then
    insert into settle_checks as c (event_seq, dep_ym, event_no, rep_name, merit_sig, merit_snap, merit_by, merit_at, saizen_sig, saizen_snap, saizen_by, saizen_at)
    select b.event_seq, to_char(b.dep_date, 'YYYY-MM'), b.event_no, b.rep_name,
           case when v_side = 'merit' then r.sig end, case when v_side = 'merit' then r.snap end, case when v_side = 'merit' then v_name end, case when v_side = 'merit' then now() end,
           case when v_side = 'saizen' then r.sig end, case when v_side = 'saizen' then r.snap end, case when v_side = 'saizen' then v_name end, case when v_side = 'saizen' then now() end
      from (select distinct on ((x->>'seq')::bigint) (x->>'seq')::bigint as seq, left(x->>'sig', 1000) as sig, x->'snap' as snap from jsonb_array_elements(p_rows) x where coalesce(x->>'sig', '') <> '') r
      join bookings b on b.event_seq = r.seq and b.status <> '대기'
    on conflict (event_seq) do update set dep_ym = excluded.dep_ym, event_no = excluded.event_no, rep_name = excluded.rep_name,
      merit_sig = case when v_side = 'merit' then excluded.merit_sig else c.merit_sig end, merit_snap = case when v_side = 'merit' then excluded.merit_snap else c.merit_snap end,
      merit_by = case when v_side = 'merit' then excluded.merit_by else c.merit_by end, merit_at = case when v_side = 'merit' then excluded.merit_at else c.merit_at end,
      saizen_sig = case when v_side = 'saizen' then excluded.saizen_sig else c.saizen_sig end, saizen_snap = case when v_side = 'saizen' then excluded.saizen_snap else c.saizen_snap end,
      saizen_by = case when v_side = 'saizen' then excluded.saizen_by else c.saizen_by end, saizen_at = case when v_side = 'saizen' then excluded.saizen_at else c.saizen_at end;
    get diagnostics n = row_count; return n;
  end if;
  update settle_checks set
      merit_sig = case when v_side = 'merit' then null else merit_sig end, merit_snap = case when v_side = 'merit' then null else merit_snap end, merit_by = case when v_side = 'merit' then null else merit_by end, merit_at = case when v_side = 'merit' then null else merit_at end,
      saizen_sig = case when v_side = 'saizen' then null else saizen_sig end, saizen_snap = case when v_side = 'saizen' then null else saizen_snap end, saizen_by = case when v_side = 'saizen' then null else saizen_by end, saizen_at = case when v_side = 'saizen' then null else saizen_at end
   where event_seq in (select (x->>'seq')::bigint from jsonb_array_elements(p_rows) x);
  get diagnostics n = row_count;
  delete from settle_checks where event_seq in (select (x->>'seq')::bigint from jsonb_array_elements(p_rows) x) and merit_at is null and saizen_at is null;
  return n;
end $fn$;

revoke all on function public.settle_side(), public._settle_name(), public._settle_items_guard(), public.settle_fx_set(text,numeric,date,text), public.settle_fx_confirm(text,numeric,date), public.settle_check(jsonb,boolean) from public, anon, authenticated;
grant execute on function public.settle_side(), public.settle_fx_set(text,numeric,date,text), public.settle_fx_confirm(text,numeric,date), public.settle_check(jsonb,boolean) to authenticated;
