-- ============================================================================
-- 239_past_booking_lock.sql — 지난 예약 기록 삭제 잠금 (Min 2026-12-23 「통계 기록은 다 남는다는 거지. 그건 관리해야 되잖아」)
--
--  왜
--   경영 통계·방문 통계·정산 보고·특이 예약 감시는 따로 모아 둔 숫자가 아니라 예약 표에서 그때그때 계산한다.
--   예약을 지우면 명단·방배정이 함께 지워지고(cascade) 지난 통계도 줄어든다. 그런데 데이터 등록 화면에서
--   지난 달을 통째로 지우거나, 조건을 걸어 받은 파일로 지난 달을 다시 등록해 지난 팀이 지워질 수 있었다.
--  무엇을
--   귀국일(없으면 출발일)에서 30일이 지난 예약은 DELETE 를 거절한다. 표 전체 비우기(TRUNCATE)도 거절한다.
--   30일 = 늦은 취소가 반영되는 기간(실측: 귀국 12일 뒤가 가장 늦었다)에 여유를 둔 것. 화면(step1 PAST_LOCK_DAYS)과 같은 숫자.
--   고치기(UPDATE)는 막지 않는다. 개인정보 자동 삭제(pii_purge_daily)는 UPDATE 라 영향 없다.
--  꼭 지워야 할 때(잘못 등록한 지난 팀): 관리자가 SQL 로, 같은 트랜잭션에서
--   set local app.unlock_past_bookings = 'on';  를 먼저 실행한다. 화면에서는 풀 수 없다.
--  멱등: 다시 실행해도 된다.
-- ============================================================================

create or replace function public._booking_past_locked(p_dep date, p_arr date)
returns boolean
language sql
stable
set search_path to 'public'
as $function$
  select coalesce(coalesce(p_arr, p_dep) < (now() at time zone 'Asia/Tokyo')::date - 30, false)
$function$;

create or replace function public._booking_past_guard()
returns trigger
language plpgsql
set search_path to 'public'
as $function$
begin
  if coalesce(current_setting('app.unlock_past_bookings', true), '') = 'on' then
    if TG_OP = 'TRUNCATE' then return null; end if;
    return old;
  end if;
  if TG_OP = 'TRUNCATE' then
    raise exception 'past_booking_locked: 예약 표는 통째로 비울 수 없다' using errcode = '42501';
  end if;
  if _booking_past_locked(old.dep_date, old.arr_date) then
    raise exception 'past_booking_locked: 귀국 후 30일이 지난 예약은 지울 수 없다(통계 기록) — 행사 %', old.event_seq using errcode = '42501';
  end if;
  return old;
end $function$;

drop trigger if exists trg_booking_past_guard on public.bookings;
create trigger trg_booking_past_guard before delete on public.bookings
  for each row execute function public._booking_past_guard();

drop trigger if exists trg_booking_no_truncate on public.bookings;
create trigger trg_booking_no_truncate before truncate on public.bookings
  for each statement execute function public._booking_past_guard();
