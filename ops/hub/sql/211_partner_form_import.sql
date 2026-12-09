-- ============================================================================
-- 211_partner_form_import.sql — 수배서(엑셀 양식) 올려서 등록 (2026-12-09)
--  Min 2026-12-09: 메리트투어는 총판이 아니다 — 다른 여행사(솜·우석·오너스 등) 팀은 엠클릭에 넣지 않고,
--   현지(LGC) 담당자가 여행사에서 받은 **통합 수배서 엑셀**을 수배 화면에 직접 올려 등록한다. 현지에서는 엠클릭 팀과 한 화면에서 같이 본다.
--  ① partner_bookings 에 출처(source: mclick / form) · 현지 예약번호(ext_no) · 수배서 원본 값(form jsonb — 연락처·금액·골프 희망 등).
--     수배서로 들어온 팀은 session_ym 이 null 이다 → step1 의 엠클릭 월 동기화(그 달에 파일에 없는 팀 정리)가 건드리지 않는다.
--     event_seq 는 엠클릭 번호와 겹치지 않는 자리(9억대)에서 따로 센다.
--  ② partner_form_import(p jsonb) — 올리기(새 팀·다시 올린 팀 덮어쓰기·취소). 그 상품의 수배 쓰기 권한(partner_<brand>)이 있는 계정만.
--     엠클릭 출처 팀은 이 함수로 고치거나 지울 수 없다. 명단은 줄 번호(seq_in_team) 기준으로 고쳐 써서 객실·조 지정(id 기준)이 남는다.
--  멱등. 되돌리기: drop function public.partner_form_import(jsonb); (열·시퀀스는 두어도 무해 — 엠클릭 팀은 source='mclick' 기본값)
-- ============================================================================

alter table public.partner_bookings add column if not exists source text not null default 'mclick';
alter table public.partner_bookings add column if not exists ext_no text;
alter table public.partner_bookings add column if not exists form   jsonb;
do $c$ begin
  if not exists (select 1 from pg_constraint where conname = 'partner_bookings_source_chk') then
    alter table public.partner_bookings add constraint partner_bookings_source_chk check (source in ('mclick', 'form'));
  end if;
end $c$;
create index if not exists partner_bookings_source_idx on public.partner_bookings(source) where source <> 'mclick';
create sequence if not exists public.partner_form_seq        start 900000001;
create sequence if not exists public.partner_form_member_seq start 9000000001;
revoke all on sequence public.partner_form_seq, public.partner_form_member_seq from public, anon, authenticated;

