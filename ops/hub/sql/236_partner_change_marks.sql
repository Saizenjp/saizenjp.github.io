-- ============================================================================
-- 236_partner_change_marks.sql — 수배 목록: 현장에서 바꾼 것 / 수배서가 바뀐 것을 따로 (2026-12-22)
--  적용 2026-12-22(MCP apply_migration · Min 승인). 적용 전 되돌림 시험 통과.
--  Min 2026-12-22 「수배서에서 호텔, 골프장, 송영 내용 변경할 수 있는 기능 · 바뀐 건에는 변경된 표시(빨간 원)」
--                 「현장에서 변경한 것과 수배서가 변경된 이력은 따로 관리」.
--  ① 현장 = partner_ops.chg (jsonb): 처음 값과 바꾼 사람·시각. 비어 있으면 바꾼 것이 없다.
--       { hotel|rooms|golf: {from, by, at},  disp: {ch:['날짜|구간'], off:['날짜|구간'], was:[처음 줄], by, at} }
--       disp.off = 자동 송영 계획 중 화면에서 지운 구간(다시 나오지 않게). 화면이 계산해 저장한다(규칙·단위시험 = saizen-core.js partnerChgNext·partnerDispDiff).
--  ② 수배서 = partner_src_log: 엠클릭·수배서를 다시 올려 원본이 달라지면 DB 가 스스로 한 줄 남긴다(일정·인원·대표·상품·현지비고·요청 호텔/객실/골프 · 대표의 항공편 · 명단 이름).
--       changes = {항목: [전, 후]} · 명단은 names:[[전, 후]…]. 같은 저장 안의 여러 변경은 한 줄로 모은다. 값이 같은 재등록은 남기지 않는다. 여권·생년은 남기지 않는다.
--       읽기 = 그 상품을 볼 수 있는 계정 · 쓰기 = 아무도 못 한다(트리거만).
--  지난 변경은 만들지 않는다(이 파일을 적용한 뒤부터 쌓인다). 멱등.
--  되돌리기: 트리거 2·함수 3·표 partner_src_log 를 지우고 alter table public.partner_ops drop column chg;
-- ============================================================================
alter table public.partner_ops add column if not exists chg jsonb;
do $$ begin
  if not exists (select 1 from pg_constraint where conname='partner_ops_chg_obj') then
    alter table public.partner_ops add constraint partner_ops_chg_obj check (chg is null or jsonb_typeof(chg)='object');
  end if;
end $$;
comment on column public.partner_ops.chg is '현장에서 바꾼 내용(처음 값·바꾼 사람·시각) — SQL 236';

create table if not exists public.partner_src_log (
  id         bigint generated always as identity primary key,
  event_seq  bigint not null references public.partner_bookings(event_seq) on delete cascade,
  txn        bigint not null default txid_current(),
  src        text,
  changes    jsonb not null check (jsonb_typeof(changes)='object'),
  changed_by text,
  changed_at timestamptz not null default now(),
  unique (event_seq, txn)
);
alter table public.partner_src_log enable row level security;
revoke all on public.partner_src_log from anon, authenticated;
grant select on public.partner_src_log to authenticated;
drop policy if exists partner_src_log_sel on public.partner_src_log;
create policy partner_src_log_sel on public.partner_src_log for select to authenticated using (
  exists (select 1 from public.partner_bookings b where b.event_seq = partner_src_log.event_seq and (is_admin() or has_any_read_area(array['partner_' || b.brand]))));
drop policy if exists active_staff_only on public.partner_src_log;
create policy active_staff_only on public.partner_src_log as restrictive for all to authenticated
  using ((select public.is_active_staff())) with check ((select public.is_active_staff()));

create or replace function public._partner_src_add(p_seq bigint, p_ch jsonb) returns void
language plpgsql security definer set search_path = public as $fn$
declare v_by text; v_src text;
begin
  if p_ch is null or p_ch = '{}'::jsonb then return; end if;
  select coalesce(nullif(btrim(a.name), ''), auth.jwt() ->> 'email') into v_by from user_access a where a.user_id = auth.uid();
  select source into v_src from partner_bookings where event_seq = p_seq;
  insert into partner_src_log as l (event_seq, src, changes, changed_by) values (p_seq, v_src, p_ch, v_by)
  on conflict (event_seq, txn) do update set changes = l.changes || excluded.changes
    || case when l.changes ? 'names' and excluded.changes ? 'names' then jsonb_build_object('names', (l.changes -> 'names') || (excluded.changes -> 'names')) else '{}'::jsonb end;
end $fn$;
revoke all on function public._partner_src_add(bigint, jsonb) from public, anon, authenticated;

