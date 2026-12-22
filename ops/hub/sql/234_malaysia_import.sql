-- ============================================================================
-- 234_malaysia_import.sql — 말레이시아 담당자가 말레이시아 메뉴에서 직접 데이터 등록 (2026-12-22)
--  적용 2026-12-22(MCP apply_migration · Min 승인 「적용해」). 적용 전 되돌림 시험 통과.
--  Min 2026-12-22 「데이터 등록도 말레이시아 상품 데이터 등록을 할 수 있게 — 그 메뉴에서 따로 하는 게 어떤가」 (화면 malaysia_import.html)
--  지금은 별도 원장(partner_bookings·partner_members)에 쓰는 권한이 데이터 등록(step1)뿐이다 → 말레이시아 팀에 한해 partner_malaysia 권한도 쓸 수 있게 정책을 **더한다**.
--   · 예약: 추가·수정(취소 표시 포함)만. 지우기는 열지 않는다.
--   · 명단: 말레이시아 팀의 줄만 추가·수정·삭제(파일에서 빠진 사람 정리).
--   · 기존 정책(step1·관리자)은 그대로. 구마모토·트라이얼 팀은 말레이시아 권한으로 손댈 수 없고, 말레이시아 팀을 다른 상품으로 바꿀 수도 없다(with check).
--  멱등. 되돌리기: 정책 5개를 지운다.
-- ============================================================================
drop policy if exists partner_bookings_my_ins on public.partner_bookings;
create policy partner_bookings_my_ins on public.partner_bookings for insert to authenticated
  with check (brand = 'malaysia' and has_any_area(array['partner_malaysia']));
drop policy if exists partner_bookings_my_upd on public.partner_bookings;
create policy partner_bookings_my_upd on public.partner_bookings for update to authenticated
  using (brand = 'malaysia' and has_any_area(array['partner_malaysia']))
  with check (brand = 'malaysia' and has_any_area(array['partner_malaysia']));

drop policy if exists partner_members_my_ins on public.partner_members;
create policy partner_members_my_ins on public.partner_members for insert to authenticated
  with check (exists (select 1 from partner_bookings b where b.event_seq = partner_members.event_seq and b.brand = 'malaysia' and has_any_area(array['partner_malaysia'])));
drop policy if exists partner_members_my_upd on public.partner_members;
create policy partner_members_my_upd on public.partner_members for update to authenticated
  using (exists (select 1 from partner_bookings b where b.event_seq = partner_members.event_seq and b.brand = 'malaysia' and has_any_area(array['partner_malaysia'])))
  with check (exists (select 1 from partner_bookings b where b.event_seq = partner_members.event_seq and b.brand = 'malaysia' and has_any_area(array['partner_malaysia'])));
drop policy if exists partner_members_my_del on public.partner_members;
create policy partner_members_my_del on public.partner_members for delete to authenticated
  using (exists (select 1 from partner_bookings b where b.event_seq = partner_members.event_seq and b.brand = 'malaysia' and has_any_area(array['partner_malaysia'])));