create or replace function public.partner_form_import(p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $fn$
declare
  v_brand text := p ->> 'brand';
  v_action text := coalesce(p ->> 'action', 'new');
  v_seq bigint := nullif(p ->> 'match_seq', '')::bigint;
  v_dep date := nullif(p ->> 'dep', '')::date;
  v_arr date := nullif(p ->> 'arr', '')::date;
  v_ext text := nullif(btrim(coalesce(p ->> 'ext_no', '')), '');
  v_old record; v_created boolean := false; v_n int := 0; m jsonb; v_i int;
  v_in jsonb := coalesce(p -> 'fin', '{}'::jsonb); v_out jsonb := coalesce(p -> 'fout', '{}'::jsonb);
begin
  if v_brand is null or v_brand not in ('kumamoto', 'trial') then raise exception '상품 구분이 올바르지 않습니다'; end if;
  if not (is_admin() or has_any_area(array['partner_' || v_brand])) then raise exception '이 상품의 수배 쓰기 권한이 없습니다' using errcode = '42501'; end if;
  if v_seq is not null then
    select event_seq, brand, source into v_old from partner_bookings where event_seq = v_seq;
    if not found then raise exception '덮어쓸 팀을 찾지 못했습니다'; end if;
    if v_old.source <> 'form' then raise exception '엠클릭에서 온 팀은 수배서로 고칠 수 없습니다'; end if;
    if not (is_admin() or has_any_area(array['partner_' || v_old.brand])) then raise exception '기존 팀의 상품에 쓰기 권한이 없습니다' using errcode = '42501'; end if;
  end if;
  if v_action = 'cancel' then
    if v_seq is null then return jsonb_build_object('ok', true, 'cancelled', false); end if;
    delete from partner_bookings where event_seq = v_seq and source = 'form';
    return jsonb_build_object('ok', true, 'cancelled', true, 'event_seq', v_seq);
  end if;
  if v_dep is null or v_arr is null or v_arr <= v_dep or v_arr - v_dep > 60 then raise exception '도착일·귀국일이 올바르지 않습니다'; end if;
  if jsonb_typeof(p -> 'members') <> 'array' or jsonb_array_length(p -> 'members') = 0 or jsonb_array_length(p -> 'members') > 60 then raise exception '명단이 비었거나 너무 많습니다'; end if;
  if length(coalesce(p ->> 'remark', '')) > 4000 or length(p::text) > 200000 then raise exception '내용이 너무 깁니다'; end if;
  if v_seq is null then v_seq := nextval('partner_form_seq'); v_created := true; end if;
  v_n := jsonb_array_length(p -> 'members');
  insert into partner_bookings as b (event_seq, brand, event_no, status, rep_name, pax, dep_date, arr_date, seg_from, seg_to, seg_nights, seg_sure, combo,
                                     product_name, nights_label, origin, airline, remark, remark_local, reserved_at, session_ym, synced_at, agency, source, ext_no, form)
  values (v_seq, v_brand, coalesce(v_ext, 'F' || lpad((v_seq - 900000000)::text, 4, '0')), '확정', left(p ->> 'rep', 80), v_n, v_dep, v_arr, v_dep, v_arr, v_arr - v_dep, true, false,
          left(p ->> 'product', 200), (v_arr - v_dep) || '박 ' || (v_arr - v_dep + 1) || '일', left(p ->> 'origin', 20), left(p ->> 'airline', 8), null, p ->> 'remark',
          (now() at time zone 'Asia/Tokyo')::date, null, now(), left(p ->> 'agency', 80), 'form', v_ext, p -> 'form')
  on conflict (event_seq) do update set brand = excluded.brand, event_no = excluded.event_no, rep_name = excluded.rep_name, pax = excluded.pax,
    dep_date = excluded.dep_date, arr_date = excluded.arr_date, seg_from = excluded.seg_from, seg_to = excluded.seg_to, seg_nights = excluded.seg_nights,
    product_name = excluded.product_name, nights_label = excluded.nights_label, origin = excluded.origin, airline = excluded.airline,
    remark_local = excluded.remark_local, synced_at = now(), updated_at = now(), agency = excluded.agency, ext_no = excluded.ext_no, form = excluded.form;
  v_i := 0;
  for m in select * from jsonb_array_elements(p -> 'members') loop
    v_i := v_i + 1;
    update partner_members set is_rep = (v_i = 1), name_kr = left(m ->> 'name_kr', 60), name_en = left(m ->> 'name_en', 80), gender = nullif(m ->> 'gender', ''),
        dep_flight = nullif(v_in ->> 'flight', ''), ret_flight = nullif(v_out ->> 'flight', ''), origin = left(p ->> 'origin', 20), airline = left(p ->> 'airline', 8),
        dep_time = nullif(v_in ->> 'dep_time', ''), loc_arr_time = nullif(v_in ->> 'arr_time', ''), ret_dep_time = nullif(v_out ->> 'dep_time', ''), kor_arr_time = nullif(v_out ->> 'arr_time', ''),
        name_en_last = left(m ->> 'name_en_last', 40), name_en_first = left(m ->> 'name_en_first', 60), birth = nullif(m ->> 'birth', '')::date,
        passport_no = nullif(left(m ->> 'passport_no', 20), ''), passport_exp = nullif(m ->> 'passport_exp', '')::date, passport_country = nullif(left(m ->> 'passport_country', 20), ''), updated_at = now()
      where event_seq = v_seq and seq_in_team = v_i;
    if not found then
      insert into partner_members (id, event_seq, seq_in_team, is_rep, name_kr, name_en, gender, dep_flight, ret_flight, origin, airline, dep_time, loc_arr_time, ret_dep_time, kor_arr_time,
                                   name_en_last, name_en_first, birth, passport_no, passport_exp, passport_country)
      values (nextval('partner_form_member_seq'), v_seq, v_i, v_i = 1, left(m ->> 'name_kr', 60), left(m ->> 'name_en', 80), nullif(m ->> 'gender', ''),
              nullif(v_in ->> 'flight', ''), nullif(v_out ->> 'flight', ''), left(p ->> 'origin', 20), left(p ->> 'airline', 8),
              nullif(v_in ->> 'dep_time', ''), nullif(v_in ->> 'arr_time', ''), nullif(v_out ->> 'dep_time', ''), nullif(v_out ->> 'arr_time', ''),
              left(m ->> 'name_en_last', 40), left(m ->> 'name_en_first', 60), nullif(m ->> 'birth', '')::date,
              nullif(left(m ->> 'passport_no', 20), ''), nullif(m ->> 'passport_exp', '')::date, nullif(left(m ->> 'passport_country', 20), ''));
    end if;
  end loop;
  delete from partner_members where event_seq = v_seq and (seq_in_team is null or seq_in_team > v_n);
  return jsonb_build_object('ok', true, 'event_seq', v_seq, 'created', v_created, 'pax', v_n);
end $fn$;
revoke all on function public.partner_form_import(jsonb) from public, anon;
grant execute on function public.partner_form_import(jsonb) to authenticated;

-- 확인
-- select source, count(*) from partner_bookings group by 1;
