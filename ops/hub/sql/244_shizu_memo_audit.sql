-- ============================================================================
-- 244_shizu_memo_audit.sql — 시즈노야도 현장 운영 비고(날짜별) 변경 이력 (2026-12-24)
--  Min 2026-12-24 「시즈노야도도 현장운영비고를 하나 만들어서 관리할 수 있게」 — 표는 이미 있는 shizu_memo(SQL 68)를 쓴다.
--  마지막으로 고친 사람·시각은 표에 있지만, 그 전 기록(누가 언제 고쳤는지)이 남지 않아 감사 트리거를 단다. 자료는 바꾸지 않는다.
--  멱등. 되돌리기: drop trigger trg_audit_shizu_memo.
-- ============================================================================
drop trigger if exists trg_audit_shizu_memo on public.shizu_memo;
create trigger trg_audit_shizu_memo after insert or update or delete on public.shizu_memo for each row execute function audit_row('memo_date');
