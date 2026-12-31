-- ============================================================================
-- 250_user_menu_prefs.sql — 홈 즐겨찾기·숨긴 메뉴를 계정마다 저장 (2026-12-31)
--  상태: 적용 완료(2026-12-31, MCP · Min 승인)
--  Min 2026-12-31 「즐겨찾는 메뉴 계정 개개인마다 커스터마이징 가능하게 하자」
--  지금까지는 기기(localStorage)에만 남아 다른 PC·태블릿에서는 처음부터 다시 골라야 했다.
--   · 계정마다 한 줄. pins = 즐겨찾기(순서대로) · hides = 숨긴 메뉴. 값은 홈 카드의 제목 키(ix_…)뿐 — 이름·손님 정보 없음.
--   · 자기 줄만 읽고 쓴다(마스터도 남의 줄은 못 본다). 삭제 권한은 주지 않는다(비우면 빈 목록). 계정을 지우면 줄도 지워진다.
--   · 메뉴 권한과는 무관하다 — 홈은 권한이 있는 카드 안에서만 이 값을 쓰고, 화면 접근은 종전대로 가드와 RLS 가 정한다.
--  멱등. 되돌리기: drop table public.user_menu_prefs;  (기기에 남은 사본으로 종전처럼 동작한다)
-- ============================================================================
create table if not exists public.user_menu_prefs (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  pins    text[] not null default '{}' check (cardinality(pins)  <= 300 and octet_length(pins::text)  <= 20000),
  hides   text[] not null default '{}' check (cardinality(hides) <= 300 and octet_length(hides::text) <= 20000)
);
comment on table public.user_menu_prefs is '250 — 홈 메뉴 설정(계정마다 한 줄): pins 즐겨찾기 순서 · hides 숨긴 메뉴. 값은 홈 카드 제목 키.';
alter table public.user_menu_prefs enable row level security;
revoke all on public.user_menu_prefs from public, anon, authenticated;
grant select, insert, update on public.user_menu_prefs to authenticated;
drop policy if exists ump_own_sel on public.user_menu_prefs;
create policy ump_own_sel on public.user_menu_prefs for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists ump_own_ins on public.user_menu_prefs;
create policy ump_own_ins on public.user_menu_prefs for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists ump_own_upd on public.user_menu_prefs;
create policy ump_own_upd on public.user_menu_prefs for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists active_staff_only on public.user_menu_prefs;
create policy active_staff_only on public.user_menu_prefs as restrictive for all to authenticated
  using ((select public.is_active_staff())) with check ((select public.is_active_staff()));
