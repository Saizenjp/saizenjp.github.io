-- ============================================================================
-- 237_menu_name_en.sql — 손님이 고른 언어로 품목 이름 보이기 (Min 2026-12-23 「언어에 맞춰 품목 이름도 바뀌게 해줘」)
--
--  1) menu_items.name_en  : 영어 이름 칸(메뉴 관리에서 고친다). 지금 있는 품목은 아래 이름으로 채운다 — 이미 적힌 것은 두고 빈 것만.
--  2) guest_bill(손님 QR) : 그 팀 계산서에 나온 품목의 이름(일·한·영)만 'menu' 로 함께 준다. 단가·코드·다른 품목은 주지 않는다.
--                           합계·잔액·줄은 121 과 한 글자도 다르지 않다.
--  3) dinner_addon_sync_charge : 석식 추가 주문의 청구 이름 「夕食別注）…」에서 빠져 있던 앞 괄호를 넣는다(「夕食（別注）…」). 금액 계산은 그대로.
--  청구 줄(charges.description)은 고치지 않는다 — 화면이 보일 때만 바꾼다(SZCore.chargeName).
--  멱등: 다시 실행해도 된다.
-- ============================================================================

alter table public.menu_items add column if not exists name_en text;
comment on column public.menu_items.name_en is '영어 이름(손님 계산서 화면용) — 비면 일본어 이름이 보인다';

update public.menu_items m
   set name_en = v.en
  from (values
    ('FR1','変換プラグ(豚鼻)','Plug adapter (110V)'),
    ('FR2','ヨーグルト','Yogurt'),
    ('FR3','ミネラルウォーター','Mineral water'),
    ('FR4','ソフトドリンク','Soft drink'),
    ('FR5','カップ麺','Cup noodles'),
    ('FR6','シングル追加','Single room surcharge'),
    ('FR9','その他(手入力)','Other'),
    ('NAMA-S','生ビール(小)','Draft beer (small)'),
    ('NAMA-M','生ビール(中)','Draft beer (medium)'),
    ('NAMA-L','生ビール(大)','Draft beer (large)'),
    ('NAMA-P','生ビール(ピッチャー)','Draft beer (pitcher)'),
    ('BIN','瓶ビール(アサヒ・キリン)','Bottled beer (Asahi / Kirin)'),
    ('NONAL','ノンアルコールビール','Non-alcoholic beer'),
    ('HIGH','ハイボール','Whisky highball'),
    ('KSOJU','韓国焼酎(眞露・ジョウンデー)','Korean soju (Chamisul / Joeunday)'),
    ('JSOJU-G','焼酎グラス(芋・麦・米)','Japanese shochu (glass)'),
    ('JSOJU-B','焼酎ボトル','Japanese shochu (bottle)'),
    ('SAKE-1','日本酒(1合)','Sake (180 ml)'),
    ('SAKE-2','日本酒(2合)','Sake (360 ml)'),
    ('ONECUP','ワンカップ','One Cup sake'),
    ('REI','レイザン(冷酒)','Reizan chilled sake'),
    ('DAIGIN','純米大吟醸','Junmai Daiginjo sake'),
    ('UMEG','梅酒グラス','Plum wine (glass)'),
    ('WHIS','ウイスキー(角瓶・SUNTORY)','Whisky (Suntory Kakubin, bottle)'),
    ('WINE-1','ワイン(ボトル)','Wine (bottle)'),
    ('WINE-2','ワイン(ボトル・中)','Wine (bottle, select)'),
    ('WINE-3','ワイン(ボトル・上)','Wine (bottle, premium)'),
    ('SAWA','サワー','Shochu sour'),
    ('SD-COLA','コーラ','Cola'),
    ('SD-OOLONG','ウーロン茶','Oolong tea'),
    ('SD-CIDER','サイダー','Lemon-lime soda'),
    ('SD-LEMON','レモンスカッシュ','Lemon squash'),
    ('SD-UME','梅スパークリング','Sparkling plum drink'),
    ('TANSAN-S','炭酸水(500cc)','Sparkling water (500 ml)'),
    ('TANSAN-L','炭酸水(1L)','Sparkling water (1 L)'),
    ('UP-KAISEKI','会席料理','Kaiseki course'),
    ('UP-SUKI','すき焼き','Sukiyaki'),
    ('UP-SHABU','牛しゃぶしゃぶ','Beef shabu-shabu'),
    ('UP-BBQ','バーベキュー','Barbecue'),
    ('ADD-SASHIMI','刺身(船盛・鯛姿造り)','Sashimi boat (whole sea bream)'),
    ('ADD-SASHIMI-EBI','刺身(船盛)+伊勢海老','Sashimi boat + spiny lobster'),
    ('ADD-UNAGI','うなぎ蒲焼き(1尾)','Grilled eel (1 whole)'),
    ('ADD-WAGYU','和牛ステーキ(1枚)','Wagyu steak (1 piece)'),
    ('ADD-BASASHI','馬刺し(1人前)','Horse sashimi (1 serving)'),
    ('SN-TAKO','タコの唐揚げ','Fried octopus'),
    ('SN-POTE','フライドポテト','French fries'),
    ('SN-TORI','鶏の竜田揚げ','Fried chicken (tatsuta-age)'),
    ('SN-GOBO','スティックごぼう唐揚げ','Fried burdock sticks'),
    ('SN-TAKOWASA','タコワサビ','Octopus with wasabi'),
    ('CORK-1','酒類持込料(一般1本)','Corkage (standard, 1 bottle)'),
    ('CORK-2','酒類持込料(洋酒・1L以上)','Corkage (spirits / 1 L or more)'),
    ('CORK-3','酒類持込料(保管分)','Corkage (stored bottle)')
  ) as v(code, ja, en)
 where m.code = v.code and m.name_ja = v.ja
   and coalesce(btrim(m.name_en), '') = '';

