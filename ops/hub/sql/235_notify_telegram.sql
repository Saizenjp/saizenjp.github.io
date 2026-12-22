-- ============================================================================
-- 235_notify_telegram.sql — 새 계정 승인 대기 → 마스터 휴대폰(텔레그램) 알림 (2026-12-22)
--  적용 2026-12-22(MCP apply_migration · Min 승인 「SQL 235 적용」). 적용 전 되돌림 시험 통과.
--  Min 2026-12-22 「이런 알림 요청 내 폰으로 오게 만들 수 있어?」 → 텔레그램 봇.
--   ① pg_net 확장(DB 가 밖으로 요청을 보내는 기능 — 커밋 뒤 비동기로 나가므로 가입을 기다리게 하지 않는다)
--   ② notify_targets = 받는 사람(텔레그램 대화 번호) · notify_log = 보낸 기록(내용 없이 종류·시각만). 마스터만 읽는다. 쓰기는 서버에서만.
--   ③ notify_telegram(글, 버튼 주소) — 안에서만 부른다(로그인 계정도 직접 못 부른다). 어떤 오류가 나도 부른 쪽을 막지 않는다.
--   ④ user_access 새 줄(일반·권한 없음·차단 아님) = 승인 대기 → 알림 1건. 한 시간에 10건까지만(장난 가입이 몰려도 폭주하지 않게).
--  토큰은 여기·저장소·채팅에 두지 않는다 — Supabase Vault 의 비밀값 이름 telegram_bot_token. 없으면 조용히 아무것도 보내지 않는다.
--  보내는 내용: 「새 계정 승인 대기」와 적은 이름뿐(이메일·손님 정보 없음). 이름의 주소·기호는 지운다(링크로 바뀌지 않게).
--  멱등. 되돌리기: 트리거·함수 2개·표 2개를 지우고 drop extension pg_net.
-- ============================================================================
create extension if not exists pg_net;

create table if not exists public.notify_targets (
  id bigint generated always as identity primary key,
  chat_id text not null unique,
  name text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create table if not exists public.notify_log (
  id bigint generated always as identity primary key,
  kind text not null,
  request_id bigint,
  at timestamptz not null default now()
);
create index if not exists notify_log_kind_at on public.notify_log(kind, at desc);
alter table public.notify_targets enable row level security;
alter table public.notify_log enable row level security;
revoke all on public.notify_targets, public.notify_log from anon, authenticated;
grant select on public.notify_targets, public.notify_log to authenticated;
drop policy if exists notify_targets_sel on public.notify_targets;
create policy notify_targets_sel on public.notify_targets for select to authenticated using (is_admin());
drop policy if exists notify_log_sel on public.notify_log;
create policy notify_log_sel on public.notify_log for select to authenticated using (is_admin());
drop policy if exists active_staff_only on public.notify_targets;
create policy active_staff_only on public.notify_targets as restrictive for all to authenticated using ((select is_active_staff())) with check ((select is_active_staff()));
drop policy if exists active_staff_only on public.notify_log;
create policy active_staff_only on public.notify_log as restrictive for all to authenticated using ((select is_active_staff())) with check ((select is_active_staff()));

create or replace function public.notify_telegram(p_kind text, p_text text, p_url text default null, p_btn text default null) returns integer
language plpgsql security definer set search_path = public as $fn$
declare v_token text; r record; n int := 0; v_req bigint; v_body jsonb;
begin
  select btrim(decrypted_secret) into v_token from vault.decrypted_secrets where name = 'telegram_bot_token' limit 1;
  if coalesce(v_token, '') !~ '^[0-9]+:[A-Za-z0-9_-]{20,}$' then return 0; end if;
  for r in select chat_id from notify_targets where active loop
    v_body := jsonb_build_object('chat_id', r.chat_id, 'text', left(p_text, 1000), 'link_preview_options', jsonb_build_object('is_disabled', true));
    if p_url is not null then v_body := v_body || jsonb_build_object('reply_markup', jsonb_build_object('inline_keyboard', jsonb_build_array(jsonb_build_array(jsonb_build_object('text', coalesce(p_btn, '열기'), 'url', p_url))))); end if;
    v_req := net.http_post(url := 'https://api.telegram.org/bot' || v_token || '/sendMessage', body := v_body, timeout_milliseconds := 8000);
    insert into notify_log(kind, request_id) values (p_kind, v_req);
    n := n + 1;
  end loop;
  return n;
exception when others then
  raise warning 'notify_telegram: 보내지 못함(%)', sqlstate;   -- 오류 글에 주소(토큰)가 섞일 수 있어 코드만 남긴다
  return 0;
end $fn$;
revoke all on function public.notify_telegram(text, text, text, text) from public, anon, authenticated;

create or replace function public.notify_pending_account() returns trigger
language plpgsql security definer set search_path = public as $fn$
declare v_name text; v_n int;
begin
  if new.role = 'staff' and new.active and coalesce(cardinality(new.areas), 0) = 0 and coalesce(cardinality(new.read_areas), 0) = 0 then
    select count(*) into v_n from notify_log where kind = 'pending_account' and at > now() - interval '1 hour';
    if v_n < 10 then
      v_name := left(btrim(regexp_replace(coalesce(new.name, ''), '[[:cntrl:]./:@<>\\]', ' ', 'g')), 30);
      perform notify_telegram('pending_account', '새 계정 승인 대기' || case when v_name <> '' then E'\n이름: ' || v_name else '' end || E'\n권한 관리에서 담당 화면을 지정해 주세요.',
                              'https://saizenjp.github.io/ops/hub/admin.html', '권한 관리 열기');
    end if;
  end if;
  return new;
exception when others then
  return new;   -- 알림 때문에 가입이 막히면 안 된다
end $fn$;
revoke all on function public.notify_pending_account() from public, anon, authenticated;
drop trigger if exists trg_notify_pending_account on public.user_access;
create trigger trg_notify_pending_account after insert on public.user_access for each row execute function public.notify_pending_account();
