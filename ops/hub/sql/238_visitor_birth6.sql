-- ============================================================================
-- 238_visitor_birth6.sql — 방문 통계: 나이대·재방문을 생년 6자리로도 계산
--
--  Min 2026-12-23 「지난 통계 기록이 모두 삭제된 게 맞음? 그럼 안 되는데」
--  왜
--   귀국일이 지난 손님의 생년월일(passengers.birth)은 매일 밤 자동으로 지운다(개인정보 보관 최소화, 2026-12-17 적용).
--   그런데 visitor_stats 는 나이대와 「같은 사람인가」(이름 + 생년월일)를 그 칸으로만 봤다.
--    · 지난 손님의 나이대가 전부 「미상」
--    · 지난 기록에는 생년월일이 없고 이번 손님에게는 있어, 다시 온 손님이 「신규」로 세어짐
--    · 지난 손님끼리는 이름만 같으면 한 사람으로 묶임
--   생년 6자리(birth_yymmdd)는 지우지 않고 남아 있고, 두 칸이 다 있는 손님에서 값이 모두 같은 것을 확인했다.
--  무엇을
--   · birth6_date(6자리, 기준일) — 6자리를 날짜로. 기준일의 해보다 큰 두 자리 해는 1900년대로 본다. 없는 날짜는 null.
--   · visitor_stats 의 pa.birth 세 자리를 coalesce(pa.birth, birth6_date(…)) 로. 나머지 본문은 그대로.
--   지운 생년월일을 되살려 저장하지 않는다. 자동 삭제도 그대로 둔다.
--  멱등: 다시 실행하면 아무것도 바꾸지 않는다.
-- ============================================================================

create or replace function public.birth6_date(p_six text, p_at date)
returns date
language sql
immutable
set search_path to 'public'
as $function$
  select case when q.m between 1 and 12 and q.d >= 1
               and q.d <= extract(day from (make_date(q.y, q.m, 1) + interval '1 month' - interval '1 day'))::int
              then make_date(q.y, q.m, q.d) end
    from (select case when substr(s.x, 1, 2)::int > extract(year from coalesce(p_at, date '2026-12-31'))::int - 2000 then 1900 else 2000 end
                 + substr(s.x, 1, 2)::int as y,
                 case when substr(s.x, 3, 2)::int between 1 and 12 then substr(s.x, 3, 2)::int end as m,
                 substr(s.x, 5, 2)::int as d
            from (select btrim(p_six) as x where btrim(coalesce(p_six, '')) ~ '^[0-9]{6}$') s) q
$function$;
revoke all on function public.birth6_date(text, date) from public, anon;
grant execute on function public.birth6_date(text, date) to authenticated, service_role;

do $mig$
declare
  d text := pg_get_functiondef('public.visitor_stats(date,date,text)'::regprocedure);
  n text;
begin
  if position('birth6_date' in d) > 0 then
    raise notice '238: already applied'; return;
  end if;
  n := d;
  if position(E'      pa.birth,\n' in n) = 0
     or position('case when pa.birth is null then -1' in n) = 0
     or position('age(b.dep_date, pa.birth)' in n) = 0
     or position(E'nm, pa.birth\n' in n) = 0 then
    raise exception '238: visitor_stats 본문이 예상과 다르다 — 바꾸지 않았다';
  end if;
  n := replace(n, E'      pa.birth,\n', E'      coalesce(pa.birth, birth6_date(pa.birth_yymmdd, b.dep_date)) as birth,\n');
  n := replace(n, 'case when pa.birth is null then -1', 'case when coalesce(pa.birth, birth6_date(pa.birth_yymmdd, b.dep_date)) is null then -1');
  n := replace(n, 'age(b.dep_date, pa.birth)', 'age(b.dep_date, coalesce(pa.birth, birth6_date(pa.birth_yymmdd, b.dep_date)))');
  n := replace(n, E'nm, pa.birth\n', E'nm, coalesce(pa.birth, birth6_date(pa.birth_yymmdd, b.dep_date)) as birth\n');
  execute n;
end $mig$;
