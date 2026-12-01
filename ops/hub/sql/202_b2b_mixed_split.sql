-- ============================================================================
--  202_b2b_mixed_split.sql — B2B 숙박비: 시즈노야도 별채·본관 혼합 · 복합 상품 시설별 박수(2027 입국)
--  상태: 적용 완료(2026-12-01, MCP · Min 승인 「적용해」) — 적용 뒤 2026-08~2027-12 B2B 참고가 드라이런 값과 같음 · settle_report = exec_stats 매달 같음 · 00_VERIFY 202 ✅
-- ----------------------------------------------------------------------------
--  Min 2026-12-01 결정
--   ① 2027 입국 시즈노야도 룸타입에 별채·본관이 같이 적힌 팀(개인별 룸타입은 파일에 없다) = 절반씩 → 1인 평균 18,000
--   ② 복합 상품(상품명에 「+」)은 엠클릭 「현지 비고」에 「야마나미 10박, 시즈노야도 3박, 야마나미 15박」처럼 적는다.
--      그 박수의 합이 체류 박수(귀국일−입국일)와 같을 때만 시설별 단가로 나눠 계산한다(다르면 팀 단가 그대로).
--   2026 이전 입국은 지금 그대로(나눔 없음).
--  화면 SZCore.accomRate · b2bSegments · b2bFees 와 같은 식 — 고치면 둘 다.
--  ③ b2b_rate · b2b_lodge 를 만들고, settle_report(월보 B2B 참고) · exec_stats(경영 통계)의 단가식을 b2b_lodge 로 바꾼다.
--  멱등(이미 바뀌었으면 건너뜀).
-- ============================================================================

create or replace function public.b2b_rate(p_accom text, p_dep date, p_room_type text)
returns integer language sql immutable set search_path = public as $fn$
  select case
    when p_dep >= date '2027-01-01' and (p_accom ilike '%쿠주%' or p_accom ilike '%久住%' or p_accom ilike '%구주%') then 15000
    when p_dep >= date '2027-01-01' and (p_accom ilike '%시즈%' or p_accom ilike '%료칸%') then
      (case when coalesce(p_room_type, '') ~ '별채|別棟|離れ'
            then (case when coalesce(p_room_type, '') ~ '본관|本館' then 18000 else 19000 end)
            else 17000 end)
    when p_accom ilike '%쿠주%' or p_accom ilike '%久住%' or p_accom ilike '%구주%' then 14000
    when p_accom ilike '%간지%' then 16000
    when p_accom ilike '%시즈%' or p_accom ilike '%료칸%' then 16000
    when p_accom is null or p_accom = '' then 0
    else 14000 end
$fn$;

create or replace function public.b2b_lodge(p_px numeric, p_nights integer, p_accom text, p_room_type text, p_remark text, p_dep date)
returns numeric language sql immutable set search_path = public as $fn$
  with s as (
    select m[1] as k, m[2]::int as n
    from regexp_matches(case when p_dep >= date '2027-01-01' then coalesce(p_remark, '') else '' end,
           '(야마나미|やまなみ|山並|시즈노야도|시즈|志津|료칸|쿠주|쿠쥬|구주|久住|간지|ガンジー|돔하우스|소보|아소)[^0-9,，、/]*([0-9]+)\s*(박|泊)', 'g') m
  ), a as (select count(*) as c, coalesce(sum(n), 0) as tot from s)
  select case
    when (select c from a) > 0 and (select tot from a) = coalesce(p_nights, 0) then
      (select sum(coalesce(p_px, 0) * s.n * public.b2b_rate(
                case when s.k ~ '쿠주|쿠쥬|구주|久住' then '쿠주힐즈'
                     when s.k ~ '시즈|志津|료칸' then '시즈노야도 료칸'
                     when s.k ~ '간지|ガンジー' then '간지호텔'
                     else '야마나미리조트' end, p_dep, p_room_type)) from s)
    else coalesce(p_px, 0) * coalesce(p_nights, 0) * public.b2b_rate(p_accom, p_dep, p_room_type) end
