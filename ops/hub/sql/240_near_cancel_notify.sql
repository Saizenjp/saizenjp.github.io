-- ============================================================================
-- 240_near_cancel_notify.sql — 출발 임박 취소 → 마스터 휴대폰(텔레그램) 알림 (2026-12-24)
--  적용 2026-12-24(MCP apply_migration · Min 승인 「그것도 일단 적용해」). 적용 뒤 되돌림 시험으로 3일 뒤 출발 취소만 알림이 만들어짐을 확인.
--  Min 2026-12-24 「출발 임박 취소 알림 진행해」 — 화면의 띠(saizen-ops.js mountNearCancel)와 같은 기준을 휴대폰으로도 보낸다.
--   · 데이터 등록이 취소 이력(change_log entity='cancel_log')을 적을 때, **취소한 날부터 14일 안에 출발하는 것**만 골라 한 번 적을 때마다 한 통으로 보낸다.
--   · 보내는 내용 = 출발일 · 행사번호 · 인원 · 방이 배정돼 있었는지뿐(이름 없음). 10건까지 적고 나머지는 「외 N건」.
--   · 한 시간에 10통까지. 받는 사람·토큰은 235 그대로(notify_targets · Vault). 토큰이 없으면 아무것도 보내지 않는다.
--   · 알림이 실패해도 취소 처리·이력 기록은 막지 않는다.
--  멱등. 되돌리기: drop trigger trg_near_cancel_notify on change_log; drop function notify_near_cancel();
-- ============================================================================
create or replace function public.notify_near_cancel() returns trigger
language plpgsql security definer set search_path = public as $fn$
declare v_n int; v_txt text; v_sent int;
begin
  with c as (
    select btrim(regexp_replace(coalesce(n.changes->>'no', ''), '[^0-9A-Za-z-]', '', 'g')) as no,
           case when n.changes->>'dep' ~ '^\d{4}-\d{2}-\d{2}' then left(n.changes->>'dep', 10)::date end as dep,
           n.changes->>'kind' as kind,
           case when n.changes->>'pax' ~ '^\d{1,4}$' then (n.changes->>'pax')::int else 0 end as pax,
           case when n.changes->>'kind' = 'team' then case when jsonb_typeof(n.changes->'rooms') = 'array' then jsonb_array_length(n.changes->'rooms') else 0 end
                when coalesce(n.changes->>'room', '') <> '' then 1 else 0 end as roomed
      from newrows n where n.entity = 'cancel_log'
  ), g as (
    select no, dep, bool_or(kind = 'team') as team, case when bool_or(kind = 'team') then max(pax) else count(*) end as pax, sum(roomed) as roomed
      from c where dep between (now() at time zone 'Asia/Tokyo')::date and (now() at time zone 'Asia/Tokyo')::date + 14
     group by no, dep
  ), o as (select *, row_number() over (order by dep, no) as rn from g)
  select count(*), string_agg(to_char(dep, 'MM/DD') || ' 출발 #' || no || ' · ' || pax || '명' || case when team then ' (팀 전체)' else ' (일부)' end
                              || case when roomed > 0 then ' · 방 배정돼 있었음' else '' end, E'\n' order by rn) filter (where rn <= 10)
    into v_n, v_txt from o;
  if coalesce(v_n, 0) = 0 then return null; end if;
  select count(distinct at) into v_sent from notify_log where kind = 'near_cancel' and at > now() - interval '1 hour';
  if v_sent >= 10 then return null; end if;
  perform notify_telegram('near_cancel', '출발 임박 취소 ' || v_n || '건' || E'\n' || v_txt || case when v_n > 10 then E'\n외 ' || (v_n - 10) || '건' else '' end
                          || E'\n네임택·룸키·카트·석식·골프 준비를 확인해 주세요.', 'https://saizenjp.github.io/ops/', '운영 화면 열기');
  return null;
exception when others then
  return null;   -- 알림 때문에 취소 이력이 막히면 안 된다
end $fn$;
revoke all on function public.notify_near_cancel() from public, anon, authenticated;
drop trigger if exists trg_near_cancel_notify on public.change_log;
create trigger trg_near_cancel_notify after insert on public.change_log referencing new table as newrows for each statement execute function public.notify_near_cancel();
