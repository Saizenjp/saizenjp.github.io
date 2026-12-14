-- ============================================================================
-- 221_audit_single_norate_quote.sql — 데이터 검수 「수배 목록 싱글 요금 미정」: 먼 견적 건 제외 (2026-12-14)
--  Min 2026-12-13 「싱글 요금 미정 검수는 견적 단계 팀 빼는 게 맞을 듯」→ 데이터를 보니 「견적」 상태인 채 다녀간 팀·곧 도착하는 팀이 많아
--  견적을 통째로 빼면 챙겨야 할 건도 빠진다 → 「견적이면서 도착까지 30일 넘게 남은 팀」만 뺀다(Min 「권장안대로 진행해」).
--   · 견적이라도 도착이 30일 안으로 들어오면 다시 뜬다 · 확정 팀은 날짜와 무관하게 지금처럼 뜬다.
--  표본 줄의 날짜를 MM/DD → YYYY-MM-DD 로(내년 건이 올해 날짜로 읽혔다).
--  방식·멱등은 219 와 같다(함수 본문의 정해진 글자를 바꿈 — 이미 바뀌어 있으면 건너뜀, 자리를 못 찾으면 오류).
--  되돌리기: ⟪221⟫ 표시가 붙은 조건을 지우고 날짜 꼴을 되돌려 다시 만든다.
-- ============================================================================
do $mig$
declare
  src text;
  a1 text := $q$b.status is distinct from '대기' and b.seg_to >= v_today$q$;
  n1 text := $q$b.status is distinct from '대기' and not (b.status = '견적' and b.seg_from > v_today + 30) /* ⟪221⟫ 먼 견적 건 제외 */ and b.seg_to >= v_today$q$;
  a2 text := $q$(to_char(b.seg_from,'MM/DD')||' '||coalesce(b.rep_name,'')||' シングル '||o.single||'室')$q$;
  n2 text := $q$(to_char(b.seg_from,'YYYY-MM-DD')||' '||coalesce(b.rep_name,'')||' シングル '||o.single||'室')$q$;
begin
  src := pg_get_functiondef('public.data_audit()'::regprocedure);
  if position('⟪221⟫' in src) = 0 then
    if (length(src) - length(replace(src, a1, ''))) / length(a1) <> 2 or position(a2 in src) = 0 then
      raise exception '221: data_audit 에서 바꿀 자리를 찾지 못했다';
    end if;
    src := replace(src, a1, n1);
    src := replace(src, a2, n2);
    execute src;
  end if;
end $mig$;
