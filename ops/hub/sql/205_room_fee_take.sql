-- ============================================================================
-- 205_room_fee_take.sql — 방배정 해제 [되돌리기]가 싱글차지·별채 사전신청비도 되살리게 (2026-12-04)
--
--  Min 2026-12-04 「권장안대로」(11월 검수 결정 대기 — 배정 해제를 되돌려도 함께 지워진 싱글차지는 돌아오지 않는다).
--  문제: 해제 때 room_fee_clear(178)가 청구 행을 지우고 지운 개수만 돌려준다. 방배정 권한 계정은 transactions 를 읽지 못해(RLS settle·pos)
--        무엇을 지웠는지 알 수 없었다 → 되돌리기가 방만 살리고 요금은 잃었다.
--  해결: room_fee_take = room_fee_clear 와 같은 검사·같은 삭제 조건, 대신 지운 행의 되살리기 재료(구분·팀·사람·박수·단가·선불·설명)를 jsonb 로 돌려준다.
--        화면은 그 값으로 room_fee_record(178)를 다시 부른다(권한·검사는 그 함수 그대로). room_fee_clear 는 그대로 둔다(옛 화면 캐시 호환).
--  권한: security definer · search_path public · authenticated 만 실행(anon·public 없음) — room_fee_clear 와 같다.
--  멱등(create or replace). 00_VERIFY 205.
-- ============================================================================

create or replace function public.room_fee_take(p_kind text, p_seq bigint, p_room_no text, p_member uuid default null)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_out jsonb;
begin
  if not coalesce(has_any_area(array['room']), false) then
    raise exception '권한 없음(방배정)' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('single_charge', 'byeolche_charge') then
    raise exception '이 함수는 싱글차지(single_charge)·별채 사전신청비(byeolche_charge)만 지운다(받은 값 %)', p_kind using errcode = '22023';
  end if;
  if p_seq is null or btrim(coalesce(p_room_no, '')) = '' then
    raise exception '팀·방 이름이 비었다(비우면 그 팀의 항목이 전부 지워진다)' using errcode = '22023';
  end if;
  if not exists (select 1 from room_inventory i where i.room_no = p_room_no) then
    raise exception '객실 마스터에 없는 방 이름이다(%) — 방 이름 일부로는 지우지 않는다', p_room_no using errcode = '22023';
  end if;

  with del as (
    delete from transactions t
     where t.event_seq = p_seq
       and t.category  = p_kind
       and strpos(coalesce(t.description, ''), p_room_no) > 0
       and (p_member is null or t.member_id = p_member)
    returning t.category, t.event_seq, t.member_id, t.qty, t.unit_price, t.settle_status, t.description
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'kind', category, 'seq', event_seq, 'member', member_id,
           'nights', qty, 'unit', unit_price, 'prepaid', (settle_status = 'prepaid_merit'), 'desc', description)), '[]'::jsonb)
    into v_out from del;
  return v_out;
end $function$;

revoke all on function public.room_fee_take(text, bigint, text, uuid) from public, anon;
grant execute on function public.room_fee_take(text, bigint, text, uuid) to authenticated;

-- 확인
-- select has_function_privilege('anon','public.room_fee_take(text,bigint,text,uuid)','execute');            -- false
-- select has_function_privilege('authenticated','public.room_fee_take(text,bigint,text,uuid)','execute');   -- true
