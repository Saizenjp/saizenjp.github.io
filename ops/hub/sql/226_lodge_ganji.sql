-- ============================================================================
-- 226_lodge_ganji.sql — 간지호텔 예약표: 권한 영역 + 숙소를 인자로 받는 배정 함수 (2026-12-15)
--  적용 2026-12-15(MCP apply_migration · Min 승인 「적용해」). 적용 전 되돌림 시험: 간지 권한만 가진 계정으로 간지 배정·해제만 되고 시즈 쪽은 모두 거부.
--  Min 2026-12-15 「간지호텔에도 직접 보거나 뽑을 담당자를 만들 생각 · 방배정까지 하는 걸로」.
--  시즈노야도 예약표(shizu.html)를 간지호텔에도 쓴다(shizu.html?lodge=ganji). 시즈 쪽 함수·정책은 건드리지 않는다.
--   ① area_tree: ganji_sheet → ganji (권한 관리의 새 줄 「간지호텔」)
--   ② lodge_area(시설) → 그 숙소의 권한 묶음 · lodge_place / lodge_unassign(시설, …) — shizu_place(169)·shizu_unassign(77)와 같은 동작을
--      시설 인자로. 권한 = 마스터 · room · **그 숙소의** 묶음(간지 권한으로 시즈 방은 못 쓰고, 그 반대도 같다).
--      배정 줄은 assign_source='manual' — 방배정 화면의 자동배정이 다시 짜지 않는다.
--   ③ room_closures 쓰기 정책: 간지 권한은 간지호텔 객실만.
--   ④ lodge_team_memo(시설·행사번호) — 숙소 담당자 메모. 시즈의 shizu_team_memo 는 그대로(행사번호 하나가 열쇠라 두 숙소를 걸치는 팀에서 섞인다).
--  하지 않는 것: 간지 자동배정(방배정 화면이 지금처럼 한다) · 싱글차지 기록(방배정 화면·정산에서) · 시즈 함수 통합.
--  멱등. 되돌리기: 함수 3개·표 1개·정책을 지우고 area_tree 에서 ganji_sheet 줄을 지운다.
-- ============================================================================
insert into public.area_tree(child, parent) values ('ganji_sheet','ganji')
on conflict (child) do update set parent = excluded.parent;

create or replace function public.lodge_area(p_fac text) returns text language sql immutable set search_path = public as $fn$
  select case p_fac when '시즈노야도 료칸' then 'shizu' when '간지호텔' then 'ganji' end;
$fn$;
revoke all on function public.lodge_area(text) from public, anon;
grant execute on function public.lodge_area(text) to authenticated;

--  그 숙소에 쓸 수 있나(내부용)
create or replace function public._lodge_can(p_fac text) returns boolean language plpgsql stable security definer set search_path = public as $fn$
declare v_role text; v_areas text[]; v_area text := lodge_area(p_fac);
begin
  if v_area is null then return false; end if;
  select role, areas into v_role, v_areas from user_access where user_id = auth.uid() and active;
  return coalesce(coalesce(v_role,'') = 'admin' or area_expand(coalesce(v_areas,'{}')) && array['room', v_area], false);
end $fn$;
revoke all on function public._lodge_can(text) from public, anon, authenticated;

create or replace function public.lodge_place(p_fac text, p_rows jsonb) returns integer language plpgsql security definer set search_path = public as $fn$
declare r jsonb; n int := 0; v_fac text; v_rtype text; v_seq guest_members.event_seq%type; v_mid uuid;
begin
  if not _lodge_can(p_fac) then raise exception '권한 없음(% 배정)', coalesce(p_fac,'?') using errcode = '42501'; end if;
  for r in select * from jsonb_array_elements(coalesce(p_rows,'[]'::jsonb)) loop
    select facility, room_type into v_fac, v_rtype from room_inventory where id = (r->>'inventory_id')::uuid;
    if v_fac is distinct from p_fac then continue; end if;
    v_mid := (r->>'member_id')::uuid;
    select event_seq into v_seq from guest_members where id = v_mid;
    -- 기존 방 제거 + 새 방을 한 서브트랜잭션으로 — 넣지 못하면 지운 것도 되돌아간다(사람이 사라지지 않는다)
    begin
      delete from rooms where facility = p_fac and member_id = v_mid;
      insert into rooms(member_id, event_seq, inventory_id, facility, room_type, room_no, check_in, check_out, assigned_pax, assign_source)
        values(v_mid, v_seq, (r->>'inventory_id')::uuid, v_fac, v_rtype, r->>'room_no', (r->>'check_in')::date, (r->>'check_out')::date, 1, 'manual');
      n := n + 1;
    exception when others then null;
    end;
  end loop;
  return n;
