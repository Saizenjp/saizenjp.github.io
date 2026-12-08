-- ============================================================================
-- 209_inv_import_plain_first.sql — 재고 일괄 등록: 바코드 없는 줄은 바코드 없는 품목을 먼저 찾는다 (2026-12-08)
--
--  Min 2026-12-08 「진행」(재검수 3차에서 넘긴 1건).
--  문제: 206 뒤로 같은 이름 두 줄(바코드 없는 줄 · 바코드 있는 줄 — 사이즈가 다른 두 상품)이 두 품목으로 등록된다.
--        그 파일을 다시 올리면 바코드 없는 줄이 「이름이 같은 품목 2개」로 세어져 오류가 됐다(줄 순서가 반대면 통과 — 결과가 줄 순서에 달렸다).
--  고침: 바코드 없는 줄에서 같은 이름이 둘 이상이면, 바코드 없는 품목만 다시 센다. 정확히 하나면 그 품목을 갱신,
--        둘 이상이면 지금처럼 오류, 하나도 없으면(전부 바코드가 있는 같은 이름) 처음 센 수로 지금처럼 오류.
--  방법: inv_import 본문 글자 두 곳을 바꿔 다시 만든다(206 과 같은 방식 · 표지가 하나씩이 아니면 멈춘다). 지우는 문장 없음. 멱등.
--  화면 미리보기 SZCore.invImportCheck 도 같은 규칙(단위테스트). 00_VERIFY 209.
-- ============================================================================

do $do$
declare d text;
  a1 text := E'v_seen_ids uuid[] := ''{}'';';
  a2 text := E'        if v_n > 1 then raise exception ''같은 이름의 품목이 %개 — 바코드로 구분하세요'', v_n; end if;';
  n1 int; n2 int;
begin
  if to_regprocedure('public.inv_import(text,jsonb,text)') is null then raise notice '209: inv_import 없음 — 건너뜀'; return; end if;
  d := pg_get_functiondef('public.inv_import(text,jsonb,text)'::regprocedure);
  if position('⟪209⟫' in d) > 0 then raise notice '209: inv_import 이미 고쳐짐'; return; end if;
  n1 := (length(d) - length(replace(d, a1, ''))) / length(a1);
  n2 := (length(d) - length(replace(d, a2, ''))) / length(a2);
  if n1 <> 1 or n2 <> 1 then raise exception '209: inv_import 표지가 하나씩이 아니다(% %) — 206 적용 여부와 본문을 먼저 확인', n1, n2; end if;
  d := replace(d, a1, a1 || E' v_n0 int;');
  d := replace(d, a2,
       E'        if v_n > 1 and v_bc is null and v_cbc is null then   -- ⟪209⟫ 바코드 없는 줄 = 바코드 없는 품목을 먼저 찾는다\n'
    || E'          v_n0 := v_n;\n'
    || E'          select count(*), min(it.id::text)::uuid into v_n, v_id from inv_items it\n'
    || E'           where it.dept = p_dept and inv_name_norm(it.name_ko) = v_name\n'
    || E'             and it.barcode is null and it.case_barcode is null and not (it.id = any(v_seen_ids));\n'
    || E'          if v_n = 0 then v_n := v_n0; v_id := null; end if;\n'
    || E'        end if;\n'
    || a2);
  execute d;
end $do$;

-- 확인
-- select position('⟪209⟫' in pg_get_functiondef('public.inv_import(text,jsonb,text)'::regprocedure)) > 0;   -- true
