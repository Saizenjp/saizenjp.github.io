-- ============================================================================
-- 223_audit_fast.sql — 데이터 검수: 느린 네 항목을 같은 결과로 빠르게 (2026-12-14)
--  적용 2026-12-14(Min 「데이터 검수 실행 시간도 줄여줘」→「다시 실행해」). 적용 전 되돌림 시험: 옛 함수와 결과가 같음(깨끗한 자료 · 일부러 어긋나게 만든 자료 모두).
--  Min 2026-12-14 「데이터 검수 실행 시간도 줄여줘」. 항목별로 시간을 재 보니 네 항목이 대부분을 썼다:
--    방 정원 초과(room_over) · 개인번호 결번(seq_gap) · 고아 방배정(orphan_room) · 명단 수 불일치(count_mismatch).
--  까닭: 건수와 표본을 따로 계산해 같은 일을 두 번 했고, room_over 는 배정 줄마다 「그 방의 밤마다 인원」을 다시 셌다.
--  고침: 걸리는 줄을 한 번만 구해 건수와 표본이 같이 쓴다. room_over 는 방·밤별 인원을 한 번 만들어 두고 배정 줄과 조인한다
--        (첫 안은 배정 줄마다 그 표를 다시 훑어 오히려 느렸다 — 조인으로 바꾸고, 대상 줄들의 가장 이른 입실일보다 앞선 밤·배정은 미리 뺐다).
--  **결과(건수·표본 글·순서)는 바뀌지 않는다.** 판정식은 그대로다:
--    room_over = 배정 줄 a(퇴실일이 7일 전 이후)의 기간 안에서, 같은 방 배정들의 입실일을 밤으로 삼아 그 밤 인원의 최댓값 > 정원.
--  방식·멱등: 네 문장을 「그 문장의 시작 ~ 다음 문장의 시작」으로 찾아 통째로 바꾼다. 이미 바뀌어 있으면(⟪223⟫) 건너뛰고, 자리를 못 찾으면 오류.
-- ============================================================================
do $mig$
declare
  src text; i int; j int;
  h text := E'  res := res || jsonb_build_object(\n    ''key'',''';
  n_seq text := $q$  -- ⟪223⟫ 걸리는 팀을 한 번만 구한다
  res := res || (
    with bad as materialized (
      select event_seq from guest_members
      group by event_seq having max(seq_in_team) <> count(*) or min(seq_in_team) <> 1)
    select jsonb_build_object(
      'key','seq_gap','sev','warn',
      'count',(select count(*) from bad),
      'samples',(select coalesce(jsonb_agg(jsonb_build_object('event_seq',event_seq,'detail',detail)),'[]'::jsonb) from (
          select gm.event_seq,
                 coalesce(string_agg(distinct regexp_replace(gm.person_tag,'-[0-9]+[A-Za-z]*$',''),','),'')
                   || ' · seq ' || string_agg(gm.seq_in_team::text, ',' order by gm.seq_in_team) as detail
          from guest_members gm
          where gm.event_seq in (select event_seq from bad order by event_seq limit 20)
          group by gm.event_seq
          order by gm.event_seq limit 20) s)));
$q$;
  n_cnt text := $q$  -- ⟪223⟫ 두 표의 팀별 수를 한 번만 센다
  res := res || (
    with bad as materialized (
      select g.event_seq, g.n gn, p.n pn
      from (select event_seq, count(*) n from guest_members group by event_seq) g
      join (select event_seq, count(*) n from passengers group by event_seq) p using(event_seq)
      where g.n <> p.n)
    select jsonb_build_object(
      'key','count_mismatch','sev','warn',
      'count',(select count(*) from bad),
      'samples',(select coalesce(jsonb_agg(jsonb_build_object('event_seq',event_seq,'detail',detail)),'[]'::jsonb) from (
          select event_seq, ('명단 gm=' || gn || ' / pax=' || pn) as detail
          from bad order by event_seq limit 20) s)));
