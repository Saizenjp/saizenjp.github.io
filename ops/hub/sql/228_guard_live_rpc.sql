-- ============================================================================
-- 228_guard_live_rpc.sql — 안내 모니터 실시간 함수 2개 · 변경 이력 조회에 「활성 직원」 확인 (2026-12-17)
--  2026-12-17 오전 별도 보안 점검에서 승인받아 운영 DB 에 적용한 내용을 그대로 옮겨 적은 기록 파일이다
--  (적용 기록 supabase_migrations 의 228_guard_live_rpc 문장과 같다 — 저장소에는 같은 날 뒤늦게 넣음).
--   ① _signage_course_live(date)(코스 배정 = 조 편성 실시간) · _signage_dinner_live(date)(석식 배정 실시간):
--      로그인한 호출은 활성 직원(is_active_staff)만. 로그인 없는 호출은 기기 키 래퍼(signage_*) 경유뿐이라 그대로 통과.
--      본문 첫 「begin」 바로 뒤에 확인을 끼운다 — 「begin」 줄이 정확히 한 번이 아니면 적용하지 않는다. 이미 「-- 228:」 표시가 있으면 건너뛴다(멱등).
--   ② audit_feed(변경 이력 조회): audit_log 표 읽기 조건(active_staff_only)과 같게 활성 직원만.
--  권한: 세 함수 모두 anon 실행 불가 · authenticated 실행.
--  ⚠ 이미 적용됨 — 다시 실행해도 ①은 건너뛰고 ②는 같은 본문으로 다시 만든다.
-- ============================================================================
do $chk$
declare f text; d text;
begin
  foreach f in array array['public._signage_course_live(date)', 'public._signage_dinner_live(date)'] loop
    if to_regprocedure(f) is null then
      raise exception '228: % 가 없다', f;
    end if;
    d := pg_get_functiondef(to_regprocedure(f));
    if strpos(d, '-- 228:') = 0
       and (length(d) - length(replace(d, E'\nbegin\n', ''))) / length(E'\nbegin\n') <> 1 then
      raise exception '228: % 본문에 「begin」 줄이 정확히 한 번이 아니다 — 운영 본문을 확인', f;
    end if;
  end loop;
  if to_regprocedure('public.audit_feed(text,text,integer,integer)') is null then
    raise exception '228: audit_feed(text,text,integer,integer) 가 없다';
  end if;
  if to_regprocedure('public.is_active_staff()') is null then
    raise exception '228: is_active_staff() 가 없다 — 199 부터 적용';
  end if;
end $chk$;

do $do$
declare
  f text; nm text; d text; g text;
begin
  foreach f in array array['public._signage_course_live(date)', 'public._signage_dinner_live(date)'] loop
    nm := split_part(split_part(f, '.', 2), '(', 1);
    d  := pg_get_functiondef(to_regprocedure(f));
    if strpos(d, '-- 228:') > 0 then
      raise notice '228: % 는 이미 확인이 들어 있다 — 건너뜀', nm;
      continue;
    end if;
    g := E'\nbegin\n'
      || E'  -- 228: 로그인한 호출은 활성 직원만. 로그인 없는 호출은 기기 키 래퍼(signage_*) 경유뿐이라 통과.\n'
      || E'  if auth.uid() is not null and not coalesce(is_active_staff(), false) then\n'
      || format(E'    raise exception %L using errcode = %L;\n', nm || ': 권한 없음(활성 직원만)', '42501')
      || E'  end if;\n';
    d := replace(d, E'\nbegin\n', g);
    if (length(d) - length(replace(d, '-- 228:', ''))) / length('-- 228:') <> 1 then
      raise exception '228: % 삽입 결과가 예상과 다르다 — 적용하지 않음', nm;
    end if;
    execute d;
  end loop;
end $do$;
revoke all     on function public._signage_course_live(date) from public, anon;
revoke all     on function public._signage_dinner_live(date) from public, anon;
grant  execute on function public._signage_course_live(date) to authenticated;
grant  execute on function public._signage_dinner_live(date) to authenticated;

create or replace function public.audit_feed(p_table text default null, p_row_pk text default null,
                                             p_limit integer default 40, p_offset integer default 0)
returns table(id bigint, table_name text, op text, row_pk text, changed_by text,
              changed_at timestamptz, changed_fields text[])
language plpgsql stable security definer set search_path = public as $fn$
begin
  -- 228: audit_log 표 읽기 조건(active_staff_only)과 같게
  if not coalesce(is_active_staff(), false) then
    raise exception 'audit_feed: 권한 없음(활성 직원만)' using errcode = '42501';
  end if;
  return query
  select a.id, a.table_name, a.op, a.row_pk, a.changed_by, a.changed_at, a.changed_fields
    from audit_log a
   where (p_table is null or a.table_name = any(string_to_array(p_table, ',')))
     and (p_row_pk is null or a.row_pk = p_row_pk)
   order by a.changed_at desc, a.id desc
   limit greatest(1, least(p_limit, 200)) offset greatest(0, p_offset);
end $fn$;
revoke all     on function public.audit_feed(text,text,integer,integer) from public, anon;
grant  execute on function public.audit_feed(text,text,integer,integer) to authenticated;
