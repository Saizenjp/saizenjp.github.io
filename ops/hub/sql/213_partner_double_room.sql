-- ============================================================================
-- 213_partner_double_room.sql — 수배: 더블 객실 수 (2026-12-10)
--  Min 2026-12-10 「구마모토 시티 쪽에 더블 룸타입도 추가해줘」(설계안 승인)
--  partner_ops.dbl = 더블(2명 1실·침대 1개) 객실 수. 트윈·싱글·트리플과 같은 꼴(정수, 기본 0).
--  호텔 블록 사용 수에는 넣지 않는다(블록은 트윈으로 확보) · 요금은 요금표의 더블 칸(비우면 트윈 요금) — 화면·saizen-core 가 계산.
--  멱등 · 기존 행은 0 으로 채워질 뿐 바뀌지 않는다. 되돌리기: 열을 두어도 무해.
-- ============================================================================
alter table public.partner_ops add column if not exists dbl integer not null default 0;
do $c$ begin
  if not exists (select 1 from pg_constraint where conrelid='public.partner_ops'::regclass and conname='partner_ops_dbl_chk') then
    alter table public.partner_ops add constraint partner_ops_dbl_chk check (dbl >= 0 and dbl <= 99);
  end if;
end $c$;
