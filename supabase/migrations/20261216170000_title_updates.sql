-- Posts whose Discord title still has to be changed. Discord allows 2 renames per post every
-- 10 minutes, so the bot may have to rename a post later, also after a restart.
-- The trigger adds the post in the same transaction that saves the status, so none is missed.
-- The bot builds the title from threads.status at that moment, then removes the row.
create table if not exists public.title_updates (
  submission_id text primary key references public.threads (submission_id) on update cascade on delete cascade,
  next_try_at   timestamptz not null default now()
);

-- Only the bot (service role) uses it.
alter table public.title_updates enable row level security;
grant select, insert, update, delete on public.title_updates to service_role;

create or replace function public.queue_title_update()
 returns trigger
 language plpgsql
 security definer
 set search_path = ''
as $function$
begin
  -- After "Change status" a new status usually follows right away: waiting saves a rename.
  insert into public.title_updates (submission_id, next_try_at)
  values (new.submission_id, now() + case when new.status = 'PENDING' then interval '2 minutes' else interval '0' end)
  on conflict (submission_id) do update set next_try_at = excluded.next_try_at;
  return null;
end;
$function$;

-- The proof steps (SOLD_PENDING, REJECTED_BY_OPS...) don't change the title.
drop trigger if exists trigger_queue_title_update on public.threads;
create trigger trigger_queue_title_update
  after update of status on public.threads
  for each row
  when (old.status is distinct from new.status and new.status not like '%\_PENDING' and new.status <> 'REJECTED_BY_OPS')
  execute function public.queue_title_update();
