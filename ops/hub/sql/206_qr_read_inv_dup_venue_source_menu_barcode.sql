-- ============================================================================
-- 206_qr_read_inv_dup_venue_source_menu_barcode.sql (2026-12-06)
--
--  Min 2026-12-06 「권장안대로 진행해」 — 11월분 재검수에서 넘긴 SQL 3건 + 골프샵 상품 연결(판매가는 메뉴 권한만).
--
--  ① 손님 QR 토큰 읽기(order_tokens ot_sel): has_any_area(쓰기 권한만 본다) → has_any_read_area(쓰기 ∪ [보기]).
--     [보기] 권한만 받은 계정이 手配書·QR 카드·정산 화면에서 이미 발급된 QR 을 읽지 못해 빈 칸으로 인쇄되던 것. 쓰기(ins·upd·del)는 그대로.
--  ② 재고 일괄 등록(inv_import): 같은 호출에서 이미 쓴 품목은 「이름으로 찾기」 대상에서 뺀다.
--     한 파일의 같은 이름 두 줄(한 줄만 바코드 — 사이즈가 다른 두 상품)이 한 품목으로 합쳐지고 뒤 줄의 초기재고가 버려지던 것.
--     방법: 본문 글자 3곳을 바꿔 다시 만든다(160·203·204 와 같은 방식). 표지가 하나씩이 아니면 멈춘다.
--  ③ 석식 팀별 장소(dinner_team_venue)에 source('manual'|'auto') — 8인 이상 팀을 자동 배정이 컨벤션홀로 적은 줄과 사람이 정한 줄을 가른다.
--     자동이 적은 줄이 사람이 정한 것처럼 굳어, 컨벤션 테이블에서 밀려난 뒤에도 그날 장소로 돌아오지 못하던 것(화면이 auto 줄은 후보를 좁히지 않고, 필요 없어지면 지운다).
--  ④ menu_items.barcode · menu_items.inv_item_id — 골프샵 상품: 재고 품목(엑셀 일괄 등록)에서 메뉴 줄을 만들고, POS 가 상품 바코드로 담는다.
--     판매가는 재고 쪽에 두지 않는다(메뉴 권한 계정만 정한다 — Min 결정). 재고 품목을 지워도 메뉴 줄은 남는다(on delete set null).
--  멱등. 00_VERIFY 206.
-- ============================================================================

-- ① ------------------------------------------------------------------------
--  (정책을 지우고 다시 만들지 않고 조건만 바꾼다 — 지우는 문장이 없어 사이에 정책이 비는 순간도 없다)
alter policy ot_sel on public.order_tokens
  using (has_any_read_area(array['print','room','front','settle','pos']));

-- ② ------------------------------------------------------------------------
do $do$
declare d text;
  a1 text := E'v_seen_names text[] := ''{}'';';
  a2 text := E'           and ((v_bc is null and v_cbc is null) or (it.barcode is null and it.case_barcode is null));';
  a3 text := E'    if v_bc is null and v_cbc is null and v_name is not null then v_seen_names := v_seen_names || v_name; end if;';
  n1 int; n2 int; n3 int;
begin
  if to_regprocedure('public.inv_import(text,jsonb,text)') is null then raise notice '206: inv_import 없음 — 건너뜀'; return; end if;
  d := pg_get_functiondef('public.inv_import(text,jsonb,text)'::regprocedure);
  if position('v_seen_ids' in d) > 0 then raise notice '206: inv_import 이미 고쳐짐'; return; end if;
  n1 := (length(d) - length(replace(d, a1, ''))) / length(a1);
  n2 := (length(d) - length(replace(d, a2, ''))) / length(a2);
  n3 := (length(d) - length(replace(d, a3, ''))) / length(a3);
  if n1 <> 1 or n2 <> 1 or n3 <> 1 then raise exception '206: inv_import 표지가 하나씩이 아니다(% % %) — 본문을 먼저 확인', n1, n2, n3; end if;
  d := replace(d, a1, a1 || E' v_seen_ids uuid[] := ''{}'';');
  d := replace(d, a2, E'           and ((v_bc is null and v_cbc is null) or (it.barcode is null and it.case_barcode is null))\n           and not (it.id = any(v_seen_ids));   -- ⟪206⟫ 이 파일의 앞 줄이 이미 쓴 품목은 다른 상품이다');
  d := replace(d, a3, a3 || E'\n    if v_id is not null then v_seen_ids := v_seen_ids || v_id; end if;   -- ⟪206⟫');
  execute d;
end $do$;

-- ③ ------------------------------------------------------------------------
alter table public.dinner_team_venue add column if not exists source text not null default 'manual';
do $do$ begin
  if not exists (select 1 from pg_constraint where conname = 'dinner_team_venue_source_chk') then
    alter table public.dinner_team_venue add constraint dinner_team_venue_source_chk check (source in ('manual','auto'));
  end if;
end $do$;

-- ④ ------------------------------------------------------------------------
alter table public.menu_items add column if not exists barcode text;
alter table public.menu_items add column if not exists inv_item_id uuid references public.inv_items(id) on delete set null;
create unique index if not exists menu_items_barcode_uq on public.menu_items (barcode) where barcode is not null and barcode <> '';
create unique index if not exists menu_items_inv_item_uq on public.menu_items (inv_item_id) where inv_item_id is not null;

-- 확인
-- select pg_get_expr(polqual, polrelid) from pg_policy where polrelid='order_tokens'::regclass and polname='ot_sel';   -- has_any_read_area(…)
-- select position('v_seen_ids' in pg_get_functiondef('public.inv_import(text,jsonb,text)'::regprocedure)) > 0;          -- true
