-- ============================================================================
-- 210_signage_avail.sql — 안내 모니터 「예약 문의 가능 현황」 (2026-12-08)
--  Min 2026-12-08 「현지 모니터 화면에 실시간 예약 가능 현황표를 만들어서 현지에서도 회원들이 확인하고
--                  메리트투어로 연락할 수 있는 구조」
--  ① signage_avail(p_key, p_months) — 로그인 없는 TV 가 부르는 RPC(다른 signage_* 와 같은 문: _signage_gate).
--     내보내는 것 = 숙소 줄 × 날짜의 **단계 글자**뿐이다. 객실 수·팀·이름·금액은 나가지 않는다.
--       F 여유 · T 임박 · X 마감 · - 운영 없음(그날 밤 묵는 예약이 어느 숙소에도 없다 = 휴장기) · P 지난 날
--     잔여 = 활성 객실 − (배정됐거나 폐쇄된 객실) − 아직 방을 못 받은 인원의 필요실(예약별 2인 1실 올림)
--       · 대기·견적 예약도 필요실로 센다 — 손님에게 「여유」라고 잘못 보이는 쪽을 피한다(현장 집계와 다른 점).
--       · 야마나미는 구역 줄(호텔동·돔스테이·소보 테라스·히노키 스테이·아소 프레스티지). 방 없는 팀의 구역은
--         상품명으로 가른다(SZCore.saleTypeFromProduct 와 같은 낱말).
--       · 임박 = 잔여 1 이상이고 least(3, 보유÷4 내림) 이하. 한 채짜리 별장은 여유/마감만 나온다.
--     달 = 이번 달부터, 묵는 예약이 하나라도 있는 달 p_months 개(휴장 달은 건너뛴다). 최대 6.
--     asof = 마지막 예약 파일 등록 시각 · stale = 그 뒤 3일이 지났다(화면은 표를 내리고 안내만 띄운다).
--  ② signage_texts 에 연락 문구(avail_contact)·QR 주소(avail_qr) 자리 — 공지 보드에서 채운다.
--  anon 실행 가능 security definer +1 (00_VERIFY 210).
--  멱등. 되돌리기: drop function public.signage_avail(text, int), public._signage_avail_core(int);
-- ============================================================================

insert into public.signage_texts(key, ko, ja) values
  ('avail_contact', E'예약 문의는 메리트투어로 연락해 주세요', E'ご予約のお問い合わせはメリットツアーまでご連絡ください'),
  ('avail_qr', '', '')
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
  select m::date as m1, (m + interval '1 month' - interval '1 day')::date as m2
    from t, generate_series(date_trunc('month', t.today), date_trunc('month', t.today) + interval '11 month', interval '1 month') m
   where exists(select 1 from bookings b where b.dep_date <= (m + interval '1 month' - interval '1 day')::date and b.arr_date > greatest(m::date, t.today))
),
ms as (select m1, m2 from mcand order by m1 limit least(greatest(coalesce(p_months, 3), 1), 6)),
d as (select ms.m1, g::date as d from ms, generate_series(ms.m1, ms.m2, interval '1 day') g),
inv as (
  select i.id,
         case when i.facility <> '야마나미리조트' then i.facility
              when i.zone = '돔하우스' then 'dome'
              when i.zone = '소보별장' and (i.room_type = '4인실' or i.room_no ~ '5호') then 'sobo'
              when i.zone = '소보별장' then 'hinoki'
              when i.zone = '아소별장' then 'aso'
              else 'hotel' end as grp
    from room_inventory i where i.active is not false
),
cap as (select grp, count(*)::int as cap from inv group by 1),
busy as (   -- 배정됐거나 폐쇄된 객실(한 방은 한 번)
  select d.d, inv.grp, count(*)::int as n
    from d join t on d.d >= t.today join inv on true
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
     and b.arr_date > (select today from t) and b.dep_date <= (select max(m2) from ms)
),
stay as (select d.d, bk.event_seq, bk.grp, bk.pax from d join t on d.d >= t.today join bk on bk.dep_date <= d.d and bk.arr_date > d.d),
una as (   -- 그날 밤 방이 없는 인원 → 필요실
  select s.d, s.grp,
         sum(ceil(greatest(0, s.pax - (select count(distinct r.member_id) from rooms r
                                        where r.event_seq = s.event_seq and r.member_id is not null
                                          and r.check_in <= s.d and r.check_out > s.d)) / 2.0))::int as n
    from stay s group by 1, 2
),
opend as (select distinct s.d from stay s),   -- 묵는 예약이 하나라도 있는 날 = 운영일
cell as (
  select cap.grp, d.m1, d.d,
         case when d.d < t.today then 'P'
              when o.d is null then '-'
              when cap.cap - coalesce(busy.n, 0) - coalesce(una.n, 0) <= 0 then 'X'
              when cap.cap - coalesce(busy.n, 0) - coalesce(una.n, 0) <= least(3, cap.cap / 4) then 'T'
              else 'F' end as c
    from cap cross join d cross join t
    left join opend o on o.d = d.d
    left join busy on busy.grp = cap.grp and busy.d = d.d
    left join una  on una.grp  = cap.grp and una.d  = d.d
),
rowm as (select grp, m1, string_agg(c, '' order by d) as s from cell group by 1, 2),
ord(grp, o) as (values ('hotel', 1), ('dome', 2), ('sobo', 3), ('hinoki', 4), ('aso', 5), ('쿠주힐즈', 6), ('간지호텔', 7), ('시즈노야도 료칸', 8))
select jsonb_build_object(
  'ok', true,
  'today', (select today from t),
  'asof', (select max(uploaded_at) from import_log),
  'stale', coalesce((select max(uploaded_at) from import_log) < now() - interval '3 days', true),
  'months', (select coalesce(jsonb_agg(to_char(m1, 'YYYY-MM') order by m1), '[]'::jsonb) from ms),
  'rows', (select coalesce(jsonb_agg(jsonb_build_object('key', x.grp, 'cells', x.cells) order by x.o, x.grp), '[]'::jsonb)
             from (select r.grp, coalesce(o.o, 99) as o, jsonb_agg(r.s order by r.m1) as cells
                     from rowm r left join ord o on o.grp = r.grp group by 1, 2) x),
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
