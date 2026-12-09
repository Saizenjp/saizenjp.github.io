-- ============================================================================
-- 212_partner_dcheck_cancel_tag.sql — 수배: 더블 체크 · 취소 표시 · 등록자 · 네임택 코드 (2026-12-09)
--  Min 2026-12-09 「구마모토 시내 상품 쪽에 기능 추가 및 개선」(검수 뒤 권장안으로 진행)
--  ① partner_ops.dcheck_at / dcheck_by — 수배서 더블 체크 완료(확인자·확인 일시).
--  ② partner_bookings.cancelled_at / cancelled_by — 취소된 예약을 **지우지 않고** 표시만 한다. 화면은 목록 맨 아래에 빨간 글씨로,
--     호텔 블록·배차·견적·검수에서는 뺀다. 수배서 취소(partner_form_import)와 엠클릭 파일에서 사라진 팀(step1)이 이 칸을 채운다.
--     다시 올라오면(수배서 재등록·엠클릭 파일에 다시 나타남) 비워져 살아난다.
--  ③ partner_bookings.created_by — 수배서로 처음 등록한 사람(등록 일시는 기존 created_at).
--  ④ partner_bookings.tag_code — 네임택·가방 구분용 짧은 코드: 상품 글자(K 시내 / T 트라이얼) + 도착 월일 + 그날 순번(예 K0307-2).
--     partner_tag_ensure(bigint[]) 가 처음 한 번 부여하고, 그 뒤로는 팀이 늘거나 취소돼도 바뀌지 않는다.
--  ⑤ data_audit() 의 수배 점검 두 짝(블록 초과·싱글 요금 미정)은 취소 팀을 빼고 센다(본문 글자 치환 — 다른 점검은 그대로).
--  멱등 · drop 없음. 되돌리기: 열은 두어도 무해(null) · 함수는 211 판으로 다시 만든다.
-- ============================================================================

alter table public.partner_ops      add column if not exists dcheck_at    timestamptz;
alter table public.partner_ops      add column if not exists dcheck_by    text;
alter table public.partner_bookings add column if not exists cancelled_at timestamptz;
alter table public.partner_bookings add column if not exists cancelled_by text;
alter table public.partner_bookings add column if not exists created_by   text;
alter table public.partner_bookings add column if not exists tag_code     text;
create index if not exists partner_bookings_tag_idx on public.partner_bookings(tag_code) where tag_code is not null;

-- 네임택 코드 부여 — 아직 없는 팀만, 그 상품에 수배 쓰기 권한이 있는 계정만. 돌려주는 값 = { 팀 번호: 코드 }(이미 있던 코드 포함)
create or replace function public.partner_tag_ensure(p_seqs bigint[])
returns jsonb language plpgsql security definer set search_path = public as $fn$
declare r record; v_pre text; v_n int;
begin
  if p_seqs is null or cardinality(p_seqs) = 0 or cardinality(p_seqs) > 500 then return '{}'::jsonb; end if;
  perform pg_advisory_xact_lock(hashtext('partner_tag_ensure'));
  for r in select event_seq, brand, seg_from from partner_bookings
            where event_seq = any(p_seqs) and tag_code is null and cancelled_at is null and seg_from is not null
            order by seg_from, event_seq loop
    if not (is_admin() or has_any_area(array['partner_' || r.brand])) then continue; end if;
    v_pre := case r.brand when 'trial' then 'T' else 'K' end || to_char(r.seg_from, 'MMDD');
    select coalesce(max(nullif(regexp_replace(split_part(b.tag_code, '-', 2), '\D', '', 'g'), '')::int), 0) + 1 into v_n
      from partner_bookings b
     where b.tag_code like v_pre || '-%' and b.seg_from >= date_trunc('year', r.seg_from)::date and b.seg_from < (date_trunc('year', r.seg_from) + interval '1 year')::date;
    update partner_bookings set tag_code = v_pre || '-' || v_n where event_seq = r.event_seq;
  end loop;
  return coalesce((select jsonb_object_agg(b.event_seq::text, b.tag_code) from partner_bookings b
                    where b.event_seq = any(p_seqs) and b.tag_code is not null
                      and (is_admin() or has_any_read_area(array['partner_' || b.brand]))), '{}'::jsonb);
