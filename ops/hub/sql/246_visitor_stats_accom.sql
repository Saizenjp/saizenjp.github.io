-- ============================================================================
-- 246_visitor_stats_accom.sql — 방문 통계를 숙소별로
--
--  Min 2026-12-24 「방문 통계도 숙소별로 볼 수 있게 해줘」
--  무엇을
--   · visitor_stats 에 넷째 인자 p_accom(숙소 이름 목록, 비우면 전체)을 더한다. 본문은 지금 DB 에 있는 것을 그대로 쓴다.
--   · 고른 숙소로 거르는 것: 연인원·회원/일반·평균 체류·실인원·재방문·성별·나이대·출발지·등급·연박·추이·개인 회원별.
--   · 거르지 않는 것: 숙소별 표(by_accom — 화면의 숙소 버튼이 이 숫자를 쓴다) · 「기존」을 가르는 이전 기록(다른 숙소로 왔던 사람도 기존).
--   · 돌려주는 range 에 accom 칸 — 화면은 이 칸이 있을 때만 숙소 버튼을 낸다.
--  인자가 하나 늘어 이름만 같은 함수가 둘 생기지 않게 옛 것을 지우고 새로 만든다(한 묶음으로 처리 — 중간에 실패하면 옛 것이 그대로 남는다).
--  앞의 세 인자만 넘기는 호출은 전과 같은 결과를 낸다.
--  멱등: 다시 실행하면 아무것도 바꾸지 않는다.
-- ============================================================================

do $mig$
declare
  d text; n text; pr record;
begin
  if to_regprocedure('public.visitor_stats(date,date,text,text[])') is not null then
    raise notice '246: already applied'; return;
  end if;
  d := pg_get_functiondef('public.visitor_stats(date,date,text)'::regprocedure);
  n := d;
  -- 바꿀 자리 5곳이 각각 정확히 한 번 있어야 한다
  for pr in select * from (values
      ($a$p_gran text DEFAULT 'month'::text)$a$, $b$p_gran text DEFAULT 'month'::text, p_accom text[] DEFAULT NULL::text[])$b$),
      (E'  with vis as (\n', E'  with av as (\n'),
      (E'      and coalesce(b.status,\'\') <> \'대기\'\n  )\n  select jsonb_build_object(\n',
       E'      and coalesce(b.status,\'\') <> \'대기\'\n  ),\n  vis as (\n    select * from av\n    where coalesce(cardinality(p_accom), 0) = 0 or coalesce(nullif(accom,\'\'),\'(미지정)\') = any(p_accom)\n  )\n  select jsonb_build_object(\n'),
      ($a$'to', p_to, 'gran', p_gran)$a$, $b$'to', p_to, 'gran', p_gran, 'accom', to_jsonb(coalesce(p_accom, '{}'::text[])))$b$),
      ($a$from vis group by coalesce(nullif(accom,''),'(미지정)')$a$, $b$from av group by coalesce(nullif(accom,''),'(미지정)')$b$)
    ) v(a, b)
  loop
    if (length(n) - length(replace(n, pr.a, ''))) <> length(pr.a) then
      raise exception '246: visitor_stats 본문이 예상과 다르다 — 바꾸지 않았다 (%)', left(pr.a, 40);
    end if;
    n := replace(n, pr.a, pr.b);
  end loop;
  drop function public.visitor_stats(date, date, text);
  execute n;
end $mig$;

revoke all on function public.visitor_stats(date, date, text, text[]) from public, anon;
grant execute on function public.visitor_stats(date, date, text, text[]) to authenticated, service_role;
notify pgrst, 'reload schema';
