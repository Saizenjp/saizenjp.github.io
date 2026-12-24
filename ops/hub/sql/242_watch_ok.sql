-- ============================================================================
-- 242_watch_ok.sql — 특이 예약 감시 「싱글·카트 확인」의 확인 도장 (2026-12-24)
--  Min 2026-12-24 「담당자가 직접 확인할 수 있게 … 카드 만들어줘」
--   팀마다 한 줄. sig = 확인할 때의 내용(룸타입·인원·방 배정·카트·비고)을 줄인 값(SZCore.fieldCheck) — 내용이 바뀌면 화면이 다시 보여 준다.
--   비고 원문·이름은 넣지 않는다. 누가·언제는 서버가 적는다. 예약이 지워지면 함께 지워진다.
--  권한: 읽기·쓰기 = 특이 예약 감시(watch) 영역. anon 불가. 멱등. 되돌리기: 표·함수 drop.
-- ============================================================================
create table if not exists public.watch_ok (
  event_seq bigint primary key references public.bookings(event_seq) on delete cascade,
  sig text not null check (length(sig) between 1 and 40),
  by_name text, at timestamptz not null default now()
);
alter table public.watch_ok enable row level security;
revoke all on public.watch_ok from anon, authenticated;
grant select, insert, update, delete on public.watch_ok to authenticated;
drop policy if exists active_staff_only on public.watch_ok;
create policy active_staff_only on public.watch_ok as restrictive for all to authenticated using ((select is_active_staff())) with check ((select is_active_staff()));
drop policy if exists house_staff_only on public.watch_ok;
create policy house_staff_only on public.watch_ok as restrictive for all to authenticated using ((select is_house_staff())) with check ((select is_house_staff()));
drop policy if exists watch_ok_sel on public.watch_ok;
create policy watch_ok_sel on public.watch_ok for select to authenticated using (has_any_read_area(array['watch']));
drop policy if exists watch_ok_ins on public.watch_ok;
create policy watch_ok_ins on public.watch_ok for insert to authenticated with check (has_any_area(array['watch']));
drop policy if exists watch_ok_upd on public.watch_ok;
create policy watch_ok_upd on public.watch_ok for update to authenticated using (has_any_area(array['watch'])) with check (has_any_area(array['watch']));
drop policy if exists watch_ok_del on public.watch_ok;
create policy watch_ok_del on public.watch_ok for delete to authenticated using (has_any_area(array['watch']));

create or replace function public._watch_ok_stamp() returns trigger language plpgsql security definer set search_path = public as $fn$
begin
  new.at := now(); new.by_name := (select coalesce(nullif(btrim(name), ''), '?') from user_access where user_id = auth.uid() limit 1); return new;
end $fn$;
revoke all on function public._watch_ok_stamp() from public, anon, authenticated;
drop trigger if exists trg_watch_ok_stamp on public.watch_ok;
create trigger trg_watch_ok_stamp before insert or update on public.watch_ok for each row execute function public._watch_ok_stamp();
drop trigger if exists trg_audit_watch_ok on public.watch_ok;
create trigger trg_audit_watch_ok after insert or update or delete on public.watch_ok for each row execute function audit_row('event_seq');
