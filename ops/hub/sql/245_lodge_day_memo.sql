-- ============================================================================
-- 245_lodge_day_memo.sql — 숙소 예약표의 현장 운영 비고(숙소·날짜마다 한 칸) (2026-12-24)
--  Min 2026-12-24 「간지호텔 예약표에도 현장 운영 비고 넣어줘」
--   시즈노야도는 shizu_memo(SQL 68, 날짜가 열쇠)를 그대로 쓴다. 다른 숙소(지금은 간지호텔)는 숙소+날짜를 열쇠로 이 표에 둔다.
--  권한: 읽기 = 로그인 직원 · 쓰기 = 방배정(room) 또는 그 숙소의 권한(lodge_area — SQL 226). lodge_team_memo 와 같은 선. anon 불가.
--  멱등. 되돌리기: drop table lodge_day_memo.
-- ============================================================================
create table if not exists public.lodge_day_memo (
  facility text not null check (public.lodge_area(facility) is not null),
  memo_date date not null,
  note text not null default '' check (length(note) <= 1000),
  updated_by text,
  updated_at timestamptz not null default now(),
  primary key (facility, memo_date)
);
alter table public.lodge_day_memo enable row level security;
revoke all on public.lodge_day_memo from anon, authenticated;
grant select, insert, update on public.lodge_day_memo to authenticated;
drop policy if exists active_staff_only on public.lodge_day_memo;
create policy active_staff_only on public.lodge_day_memo as restrictive for all to authenticated using ((select is_active_staff())) with check ((select is_active_staff()));
drop policy if exists house_staff_only on public.lodge_day_memo;
create policy house_staff_only on public.lodge_day_memo as restrictive for all to authenticated using ((select is_house_staff())) with check ((select is_house_staff()));
drop policy if exists lodge_day_memo_sel on public.lodge_day_memo;
create policy lodge_day_memo_sel on public.lodge_day_memo for select to authenticated using (true);
drop policy if exists lodge_day_memo_ins on public.lodge_day_memo;
create policy lodge_day_memo_ins on public.lodge_day_memo for insert to authenticated
  with check (has_any_area(array['room']) or has_any_area(array[lodge_area(facility)]));
drop policy if exists lodge_day_memo_upd on public.lodge_day_memo;
create policy lodge_day_memo_upd on public.lodge_day_memo for update to authenticated
  using (has_any_area(array['room']) or has_any_area(array[lodge_area(facility)]))
  with check (has_any_area(array['room']) or has_any_area(array[lodge_area(facility)]));
drop trigger if exists trg_audit_lodge_day_memo on public.lodge_day_memo;
create trigger trg_audit_lodge_day_memo after insert or update or delete on public.lodge_day_memo for each row execute function audit_row('memo_date');
