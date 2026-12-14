-- ============================================================================
-- 222_stats_room_nights_fast.sql — 경영 통계 룸나잇: 같은 값을 빠르게 (2026-12-14)
--  12-14 검수: 219·220 의 룸나잇 계산이 rooms·bookings 표 전체를 기간의 날짜 수만큼 곱해 훑었다(기간과 겹치는 줄을 먼저 거르지 않음).
--  운영 DB 에서 한 달 조회 약 1초 · 1년 조회 약 3.6초 · 데이터 검수 약 5.4초 — 로그인 계정의 문장 제한 시간에 가까웠다.
--  고침: 기간과 겹치는 배정·예약만 고른 뒤, 그 줄이 묵는 밤만 펼친다(줄 × 그 줄의 밤 수). 펼친 결과를 한 번 만들어 합계·숙소별·월별이 같이 쓴다.
--  **숫자는 바뀌지 않는다** — 세는 법(배정된 방 = 방·밤 단위로 한 번 · 방 없는 인원 = 팀·밤마다 2명에 1실 · 대기 제외)은 219·220 과 같다.
--  방식·멱등: 함수 본문의 ⟪219⟫ ~ ⟪/219⟫ 사이(220 이 끼운 rn_m 포함)를 통째로 바꾼다. 이미 바뀌어 있으면 건너뛰고, 자리를 못 찾으면 오류.
-- ============================================================================
do $mig$
declare
  src text; i int; j int;
  s0 text := '  -- ⟪219⟫ 룸나잇';
  s1 text := E'  -- ⟪/219⟫\n';
  nb text := $q$  -- ⟪219⟫ 룸나잇: 배정된 방(실제 방 수) + 아직 방이 없는 인원(2명에 1실) · ⟪222⟫ 기간과 겹치는 줄만 그 줄의 밤으로 펼친다
  rn_rd as materialized (   -- 배정 줄 × 그 줄이 기간 안에서 묵는 밤
    select r.event_seq, r.facility, r.room_no, coalesce(r.assigned_pax,1) ap, gs::date d
    from rooms r
    cross join lateral generate_series(greatest(r.check_in, p_from)::timestamp, (least(r.check_out, p_to + 1) - 1)::timestamp, interval '1 day') gs
    where r.check_in <= p_to and r.check_out > p_from
  ),
  rn_asg as (
    select facility, count(distinct (room_no, d)) rn from rn_rd where room_no is not null group by facility
  ),
  rn_asgpax as materialized (
    select event_seq, d, sum(ap) n from rn_rd group by 1, 2
  ),
  rn_bd as materialized (   -- 예약(대기 제외) × 그 팀이 기간 안에서 묵는 밤 — 그 밤에 아직 방이 없는 인원을 2명에 1실로
    select coalesce(nullif(g.accom,''),'(미지정)') accom, x.d,
      ceil(greatest(coalesce(b.pax,0) - coalesce(a.n,0), 0) / 2.0)::bigint rn
    from bookings b
    cross join lateral (select gs::date d from generate_series(greatest(b.dep_date, p_from)::timestamp, (least(b.arr_date, p_to + 1) - 1)::timestamp, interval '1 day') gs) x
    left join guests g on g.event_seq = b.event_seq
    left join rn_asgpax a on a.event_seq = b.event_seq and a.d = x.d
    where b.dep_date <= p_to and b.arr_date > p_from and coalesce(b.status,'') <> '대기'
  ),
  rn_est as (
    select accom, sum(rn)::bigint rn from rn_bd group by 1
  ),
  -- ⟪220⟫ 월별 룸나잇 — 묵은 밤의 달로 나눈다
  rn_m as (
    select ym, sum(rn)::bigint rn from (
      select to_char(d,'YYYY-MM') ym, count(distinct (facility, room_no, d)) rn from rn_rd where room_no is not null group by 1
      union all
      select to_char(d,'YYYY-MM') ym, sum(rn)::bigint rn from rn_bd group by 1
    ) q group by ym
  ),
  -- ⟪/219⟫
$q$;
begin
  src := pg_get_functiondef('public.exec_stats(date,date)'::regprocedure);
  if position('rn_rd as' in src) = 0 then
    i := position(s0 in src); j := position(s1 in src);
    if i = 0 or j = 0 or j < i or position('rn_m as' in src) = 0 then raise exception '222: exec_stats 에서 바꿀 자리를 찾지 못했다(219·220 이 먼저 적용돼 있어야 한다)'; end if;
    src := substr(src, 1, i - 1) || nb || substr(src, j + length(s1));
    execute src;
  end if;
end $mig$;