create or replace function public.guest_bill(p_token text)
returns jsonb
language sql
security definer
set search_path to 'public'
as $function$
  with t as (          -- 토큰 → 팀 + 퇴실일 + 체크아웃 상태
    select ot.event_seq,
           b.arr_date,
           coalesce(g.check_status, '') as cs
    from order_tokens ot
    join bookings b on b.event_seq = ot.event_seq
    left join guests g on g.event_seq = ot.event_seq
    where ot.token = p_token
  ),
  v as (               -- 유효 토큰만. 이후 CTE는 전부 v 기준.
    select event_seq from t
    where cs <> '체크아웃'                                        -- ① 담당자 체크아웃
      and (arr_date is null or current_date <= (arr_date + 7))    -- ② 날짜 백스톱
  ),
  b as (
    select coalesce(sum(gross_total),0) g, coalesce(sum(paid_total),0) p, coalesce(sum(balance),0) d
    from v_folio_balance where event_seq in (select event_seq from v)
  ),
  tg as (
    select coalesce(team_tag, group_code) tag, rep_name
    from v_folio_balance where event_seq in (select event_seq from v) limit 1
  ),
  rn as (               -- 오늘 밤 그 팀이 쓰는 방 번호(여러 방이면 전부, 중복 제거·정렬)
    select coalesce(jsonb_agg(distinct room_no order by room_no), '[]'::jsonb) rooms
    from rooms
    where event_seq in (select event_seq from v)
      and room_no is not null
      and check_in <= current_date and current_date < check_out
  ),
  ln as (
    select coalesce(jsonb_agg(jsonb_build_object(
             'description', description,
             'qty', qty,
             'amount', coalesce(amount,0)+coalesce(tax,0)+coalesce(service_charge,0)
           ) order by charged_at), '[]'::jsonb) lines
    from charges where event_seq in (select event_seq from v) and voided = false
  ),
  mn as (               -- 237: 이 팀 계산서에 나온 품목의 이름만(일·한·영)
    select coalesce(jsonb_agg(jsonb_build_object('name_ja', m.name_ja, 'name_ko', m.name_ko, 'name_en', m.name_en) order by m.active desc, m.id), '[]'::jsonb) menu
    from menu_items m
    where coalesce(m.name_ja, '') <> ''
      and exists (select 1 from charges c where c.event_seq in (select event_seq from v) and c.voided = false
                    and strpos(coalesce(c.description, ''), m.name_ja) > 0)
  )
  select case
    when not exists(select 1 from t) then jsonb_build_object('ok', false)
    when not exists(select 1 from v) then jsonb_build_object('ok', false, 'expired', true)
    else jsonb_build_object(
      'ok', true,
      'rep_name', coalesce((select rep_name from tg), (select rep_name from bookings where event_seq in (select event_seq from v) limit 1)),
      'tag',      (select tag from tg),
      'rooms',    (select rooms from rn),
      'gross',    (select g from b),
      'paid',     (select p from b),
      'balance',  (select d from b),
      'lines',    (select lines from ln),
      'menu',     (select menu from mn)
    ) end;
$function$;

create or replace function public.dinner_addon_sync_charge()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  r      record;
  v_want integer := 0;
begin
  if (TG_OP = 'DELETE') then r := OLD; else r := NEW; end if;

  if TG_OP <> 'DELETE' and r.kind in ('add', 'upgrade') and r.price > 0 and r.qty > 0 and r.event_seq is not null then
    v_want := r.price * r.qty;
  end if;

  perform charge_link_sync('dinner_addon:' || r.id, r.event_seq, v_want, '식음', 'restaurant',
    '夕食（' || (case r.kind when 'upgrade' then 'アップグレード' else '別注' end) || '）'
      || coalesce(r.item, '') || '（' || to_char(r.order_date, 'MM/DD') || '）',
    r.qty, r.price, null, ((r.order_date + time '18:00') at time zone 'Asia/Tokyo'),
    coalesce(r.created_by, 'system'), r.session_ym);

  if (TG_OP = 'DELETE') then return OLD; end if;
  return NEW;
end $function$;
