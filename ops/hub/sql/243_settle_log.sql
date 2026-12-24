-- ============================================================================
-- 243_settle_log.sql — 통합 정산에서 누가 무엇을 바꿨는지 (2026-12-24)
--  Min 2026-12-24 「통합정산 이쪽도 누가 뭘 변경한 지 알아야하니까 저장 버튼을 만들어야 함」
--   ① 싱글 추가 요금(fee_rules)은 변경 기록이 남지 않고 있었다 → 감사 트리거를 단다(이 파일을 적용한 뒤의 변경부터 남는다).
--   ② settle_log(달, 팀) = 정산 변경 기록을 「이전 값 → 바꾼 값」으로 돌려준다. 팀을 주면 그 팀(추가 비용 + 양쪽 확인), 안 주면 그 달(환율·싱글 요금·팀 추가 비용).
--      공용 변경 이력(audit_feed_named)은 어느 칸이 바뀌었는지만 보여 준다. 금액이 들어 있으므로 정산 읽기 권한만.
--   ③ 지상비(lodge)·송영비(transport)도 팀마다 고칠 수 있게 settle_items 의 종류를 넓힌다. auto_amount = 고칠 때의 자동 계산값(그 뒤 예약이 바뀌면 화면이 알린다).
--      Min 2026-12-24 「지상비, 송영 부분을 분리해서 기재해놓고 특이사항 발생 때는 그 부분을 수정하는 경우도 있으니」
--  멱등. 되돌리기: 함수·트리거·auto_amount 열 drop, settle_items_kind_check 를 241 의 세 종류로.
-- ============================================================================
drop trigger if exists trg_audit_fee_rules on public.fee_rules;
create trigger trg_audit_fee_rules after insert or update or delete on public.fee_rules for each row execute function audit_row('code');

create or replace function public.settle_log(p_ym text, p_seq bigint default null, p_limit integer default 100)
returns table(id bigint, at timestamptz, by_name text, side text, tbl text, op text, event_seq bigint, event_no text, item text, label text, diff jsonb)
language plpgsql stable security definer set search_path = public as $fn$
begin
  if not has_any_read_area(array['settle']) then raise exception 'forbidden' using errcode = '42501'; end if;
  return query
  select a.id::bigint, a.changed_at, coalesce(nullif(btrim(u.name), ''), a.changed_by), case when u.dept = 'merit' then 'merit' when coalesce(u.dept, '') <> '' then 'saizen' end,
         a.table_name::text, a.op::text, s.seq, b.event_no::text, coalesce(j.d->>'kind', case when a.table_name = 'fee_rules' then j.d->>'facility' end), j.d->>'label', x.diff
    from audit_log a
    cross join lateral (select coalesce(a.new_data, a.old_data, '{}'::jsonb) as d) j
    cross join lateral (select case when a.table_name in ('settle_items', 'settle_checks') then (j.d->>'event_seq')::bigint end as seq) s
    left join bookings b on b.event_seq = s.seq
    left join lateral (select ua.name, ua.dept from auth.users au join user_access ua on ua.user_id = au.id where au.email = a.changed_by limit 1) u on true
    cross join lateral (
      select coalesce(jsonb_object_agg(k, jsonb_build_array(a.old_data->k, a.new_data->k)), '{}'::jsonb) as diff
        from unnest(array['rate','base_date','amount','qty','unit_price','payer','waived','note','label','active','confirmed_at','merit_at','saizen_at']) k
       where coalesce(nullif(a.old_data->k, 'null'::jsonb), 'false'::jsonb) is distinct from coalesce(nullif(a.new_data->k, 'null'::jsonb), 'false'::jsonb)) x
   where x.diff <> '{}'::jsonb
     and case when p_seq is not null then a.table_name in ('settle_items', 'settle_checks') and s.seq = p_seq
              else (a.table_name = 'settle_fx' and a.row_pk = p_ym) or (a.table_name = 'fee_rules' and a.row_pk like 'single\_use\_%') or (a.table_name = 'settle_items' and b.session_ym = p_ym) end
   order by a.changed_at desc, a.id desc
   limit greatest(1, least(p_limit, 300));
end $fn$;
revoke all on function public.settle_log(text, bigint, integer) from public, anon, authenticated;
grant execute on function public.settle_log(text, bigint, integer) to authenticated;

alter table public.settle_items add column if not exists auto_amount integer;
alter table public.settle_items drop constraint if exists settle_items_kind_check;
alter table public.settle_items add constraint settle_items_kind_check check (kind in ('lodge','transport','single','cart','manual'));
