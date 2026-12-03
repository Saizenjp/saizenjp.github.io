-- ============================================================================
-- 203_audit_drop_block_over.sql — 데이터 검수에서 「수배 목록 호텔 블록 초과」(partner_block_over) 를 뺀다 (2026-12-03)
--
--  Min 2026-12-03: 「워싱턴 호텔 기본 블록 객실 수 초과한 것은 현장에 그대로 전달이 되기 때문에 블록을 알아서 추가하는 방식」
--   → 블록 초과는 문제가 아니다. 화면(partner_ops.html)은 블록 띠·팀 상세에 「추가 N실」 안내만 하고 「확인」 칩에서 뺐다.
--     그 짝이던 data_audit ㉓(SQL 160·161)도 같이 뺀다 — 화면과 검수가 같은 것을 세도록(§3-3).
--  방법: data_audit() 본문에서 「-- ㉓」 줄부터 「-- ㉔」 줄 앞까지를 잘라 다시 만든다. ㉔(싱글 요금 미정)·골프장 블록은 그대로.
--  멱등: partner_block_over 가 이미 없으면 아무것도 하지 않는다. ㉓·㉔ 표지가 하나씩이 아니면 멈춘다.
--  되돌리기: 161 의 ㉓ 블록(본문 넣기)을 다시 넣는다.
--  00_VERIFY 203. 160·161 행은 ㉓ 없이도 통과하도록 바꿨다.
-- ============================================================================

do $do$
declare d text; i int; j int;
begin
  if to_regprocedure('public.data_audit()') is null then raise notice '203: data_audit() 없음 — 건너뜀'; return; end if;
  d := pg_get_functiondef('public.data_audit()'::regprocedure);
  if position('partner_block_over' in d) = 0 then raise notice '203: partner_block_over 이미 없음 — 할 일 없음'; return; end if;
  if (length(d) - length(replace(d, E'\n  -- ㉓', ''))) / length(E'\n  -- ㉓') <> 1
     or (length(d) - length(replace(d, E'\n  -- ㉔', ''))) / length(E'\n  -- ㉔') <> 1 then
    raise exception '203: ㉓·㉔ 표지가 하나씩이 아니다 — 본문을 먼저 확인';
  end if;
  i := position(E'\n  -- ㉓' in d);
  j := position(E'\n  -- ㉔' in d);
  if not (i > 0 and j > i) then raise exception '203: ㉓ 가 ㉔ 앞에 없다'; end if;
  d := substr(d, 1, i) || substr(d, j + 1);
  if position('partner_block_over' in d) > 0 then raise exception '203: 자른 뒤에도 partner_block_over 가 남았다'; end if;
  execute d;
end $do$;

-- 확인
-- select position('partner_block_over' in pg_get_functiondef('public.data_audit()'::regprocedure));   -- 0
-- select position('partner_single_norate' in pg_get_functiondef('public.data_audit()'::regprocedure)) > 0;   -- true
