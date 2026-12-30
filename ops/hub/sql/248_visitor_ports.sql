-- ============================================================================
-- 248_visitor_ports.sql — 방문 통계의 출발지: 모르는 것을 인천으로 세지 않는다
--
--  Min 2026-12-30 「방문 통계도 출발지 미정은 따로 나오게 맞춰줘」 — 예약 현황(booking_status.html)과 같은 구분으로.
--  무엇을
--   · visitor_stats 의 port 한 칸만 바꾼다. 나머지 본문·권한·인자는 그대로.
--   · 명단의 출발지를 먼저 본다: 부산·김해 = PUS / 인천 = ICN / 청주 = CJJ / 그 밖의 글자는 그 글자 그대로.
--   · 출발지가 비었으면: 상품명이 현지예약 = LOCAL / 항공사가 이스타 = PUS, 티웨이(트리니티) = ICN / 그래도 모르면 NONE(미정).
--   · 「구마모토」는 도착지가 잘못 적힌 것이라 항공사로 가르고, 이스타가 아니면 인천.
--  같은 규칙이 SZCore.bookingRow(saizen-core.js)에 있다 — 고치면 둘 다.
--  멱등: 이미 바뀌었으면 아무것도 하지 않는다. 본문이 예상과 다르면 바꾸지 않고 멈춘다.
-- ============================================================================

do $mig$
declare
  d text := pg_get_functiondef('public.visitor_stats(date,date,text,text[])'::regprocedure);
  a text := E'      case when coalesce(pa.airline,\'\') ~* \'ZE|이스타\' then \'PUS\'\n           when coalesce(pa.airline,\'\') ~* \'TW|티웨이\' then \'ICN\'\n           when coalesce(pa.origin,\'\')  ~* \'부산|김해|PUS|BUS|PNS\' then \'PUS\'\n           else \'ICN\' end as port,';
  b text := E'      case when pa.origin ~* \'부산|김해|PUS|BUS|PNS\' then \'PUS\'\n           when pa.origin ~* \'인천|ICN\' then \'ICN\'\n           when pa.origin ~* \'청주|CJJ\' then \'CJJ\'\n           when pa.origin ~ \'구마모토\' then case when coalesce(pa.airline,\'\') ~* \'ZE|이스타\' then \'PUS\' else \'ICN\' end\n           when btrim(coalesce(pa.origin,\'\')) <> \'\' then btrim(pa.origin)\n           when b.product_name ~ \'현지\\s*예약\' then \'LOCAL\'\n           when coalesce(pa.airline,\'\') ~* \'ZE|이스타\' then \'PUS\'\n           when coalesce(pa.airline,\'\') ~* \'TW|티웨이|트리니티\' then \'ICN\'\n           else \'NONE\' end as port,';
begin
  if position('''LOCAL''' in d) > 0 then raise notice '248: already applied'; return; end if;
  if length(d) - length(replace(d, a, '')) <> length(a) then
    raise exception '248: visitor_stats 본문이 예상과 다르다 — 바꾸지 않았다';
  end if;
  execute replace(d, a, b);
end $mig$;

revoke all on function public.visitor_stats(date, date, text, text[]) from public, anon;
grant execute on function public.visitor_stats(date, date, text, text[]) to authenticated, service_role;
notify pgrst, 'reload schema';
