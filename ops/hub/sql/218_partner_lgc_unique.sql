-- ============================================================================
-- 218_partner_lgc_unique.sql — 수배: LGC 번호 중복을 DB 에서 막는다 (2026-12-12)
--  Min 2026-12-12 「번호 열에 유일 제약 추가해」. 지금까지는 번호를 붙이는 함수(215·216)만 중복을 막았다.
--  같은 번호를 쓰던 두 팀에 새 번호를 붙여 중복 0 을 확인한 뒤 적용했다. 번호가 빈 행은 제약에서 뺀다.
--  멱등. 되돌리기: drop index partner_bookings_ext_no_uq (함수 쪽 중복 검사는 그대로 남는다).
-- ============================================================================
create unique index if not exists partner_bookings_ext_no_uq on public.partner_bookings (ext_no) where ext_no is not null and ext_no <> '';