create or replace function public._partner_bookings_src_trg() returns trigger
language plpgsql security definer set search_path = public as $fn$
declare c jsonb := '{}'::jsonb; r record; f jsonb; g jsonb;
begin
  for r in select * from (values
      ('from', old.seg_from::text, new.seg_from::text), ('to', old.seg_to::text, new.seg_to::text), ('pax', old.pax::text, new.pax::text),
      ('rep', old.rep_name, new.rep_name), ('product', old.product_name, new.product_name), ('remark', left(old.remark_local, 1000), left(new.remark_local, 1000))
    ) as v(k, a, b) loop
    if btrim(coalesce(r.a, '')) is distinct from btrim(coalesce(r.b, '')) then c := c || jsonb_build_object(r.k, jsonb_build_array(btrim(coalesce(r.a, '')), btrim(coalesce(r.b, '')))); end if;
  end loop;
  if old.form is distinct from new.form and jsonb_typeof(old.form) = 'object' and jsonb_typeof(new.form) = 'object' then
    if btrim(coalesce(old.form ->> 'hotelWish', '')) <> btrim(coalesce(new.form ->> 'hotelWish', '')) then c := c || jsonb_build_object('hotel', jsonb_build_array(btrim(coalesce(old.form ->> 'hotelWish', '')), btrim(coalesce(new.form ->> 'hotelWish', '')))); end if;
    f := jsonb_build_array(coalesce(old.form -> 'twin', '0'), coalesce(old.form -> 'dbl', '0'), coalesce(old.form -> 'single', '0'), coalesce(old.form -> 'triple', '0'));
    g := jsonb_build_array(coalesce(new.form -> 'twin', '0'), coalesce(new.form -> 'dbl', '0'), coalesce(new.form -> 'single', '0'), coalesce(new.form -> 'triple', '0'));
    if f <> g then c := c || jsonb_build_object('rooms', jsonb_build_array(f, g)); end if;
    if jsonb_typeof(old.form -> 'golf') = 'array' and jsonb_typeof(new.form -> 'golf') = 'array' then
      select coalesce(jsonb_agg(jsonb_build_object('d', x ->> 'date', 'c', coalesce(nullif(x ->> 'course', ''), x ->> 'wish', ''), 't', coalesce(x ->> 'tee', '')) order by x ->> 'date'), '[]') into f from jsonb_array_elements(old.form -> 'golf') x;
      select coalesce(jsonb_agg(jsonb_build_object('d', x ->> 'date', 'c', coalesce(nullif(x ->> 'course', ''), x ->> 'wish', ''), 't', coalesce(x ->> 'tee', '')) order by x ->> 'date'), '[]') into g from jsonb_array_elements(new.form -> 'golf') x;
      if f <> g then c := c || jsonb_build_object('golf', jsonb_build_array(f, g)); end if;
    end if;
  end if;
  perform _partner_src_add(new.event_seq, c);
  return null;
exception when others then raise warning 'partner_src_log: %', sqlerrm; return null;   -- 기록 때문에 등록이 막히면 안 된다
end $fn$;
revoke all on function public._partner_bookings_src_trg() from public, anon, authenticated;
drop trigger if exists trg_partner_src on public.partner_bookings;
create trigger trg_partner_src after update on public.partner_bookings for each row execute function public._partner_bookings_src_trg();

create or replace function public._partner_members_src_trg() returns trigger
language plpgsql security definer set search_path = public as $fn$
declare c jsonb := '{}'::jsonb; a text; b text;
begin
  if new.is_rep then
    a := btrim(concat_ws(' ', nullif(btrim(old.dep_flight), ''), nullif(btrim(old.loc_arr_time), ''))); b := btrim(concat_ws(' ', nullif(btrim(new.dep_flight), ''), nullif(btrim(new.loc_arr_time), '')));
    if a <> b then c := c || jsonb_build_object('fin', jsonb_build_array(a, b)); end if;
    a := btrim(concat_ws(' ', nullif(btrim(old.ret_flight), ''), nullif(btrim(old.ret_dep_time), ''))); b := btrim(concat_ws(' ', nullif(btrim(new.ret_flight), ''), nullif(btrim(new.ret_dep_time), '')));
    if a <> b then c := c || jsonb_build_object('fout', jsonb_build_array(a, b)); end if;
  end if;
  if btrim(coalesce(old.name_kr, '')) <> btrim(coalesce(new.name_kr, '')) then c := c || jsonb_build_object('names', jsonb_build_array(jsonb_build_array(btrim(coalesce(old.name_kr, '')), btrim(coalesce(new.name_kr, ''))))); end if;
  perform _partner_src_add(new.event_seq, c);
  return null;
exception when others then raise warning 'partner_src_log: %', sqlerrm; return null;
end $fn$;
revoke all on function public._partner_members_src_trg() from public, anon, authenticated;
drop trigger if exists trg_partner_src on public.partner_members;
create trigger trg_partner_src after update of dep_flight, loc_arr_time, ret_flight, ret_dep_time, name_kr on public.partner_members for each row execute function public._partner_members_src_trg();
