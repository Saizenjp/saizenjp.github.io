-- ============================================================================
-- 216_partner_lgc_auto.sql — 수배: LGC 예약번호를 등록되는 대로 자동으로, 겹치지 않게 (2026-12-12)
--  Min 2026-12-12 「여러 회사의 수배서를 등록하게 될 텐데 LGC 예약번호는 중복되지 않게 … 엑셀에 적어서 등록하는 방식이 아니라
--  사이트에 데이터가 등록되는 대로 번호를 자동 배정」. (SQL 215 의 「양식에 번호를 적는다 · 번호 없는 팀은 그대로 둔다」를 바꾼다.)
--   ① partner_bookings 에 행이 들어올 때(엠클릭 등록 · 수배서 올리기 모두) 번호가 없으면 붙인다(BEFORE INSERT 트리거).
--      · 같은 팀이 이미 있고 번호가 있으면 그 번호를 지킨다(다시 올려도 번호는 바뀌지 않는다).
--      · 비고에 LGC 번호가 적혀 있고 **아직 아무도 안 쓰는 번호**면 그 번호, 아니면 「지금까지 가장 큰 번호 + 1」.
--   ② partner_lgc_assign / partner_lgc_set 도 같은 규칙 — 다른 팀이 쓰는 번호는 받지 않는다(set 은 'dup' 으로 거절).
--   ③ 번호가 없던 기존 팀에 등록 순서(created_at)대로 번호를 붙인다.
--  이미 같은 번호를 쓰고 있는 기존 팀(1쌍)은 건드리지 않는다 — 어느 쪽이 맞는지는 사람이 본다.
--  멱등. 되돌리기: 트리거를 지우면 자동 배정만 멈춘다(붙은 번호는 남는다).
-- ============================================================================
create or replace function public.partner_lgc_next() returns text language sql security definer set search_path = public as $fn$
  select 'LGC' || lpad((coalesce(max(n), 0) + 1)::text, 4, '0') from (
    select ((regexp_match(ext_no, '([0-9]{1,6})'))[1])::bigint as n from partner_bookings where ext_no ~* '^\s*LGC'
    union all
    select ((regexp_match(coalesce(remark_local, '') || ' ' || coalesce(remark, ''), 'LGC[\s\-_]*([0-9]{1,6})', 'i'))[1])::bigint from partner_bookings
  ) q;
$fn$;
revoke all on function public.partner_lgc_next() from public, anon, authenticated;

--  비고의 번호를 쓸 수 있으면 그 번호, 아니면 다음 번호(p_seq = 자기 자신은 빼고 본다)
create or replace function public.partner_lgc_pick(p_seq bigint, p_remark text) returns text language plpgsql security definer set search_path = public as $fn$
declare v_no text;
begin
  perform pg_advisory_xact_lock(hashtext('partner_lgc_no'));
  v_no := partner_lgc_norm((regexp_match(coalesce(p_remark, ''), 'LGC[\s\-_]*([0-9]{1,6})', 'i'))[1]);
  if v_no is not null and exists (select 1 from partner_bookings where ext_no = v_no and event_seq is distinct from p_seq) then v_no := null; end if;
  return coalesce(v_no, partner_lgc_next());
end $fn$;
revoke all on function public.partner_lgc_pick(bigint, text) from public, anon, authenticated;

create or replace function public.partner_bookings_lgc_trg() returns trigger language plpgsql security definer set search_path = public as $fn$
declare v_old text;
begin
  if nullif(btrim(coalesce(new.ext_no, '')), '') is not null then return new; end if;
  select nullif(btrim(coalesce(ext_no, '')), '') into v_old from partner_bookings where event_seq = new.event_seq;
  if v_old is not null then new.ext_no := v_old; return new; end if;      -- 다시 등록(덮어쓰기) = 번호 그대로
  new.ext_no := partner_lgc_pick(new.event_seq, coalesce(new.remark_local, '') || ' ' || coalesce(new.remark, ''));
  return new;
end $fn$;
do $t$ begin
  if not exists (select 1 from pg_trigger where tgrelid = 'public.partner_bookings'::regclass and tgname = 'partner_bookings_lgc') then
    create trigger partner_bookings_lgc before insert on public.partner_bookings for each row execute function public.partner_bookings_lgc_trg();
  end if;
end $t$;

create or replace function public.partner_lgc_assign(p_seq bigint)
returns jsonb language plpgsql security definer set search_path = public as $fn$
declare
  v_brand text; v_ext text; v_rmk text; v_no text;
begin
  if not is_active_staff() then raise exception '로그인한 직원 계정만 쓸 수 있습니다' using errcode = '42501'; end if;
  select brand, nullif(btrim(coalesce(ext_no, '')), ''), coalesce(remark_local, '') || ' ' || coalesce(remark, '') into v_brand, v_ext, v_rmk from partner_bookings where event_seq = p_seq;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if not (is_admin() or has_any_area(array['partner_' || v_brand]) or has_any_area(array['step1'])) then
    raise exception '이 상품의 수배 쓰기 권한이 없습니다' using errcode = '42501';
  end if;
  if v_ext is not null then return jsonb_build_object('ok', true, 'no', v_ext, 'made', false); end if;
  v_no := partner_lgc_pick(p_seq, v_rmk);
  update partner_bookings set ext_no = v_no, updated_at = now() where event_seq = p_seq;
  return jsonb_build_object('ok', true, 'no', v_no, 'made', true);
end $fn$;

create or replace function public.partner_lgc_set(p_seq bigint, p_no text)
returns jsonb language plpgsql security definer set search_path = public as $fn$
declare
  v_brand text; v_no text;
begin
  if not is_active_staff() then raise exception '로그인한 직원 계정만 쓸 수 있습니다' using errcode = '42501'; end if;
  select brand into v_brand from partner_bookings where event_seq = p_seq;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if not (is_admin() or has_any_area(array['partner_' || v_brand]) or has_any_area(array['step1'])) then
    raise exception '이 상품의 수배 쓰기 권한이 없습니다' using errcode = '42501';
  end if;
  v_no := partner_lgc_norm(p_no);
  if v_no is null then return jsonb_build_object('ok', false, 'reason', 'bad_no'); end if;
  perform pg_advisory_xact_lock(hashtext('partner_lgc_no'));
  if exists (select 1 from partner_bookings where ext_no = v_no and event_seq <> p_seq) then return jsonb_build_object('ok', false, 'reason', 'dup', 'no', v_no); end if;
  update partner_bookings set ext_no = v_no, updated_at = now() where event_seq = p_seq;
  return jsonb_build_object('ok', true, 'no', v_no, 'dup', 0);
end $fn$;
revoke all on function public.partner_lgc_assign(bigint) from public, anon;
revoke all on function public.partner_lgc_set(bigint, text) from public, anon;
grant execute on function public.partner_lgc_assign(bigint) to authenticated;
grant execute on function public.partner_lgc_set(bigint, text) to authenticated;

-- ③ 번호가 없던 기존 팀 — 등록 순서대로
do $b$
declare r record;
begin
  for r in select event_seq, coalesce(remark_local, '') || ' ' || coalesce(remark, '') as rmk from public.partner_bookings
            where nullif(btrim(coalesce(ext_no, '')), '') is null order by created_at nulls last, event_seq loop
    update public.partner_bookings set ext_no = public.partner_lgc_pick(r.event_seq, r.rmk) where event_seq = r.event_seq;
  end loop;
end $b$;