end $fn$;
revoke all on function public.lodge_place(text, jsonb) from public, anon;
grant execute on function public.lodge_place(text, jsonb) to authenticated;

create or replace function public.lodge_unassign(p_fac text, p_member_ids uuid[]) returns integer language plpgsql security definer set search_path = public as $fn$
declare n int := 0;
begin
  if not _lodge_can(p_fac) then raise exception '권한 없음(% 배정 해제)', coalesce(p_fac,'?') using errcode = '42501'; end if;
  delete from rooms where facility = p_fac and member_id = any(p_member_ids);
  get diagnostics n = row_count;
  return n;
end $fn$;
revoke all on function public.lodge_unassign(text, uuid[]) from public, anon;
grant execute on function public.lodge_unassign(text, uuid[]) to authenticated;

-- ── ③ 객실 폐쇄: 숙소 권한은 자기 숙소 객실만 ─────────────────────────────────
drop policy if exists room_closures_ins on public.room_closures;
create policy room_closures_ins on public.room_closures for insert to authenticated with check (
  has_any_area(array['room']) or exists (select 1 from room_inventory i where i.id = room_closures.inventory_id and lodge_area(i.facility) is not null and has_any_area(array[lodge_area(i.facility)])));
drop policy if exists room_closures_upd on public.room_closures;
create policy room_closures_upd on public.room_closures for update to authenticated using (
  has_any_area(array['room']) or exists (select 1 from room_inventory i where i.id = room_closures.inventory_id and lodge_area(i.facility) is not null and has_any_area(array[lodge_area(i.facility)])));
drop policy if exists room_closures_del on public.room_closures;
create policy room_closures_del on public.room_closures for delete to authenticated using (
  has_any_area(array['room']) or exists (select 1 from room_inventory i where i.id = room_closures.inventory_id and lodge_area(i.facility) is not null and has_any_area(array[lodge_area(i.facility)])));

-- ── ④ 숙소 담당자 팀 메모 ─────────────────────────────────────────────────────
create table if not exists public.lodge_team_memo (
  facility   text   not null,
  event_seq  bigint not null references public.bookings(event_seq) on delete cascade,
  note       text,
  ref_note   text,
  updated_by text,
  updated_at timestamptz not null default now(),
  primary key (facility, event_seq)
);
alter table public.lodge_team_memo enable row level security;
revoke all on public.lodge_team_memo from anon;
drop policy if exists lodge_team_memo_sel on public.lodge_team_memo;
create policy lodge_team_memo_sel on public.lodge_team_memo for select to authenticated using (true);
drop policy if exists lodge_team_memo_ins on public.lodge_team_memo;
create policy lodge_team_memo_ins on public.lodge_team_memo for insert to authenticated
  with check (has_any_area(array['room']) or (lodge_area(facility) is not null and has_any_area(array[lodge_area(facility)])));
drop policy if exists lodge_team_memo_upd on public.lodge_team_memo;
create policy lodge_team_memo_upd on public.lodge_team_memo for update to authenticated
  using (has_any_area(array['room']) or (lodge_area(facility) is not null and has_any_area(array[lodge_area(facility)])))
  with check (has_any_area(array['room']) or (lodge_area(facility) is not null and has_any_area(array[lodge_area(facility)])));
drop policy if exists lodge_team_memo_del on public.lodge_team_memo;
create policy lodge_team_memo_del on public.lodge_team_memo for delete to authenticated
  using (has_any_area(array['room']) or (lodge_area(facility) is not null and has_any_area(array[lodge_area(facility)])));
drop policy if exists active_staff_only on public.lodge_team_memo;
create policy active_staff_only on public.lodge_team_memo as restrictive for all to authenticated
  using ((select public.is_active_staff())) with check ((select public.is_active_staff()));
drop trigger if exists lodge_team_memo_updated on public.lodge_team_memo;
create trigger lodge_team_memo_updated before update on public.lodge_team_memo
  for each row execute function set_updated_at();
