-- ============================================================================
-- 231_audit_last.sql — 줄마다 「마지막으로 고친 사람 · 시각」 (2026-12-17)
--  Min 2026-12-17 「나머지 화면 진행」(메모 칸은 한 칸 그대로 두고 수정자·시각을 보여 준다).
--  audit_feed_named(230)는 최근 200줄까지만 읽는다 → 오래전에 고친 메모의 수정자가 빠진다.
--  audit_last(표, 줄 번호들, 범위) = 그 줄마다 가장 최근 변경 한 건(누가·언제·내가 안 본 남의 수정인지). 값은 내보내지 않는다.
--  활성 직원만 · anon 실행 불가 · 한 번에 500줄까지. 멱등. 되돌리기: drop function.
-- ============================================================================
create or replace function public.audit_last(p_table text, p_pks text[], p_scope text default null)
returns table(row_pk text, by_name text, changed_at timestamptz, fresh boolean)
language plpgsql security definer set search_path = public as $fn$
declare v_me text; v_at timestamptz;
begin
  if auth.uid() is null or not coalesce(is_active_staff(), false) then raise exception '권한 없음' using errcode = '42501'; end if;
  if p_table is null or p_pks is null then return; end if;
  v_me := nullif(current_setting('request.jwt.claims', true),'')::json->>'email';
  v_at := case when p_scope is null or p_scope = '*' then null else _seen_at(p_scope) end;
  return query
  select k.pk, 
    coalesce((select nullif(btrim(ua.name),'') from auth.users u join user_access ua on ua.user_id = u.id where u.email = l.changed_by limit 1), l.changed_by),
    l.changed_at,
    (v_at is not null and l.changed_at > v_at and l.changed_by is distinct from v_me)
  from (select distinct x as pk from unnest(p_pks[1:500]) x where x is not null) k
  cross join lateral (select a.changed_by, a.changed_at from audit_log a where a.table_name = p_table and a.row_pk = k.pk order by a.changed_at desc, a.id desc limit 1) l;
end $fn$;
revoke all on function public.audit_last(text,text[],text) from public, anon;
grant execute on function public.audit_last(text,text[],text) to authenticated;
