-- ============================================================================
--  199_security_hardening.sql — 보안 검토(2026-11-30) 뒤 DB 보강
--  상태: 적용 완료(2026-11-30, MCP · Min 승인 「응」) — 롤백 드라이런 4회 뒤 적용 · 00_VERIFY 199
-- ----------------------------------------------------------------------------
--  Min 2026-11-30 「보안적으로 문제 없는지 검토」 → 「너의 판단으로 맞는 것을 나한테 알려줬으니 진행해」
--  ① 명단의 민감 열(여권번호·여권만료·전화·생년월일 전체)은 표에서 직접 읽지 못하게 하고, 現地手配書 권한자만 RPC 로 읽는다.
--     생년 6자리(birth_yymmdd)는 회원 키(이름+생년)로 등록·검수·그룹코드가 쓰므로 그대로 둔다.
--  ② 「활성 직원」 = 활성 + (관리자·매니저 또는 담당 영역이 하나 이상). 새 계정(가입·초대 직후 영역 없음)은 표를 읽지 못한다.
--  ③ 가입 요청: 접수 시각·상태를 서버가 정한다(요청자가 넣은 시각으로 하루 제한을 비켜 가지 못하게).
--  ④ 모니터 이미지 저장소: 올리기·바꾸기·지우기·목록 = 활성 관리자·매니저만. 공개 주소로 파일을 보는 것은 그대로(공개 버킷).
--  ⑤ 신청 행사(outings): 로그인 전에는 화면에 쓰는 열만(등록자·차량 메모 제외).
--  드라이런에서 찾은 것: upsert 의 excluded.열 은 그 열 읽기 권한이 필요 → 등록 화면은 민감 열을 passenger_private_set 으로 따로 쓴다(화면 먼저 배포).
--  ⑥ QR 신청: 정원 확인을 잠금 아래에서 · QR 로는 QR 로 넣은 신청만 취소 · 날짜는 JST · 귀국일이 없으면 출발+30일까지.
--  ⑦ 권한 확인이 없던 작은 함수: today_summary · match_group_codes. (outing_sync 는 손님 QR 신청의 트리거가 부르므로 그대로 둔다 — 같은 상태를 다시 맞출 뿐이라 영향 없음.)
--  ⑧ search_path 고정: tax_included · _shizu_span.
--  멱등. 되돌리기는 각 절 끝 주석.
-- ============================================================================

-- ── ① 명단 민감 열 ───────────────────────────────────────────────────────────
revoke select on public.passengers from anon, authenticated;
grant select (id, event_seq, seq_in_team, name_kr, name_en, gender, birth_yymmdd, dep_flight, ret_flight, member_no,
              created_at, updated_at, origin, airline, pnr, dest, dep_time, loc_arr_time, ret_dep_time, kor_arr_time,
              pre_seat, air_included, member_grade, member_class, member_div)
  on public.passengers to authenticated;

create or replace function public.passenger_private(p_seqs bigint[])
returns table(id bigint, passport_no text, passport_exp date, phone text, birth date)
language plpgsql stable security definer set search_path = public as $fn$
begin
  if not exists (select 1 from user_access u where u.user_id = auth.uid() and u.active
                   and (u.role in ('admin','manager') or area_expand(u.areas || u.read_areas) && array['dispatch'])) then
    raise exception 'passenger_private: 권한 없음(現地手配書)' using errcode = '42501';
  end if;
  if p_seqs is null or array_length(p_seqs, 1) > 2000 then
    raise exception 'passenger_private: 행사번호 목록이 올바르지 않다' using errcode = '22023';
  end if;
  return query select p.id, p.passport_no, p.passport_exp, p.phone, p.birth
                 from passengers p where p.event_seq = any(p_seqs);
end $fn$;
revoke all on function public.passenger_private(bigint[]) from public, anon;
grant execute on function public.passenger_private(bigint[]) to authenticated;
--  쓰기: 등록 화면(step1)은 민감 열을 명단 저장(upsert)에서 빼고 이 함수로 따로 쓴다 — upsert 의 excluded.열 은 그 열의 읽기 권한이 있어야 해서(드라이런 확인).
create or replace function public.passenger_private_set(p_rows jsonb)
returns int language plpgsql security definer set search_path = public as $fn$
declare v_n int;
begin
  if not coalesce(is_active_staff(), false) or not coalesce(has_any_area(array['step1']), false) then
    raise exception 'passenger_private_set: 권한 없음(데이터 등록)' using errcode = '42501';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 2000 then
    raise exception 'passenger_private_set: 줄 배열이 올바르지 않다' using errcode = '22023';
  end if;
  update passengers p
     set passport_no = x.passport_no, passport_exp = x.passport_exp, phone = x.phone, birth = x.birth
    from jsonb_to_recordset(p_rows) as x(id bigint, passport_no text, passport_exp date, phone text, birth date)
   where p.id = x.id
     and (p.passport_no is distinct from x.passport_no or p.passport_exp is distinct from x.passport_exp
          or p.phone is distinct from x.phone or p.birth is distinct from x.birth);
  get diagnostics v_n = row_count;
  return v_n;
