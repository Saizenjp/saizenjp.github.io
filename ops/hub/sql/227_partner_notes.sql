-- ============================================================================
-- 227_partner_notes.sql — 수배: 현장 운영 비고(쌓이는 기록) (2026-12-16)
--  Min 2026-12-15 「메모 칸은 현장 운영 비고로 — 적으면 그 사람 이름으로 이력에 남고 타임라인으로 · 본인만 수정 · 수정했으면 언제 수정했는지 · 계속 쌓이게」.
--  종전: partner_ops.memo 한 칸을 덮어썼다(누가 언제 적었는지 없음, 남의 글을 지워도 모름).
--   ① partner_notes — 팀마다 여러 줄. 줄마다 작성자·작성 시각, 고치면 edited_at, 지우면 deleted_at(줄은 남는다).
--   ② 규칙은 DB 가 지킨다:
--      · 읽기 = 그 상품의 보기 권한 · 쓰기 = 그 상품의 수정 권한(partner_ops 와 같은 선)
--      · 작성자·작성 시각은 서버가 넣는다(보낸 값은 버린다)
--      · 고치기 = 쓴 사람만 · 지우기 표시 = 쓴 사람과 마스터 · 지운 줄은 다시 못 고친다 · 줄 자체를 없애는(DELETE) 길은 없다
--   ③ 옛 메모(partner_ops.memo)는 팀마다 첫 줄로 옮긴다(작성자 없음 = 「이전 메모」). 옛 칸의 값은 그대로 둔다.
--  멱등. 되돌리기: drop table partner_notes (옛 메모 칸은 그대로 있다).
-- ============================================================================
create table if not exists public.partner_notes (
  id          bigint generated always as identity primary key,
  event_seq   bigint not null references public.partner_bookings(event_seq) on delete cascade,
  body        text   not null check (length(btrim(body)) between 1 and 2000),
  author_id   uuid,
  author_name text,
  created_at  timestamptz not null default now(),
  edited_at   timestamptz,
  deleted_at  timestamptz,
  deleted_by  text
);
create index if not exists idx_partner_notes_seq on public.partner_notes(event_seq, created_at);

create or replace function public.partner_notes_guard() returns trigger language plpgsql security definer set search_path = public as $fn$
declare v_uid uuid := auth.uid(); v_name text;
begin
  if v_uid is not null then
    select nullif(btrim(name),'') into v_name from user_access where user_id = v_uid;
    v_name := coalesce(v_name, nullif(current_setting('request.jwt.claims', true),'')::json->>'email', '—');
  end if;
  if tg_op = 'INSERT' then
    if v_uid is not null then new.author_id := v_uid; new.author_name := v_name; end if;   -- 로그인 없는 삽입(이관)만 보낸 이름을 둔다
    new.created_at := now(); new.edited_at := null; new.deleted_at := null; new.deleted_by := null;
    return new;
  end if;
  if new.event_seq is distinct from old.event_seq or new.author_id is distinct from old.author_id
     or new.author_name is distinct from old.author_name or new.created_at is distinct from old.created_at then
    raise exception '비고의 팀·작성자·작성 시각은 바꿀 수 없습니다' using errcode = '42501';
  end if;
  if old.deleted_at is not null then raise exception '지운 비고는 고칠 수 없습니다' using errcode = '42501'; end if;
  if new.body is distinct from old.body then
    if v_uid is null or v_uid is distinct from old.author_id then raise exception '비고는 쓴 사람만 고칠 수 있습니다' using errcode = '42501'; end if;
    new.edited_at := now();
  else
    new.edited_at := old.edited_at;
  end if;
  if new.deleted_at is not null then new.deleted_at := now(); new.deleted_by := v_name; else new.deleted_by := null; end if;
  return new;
end $fn$;
revoke all on function public.partner_notes_guard() from public, anon, authenticated;
drop trigger if exists partner_notes_guard on public.partner_notes;
create trigger partner_notes_guard before insert or update on public.partner_notes
  for each row execute function public.partner_notes_guard();

alter table public.partner_notes enable row level security;
revoke all on public.partner_notes from anon;
revoke delete, truncate on public.partner_notes from authenticated;
drop policy if exists partner_notes_sel on public.partner_notes;
create policy partner_notes_sel on public.partner_notes for select to authenticated using (
  exists (select 1 from partner_bookings b where b.event_seq = partner_notes.event_seq and (is_admin() or has_any_read_area(array['partner_' || b.brand]))));
drop policy if exists partner_notes_ins on public.partner_notes;
create policy partner_notes_ins on public.partner_notes for insert to authenticated with check (
  exists (select 1 from partner_bookings b where b.event_seq = partner_notes.event_seq and (is_admin() or has_any_area(array['partner_' || b.brand]))));
drop policy if exists partner_notes_upd on public.partner_notes;
create policy partner_notes_upd on public.partner_notes for update to authenticated
  using ((author_id = auth.uid() or is_admin())
    and exists (select 1 from partner_bookings b where b.event_seq = partner_notes.event_seq and (is_admin() or has_any_area(array['partner_' || b.brand]))))
  with check ((author_id = auth.uid() or is_admin())
    and exists (select 1 from partner_bookings b where b.event_seq = partner_notes.event_seq and (is_admin() or has_any_area(array['partner_' || b.brand]))));
drop policy if exists active_staff_only on public.partner_notes;
create policy active_staff_only on public.partner_notes as restrictive for all to authenticated
  using ((select public.is_active_staff())) with check ((select public.is_active_staff()));

-- ── ③ 옛 메모 → 첫 줄(이미 옮긴 팀은 건너뛴다) ─────────────────────────────────
insert into public.partner_notes(event_seq, body, author_name)
select o.event_seq, btrim(o.memo), '이전 메모'
from partner_ops o
where coalesce(btrim(o.memo),'') <> ''
  and not exists (select 1 from partner_notes n where n.event_seq = o.event_seq and n.author_id is null);
