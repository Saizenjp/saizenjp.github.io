-- ============================================================================
-- 207_print_marks.sql — 인쇄 기록(룸키 라벨: 뽑은 뒤 바뀐 것만 다시 뽑기) (2026-12-06)
--
--  Min 2026-12-06 「진행」(키 슬립 재인쇄 추적 — 방이 바뀐 뒤 옛 라벨이 키통에 남는 실수 방지).
--  라벨마다 「언제·누가 뽑았나」와 그때 내용의 지문(sig)을 남긴다. 화면은 지금 내용의 지문과 견줘
--    안 뽑음 / 뽑은 뒤 바뀜 / 뽑았는데 지금은 없는 라벨(키통에서 뺄 것) 을 가른다.
--  개인정보를 두지 않는다: mark_key = 시설|방|체크인일, sig = 내용(방·기간·코드·이름·인원)의 해시 숫자뿐 — 이름은 저장하지 않는다.
--  권한: 읽기 = print 영역의 [보기] 포함 · 쓰기 = print 영역(키 슬립은 print 의 자식 — SQL 138 area_tree). RESTRICTIVE active_staff_only(SQL 189).
--  멱등 · 지우는 문장 없음(정책은 없을 때만 만든다). 00_VERIFY 207.
-- ============================================================================

create table if not exists public.print_marks (
  kind        text        not null check (kind in ('keyslip')),
  mark_key    text        not null check (length(mark_key) between 1 and 200),
  ci          date,
  sig         text        not null check (length(sig) between 1 and 40),
  printed_at  timestamptz not null default now(),
  printed_by  text,
  primary key (kind, mark_key)
);
create index if not exists idx_print_marks_ci on public.print_marks (kind, ci);
alter table public.print_marks enable row level security;

do $do$
begin
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='print_marks' and policyname='active_staff_only') then
    create policy active_staff_only on public.print_marks as restrictive for all to authenticated
      using ((select public.is_active_staff())) with check ((select public.is_active_staff()));
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='print_marks' and policyname='print_marks_sel') then
    create policy print_marks_sel on public.print_marks for select to authenticated using (has_any_read_area(array['print']));
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='print_marks' and policyname='print_marks_ins') then
    create policy print_marks_ins on public.print_marks for insert to authenticated with check (has_any_area(array['print']));
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='print_marks' and policyname='print_marks_upd') then
    create policy print_marks_upd on public.print_marks for update to authenticated using (has_any_area(array['print'])) with check (has_any_area(array['print']));
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='print_marks' and policyname='print_marks_del') then
    create policy print_marks_del on public.print_marks for delete to authenticated using (has_any_area(array['print']));
  end if;
end $do$;

revoke all on public.print_marks from anon;
grant select, insert, update, delete on public.print_marks to authenticated;
