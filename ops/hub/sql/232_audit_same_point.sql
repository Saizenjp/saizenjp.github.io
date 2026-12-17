-- ============================================================================
-- 232_audit_same_point.sql — 데이터 검수: 연도 비교 「같은 시점」 검산 짝 (2026-12-17)
--  Min 2026-12-17 「data_audit에 같은 시점 검산 짝도 넣어줘」.
--  경영 통계 [연도 비교]의 「같은 시점」 = 전년 예약 가운데 예약일(reserved_at)이 1년 전 오늘(JST) 이하인 팀(출발일 기준 · 대기 제외).
--  화면은 예약 표를 직접 세므로, 검수가 같은 숫자를 다른 모양으로 두 번 세어 맞는지 본다(CLAUDE.md §3-3):
--   ① 같은 시점 팀 — 한 번에 센 값 / 출발 월마다 센 값의 합
--   ② 그 해 팀 = 같은 시점 + 그 뒤 예약 + 예약일 없음 — 그 합이 경영 통계(exec_stats)의 그 해 팀 수와 같은가(화면의 검산과 같은 기준)
--  보는 해 = 작년·올해(화면이 1년 전 오늘로 다시 세는 해 가운데 데이터가 있는 해). 예약이 한 건도 없는 해는 건너뛴다.
--  어긋나면 1(오류). 계산이 실패하면 1과 함께 그 이유를 한 줄로.
--  data_audit() 본문 끝(⟪/219 rn_check⟫ 뒤)에 블록을 끼운다. ⟪232⟫ 표시가 이미 있으면 건너뛴다(멱등).
--  되돌리기: ⟪232⟫ ~ ⟪/232⟫ 사이를 지우고 다시 만든다.
-- ============================================================================
do $do$
declare d text; a text := E'  -- ⟪/219 rn_check⟫\n  return res;';
  blk text := $q$  -- ⟪/219 rn_check⟫
  -- ⟪232 same_point_check⟫ 연도 비교 「같은 시점」 검산
  declare v_sp_y int; v_sp_cut date; v_sp_a bigint; v_sp_b bigint; v_sp_n bigint; v_sp_m bigint; v_sp_tot bigint; v_sp_bad int := 0; v_sp_s jsonb := '[]'::jsonb;
  begin
    v_sp_cut := (v_today - interval '1 year')::date;
    --  화면은 해마다 「전년」을 이 날짜로 다시 센다. 데이터가 있는 해는 작년·올해 — 둘 다 본다.
    for v_sp_y in select generate_series(extract(year from v_today)::int - 1, extract(year from v_today)::int) loop
      select count(*) filter (where reserved_at <= v_sp_cut), count(*) filter (where reserved_at > v_sp_cut), count(*) filter (where reserved_at is null)
        into v_sp_a, v_sp_b, v_sp_n
        from bookings where status <> '대기' and dep_date between make_date(v_sp_y, 1, 1) and make_date(v_sp_y, 12, 31);
      if v_sp_a + v_sp_b + v_sp_n = 0 then continue; end if;
      select coalesce(sum(c), 0) into v_sp_m from (
        select date_trunc('month', dep_date) as mm, count(*) as c from bookings
         where status <> '대기' and dep_date between make_date(v_sp_y, 1, 1) and make_date(v_sp_y, 12, 31) and reserved_at <= v_sp_cut
         group by 1) s;
      v_sp_tot := coalesce((exec_stats(make_date(v_sp_y, 1, 1), make_date(v_sp_y, 12, 31))->'totals'->>'teams')::bigint, 0);
      if not (v_sp_a = v_sp_m and v_sp_a + v_sp_b + v_sp_n = v_sp_tot) then v_sp_bad := v_sp_bad + 1; end if;
      v_sp_s := v_sp_s || jsonb_build_array(
        jsonb_build_object('event_seq', 0, 'detail', v_sp_y || '년 · ' || v_sp_cut || '까지 예약된 팀 — 한 번에 ' || v_sp_a || ' / 출발 월별 합 ' || v_sp_m
          || case when v_sp_a = v_sp_m then ' · 일치' else ' · 불일치' end),
        jsonb_build_object('event_seq', 0, 'detail', v_sp_y || '년 팀 — 같은 시점 ' || v_sp_a || ' + 그 뒤 ' || v_sp_b || ' + 예약일 없음 ' || v_sp_n || ' = ' || (v_sp_a + v_sp_b + v_sp_n)
          || ' / 경영 통계 ' || v_sp_tot || case when v_sp_a + v_sp_b + v_sp_n = v_sp_tot then ' · 일치' else ' · 불일치' end));
    end loop;
    res := res || jsonb_build_array(jsonb_build_object('key', 'same_point_check', 'sev', 'error', 'count', least(v_sp_bad, 1), 'samples', v_sp_s));
  exception when others then
    res := res || jsonb_build_array(jsonb_build_object('key', 'same_point_check', 'sev', 'error', 'count', 1,
      'samples', jsonb_build_array(jsonb_build_object('event_seq', 0, 'detail', '계산 실패: ' || left(sqlerrm, 200)))));
  end;
  -- ⟪/232⟫
  return res;$q$;
begin
  d := pg_get_functiondef('public.data_audit()'::regprocedure);
  if position('⟪232' in d) > 0 then raise notice '232 이미 적용'; return; end if;
  if position(a in d) = 0 then raise exception '232: 끼울 자리(⟪/219 rn_check⟫ 뒤 return res)를 찾지 못했다'; end if;
  d := replace(d, a, blk);
  execute d;
end $do$;
