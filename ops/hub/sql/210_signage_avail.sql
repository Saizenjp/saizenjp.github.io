-- ============================================================================
-- 210_signage_avail.sql — 안내 모니터 「예약 문의 가능 현황」 (2026-12-08)
--  Min 2026-12-08 「현지 모니터 화면에 실시간 예약 가능 현황표를 만들어서 현지에서도 회원들이 확인하고
--                  메리트투어로 연락할 수 있는 구조」
--                 「손님들이 더 간편하게 … 몇박 몇일 언제 출발 가능 몇명 예약 가능 이런 식으로」「마감은 안적어줘도 돼」
--  ① signage_avail(p_key, p_months) — 로그인 없는 TV 가 부르는 RPC(다른 signage_* 와 같은 문: _signage_gate).
--     내보내는 것 = 숙소 줄마다 **갈 수 있는 출발일**(날짜 · 박 수 · 가능 인원, 가까운 순 6개)뿐이다. 팀·이름·금액은 없고,
--     인원은 8명에서 끊는다(plus=true 면 「8명 이상」) — 보유 객실 규모가 그대로 드러나지 않게.
--       출발 패턴 = 2027 예약 등록 자료의 주력 상품(2026-12-09 집계, Min 「7박은 야마나미도 넣어 · 등록 데이터로 주력 상품을 확인해」):
--         3박 = 목요일 출발 · 4박 = 일요일 출발 · 7박 = 야마나미 호텔동은 수요일 출발, 그 밖의 숙소·구역은 목요일 출발.
--       가능 인원 = 그 체류의 모든 밤 가운데 가장 적은 잔여 객실 × 한 방 인원(소보 테라스 4 · 아소 프레스티지 8 · 그 밖 2).
--       하룻밤이라도 잔여가 없거나 운영이 없는 밤(묵는 예약이 어느 숙소에도 없다 = 휴장기)이 끼면 그 출발일은 내보내지 않는다.
--     잔여 = 활성 객실 − (배정됐거나 폐쇄된 객실) − 아직 방을 못 받은 인원의 필요실(예약별 2인 1실 올림)
--       · 야마나미 호텔동(Min 2026-12-09 「엠클릭 블록 수와 동일하게 72개로」): 디럭스·스탠다드 트윈만 센다 — 싱글(1인실)·컴팩트 트윈(별도 상품)은 뺀다.
--         보유 = least(그 객실 수, signage_texts.avail_hotel_cap 의 숫자 = 72). 블록을 바꾸면 공지 보드에서 숫자만 고친다.
--       · 대기·견적 예약도 필요실로 센다 — 손님에게 갈 수 있다고 잘못 보이는 쪽을 피한다(현장 집계와 다른 점).
--       · 야마나미는 구역 줄(호텔동·돔스테이·소보 테라스·히노키 스테이·아소 프레스티지). 방 없는 팀의 구역은
--         상품명으로 가른다(SZCore.saleTypeFromProduct 와 같은 낱말).
--     기간 = 오늘부터 7일 뒤 출발부터, 묵는 예약이 하나라도 있는 달 p_months 개의 끝까지(휴장 달은 건너뛴다). 최대 6.
--     asof = 마지막 예약 파일 등록 시각 · stale = 그 뒤 3일이 지났다(화면은 목록을 내리고 안내만 띄운다).
--  ② signage_texts 에 연락 문구(avail_contact)·QR 주소(avail_qr) 자리 — 공지 보드에서 채운다.
--  anon 실행 가능 security definer +1 (00_VERIFY 210).
--  멱등. 되돌리기: drop function public.signage_avail(text, int), public._signage_avail_core(int);
-- ============================================================================

insert into public.signage_texts(key, ko, ja) values
  ('avail_contact', E'예약 문의는 메리트투어로 연락해 주세요', E'ご予約のお問い合わせはメリットツアーまでご連絡ください'),
  ('avail_qr', '', ''),
  ('avail_hotel_cap', '72', '')