$q$;
  n_orp text := $q$  -- ⟪223⟫ 주인 없는 배정을 한 번만 찾는다
  res := res || (
    with bad as materialized (
      select r.event_seq, r.room_no, r.member_id from rooms r
      where r.member_id is not null and not exists (select 1 from guest_members m where m.id = r.member_id))
    select jsonb_build_object(
      'key','orphan_room','sev','error',
      'count',(select count(*) from bad),
      'samples',(select coalesce(jsonb_agg(jsonb_build_object('event_seq',event_seq,'detail',detail)),'[]'::jsonb) from (
          select event_seq, ('room ' || coalesce(room_no,'?') || ' · member_id=' || member_id) as detail
          from bad order by event_seq limit 20) s)));
$q$;
  n_ovr text := $q$  -- ⟪223⟫ 방·밤별 인원을 한 번 만들어 두고, 배정 줄마다 그 기간의 최댓값을 본다
  res := res || (
    with a as materialized (
      select r.id, r.event_seq, r.inventory_id, r.check_in, r.check_out
      from rooms r join room_inventory i on i.id = r.inventory_id
      where r.member_id is not null
        and r.check_out >= ((now() at time zone 'Asia/Tokyo')::date - 7)),
    lo as materialized (select min(check_in) d from a),   -- 이보다 이른 밤·이보다 일찍 끝난 배정은 어느 줄의 기간에도 들지 않는다
    st as materialized (   -- 그 방들의 밤 후보 = 같은 방 배정들의 입실일
      select distinct r2.inventory_id, r2.check_in as night
      from rooms r2
      where r2.member_id is not null and r2.check_in >= (select d from lo)
        and r2.inventory_id in (select inventory_id from a)),
    np as materialized (   -- 방·밤별 인원
      select st.inventory_id, st.night, coalesce(sum(b.assigned_pax),0) pax
      from st join rooms b on b.inventory_id = st.inventory_id and b.member_id is not null
                          and b.check_in <= st.night and b.check_out > st.night and b.check_out > (select d from lo)
      group by 1, 2),
    pk as (   -- 배정 줄마다 그 기간 안 밤들의 최댓값
      select a.id, max(np.pax) peak
      from a join np on np.inventory_id = a.inventory_id and np.night >= a.check_in and np.night < a.check_out
      group by a.id),
    ov as materialized (
      select a.id, a.event_seq, a.check_in, a.check_out, i.room_no, i.max_capacity, pk.peak
      from a join pk on pk.id = a.id join room_inventory i on i.id = a.inventory_id
      where pk.peak > i.max_capacity)
    select jsonb_build_object(
      'key','room_over','sev','error',
      'count',(select count(*) from ov),
      'samples',(select coalesce(jsonb_agg(jsonb_build_object('event_seq',event_seq,'detail',detail)),'[]'::jsonb) from (
          select event_seq,
                 ('room ' || coalesce(room_no,'?') || ' · ' || check_in || '~' || check_out
                  || ' · ' || peak || '/' || max_capacity || '名') as detail
          from ov order by event_seq limit 20) s)));
$q$;
begin
  src := pg_get_functiondef('public.data_audit()'::regprocedure);
  if position('⟪223⟫' in src) > 0 then return; end if;
  -- 뒤에서부터 바꾼다(앞 위치가 밀리지 않게): room_over → orphan_room → count_mismatch → seq_gap
  i := position(h || 'room_over''' in src); j := position(h || 'member_dup''' in src);
  if i = 0 or j <= i then raise exception '223: room_over 문장을 찾지 못했다'; end if;
  src := substr(src, 1, i - 1) || n_ovr || substr(src, j);
  i := position(h || 'orphan_room''' in src); j := position('  -- ⟪223⟫ 방·밤별' in src);
  if i = 0 or j <= i then raise exception '223: orphan_room 문장을 찾지 못했다'; end if;
  src := substr(src, 1, i - 1) || n_orp || substr(src, j);
  i := position(h || 'count_mismatch''' in src); j := position(h || 'dup_tag''' in src);
  if i = 0 or j <= i then raise exception '223: count_mismatch 문장을 찾지 못했다'; end if;
  src := substr(src, 1, i - 1) || n_cnt || substr(src, j);
  i := position(h || 'seq_gap''' in src); j := position('  -- ⟪223⟫ 두 표의' in src);
  if i = 0 or j <= i then raise exception '223: seq_gap 문장을 찾지 못했다'; end if;
  src := substr(src, 1, i - 1) || n_seq || substr(src, j);
  execute src;
end $mig$;
