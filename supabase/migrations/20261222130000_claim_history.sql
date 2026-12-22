-- Paper trail of claims: every change of the list of people who hold units in PQC becomes a 'CLAIM' line in
-- thread_history, in the same transaction that saves it. The bot deletes PQC's older cards afterwards, and PQC
-- itself doesn't keep the old number when someone gives back only some of the units.
-- old_value / new_value: the list before and after ("Alex 10, Sam 4"; empty = nobody). changed_at: the time of
-- PQC's card. The dashboard reads only 'INSERT' and 'STATUS' lines, so it doesn't show these.
-- Apply after 20261222120000_claimed_by.sql and BEFORE the bot version that uses it.
create or replace function public.log_claim_change()
 returns trigger
 language plpgsql
 set search_path = ''
as $function$
begin
  insert into public.thread_history (submission_id, change_type, old_value, new_value, changed_by, changed_at)
  values (new.submission_id, 'CLAIM', old.claimed_by, new.claimed_by, 'PQC', new.claimed_at);
  return null;
end;
$function$;

create or replace trigger trigger_log_claim_change
  after update of claimed_by on public.threads
  for each row
  when (old.claimed_by is distinct from new.claimed_by)
  execute function public.log_claim_change();
