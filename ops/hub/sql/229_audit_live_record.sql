-- ============================================================================
-- 229_audit_live_record.sql — 데이터 검수: 화면에서 돌린 결과도 기록 (2026-12-17)
--  Min 2026-12-17 「확인 필요 표기 오류 아니야?」→「ㅇㅇ」.
--  홈의 「확인 필요 N」은 audit_runs 의 마지막 줄(밤 00:30 자동 검수)을 읽는다 →
--  낮에 정리해도 다음 날 새벽까지 옛 숫자가 남았다(정리 뒤 1항목인데 홈은 7).
--   data_audit_live() = data_audit() 를 돌려 그 결과를 돌려주면서 audit_runs 에 한 줄 남긴다.
--   검수 화면이 data_audit 대신 이것을 부른다 → 화면을 열거나 [재검수]를 누르면 홈 숫자도 그때 것으로 바뀐다.
--   · 관리자 전용(data_audit 와 같은 선) · 세는 법은 밤 검수(audit_snapshot_take)와 같다(건수 > 0 인 항목 수, 참고 항목 charge_future 제외)
--   · 표본(행사번호·이름)은 저장하지 않는다 — 건수만 · 60일 지난 줄은 밤 검수가 지운다
--  (228 은 같은 날 보안 점검에서 쓴 번호 — 228_guard_live_rpc.sql.)  멱등. 되돌리기: drop function data_audit_live() — 화면은 data_audit 로 돌아간다.
-- ============================================================================
create or replace function public.data_audit_live()
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare v jsonb; v_items jsonb; v_need integer;
begin
  if not coalesce(is_admin(), false) then raise exception 'admin only' using errcode = '42501'; end if;
  v := data_audit();
  select coalesce(jsonb_agg(jsonb_build_object('key', e->>'key', 'sev', e->>'sev', 'count', (e->>'count')::bigint) order by e->>'key'), '[]'::jsonb),
         count(*) filter (where (e->>'count')::bigint > 0 and e->>'key' <> 'charge_future')
    into v_items, v_need
    from jsonb_array_elements(v) e
   where e ? 'key' and (e->>'count') ~ '^[0-9]+$';
  insert into audit_runs(need_n, items) values (coalesce(v_need, 0), v_items);
  return v;
end $function$;
revoke all on function public.data_audit_live() from public, anon;
grant execute on function public.data_audit_live() to authenticated;
