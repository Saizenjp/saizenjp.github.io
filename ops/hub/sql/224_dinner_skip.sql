-- ============================================================================
-- 224_dinner_skip.sql — 夕食除外를 날짜별로 (2026-12-14)
--  적용 2026-12-14(MCP apply_migration · Min 승인 「응」). 적용 전 되돌림 시험: 한 팀을 그날만 빼면 모니터 합계가 그 팀 인원만큼 줄고 다른 모양의 재계산과 같음.
--  Min 2026-12-14 「머무는 동안 전부가 아니라 1일 1일 관리가 필요함」.
--  지금까지 夕食除外는 print_overrides.excluded 하나(팀 단위 — 머무는 동안 전부 빠진다)였다.
--  ① dinner_skip — (날짜, 행사번호) → 사유. 그 날짜의 석식에서만 빠진다(조·중식은 그대로). 되돌리면 행 삭제.
--     쓰기 = print·front·kitchen(석식 장소 145 와 같다) · RESTRICTIVE active_staff_only(189).
--  ② _signage_dinner_live — 그날 dinner_skip 줄이 있는 팀도 명단·합계에서 뺀다(2층 석식 모니터·로비 요약이 이 함수를 쓴다).
--  ③ data_audit ⑮ dinner_check — 재계산 쪽 두 쿼리도 같은 조건을 넣어 대조가 계속 맞게(§3-3).
--  옛 열(print_overrides.excluded)은 그대로 읽는다(값이 남아 있으면 전 기간 제외로 본다) — 화면은 이제 날짜별만 쓴다.
--  방식·멱등: ②③은 함수 본문에서 그 줄만 바꾼다. 이미 바뀌어 있으면(⟪224⟫) 건너뛰고, 자리를 못 찾으면 오류로 멈춘다.
--  되돌리기: ②③의 ⟪224⟫ 조건을 빼고 drop table dinner_skip.
-- ============================================================================
create table if not exists public.dinner_skip (
  dinner_date date   not null,
  event_seq   bigint not null references public.bookings(event_seq) on delete cascade,
  reason      text,
  updated_by  text,
  updated_at  timestamptz not null default now(),
  primary key (dinner_date, event_seq)
);
create index if not exists idx_dinner_skip_seq on public.dinner_skip(event_seq);
alter table public.dinner_skip enable row level security;
revoke all on public.dinner_skip from anon;
drop policy if exists dinner_skip_sel on public.dinner_skip;
create policy dinner_skip_sel on public.dinner_skip for select to authenticated using (true);
drop policy if exists dinner_skip_ins on public.dinner_skip;
create policy dinner_skip_ins on public.dinner_skip for insert to authenticated
  with check (has_any_area(array['print','front','kitchen']));
drop policy if exists dinner_skip_upd on public.dinner_skip;
create policy dinner_skip_upd on public.dinner_skip for update to authenticated
  using (has_any_area(array['print','front','kitchen'])) with check (has_any_area(array['print','front','kitchen']));
drop policy if exists dinner_skip_del on public.dinner_skip;
create policy dinner_skip_del on public.dinner_skip for delete to authenticated
  using (has_any_area(array['print','front','kitchen']));
drop policy if exists active_staff_only on public.dinner_skip;
create policy active_staff_only on public.dinner_skip as restrictive for all to authenticated
  using ((select public.is_active_staff())) with check ((select public.is_active_staff()));
drop trigger if exists dinner_skip_updated on public.dinner_skip;
create trigger dinner_skip_updated before update on public.dinner_skip
  for each row execute function set_updated_at();

do $mig$
declare
  src text;
  a1 text := $q$coalesce(po.excluded, false) as excluded,$q$;
  n1 text := $q$(coalesce(po.excluded, false) or exists (select 1 from dinner_skip ds where ds.event_seq = b.event_seq and ds.dinner_date = v_d)) as excluded,  -- ⟪224⟫ 날짜별 夕食除外$q$;
  a2 text := $q$and not coalesce(po.excluded,false)$q$;
  n2 text := $q$and not coalesce(po.excluded,false) and not exists (select 1 from dinner_skip ds where ds.event_seq=b.event_seq and ds.dinner_date=v_today) /* ⟪224⟫ */$q$;
begin
  src := pg_get_functiondef('public._signage_dinner_live(date)'::regprocedure);
  if position('⟪224⟫' in src) = 0 then
    if (length(src) - length(replace(src, a1, ''))) / length(a1) <> 1 then raise exception '224: _signage_dinner_live 에서 바꿀 자리를 찾지 못했다'; end if;
    execute replace(src, a1, n1);
  end if;
  src := pg_get_functiondef('public.data_audit()'::regprocedure);
  if position('⟪224⟫' in src) = 0 then
    if (length(src) - length(replace(src, a2, ''))) / length(a2) <> 2 then raise exception '224: data_audit 에서 바꿀 자리를 찾지 못했다'; end if;
    execute replace(src, a2, n2);
  end if;
end $mig$;
