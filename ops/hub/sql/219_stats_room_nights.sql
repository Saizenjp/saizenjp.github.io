-- ============================================================================
-- 219_stats_room_nights.sql — 경영 통계: 룸나잇(객실 × 박) + 검산 (2026-12-13)
--  Min 2026-12-13 「룸나잇 통계도 추가할까?」→「경영 통계에 넣자」→「호텔 방배정을 하면 그게 다 방 개수를 구할 수 있는 근거가 되지 않나」.
--  룸나잇 = 그날 밤 팔린 방 수를 기간의 밤마다 더한 값.
--    · 방이 배정된 분 = 그날 밤 실제로 쓰인 방 수(같은 방에 여러 팀·여러 명이 들어가도 1실).  → rn_assigned
--    · 아직 방이 없는 인원(대기 제외) = 팀마다 2명에 1실로 올림.                              → rn_est
--    · room_nights = 둘의 합. 배정이 끝난 달은 거의 전부가 실제 방 수, 앞으로 올 달은 환산이 많다.
--  기존 숫자(가동률·매출 등)는 건드리지 않는다 — exec_stats 의 occupancy 에 항목만 더한다.
--  data_audit 에 rn_check 를 더한다(§3-3 「숫자는 두 번 계산한다」): 경영 통계 값(기간을 한꺼번에 펼쳐 셈) vs 날짜를 하루씩 돌며 다시 센 값.
--  방식: 지금 함수 본문을 읽어 정해진 자리에 끼워 넣는다(멱등 — 이미 들어가 있으면 건너뛰고, 자리를 못 찾으면 오류로 멈춘다).
--  되돌리기: 끼운 블록(⟪219⟫ 표시 사이)을 지우고 다시 만들면 된다. 화면은 항목이 없으면 룸나잇 칸을 그리지 않는다.
-- ============================================================================
do $mig$
declare
  src text;
  a1 text := $q$  cap as ( select facility, coalesce(sum(capacity),0) cap from room_inventory where active group by facility ),$q$;
  a2 text := $q$        'assigned', (select coalesce(sum(bn),0) from occ_room),$q$;
  a3 text := E'  -- ⟪/204⟫\n  return res;';
  n1 text := $q$  -- ⟪219⟫ 룸나잇: 배정된 방(실제 방 수) + 아직 방이 없는 인원(2명에 1실)
  rn_days as ( select d::date d from generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') d ),
  rn_asg as (
    select r.facility, count(distinct (r.room_no, x.d)) rn
    from rooms r join rn_days x on r.check_in <= x.d and r.check_out > x.d
    where r.room_no is not null group by r.facility
  ),
  rn_asgpax as (
    select r.event_seq, x.d, sum(coalesce(r.assigned_pax,1)) n
    from rooms r join rn_days x on r.check_in <= x.d and r.check_out > x.d group by 1, 2
  ),
  rn_est as (
    select coalesce(nullif(g.accom,''),'(미지정)') accom,
      sum(ceil(greatest(coalesce(b.pax,0) - coalesce(a.n,0), 0) / 2.0))::bigint rn
    from bookings b join rn_days x on b.dep_date <= x.d and b.arr_date > x.d
    left join guests g on g.event_seq = b.event_seq
    left join rn_asgpax a on a.event_seq = b.event_seq and a.d = x.d
    where coalesce(b.status,'') <> '대기'
    group by 1
  ),
  -- ⟪/219⟫
$q$;
  n2 text := $q$
        'room_nights', (select coalesce(sum(rn),0) from rn_asg) + (select coalesce(sum(rn),0) from rn_est),   -- ⟪219⟫
        'rn_assigned', (select coalesce(sum(rn),0) from rn_asg),
        'rn_est', (select coalesce(sum(rn),0) from rn_est),
        'rooms_avail', (select count(*) from room_inventory where active) * v_days,
        'rn_by_accom', coalesce((select jsonb_agg(z) from (
            select coalesce(a.facility, e.accom) accom, coalesce(a.rn,0) assigned, coalesce(e.rn,0) est, coalesce(a.rn,0) + coalesce(e.rn,0) total
            from rn_asg a full join rn_est e on e.accom = a.facility order by 4 desc) z),'[]'::jsonb),$q$;
  n3 text := $q$
  -- ⟪219 rn_check⟫ 경영 통계 룸나잇 검산 — exec_stats 이번 달 값(기간을 한꺼번에 펼쳐 셈) vs 날짜를 하루씩 돌며 다시 센 값
  declare
    v_rn_es jsonb; v_rn_err text; v_rn_d date; v_rn_x bigint;
    v_rn_a1 bigint; v_rn_e1 bigint; v_rn_a2 bigint := 0; v_rn_e2 bigint := 0;
  begin
    begin
      v_rn_es := exec_stats(v_mf, v_today);
    exception when others then
      v_rn_err := sqlerrm;
    end;
    v_rn_d := v_mf;
    while v_rn_d <= v_today loop
      select count(*) into v_rn_x from (
        select distinct rx219.facility, rx219.room_no from rooms rx219
         where rx219.room_no is not null and v_rn_d >= rx219.check_in and v_rn_d < rx219.check_out) q219;
      v_rn_a2 := v_rn_a2 + v_rn_x;
      select coalesce(sum(ceil(greatest(coalesce(bx219.pax,0) - coalesce((
               select sum(coalesce(ry219.assigned_pax,1)) from rooms ry219
                where ry219.event_seq = bx219.event_seq and v_rn_d >= ry219.check_in and v_rn_d < ry219.check_out), 0), 0) / 2.0)), 0)::bigint
        into v_rn_x
        from bookings bx219
       where coalesce(bx219.status,'') <> '대기' and v_rn_d >= bx219.dep_date and v_rn_d < bx219.arr_date;
      v_rn_e2 := v_rn_e2 + v_rn_x;
      v_rn_d := v_rn_d + 1;
    end loop;
    if v_rn_err is not null then
      res := res || jsonb_build_object('key','rn_check','sev','error','count',1,
        'samples', jsonb_build_array(jsonb_build_object('event_seq',0,'detail','경영 통계(exec_stats) 호출 실패: ' || v_rn_err)));
    else
      v_rn_a1 := coalesce((v_rn_es->'occupancy'->>'rn_assigned')::bigint, -1);
      v_rn_e1 := coalesce((v_rn_es->'occupancy'->>'rn_est')::bigint, -1);
      res := res || jsonb_build_object('key','rn_check','sev','error',
        'count', (case when v_rn_a1 = v_rn_a2 then 0 else 1 end) + (case when v_rn_e1 = v_rn_e2 then 0 else 1 end),
        'samples', jsonb_build_array(
          jsonb_build_object('event_seq',0,'detail','이번 달 룸나잇(배정된 방) — 경영 통계 ' || v_rn_a1 || ' / 날짜별 재계산 ' || v_rn_a2
            || case when v_rn_a1 = v_rn_a2 then ' · 일치' else ' · 불일치' end),
          jsonb_build_object('event_seq',0,'detail','이번 달 룸나잇(방 없는 인원 환산) — 경영 통계 ' || v_rn_e1 || ' / 날짜별 재계산 ' || v_rn_e2
            || case when v_rn_e1 = v_rn_e2 then ' · 일치' else ' · 불일치' end)));
    end if;
  end;
  -- ⟪/219 rn_check⟫
  return res;$q$;
begin
  -- ① exec_stats
  src := pg_get_functiondef('public.exec_stats(date,date)'::regprocedure);
  if position('rn_assigned' in src) = 0 then
    if position(a1 in src) = 0 or position(a2 in src) = 0 then raise exception '219: exec_stats 에서 끼울 자리를 찾지 못했다'; end if;
    src := replace(src, a1, n1 || a1);
    src := replace(src, a2, a2 || n2);
    execute src;
  end if;
  -- ② data_audit
  src := pg_get_functiondef('public.data_audit()'::regprocedure);
  if position('rn_check' in src) = 0 then
    if position(a3 in src) = 0 then raise exception '219: data_audit 에서 끼울 자리를 찾지 못했다'; end if;
    src := replace(src, a3, E'  -- ⟪/204⟫' || n3);
    execute src;
  end if;
end $mig$;
