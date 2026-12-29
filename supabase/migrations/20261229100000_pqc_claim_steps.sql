-- The steps of PQC's Claim Tasks in the logbook (see src/bot/claims.js). Only requests of Operations go to PQC.
-- Apply after 20261222130000_claim_history.sql and 20261222090000_tell_pqc_about_tech.sql, and BEFORE the bot
-- version that uses it. Safe to run twice. No saved request changes.

-- ─── 1. When Operations last gave the units ──────────────────────────────────
-- Set by TECH, and by "Units given" on a request that is already in TECH (units that came back go to the next
-- Technician). PQC compares it with the time of a claim. Empty: not given yet, or given before this migration.
alter table public.threads add column if not exists units_given_at timestamptz;

create or replace function public.set_units_given()
 returns trigger
 language plpgsql
 set search_path = ''
as $function$
begin
  new.units_given_at := now();
  return new;
end;
$function$;

create or replace trigger trigger_set_units_given
  before update on public.threads
  for each row
  when (new.status = 'TECH' and old.status is distinct from 'TECH' and lower(new.department) = 'operations')
  execute function public.set_units_given();

-- ─── 2. The history ──────────────────────────────────────────────────────────
-- New kinds of lines, beside INSERT, STATUS, PENDING and CLAIM. The dashboard reads only INSERT and STATUS.
--   GIVEN     Operations gave the units. new_value: who holds a claim ("Alex 10, Sam 4"; empty = nobody yet)
--   RECEIVED  a Technician got them: "Alex 3 of 5"
--   BACK      units back to Operations: "Alex 2"
--   READY     Ready to Return: "Alex 3"
-- The last three come from PQC, each with its own number, so a card that arrives twice is saved once.
alter table public.thread_history add column if not exists pqc_step bigint;
create unique index if not exists thread_history_pqc_step_key on public.thread_history (pqc_step);

create or replace function public.log_units_given()
 returns trigger
 language plpgsql
 set search_path = ''
as $function$
begin
  insert into public.thread_history (submission_id, change_type, new_value, changed_by, changed_at)
  values (new.submission_id, 'GIVEN', new.claimed_by, new.updated_by, new.units_given_at);
  return null;
end;
$function$;

create or replace trigger trigger_log_units_given
  after update on public.threads
  for each row
  when (old.units_given_at is distinct from new.units_given_at)
  execute function public.log_units_given();

-- ─── 3. The signal to PQC ────────────────────────────────────────────────────
-- Replaces tell_pqc_about_tech, which spoke only when a request became TECH. PQC now hears about every change it can
-- see in the window (supabase/functions/pqc-open-requests): a new request, its status, notes or items, and the units
-- given. A claim is not sent back: PQC made it. The address and the word stay in Vault, under the same two names.
create or replace function public.tell_pqc()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  pqc_url  text;
  pqc_word text;
begin
  if tg_op = 'UPDATE' then
    if new.status not in ('PENDING', 'TECH') and old.status not in ('PENDING', 'TECH') then
      return null; -- PQC doesn't see it, before or after
    end if;
    if (new.status, new.notes, new.ops_note, new.items, new.units_given_at)
       is not distinct from (old.status, old.notes, old.ops_note, old.items, old.units_given_at) then
      return null;
    end if;
  end if;

  select decrypted_secret into pqc_url  from vault.decrypted_secrets where name = 'pqc_logbook_url';
  select decrypted_secret into pqc_word from vault.decrypted_secrets where name = 'pqc_logbook_word';

  if pqc_url <> '' and pqc_word <> '' then
    -- sent in the background after the request is saved, once (no retry)
    perform net.http_post(
      url     := pqc_url,
      body    := jsonb_build_object('submission_id', new.submission_id),
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-logbook-key', pqc_word)
    );
  end if;
  return null;
exception when others then
  -- a problem with PQC must never stop a request from being saved
  raise warning 'tell_pqc, %: %', new.submission_id, sqlerrm;
  return null;
end;
$$;

create or replace trigger tell_pqc
after insert or update on public.threads
for each row
when (lower(new.department) = 'operations')
execute function public.tell_pqc();

drop trigger if exists tell_pqc_about_tech on public.threads;
drop function if exists public.tell_pqc_about_tech();