end $fn$;
revoke all on function public.partner_tag_ensure(bigint[]) from public, anon;
grant execute on function public.partner_tag_ensure(bigint[]) to authenticated;

-- 수배서 올리기(211) 갱신 — 취소 = 표시만 · 다시 올리면 살아남 · 처음 등록한 사람 기록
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
  v_by text := nullif(left(btrim(coalesce(p ->> 'by', '')), 60), '');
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
    --  지우지 않고 취소로 표시한다(Min 2026-12-09 「취소된 예약은 삭제하지 않고 최하단에 빨간색」) — 수배 입력은 남고 계산에서만 빠진다
    update partner_bookings set cancelled_at = coalesce(cancelled_at, now()), cancelled_by = coalesce(cancelled_by, v_by), updated_at = now() where event_seq = v_seq and source = 'form';
    return jsonb_build_object('ok', true, 'cancelled', true, 'event_seq', v_seq);
  end if;
  if v_dep is null or v_arr is null or v_arr <= v_dep or v_arr - v_dep > 60 then raise exception '도착일·귀국일이 올바르지 않습니다'; end if;
  if jsonb_typeof(p -> 'members') <> 'array' or jsonb_array_length(p -> 'members') = 0 or jsonb_array_length(p -> 'members') > 60 then raise exception '명단이 비었거나 너무 많습니다'; end if;
  if length(coalesce(p ->> 'remark', '')) > 4000 or length(p::text) > 200000 then raise exception '내용이 너무 깁니다'; end if;
  if v_seq is null then v_seq := nextval('partner_form_seq'); v_created := true; end if;
  v_n := jsonb_array_length(p -> 'members');
  insert into partner_bookings as b (event_seq, brand, event_no, status, rep_name, pax, dep_date, arr_date, seg_from, seg_to, seg_nights, seg_sure, combo,
                                     product_name, nights_label, origin, airline, remark, remark_local, reserved_at, session_ym, synced_at, agency, source, ext_no, form, created_by)
  values (v_seq, v_brand, coalesce(v_ext, 'F' || lpad((v_seq - 900000000)::text, 4, '0')), '확정', left(p ->> 'rep', 80), v_n, v_dep, v_arr, v_dep, v_arr, v_arr - v_dep, true, false,
          left(p ->> 'product', 200), (v_arr - v_dep) || '박 ' || (v_arr - v_dep + 1) || '일', left(p ->> 'origin', 20), left(p ->> 'airline', 8), null, p ->> 'remark',
          (now() at time zone 'Asia/Tokyo')::date, null, now(), left(p ->> 'agency', 80), 'form', v_ext, p -> 'form', v_by)
  on conflict (event_seq) do update set brand = excluded.brand, event_no = excluded.event_no, rep_name = excluded.rep_name, pax = excluded.pax,
    dep_date = excluded.dep_date, arr_date = excluded.arr_date, seg_from = excluded.seg_from, seg_to = excluded.seg_to, seg_nights = excluded.seg_nights,
    product_name = excluded.product_name, nights_label = excluded.nights_label, origin = excluded.origin, airline = excluded.airline,
    remark_local = excluded.remark_local, synced_at = now(), updated_at = now(), agency = excluded.agency, ext_no = excluded.ext_no, form = excluded.form,
    cancelled_at = null, cancelled_by = null;   -- 취소했던 팀을 다시 올리면 살아난다(등록자·등록 일시는 처음 값 그대로)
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

-- data_audit(): 수배 점검에서 취소 팀 제외
do $m$
declare s text;
  a text := $a$join partner_bookings b on b.event_seq=o.event_seq$a$;
  b text := $b$join partner_bookings b on b.event_seq=o.event_seq and b.cancelled_at is null$b$;
begin
  s := pg_get_functiondef('public.data_audit()'::regprocedure);
  if position(b in s) > 0 then return; end if;
  if (length(s) - length(replace(s, a, ''))) / length(a) <> 2 then raise exception '212: data_audit 의 수배 점검 자리(2곳)를 못 찾았다'; end if;
  execute replace(s, a, b);
end $m$;

-- 확인
-- select count(*) filter (where cancelled_at is not null) cancelled, count(*) filter (where tag_code is not null) tagged from partner_bookings;
