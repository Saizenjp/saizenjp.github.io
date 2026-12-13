-- ============================================================================
-- 220_stats_room_nights_monthly.sql — 경영 통계: 월별 룸나잇 (2026-12-13)
--  Min 2026-12-13 「월별 추이 표에도 룸나잇 넣어줘」.
--  exec_stats 의 months 각 줄에 room_nights 를 더한다 — 그 달 달력 안의 밤만 센다(입국월이 아니라 묵은 밤의 달).
--  세는 법은 219 와 같다: 배정된 방 = 그날 밤 실제로 쓰인 방 수 · 아직 방이 없는 인원 = 팀마다 2명에 1실.
--  입국·매출이 없는 달이라도 묵은 밤이 있으면 그 달 줄이 생긴다(다른 값은 0).
--  data_audit rn_check 에 짝 하나 추가: 월별 룸나잇의 합 = 전체 룸나잇.
--  방식·멱등·되돌리기는 219 와 같다(함수 본문의 정해진 자리에 끼움 — 이미 있으면 건너뜀, 자리를 못 찾으면 오류).
-- ============================================================================
do $mig$
declare
  src text;
  a1 text := E'  -- ⟪/219⟫\n';
  a2 text := $q$    'months', coalesce((select jsonb_agg(to_jsonb(mj)) from months_j mj),'[]'::jsonb),$q$;
  n1 text := $q$  -- ⟪220⟫ 월별 룸나잇 — 묵은 밤의 달로 나눈다
  rn_m as (
    select ym, sum(rn)::bigint rn from (
      select to_char(x.d,'YYYY-MM') ym, count(distinct (r.facility, r.room_no, x.d)) rn
      from rooms r join rn_days x on r.check_in <= x.d and r.check_out > x.d
      where r.room_no is not null group by 1
      union all
      select to_char(x.d,'YYYY-MM') ym, sum(ceil(greatest(coalesce(b.pax,0) - coalesce(a.n,0), 0) / 2.0))::bigint rn
      from bookings b join rn_days x on b.dep_date <= x.d and b.arr_date > x.d
      left join rn_asgpax a on a.event_seq = b.event_seq and a.d = x.d
      where coalesce(b.status,'') <> '대기' group by 1
    ) q group by ym
  ),
  -- ⟪/219⟫
$q$;
  n2 text := $q$    'months', coalesce((select jsonb_agg(
        coalesce(to_jsonb(mj), jsonb_build_object('ym', rm.ym, 'teams',0,'pax',0,'b2b',0,'onsite',0,'future',0,'cash',0,'card',0,'unset',0))
        || jsonb_build_object('room_nights', coalesce(rm.rn,0)) order by coalesce(mj.ym, rm.ym))
      from months_j mj full join rn_m rm on rm.ym = mj.ym),'[]'::jsonb),   -- ⟪220⟫$q$;
  b1 text := $q$        'count', (case when v_rn_a1 = v_rn_a2 then 0 else 1 end) + (case when v_rn_e1 = v_rn_e2 then 0 else 1 end),$q$;
  b2 text := $q$            || case when v_rn_e1 = v_rn_e2 then ' · 일치' else ' · 불일치' end)));$q$;
  m1 text := $q$        'count', (case when v_rn_a1 = v_rn_a2 then 0 else 1 end) + (case when v_rn_e1 = v_rn_e2 then 0 else 1 end)
                 + (case when coalesce((select sum((mx220->>'room_nights')::bigint) from jsonb_array_elements(v_rn_es->'months') mx220), 0) = v_rn_a1 + v_rn_e1 then 0 else 1 end),   -- ⟪220⟫$q$;
  m2 text := $q$            || case when v_rn_e1 = v_rn_e2 then ' · 일치' else ' · 불일치' end),
          jsonb_build_object('event_seq',0,'detail','이번 달 룸나잇 월별 합 ' || coalesce((select sum((mx220->>'room_nights')::bigint) from jsonb_array_elements(v_rn_es->'months') mx220), 0)
            || ' / 전체 ' || (v_rn_a1 + v_rn_e1)
            || case when coalesce((select sum((mx220->>'room_nights')::bigint) from jsonb_array_elements(v_rn_es->'months') mx220), 0) = v_rn_a1 + v_rn_e1 then ' · 일치' else ' · 불일치' end)));$q$;
begin
  src := pg_get_functiondef('public.exec_stats(date,date)'::regprocedure);
  if position('rn_m as' in src) = 0 then
    if position(a1 in src) = 0 or position(a2 in src) = 0 then raise exception '220: exec_stats 에서 끼울 자리를 찾지 못했다(219 가 먼저 적용돼 있어야 한다)'; end if;
    src := replace(src, a1, n1);
    src := replace(src, a2, n2);
    execute src;
  end if;
  src := pg_get_functiondef('public.data_audit()'::regprocedure);
  if position('mx220' in src) = 0 then
    if position(b1 in src) = 0 or position(b2 in src) = 0 then raise exception '220: data_audit 에서 끼울 자리를 찾지 못했다(219 가 먼저 적용돼 있어야 한다)'; end if;
    src := replace(src, b1, m1);
    src := replace(src, b2, m2);
    execute src;
  end if;
end $mig$;
