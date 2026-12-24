-- ============================================================================
-- 247_area_split.sql — 권한 관리: 한 체크로 여러 메뉴가 같이 열리던 것을 메뉴마다 나눈다
--
--  Min 2026-12-24 「말레이시아나 다른 곳들도 권한 관리 합치지말고 다 나눠줘」
--  무엇을
--   ① area_tree 에 자식 9줄 — 구마모토 시내·트라이얼(수배 목록 / 월간 숙박 현황표) · 말레이시아(데이터 등록 / 수배 목록 / 월간 숙박 현황표)
--      · 신청제 행사(front) · 통합 정산(settle)
--   ② area_expand 를 두 단계까지: 메뉴 키 → 상품 키(partner_malaysia) → 묶음 키(malaysia). 표 정책은 상품·묶음 키로 검사하므로 메뉴 하나만 받아도 그 화면이 돌아간다.
--      형제 메뉴로는 번지지 않는다(위로 올라간 뒤 다시 내려오지 않는다).
--   ③ 「명단 미입력 팀」은 데이터 등록(step1)과 따로인 새 키 roster_gap — 데이터 등록 권한이 있던 계정에 그대로 넣어 준다(수정→수정, 보기→보기).
--  지금 있는 계정이 보던 화면은 그대로다: 묶음(그룹 전체) 권한은 새 메뉴까지 펼쳐지고, 하위 메뉴만 받은 계정에는 ③④가 새 키를 더한다.
--  멱등. 되돌리기: 새 자식 9줄과 roster_gap 을 지우고 area_expand 를 138 의 것으로 되돌린다.
-- ============================================================================

insert into public.area_tree(child, parent) values
  ('partner_kumamoto_ops','partner_kumamoto'), ('partner_kumamoto_chart','partner_kumamoto'),
  ('partner_trial_ops','partner_trial'), ('partner_trial_chart','partner_trial'),
  ('partner_malaysia_import','partner_malaysia'), ('partner_malaysia_ops','partner_malaysia'), ('partner_malaysia_chart','partner_malaysia'),
  ('outings','front'), ('settle_joint','settle')
on conflict (child) do update set parent = excluded.parent;

create or replace function public.area_expand(p_keys text[]) returns text[] language sql stable set search_path = public as $fn$
  with k as (select unnest(coalesce(p_keys,'{}'::text[])) as x),
       d1 as (select t.child as x from area_tree t where t.parent in (select x from k)),
       u1 as (select t.parent as x from area_tree t where t.child in (select x from k))
  select coalesce(array_agg(distinct x), '{}'::text[]) from (
    select x from k
    union select x from d1
    union select t.child  from area_tree t where t.parent in (select x from d1)
    union select x from u1
    union select t.parent from area_tree t where t.child in (select x from u1)
  ) s;
$fn$;

--  ③ 명단 미입력 팀 — 데이터 등록을 가진 계정에게
update public.user_access set areas = areas || array['roster_gap'] where 'step1' = any(areas) and not ('roster_gap' = any(areas));
update public.user_access set read_areas = read_areas || array['roster_gap'] where 'step1' = any(read_areas) and not ('roster_gap' = any(coalesce(areas,'{}') || read_areas));
--  ④ 묶음 없이 하위 메뉴만 받은 계정 — 그 메뉴로 함께 열리던 화면
update public.user_access set areas = areas || array['outings'] where 'frontdesk' = any(areas) and not (areas && array['front','outings']);
update public.user_access set read_areas = read_areas || array['outings'] where 'frontdesk' = any(read_areas) and not ((coalesce(areas,'{}') || read_areas) && array['front','outings']);
update public.user_access set areas = areas || array['settle_joint'] where 'settle_merit' = any(areas) and not (areas && array['settle','settle_joint']);
update public.user_access set read_areas = read_areas || array['settle_joint'] where 'settle_merit' = any(read_areas) and not ((coalesce(areas,'{}') || read_areas) && array['settle','settle_joint']);
