-- ============================================================================
-- 204_audit_inhouse_noroom.sql — 데이터 검수에 「재실 중인데 객실 배정이 없는 팀」 추가 (2026-12-03)
--
--  Min 2026-12-03 「권장안대로 진행해」(11월 검수 결정 대기 — 재실 중인데 객실 배정이 없는 팀을 검수 항목으로, 야마나미·시즈·쿠주만).
--  기준: 오늘(JST) 밤 묵는 팀(dep_date <= 오늘 < arr_date) · 대기 예약 제외 · 예약 숙소(guests.accom)가 야마나미리조트·시즈노야도 료칸·쿠주힐즈
--        · 그 팀의 rooms 행 중 오늘 밤에 걸친 것(check_in <= 오늘 < check_out)이 하나도 없다.
--        간지호텔은 이 시스템에서 객실을 배정하지 않아 뺀다. 콤보 팀은 어느 시설이든 오늘 밤 방이 있으면 통과.
--  방법: data_audit() 끝의 「return res;」 앞에 블록을 넣어 다시 만든다(160 과 같은 방식). 이미 있으면 아무것도 하지 않는다.
--  검산(§3-3): 적용 전 NOT EXISTS 꼴과 LEFT JOIN·GROUP BY 꼴이 같은 수(2026-12-03 0 · 0, 재실 12팀).
--  되돌리기: 「-- ⟪204⟫」~「-- ⟪/204⟫」 블록을 잘라 다시 만든다. 00_VERIFY 204.
-- ============================================================================

do $do$
declare d text; blk text;
begin
  if to_regprocedure('public.data_audit()') is null then raise notice '204: data_audit() 없음 — 건너뜀'; return; end if;
  d := pg_get_functiondef('public.data_audit()'::regprocedure);
  if position('inhouse_noroom' in d) > 0 then raise notice '204: inhouse_noroom 이미 있음'; return; end if;
  if (length(d) - length(replace(d, E'  return res;\nend $function$', ''))) / length(E'  return res;\nend $function$') <> 1 then
    raise exception '204: 함수 끝 표지가 하나가 아니다 — 본문을 먼저 확인';
  end if;
  blk := $blk$
  -- ⟪204⟫ 재실 중인데 오늘 밤 객실 배정이 없는 팀(야마나미·시즈·쿠주, 대기 제외)
  res := res || jsonb_build_object(
    'key','inhouse_noroom','sev','warn',
    'count',(select count(*) from bookings b join guests g on g.event_seq=b.event_seq
              where b.status is distinct from '대기' and g.accom in ('야마나미리조트','시즈노야도 료칸','쿠주힐즈')
                and b.dep_date <= v_today and b.arr_date > v_today
                and not exists (select 1 from rooms r where r.event_seq=b.event_seq and r.check_in <= v_today and r.check_out > v_today)),
    'samples',(select coalesce(jsonb_agg(jsonb_build_object('event_seq',event_seq,'detail',detail)),'[]'::jsonb) from (
        select b.event_seq, (to_char(b.dep_date,'MM/DD')||'~'||to_char(b.arr_date,'MM/DD')||' '||coalesce(b.rep_name,'')||' '||coalesce(b.pax,0)||'명 '||coalesce(g.accom,'')) as detail
        from bookings b join guests g on g.event_seq=b.event_seq
        where b.status is distinct from '대기' and g.accom in ('야마나미리조트','시즈노야도 료칸','쿠주힐즈')
          and b.dep_date <= v_today and b.arr_date > v_today
          and not exists (select 1 from rooms r where r.event_seq=b.event_seq and r.check_in <= v_today and r.check_out > v_today)
        order by b.dep_date, b.event_seq limit 10) s)
  );
  -- ⟪/204⟫
$blk$;
  d := replace(d, E'  return res;\nend $function$', blk || E'  return res;\nend $function$');
  execute d;
end $do$;

-- 확인
-- select r->>'count' from jsonb_array_elements(to_jsonb(public.data_audit())) r where r->>'key'='inhouse_noroom';   -- admin 으로