end $fn$;
revoke all on function public.passenger_private_set(jsonb) from public, anon;
grant execute on function public.passenger_private_set(jsonb) to authenticated;
-- 되돌리기: grant select on public.passengers to authenticated; drop function public.passenger_private(bigint[]), public.passenger_private_set(jsonb);

-- ── ② 활성 직원 = 활성 + (관리자·매니저 또는 영역 1개 이상) ─────────────────────
create or replace function public.is_active_staff()
returns boolean language sql stable security definer set search_path = public as $$
  select exists(select 1 from user_access
                 where user_id = auth.uid() and active
                   and (role in ('admin','manager') or coalesce(array_length(areas,1),0) > 0 or coalesce(array_length(read_areas,1),0) > 0));
$$;
-- 되돌리기: 189 의 정의(where user_id = auth.uid() and active)

-- ── ③ 가입 요청 — 시각·상태는 서버가 정한다 ────────────────────────────────────
create or replace function public.access_requests_limit()
returns trigger language plpgsql security definer set search_path = public as $fn$
begin
  new.created_at := now(); new.status := 'pending'; new.handled_by := null; new.handled_at := null;
  perform pg_advisory_xact_lock(hashtext('access_requests_limit'));
  if exists (select 1 from access_requests
              where lower(btrim(email)) = lower(btrim(new.email)) and status = 'pending'
                and created_at > now() - interval '1 day') then
    raise exception '같은 이메일의 가입 요청이 이미 접수되어 있습니다(하루 1건)' using errcode = 'P0001';
  end if;
  if (select count(*) from access_requests where created_at > now() - interval '1 hour') >= 30 then
    raise exception '가입 요청이 너무 많습니다 — 잠시 뒤 다시 시도해 주십시오' using errcode = 'P0001';
  end if;
  return new;
end $fn$;
revoke update, delete on public.access_requests from anon;
-- 이미 들어간 미래 시각 줄(있으면) 바로잡기: 지금보다 뒤 시각은 지금으로
update public.access_requests set created_at = now() where created_at > now() + interval '5 minutes';

-- ── ④ 모니터 이미지 저장소 정책 ─────────────────────────────────────────────────
do $st$
declare cond text := $c$bucket_id = 'signage' and exists (select 1 from public.user_access ua where ua.user_id = auth.uid() and ua.active and ua.role in ('admin','manager'))$c$;
begin
  execute 'drop policy if exists signage_media_read on storage.objects';
  execute format('create policy signage_media_read on storage.objects for select to authenticated using (%s)', cond);
  execute 'drop policy if exists signage_media_insert on storage.objects';
  execute format('create policy signage_media_insert on storage.objects for insert to authenticated with check (%s)', cond);
  execute 'drop policy if exists signage_media_update on storage.objects';
  execute format('create policy signage_media_update on storage.objects for update to authenticated using (%s) with check (%s)', cond, cond);
  execute 'drop policy if exists signage_media_delete on storage.objects';
  execute format('create policy signage_media_delete on storage.objects for delete to authenticated using (%s)', cond);
end $st$;
-- 공개 버킷이라 TV·손님 화면은 공개 주소(/object/public/signage/…)로 그대로 받는다 — 목록 조회만 막힌다.

-- ── ⑤ 신청 행사 — 로그인 전에는 화면 열만 ─────────────────────────────────────
revoke select on public.outings from anon;
grant select (id, outing_date, kind, title_ko, title_ja, meet_time, meet_place, return_time, capacity, fee, signed, note_ko, note_ja, status)
  on public.outings to anon;

-- ── ⑥ QR 신청 ─────────────────────────────────────────────────────────────────
create or replace function public.guest_outing_set(p_token text, p_outing bigint, p_member uuid, p_on boolean)
returns jsonb language plpgsql security definer set search_path = public as $fn$
declare
  v_seq bigint; v_arr date; v_dep date; v_cs text;
  o record; n int;
  v_d0 date := (now() at time zone 'Asia/Tokyo')::date;
