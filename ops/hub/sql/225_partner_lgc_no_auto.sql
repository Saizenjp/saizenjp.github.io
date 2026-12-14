-- ============================================================================
-- 225_partner_lgc_no_auto.sql — 수배: LGC 번호를 시스템이 새로 만들어 붙이지 않는다 (2026-12-14)
--  적용 2026-12-14(MCP apply_migration · Min 승인 「sql부터 진행」). 적용 전 되돌림 시험 = 아래 네 경우 그대로.
--  LGC 「割り当てられた番号と今控えている番号の照合が取れない」 · Min 2026-12-14 「이전 데이터를 그대로 — 우리 번호로 바꾸기 전 것」.
--  SQL 216 은 번호가 없는 예약에 「가장 큰 번호 + 1」을 붙였다. LGC 는 자기 장부의 번호를 쓰므로 그 번호와 어긋났다.
--  바꾸는 것: 예약이 들어올 때(BEFORE INSERT) —
--    · 번호가 이미 있으면 그대로 · 같은 팀을 다시 올리면 있던 번호 그대로(종전과 같다)
--    · 비고에 LGC 번호가 적혀 있고 아직 아무도 안 쓰면 그 번호(종전과 같다)
--    · **그 밖에는 비워 둔다**(종전: 새 번호를 만들어 붙임). 번호는 LGC 가 화면의 [번호 바꾸기]로 넣는다.
--  [번호 붙이기](partner_lgc_assign — 사람이 눌렀을 때 다음 번호)와 [번호 바꾸기](partner_lgc_set)·유일 인덱스(218)는 그대로.
--  데이터: 216 이 붙였던 번호와 12-14 에 새로 붙인 번호는 같은 날 비웠다(변경 이력에 남김 — work-log).
--  멱등. 되돌리기: 216 의 partner_bookings_lgc_trg 본문을 다시 실행.
-- ============================================================================
create or replace function public.partner_bookings_lgc_trg() returns trigger language plpgsql security definer set search_path = public as $fn$
declare v_old text; v_no text;
begin
  if nullif(btrim(coalesce(new.ext_no, '')), '') is not null then return new; end if;
  select nullif(btrim(coalesce(ext_no, '')), '') into v_old from partner_bookings where event_seq = new.event_seq;
  if v_old is not null then new.ext_no := v_old; return new; end if;      -- 다시 등록(덮어쓰기) = 번호 그대로
  -- ⟪225⟫ 비고의 번호가 비어 있는 번호일 때만 쓴다. 새 번호는 만들지 않는다.
  perform pg_advisory_xact_lock(hashtext('partner_lgc_no'));
  v_no := partner_lgc_norm((regexp_match(coalesce(new.remark_local, '') || ' ' || coalesce(new.remark, ''), 'LGC[\s\-_]*([0-9]{1,6})', 'i'))[1]);
  if v_no is not null and exists (select 1 from partner_bookings where ext_no = v_no and event_seq is distinct from new.event_seq) then v_no := null; end if;
  new.ext_no := v_no;
  return new;
end $fn$;