$fn$;
revoke all on function public.b2b_rate(text, date, text) from public, anon;
revoke all on function public.b2b_lodge(numeric, integer, text, text, text, date) from public, anon;
grant execute on function public.b2b_rate(text, date, text) to authenticated;
grant execute on function public.b2b_lodge(numeric, integer, text, text, text, date) to authenticated;

-- settle_report · exec_stats 의 단가식(case … end as rate)을 b2b_lodge 로 — 본문에서 그 한 곳만 바꾼다
do $p$
declare f text; src text; st int; en int; blk text; neu text; old2 text; new2 text;
  head text := 'case when b.dep_date >= date ''2027-01-01'' and (g.accom ilike';
begin
  foreach f in array array['public.settle_report(date,date)', 'public.exec_stats(date,date)'] loop
    src := pg_get_functiondef(f::regprocedure);
    if position('b2b_lodge(' in src) > 0 then continue; end if;   -- 이미 적용
    if (length(src) - length(replace(src, head, ''))) / length(head) <> 1 then
      raise exception '202: % 의 단가식 시작이 정확히 한 곳이 아니다', f;
    end if;
    st := position(head in src);
    en := strpos(substr(src, st), 'end as rate');
    if en = 0 then raise exception '202: % 의 단가식 끝(end as rate)을 못 찾았다', f; end if;
    blk := substr(src, st, en - 1 + length('end as rate'));
    if f = 'public.settle_report(date,date)' then
      neu := 'public.b2b_lodge(greatest(coalesce(b.pax,0), (select count(*) from passengers p where p.event_seq = b.event_seq)), greatest(b.arr_date - b.dep_date, 0), g.accom, b.room_type, b.remark_local, b.dep_date) as lodge0';
      old2 := 'coalesce(sum(px*nights*rate),0) as lodge'; new2 := 'coalesce(sum(lodge0),0) as lodge';
    else
      neu := 'public.b2b_lodge(coalesce(b.pax,0), greatest((b.arr_date - b.dep_date), 0), g.accom, b.room_type, b.remark_local, b.dep_date) as lodge0';
      old2 := '(pax*nights*rate) as lodge'; new2 := 'lodge0 as lodge';
    end if;
    if (length(src) - length(replace(src, old2, ''))) / length(old2) <> 1 then
      raise exception '202: % 의 숙박비 식(%)이 정확히 한 곳이 아니다', f, old2;
    end if;
    src := replace(replace(src, blk, neu), old2, new2);
    execute src;
  end loop;
end $p$;

do $post$
begin
  if position('b2b_lodge(' in pg_get_functiondef('public.settle_report(date,date)'::regprocedure)) = 0 then raise exception '202: settle_report 미반영'; end if;
  if position('b2b_lodge(' in pg_get_functiondef('public.exec_stats(date,date)'::regprocedure)) = 0 then raise exception '202: exec_stats 미반영'; end if;
  if public.b2b_lodge(2, 28, '시즈노야도 료칸', '별채(개인온천O),트윈', '야마나미 10박, 시즈노야도 3박, 야마나미 15박', date '2027-07-28') <> 2 * (25 * 14000 + 3 * 19000) then raise exception '202: 비고 나눔 계산이 화면과 다르다'; end if;
  if public.b2b_rate('시즈노야도 료칸', date '2027-04-04', '별채(개인온천O),본관(개인온천X)') <> 18000 then raise exception '202: 혼합 단가'; end if;
  if public.b2b_lodge(2, 28, '시즈노야도 료칸', '별채', '야마나미 25박, 시즈노야도 3박', date '2026-12-31') <> 2 * 28 * 16000 then raise exception '202: 2026 은 나누지 않아야 한다'; end if;
end $post$;

notify pgrst, 'reload schema';