begin
  select ot.event_seq, b.arr_date, b.dep_date, coalesce(g.check_status,'')
    into v_seq, v_arr, v_dep, v_cs
    from order_tokens ot
    join bookings b on b.event_seq = ot.event_seq
    left join guests g on g.event_seq = ot.event_seq
   where ot.token = p_token;
  if v_seq is null then return jsonb_build_object('ok', false, 'reason', 'token'); end if;
  if v_cs = '체크아웃' or v_d0 > coalesce(v_arr, v_dep + 30, v_d0) + 7 then return jsonb_build_object('ok', false, 'reason', 'expired'); end if;
  if not exists (select 1 from guest_members gm where gm.id = p_member and gm.event_seq = v_seq) then return jsonb_build_object('ok', false, 'reason', 'member'); end if;
  select * into o from outings where id = p_outing for update;   -- 정원 확인과 등록을 한 줄로(동시에 눌러도 넘지 않게)
  if o.id is null or o.status = 'cancelled' then return jsonb_build_object('ok', false, 'reason', 'outing'); end if;
  if o.status <> 'open' then return jsonb_build_object('ok', false, 'reason', 'closed'); end if;
  if o.outing_date < v_d0 or o.outing_date < coalesce(v_dep, v_d0) or o.outing_date > coalesce(v_arr, v_d0 + 14) then
    return jsonb_build_object('ok', false, 'reason', 'date');
  end if;
  if p_on then
    if not exists (select 1 from outing_signups where outing_id = p_outing and member_id = p_member) then
      if o.capacity is not null and (select count(*) from outing_signups where outing_id = p_outing) >= o.capacity then
        return jsonb_build_object('ok', false, 'reason', 'full');
      end if;
      insert into outing_signups(outing_id, member_id, event_seq, signed_by) values (p_outing, p_member, v_seq, 'QR')
      on conflict (outing_id, member_id) do nothing;
    end if;
  else
    if exists (select 1 from outing_signups where outing_id = p_outing and member_id = p_member and event_seq = v_seq and coalesce(signed_by,'') <> 'QR') then
      return jsonb_build_object('ok', false, 'reason', 'staff');   -- 직원이 받은 신청은 프론트에서 취소한다
    end if;
    delete from outing_signups where outing_id = p_outing and member_id = p_member and event_seq = v_seq and signed_by = 'QR';
  end if;
  select signed into n from outings where id = p_outing;
  return jsonb_build_object('ok', true, 'signed', coalesce(n, 0), 'on', p_on);
end $fn$;

-- ── ⑦ 권한 확인이 없던 함수 ───────────────────────────────────────────────────
create or replace function public.today_summary()
returns json language sql stable security definer set search_path = public as $$
  with d as (select (timezone('Asia/Tokyo', now()))::date as today)
  select case when not is_active_staff() then null else json_build_object(
    'date',           (select today from d),
    'checkin_teams',  (select count(*)                  from bookings, d where dep_date = today and coalesce(status,'') <> '대기'),
    'checkin_pax',    (select coalesce(sum(pax),0)::int from bookings, d where dep_date = today and coalesce(status,'') <> '대기'),
    'checkout_teams', (select count(*)                  from bookings, d where arr_date = today and coalesce(status,'') <> '대기'),
    'orders',         (select count(*) from charges, d where (charged_at at time zone 'Asia/Tokyo')::date = today and not voided),
    'sales',          (select coalesce(sum(amount+tax+service_charge),0)::bigint from charges, d
                        where (charged_at at time zone 'Asia/Tokyo')::date = today and not voided)
  ) end;
$$;

create or replace function public.match_group_codes(p_keys text[])
returns table(member_key text, code text, member_class text)
language sql stable security definer set search_path = public as $$
  select distinct on (mc.member_key) mc.member_key, mc.code, mc.member_class
  from member_codes mc
  where mc.member_key = any(p_keys) and is_active_staff()
  order by mc.member_key, mc.updated_at desc;
$$;

-- ── ⑧ search_path 고정 ────────────────────────────────────────────────────────
alter function public.tax_included(integer, integer) set search_path = public, pg_temp;
alter function public._shizu_span(text, text, date, date) set search_path = public, pg_temp;

-- ── 적용 뒤 확인 ─────────────────────────────────────────────────────────────
do $post$
begin
  if has_column_privilege('authenticated', 'public.passengers', 'passport_no', 'select') then raise exception '199: 여권번호가 아직 읽힌다'; end if;
  if not has_column_privilege('authenticated', 'public.passengers', 'birth_yymmdd', 'select') then raise exception '199: 생년 6자리가 막혔다'; end if;
  if has_column_privilege('anon', 'public.outings', 'created_by', 'select') then raise exception '199: 등록자 열이 로그인 전에 읽힌다'; end if;
  if has_function_privilege('anon', 'public.passenger_private(bigint[])', 'execute') then raise exception '199: anon 이 passenger_private 를 부를 수 있다'; end if;
  if has_function_privilege('anon', 'public.passenger_private_set(jsonb)', 'execute') then raise exception '199: anon 이 passenger_private_set 을 부를 수 있다'; end if;
end $post$;

notify pgrst, 'reload schema';
