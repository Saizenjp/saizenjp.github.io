-- ============================================================================
-- 214_partner_booking_cancel.sql — 수배: 삭제(취소 표시)·되살리기를 수배 담당도 (2026-12-11)
--  Min 2026-12-11 「수배 삭제 기능도 넣어줘 … 되돌릴 수 있게」→ 수배 담당 계정도 할 수 있게(승인).
--  partner_bookings 의 고치기 정책은 관리자·데이터 등록 권한뿐이다(SQL 159) — 그 정책을 넓히면 수배 담당이 예약 행의
--  모든 칸을 고칠 수 있게 되므로, 넓히지 않고 「취소 표시 두 칸만」 바꾸는 함수를 둔다.
--   partner_booking_cancel(p_seq, p_on, p_by)  p_on=true 취소 표시 · false 되살리기. 그 팀 상품의 수배 쓰기 권한(partner_<brand>)·관리자·데이터 등록 권한만.
--  명단·호텔·골프·배차·메모는 건드리지 않는다. 멱등(같은 상태면 그대로). 되돌리기: 함수를 지워도 다른 것에 영향 없음.
-- ============================================================================
create or replace function public.partner_booking_cancel(p_seq bigint, p_on boolean, p_by text default null)
returns jsonb language plpgsql security definer set search_path = public as $fn$
declare
  v_brand text; v_cx timestamptz;
begin
  if not is_active_staff() then raise exception '로그인한 직원 계정만 쓸 수 있습니다' using errcode = '42501'; end if;
  select brand, cancelled_at into v_brand, v_cx from partner_bookings where event_seq = p_seq;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if not (is_admin() or has_any_area(array['partner_' || v_brand]) or has_any_area(array['step1'])) then
    raise exception '이 상품의 수배 쓰기 권한이 없습니다' using errcode = '42501';
  end if;
  if coalesce(p_on, true) then
    if v_cx is null then update partner_bookings set cancelled_at = now(), cancelled_by = nullif(left(btrim(coalesce(p_by, '')), 80), ''), updated_at = now() where event_seq = p_seq; end if;
  else
    if v_cx is not null then update partner_bookings set cancelled_at = null, cancelled_by = null, updated_at = now() where event_seq = p_seq; end if;
  end if;
  return jsonb_build_object('ok', true, 'event_seq', p_seq, 'cancelled', coalesce(p_on, true));
end $fn$;
revoke all on function public.partner_booking_cancel(bigint, boolean, text) from public, anon;
grant execute on function public.partner_booking_cancel(bigint, boolean, text) to authenticated;