on conflict (key) do nothing;

create or replace function public._signage_avail_core(p_months int default 3)
returns jsonb
language sql
security definer
set search_path = public
stable
as $fn$
with t as (select (now() at time zone 'Asia/Tokyo')::date as today),
mcand as (   -- 이번 달부터 12달 가운데 묵는 예약이 있는 달
  select (m + interval '1 month' - interval '1 day')::date as m2
    from t, generate_series(date_trunc('month', t.today), date_trunc('month', t.today) + interval '11 month', interval '1 month') m
   where exists(select 1 from bookings b where b.dep_date <= (m + interval '1 month' - interval '1 day')::date and b.arr_date > greatest(m::date, t.today))
),
lim as (select coalesce(max(m2), (select today from t)) as last_dep
          from (select m2 from mcand order by m2 limit least(greatest(coalesce(p_months, 3), 1), 6)) x),
d as (select g::date as d from t, lim, generate_series(t.today + 1, lim.last_dep + 7, interval '1 day') g),   -- 마지막 출발일의 7박까지
inv as (
  select i.id,
         case when i.facility <> '야마나미리조트' then i.facility
              when i.zone = '돔하우스' then 'dome'
              when i.zone = '소보별장' and (i.room_type = '4인실' or i.room_no ~ '5호') then 'sobo'
              when i.zone = '소보별장' then 'hinoki'
              when i.zone = '아소별장' then 'aso'
              else 'hotel' end as grp
    from room_inventory i where i.active is not false
     and not (i.facility = '야마나미리조트' and coalesce(i.zone, '') not in ('돔하우스', '소보별장', '아소별장') and i.room_type in ('싱글', '컴팩트트윈'))   -- 호텔동 = 디럭스·트윈만(싱글 = 1인실 · 컴팩트 = 별도 상품)
),
cap as (select grp, case when grp = 'hotel' then least(count(*)::int, coalesce((select nullif(regexp_replace(t.ko, '\D', '', 'g'), '')::int from signage_texts t where t.key = 'avail_hotel_cap'), count(*)::int)) else count(*)::int end as cap, case grp when 'sobo' then 4 when 'aso' then 8 else 2 end as per from inv group by 1),
busy as (   -- 배정됐거나 폐쇄된 객실(한 방은 한 번)
  select d.d, inv.grp, count(*)::int as n
    from d join inv on true
   where exists(select 1 from rooms r where r.inventory_id = inv.id and r.check_in <= d.d and r.check_out > d.d)
      or exists(select 1 from room_closures c where c.inventory_id = inv.id and c.from_date <= d.d and c.to_date >= d.d)
   group by 1, 2
),
bk as (   /* 대기 포함: 손님 화면에서는 대기·견적도 자리를 차지하는 것으로 센다 */
  select b.event_seq, coalesce(b.pax, 0) as pax, b.dep_date, b.arr_date,
         case when g.accom <> '야마나미리조트' then g.accom
              when b.product_name ~ '현지\s*예약' or b.product_name ~ '소형\s*트윈' then 'hotel'
              when b.product_name ~ '돔\s*하우스|돔\s*스테이|ドーム|여행사' then 'dome'
              when b.product_name ~ '소보\s*테라스' then 'sobo'
              when b.product_name ~* '히노키|ヒノキ|hinoki|소보\s*별장' then 'hinoki'
              when b.product_name ~ '아소\s*프레스티지|아소\s*별장' then 'aso'
              else 'hotel' end as grp
    from bookings b join guests g on g.event_seq = b.event_seq
   where coalesce(g.accom, '') <> ''
     and b.arr_date > (select today from t) and b.dep_date <= (select last_dep + 7 from lim)
),
stay as (select d.d, bk.event_seq, bk.grp, bk.pax from d join bk on bk.dep_date <= d.d and bk.arr_date > d.d),
una as (   -- 그날 밤 방이 없는 인원 → 필요실
  select s.d, s.grp,
         sum(ceil(greatest(0, s.pax - (select count(distinct r.member_id) from rooms r
                                        where r.event_seq = s.event_seq and r.member_id is not null
                                          and r.check_in <= s.d and r.check_out > s.d)) / 2.0))::int as n
    from stay s group by 1, 2
),
opend as (select distinct s.d from stay s),   -- 묵는 예약이 하나라도 있는 밤 = 운영하는 밤
free as (   -- 숙소 줄 × 밤 잔여 객실(운영 없는 밤 = 0)
  select cap.grp, cap.per, d.d,
         case when o.d is null then 0 else greatest(0, cap.cap - coalesce(busy.n, 0) - coalesce(una.n, 0)) end as n
    from cap cross join d
    left join opend o on o.d = d.d
    left join busy on busy.grp = cap.grp and busy.d = d.d
    left join una  on una.grp  = cap.grp and una.d  = d.d
),
pat(n, dow, only_grp, not_grp) as (values (3, 4, null, null), (4, 0, null, null), (7, 3, 'hotel', null), (7, 4, null, 'hotel')),   -- 3박 목 · 4박 일 · 7박 = 호텔동 수 / 그 밖 목
dep as (   -- 출발일 후보마다 체류 밤 전체의 최소 잔여
  select f.grp, f.per, f.d, p.n as nights,
         (select min(x.n) from free x where x.grp = f.grp and x.d >= f.d and x.d < f.d + p.n) as minfree,
         (select count(*) from free x where x.grp = f.grp and x.d >= f.d and x.d < f.d + p.n) as have
    from free f join pat p on extract(dow from f.d)::int = p.dow and (p.only_grp is null or p.only_grp = f.grp) and (p.not_grp is null or p.not_grp <> f.grp)
   where f.d <= (select last_dep from lim) and f.d >= (select today + 7 from t)   -- 출발까지 7일은 있어야 예약을 받을 수 있다
),
ok as (
  select grp, d, nights, least(minfree * per, 8) as p, (minfree * per > 8) as plus,
         row_number() over (partition by grp order by d, nights) as rn
    from dep where have = nights and minfree > 0
),
ord(grp, o) as (values ('hotel', 1), ('dome', 2), ('sobo', 3), ('hinoki', 4), ('aso', 5), ('쿠주힐즈', 6), ('간지호텔', 7), ('시즈노야도 료칸', 8))
select jsonb_build_object(
  'ok', true,
  'today', (select today from t),
  'asof', (select max(uploaded_at) from import_log),
  'stale', coalesce((select max(uploaded_at) from import_log) < now() - interval '3 days', true),
  'rows', (select coalesce(jsonb_agg(jsonb_build_object('key', c.grp,
                    'deps', (select coalesce(jsonb_agg(jsonb_build_object('d', k.d, 'n', k.nights, 'p', k.p, 'plus', k.plus) order by k.d, k.nights), '[]'::jsonb)
                               from ok k where k.grp = c.grp and k.rn <= 6))
                  order by coalesce(o.o, 99), c.grp), '[]'::jsonb)
             from cap c left join ord o on o.grp = c.grp),
  'texts', (select coalesce(jsonb_object_agg(s.key, jsonb_build_object('ko', s.ko, 'ja', s.ja)), '{}'::jsonb)
              from signage_texts s where s.key in ('avail_contact', 'avail_qr'))
);
$fn$;
revoke all on function public._signage_avail_core(int) from public, anon, authenticated;

create or replace function public.signage_avail(p_key text default null, p_months int default 3)
returns jsonb language plpgsql security definer set search_path = public as $fn$
begin
  if not _signage_gate(p_key) then return jsonb_build_object('ok', false, 'reason', 'key'); end if;
  return _signage_avail_core(p_months);
end $fn$;
revoke all on function public.signage_avail(text, int) from public;
grant execute on function public.signage_avail(text, int) to anon, authenticated;

-- 확인
-- select signage_avail(null, 3);   -- 로그인 계정으로
