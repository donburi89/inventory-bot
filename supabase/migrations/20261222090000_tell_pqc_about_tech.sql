-- Tells PQC (Claim Tasks) when a request's status BECOMES 'TECH', and at no other time. PQC then reads
-- the requests through the window (supabase/functions/pqc-open-requests), so only the REQ number is sent.
--
-- The address and the secret word are NOT in this file (public repo). They are two secrets in Supabase Vault
-- (Dashboard > Integrations > Vault), different for beta and live:
--   pqc_logbook_url   the address of PQC's "logbook" function
--   pqc_logbook_word  the word PQC checks, sent in the header x-logbook-key
-- One of them missing: nothing is sent. Removing one is the way to switch this off.

create or replace function public.tell_pqc_about_tech()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  pqc_url  text;
  pqc_word text;
begin
  if tg_op = 'UPDATE' and old.status = 'TECH' then
    return null; -- it was already in Tech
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
  raise warning 'tell_pqc_about_tech, %: %', new.submission_id, sqlerrm;
  return null;
end;
$$;

create or replace trigger tell_pqc_about_tech
after insert or update of status on public.threads
for each row
when (new.status = 'TECH')
execute function public.tell_pqc_about_tech();
