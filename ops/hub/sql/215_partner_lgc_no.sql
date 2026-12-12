-- ============================================================================
-- 215_partner_lgc_no.sql — 수배: LGC 예약번호를 시스템이 이어서 매긴다 (2026-12-12)
--  Min 2026-12-11 「내부에서 관리하는 LGC 신규 예약번호가 필요 … 기존 LGC 번호도 넣어 주고, 새 시트에는 신규 번호를 이어서」(「일단 진행하고 추후 변경」).
--  번호를 두는 칸 = partner_bookings.ext_no(현지 예약번호 — SQL 211 에서 만든 칸). 새 칸·새 표는 만들지 않는다.
--   · 형식 = 'LGC' + 4자리(LGC0142). 적은 값은 숫자만 뽑아 이 꼴로 맞춘다.
--   · partner_lgc_assign(p_seq)      번호가 없으면 붙인다 — 비고에 LGC 번호가 적혀 있으면 그 번호, 없으면 「지금까지 가장 큰 번호 + 1」.
--   · partner_lgc_set(p_seq, p_no)   번호를 직접 적는다(빈 값 = 지움). 같은 번호를 쓰는 다른 팀 수를 돌려준다(막지 않는다 — 한 예약이 두 줄인 경우가 있다).
--   · 가장 큰 번호 = ext_no 와 비고(현지비고·비고)에 적힌 LGC 번호를 함께 본다 → 엠클릭 비고에만 있는 번호와도 겹치지 않는다.
--   · 쓰는 계정 = 관리자 · 그 상품의 수배 쓰기 권한 · 데이터 등록 권한(SQL 214 와 같음).
--  ② 기존 팀: 비고에 LGC 번호가 있는데 ext_no 가 빈 팀은 그 번호를 옮겨 적는다(번호가 없는 팀은 그대로 둔다 — 화면에서 적거나 [새 번호 받기]).
--  멱등. 되돌리기: 함수를 지워도 무해 · 옮겨 적은 번호는 비고에서 온 값이라 다시 만들 수 있다.
-- ============================================================================
create or replace function public.partner_lgc_norm(p text) returns text language sql immutable as $fn$
  select case when m is null then null else 'LGC' || lpad((m::bigint)::text, 4, '0') end
  from (select (regexp_match(coalesce(p, ''), '([0-9]{1,6})'))[1] as m) x;
$fn$;

create or replace function public.partner_lgc_assign(p_seq bigint)
returns jsonb language plpgsql security definer set search_path = public as $fn$
declare
  v_brand text; v_ext text; v_rmk text; v_no text; v_max bigint;
begin
  if not is_active_staff() then raise exception '로그인한 직원 계정만 쓸 수 있습니다' using errcode = '42501'; end if;
  select brand, nullif(btrim(coalesce(ext_no, '')), ''), coalesce(remark_local, '') || ' ' || coalesce(remark, '') into v_brand, v_ext, v_rmk from partner_bookings where event_seq = p_seq;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if not (is_admin() or has_any_area(array['partner_' || v_brand]) or has_any_area(array['step1'])) then
    raise exception '이 상품의 수배 쓰기 권한이 없습니다' using errcode = '42501';
  end if;
  if v_ext is not null then return jsonb_build_object('ok', true, 'no', v_ext, 'made', false); end if;
  perform pg_advisory_xact_lock(hashtext('partner_lgc_no'));
  v_no := partner_lgc_norm((regexp_match(v_rmk, 'LGC[\s\-_]*([0-9]{1,6})', 'i'))[1]);   -- 비고에 이미 적힌 번호가 있으면 그 번호
  if v_no is null then
    select coalesce(max(n), 0) into v_max from (
      select ((regexp_match(ext_no, '([0-9]{1,6})'))[1])::bigint as n from partner_bookings where ext_no ~* '^\s*LGC'
      union all
      select ((regexp_match(coalesce(remark_local, '') || ' ' || coalesce(remark, ''), 'LGC[\s\-_]*([0-9]{1,6})', 'i'))[1])::bigint from partner_bookings
    ) q;
    v_no := 'LGC' || lpad((v_max + 1)::text, 4, '0');
  end if;
  update partner_bookings set ext_no = v_no, updated_at = now() where event_seq = p_seq;
  return jsonb_build_object('ok', true, 'no', v_no, 'made', true);
end $fn$;

create or replace function public.partner_lgc_set(p_seq bigint, p_no text)
returns jsonb language plpgsql security definer set search_path = public as $fn$
declare
  v_brand text; v_no text; v_dup int := 0;
begin
  if not is_active_staff() then raise exception '로그인한 직원 계정만 쓸 수 있습니다' using errcode = '42501'; end if;
  select brand into v_brand from partner_bookings where event_seq = p_seq;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if not (is_admin() or has_any_area(array['partner_' || v_brand]) or has_any_area(array['step1'])) then
    raise exception '이 상품의 수배 쓰기 권한이 없습니다' using errcode = '42501';
  end if;
  if btrim(coalesce(p_no, '')) <> '' then
    v_no := partner_lgc_norm(p_no);
    if v_no is null then return jsonb_build_object('ok', false, 'reason', 'bad_no'); end if;
    select count(*) into v_dup from partner_bookings where ext_no = v_no and event_seq <> p_seq and cancelled_at is null;
  end if;
  update partner_bookings set ext_no = v_no, updated_at = now() where event_seq = p_seq;
  return jsonb_build_object('ok', true, 'no', v_no, 'dup', v_dup);
end $fn$;

revoke all on function public.partner_lgc_assign(bigint) from public, anon;
revoke all on function public.partner_lgc_set(bigint, text) from public, anon;
grant execute on function public.partner_lgc_assign(bigint) to authenticated;
grant execute on function public.partner_lgc_set(bigint, text) to authenticated;

-- ② 비고에 적힌 번호를 옮겨 적는다(ext_no 가 빈 팀만)
update public.partner_bookings b
   set ext_no = public.partner_lgc_norm((regexp_match(coalesce(b.remark_local, '') || ' ' || coalesce(b.remark, ''), 'LGC[\s\-_]*([0-9]{1,6})', 'i'))[1])
 where btrim(coalesce(b.ext_no, '')) = ''
   and (coalesce(b.remark_local, '') || ' ' || coalesce(b.remark, '')) ~* 'LGC[\s\-_]*[0-9]{1,6}';
