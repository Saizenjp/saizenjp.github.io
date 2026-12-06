-- ============================================================================
--  200_b2b_2027_dinner_date.sql — 2027 B2B 전액 단가(SQL 쪽) · 석식 별주 매출일 = 제공일
--  상태: 적용 완료(2026-12-01, MCP · Min 승인 「응」) — 롤백 드라이런 3회: 2026-12 B2B 참고 적용 전후 같음 · 모의 2027-01 4팀 숙박비 390,000(=기대) · exec_stats 숙소별 합 = settle_report 합 · 모의 별주 청구일 = 석식일 18:00 · 00_VERIFY 200
-- ----------------------------------------------------------------------------
--  Min 2026-12-01 「2027년 예약부터는 시즈노야도·쿠쥬 프라이빗 타운 2군데는 메리트투어에 1인1박 1,000엔을 주지 않고 지상비 전액·송영비 전액을
--                  사이젠으로 송금 · 입국일 기준 · 프라이빗 타운 전액 15,000 · 송영 6,000 그대로 · 시즈 본관 17,000 / 별채 19,000 · 2026년은 그대로」
--  ① settle_report(월보·연보의 B2B 참고) · exec_stats(경영 통계)의 단가식에 2027 입국 분기를 넣는다 — 화면 SZCore.accomRate 와 같은 식
--     (입국 2027-01-01~: 쿠주 15,000 · 시즈 별채(bookings.room_type 「별채/別棟/離れ」) 19,000 · 시즈 그 밖 17,000 · 나머지·2026 은 종전).
--     함수 본문은 DB 의 현재 정의를 읽어 그 CASE 머리만 바꾼다(다른 부분은 손대지 않는다) — 이미 바뀌었으면 건너뜀(멱등).
--  ② 석식 별주(추가·업그레이드)의 청구 날짜 = 석식 날짜 18:00(JST) — 입력한 날이 아니라 제공한 날의 일보에 잡힌다(결정 대기 → Min 「권장대로」).
--     이미 있는 청구 줄은 옮기지 않는다(그 별주를 다시 고칠 때만 그 줄이 제공일로 맞춰진다 — 175 의 연동 규칙).
-- ============================================================================

do $b2b$
declare f text; src text; old text := 'case when g.accom ilike ''%쿠주%''';
  neu text := 'case when b.dep_date >= date ''2027-01-01'' and (g.accom ilike ''%쿠주%'' or g.accom ilike ''%久住%'' or g.accom ilike ''%구주%'') then 15000'
           || ' when b.dep_date >= date ''2027-01-01'' and (g.accom ilike ''%시즈%'' or g.accom ilike ''%료칸%'') then (case when coalesce(b.room_type, '''') ~ ''별채|別棟|離れ'' then 19000 else 17000 end)'
           || ' when g.accom ilike ''%쿠주%''';
begin
  foreach f in array array['public.settle_report(date,date)', 'public.exec_stats(date,date)'] loop
    src := pg_get_functiondef(f::regprocedure);
    if position('then 15000' in src) > 0 or position('b2b_lodge(' in src) > 0 then continue; end if;   -- 이미 적용(202 가 단가식을 b2b_lodge 호출로 바꾼 뒤에도 건너뛴다)
    if (length(src) - length(replace(src, old, ''))) / length(old) <> 1 then
      raise exception '200: % 의 단가식(case when g.accom ilike ''%%쿠주%%'')이 정확히 한 곳이 아니다', f;
    end if;
    execute replace(src, old, neu);
  end loop;
end $b2b$;

do $dn$
declare src text; old text := 'r.qty, r.price, null, null,'; neu text := 'r.qty, r.price, null, ((r.order_date + time ''18:00'') at time zone ''Asia/Tokyo''),';
begin
  src := pg_get_functiondef('public.dinner_addon_sync_charge()'::regprocedure);
  if position('time ''18:00''' in src) > 0 then return; end if;
  if (length(src) - length(replace(src, old, ''))) / length(old) <> 1 then raise exception '200: dinner_addon_sync_charge 의 charge_link_sync 인자가 예상과 다르다'; end if;
  execute replace(src, old, neu);
end $dn$;

do $post$
begin
  if position('then 15000' in pg_get_functiondef('public.settle_report(date,date)'::regprocedure)) = 0 and position('b2b_lodge(' in pg_get_functiondef('public.settle_report(date,date)'::regprocedure)) = 0 then raise exception '200: settle_report 미반영'; end if;
  if position('then 15000' in pg_get_functiondef('public.exec_stats(date,date)'::regprocedure)) = 0 and position('b2b_lodge(' in pg_get_functiondef('public.exec_stats(date,date)'::regprocedure)) = 0 then raise exception '200: exec_stats 미반영'; end if;
  if position('time ''18:00''' in pg_get_functiondef('public.dinner_addon_sync_charge()'::regprocedure)) = 0 then raise exception '200: 석식 별주 날짜 미반영'; end if;
end $post$;
