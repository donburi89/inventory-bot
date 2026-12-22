-- ─── Base schema of the bot ──────────────────────────────────────────────────
-- Read from the production database on 2026-12-22. Structure only: no requests, no staff, no keys.
-- For a NEW, empty Supabase project. Never run it on the live database.
--
-- Run in the SQL Editor, in this order:
--   1. this file
--   2. supabase_products.sql, then supabase_products_data.sql
--   3. the files in supabase/migrations/, in name order
--
-- Not here on purpose: the "Sync to Google Sheets" webhook (its URL holds a secret, see README.md Step 3),
-- the dashboard's views and access rules (repo inventory-dashboard), and what belongs to the other apps
-- that share the production project. The employees table starts empty: add your own staff.

create extension if not exists "uuid-ossp" with schema extensions;

-- ─── Request numbers ─────────────────────────────────────────────────────────
create table public.request_counter (
  id      integer not null default 1,
  last_id integer not null default 0,
  constraint request_counter_pkey primary key (id),
  constraint single_row check (id = 1)
);
insert into public.request_counter (id, last_id) values (1, 0);

create or replace function public.increment_request_counter()
 returns integer
 language plpgsql
as $function$
DECLARE
  next_id INT;
BEGIN
  UPDATE request_counter
  SET    last_id = last_id + 1
  WHERE  id = 1
  RETURNING last_id INTO next_id;
  RETURN next_id;
END;
$function$;

-- ─── Requests ────────────────────────────────────────────────────────────────
create table public.threads (
  id                bigserial,
  submission_id     text not null,
  thread_id         text not null,
  message_id        text not null,
  department        text not null,
  items             jsonb not null default '[]'::jsonb,
  status            text not null default 'PENDING',
  pending_action    text,
  pending_by        text,
  updated_by        text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz,
  submitter_name    text,
  item_resolutions  jsonb,
  resolutions_draft jsonb,
  notes             text,
  stage1_by         text,
  stage1_at         timestamptz,
  stage2_by         text,
  stage2_at         timestamptz,
  ops_note          text,
  ops_note_by       text,
  ops_note_at       timestamptz,
  constraint threads_pkey primary key (id),
  constraint threads_submission_id_key unique (submission_id)
);
create index idx_threads_submission_id on public.threads (submission_id);

-- ─── Status history ──────────────────────────────────────────────────────────
create table public.thread_history (
  id            bigserial,
  submission_id text not null,
  change_type   text not null,
  old_value     text,
  new_value     text,
  metadata      jsonb,
  changed_by    text,
  changed_at    timestamptz not null default now(),
  constraint thread_history_pkey primary key (id),
  constraint fk_thread_history_submission foreign key (submission_id)
    references public.threads (submission_id) on update cascade on delete restrict
);
create index idx_thread_history_changed_at on public.thread_history (changed_at desc);
create index idx_thread_history_submission_changed_at on public.thread_history (submission_id, changed_at desc);

-- ─── Staff names offered by the form ─────────────────────────────────────────
create table public.employees (
  id         uuid not null default extensions.uuid_generate_v4(),
  department text not null,
  name       text not null,
  created_at timestamptz not null default timezone('utc'::text, now()),
  discord_id text not null,
  constraint employees_pkey primary key (id),
  constraint employees_discord_id_key unique (discord_id)
);

-- ─── Triggers ────────────────────────────────────────────────────────────────
create or replace function public.log_thread_change()
 returns trigger
 language plpgsql
as $function$
DECLARE
    actor TEXT := COALESCE(NEW.updated_by, NEW.submitter_name);
    snap  JSONB := jsonb_build_object(
        'pending_action',   NEW.pending_action,
        'pending_by',       NEW.pending_by,
        'item_resolutions', NEW.item_resolutions
    );
BEGIN
    IF TG_OP = 'INSERT' THEN
        INSERT INTO thread_history (submission_id, change_type, old_value, new_value, metadata, changed_by)
        VALUES (NEW.submission_id, 'INSERT', NULL, NEW.status, snap, actor);

    ELSIF TG_OP = 'UPDATE' THEN
        IF OLD.status IS DISTINCT FROM NEW.status THEN
            INSERT INTO thread_history (submission_id, change_type, old_value, new_value, metadata, changed_by)
            VALUES (NEW.submission_id, 'STATUS', OLD.status, NEW.status, snap, actor);
        END IF;

        IF OLD.pending_action IS DISTINCT FROM NEW.pending_action THEN
            INSERT INTO thread_history (submission_id, change_type, old_value, new_value, metadata, changed_by)
            VALUES (
                NEW.submission_id, 'PENDING',
                OLD.pending_action, NEW.pending_action,
                snap,
                COALESCE(NEW.pending_by, actor)
            );
        END IF;
    END IF;
    RETURN NEW;
END;
$function$;

-- Same as supabase/migrations/20261216120000_finished_requests_are_final.sql, which replaces it again.
create or replace function public.set_thread_stage_completion()
 returns trigger
 language plpgsql
as $function$
BEGIN
    IF (OLD.status LIKE 'CONFIRMED:%' OR OLD.status = 'CANCELLED')
       AND NEW.status IS DISTINCT FROM OLD.status
       AND coalesce(current_setting('app.allow_reopen', true), '') <> 'on'
    THEN
        RAISE EXCEPTION 'ALREADY_FINAL: % is already %', OLD.submission_id, OLD.status;
    END IF;

    -- Stage 1: first time leaving PENDING
    IF OLD.status = 'PENDING' AND NEW.status IS DISTINCT FROM 'PENDING' AND OLD.stage1_at IS NULL THEN
        NEW.stage1_by := NEW.updated_by;
        NEW.stage1_at := NOW();
    END IF;

    -- Stage 2: reaching a final state (CONFIRMED:* or REJECTED_BY_OPS)
    IF NEW.status IS DISTINCT FROM OLD.status
       AND (NEW.status LIKE 'CONFIRMED:%' OR NEW.status = 'REJECTED_BY_OPS')
    THEN
        NEW.stage2_by := NEW.updated_by;
        NEW.stage2_at := NOW();
    END IF;

    -- Single-stage terminal (CANCELLED): mirror stage1 → stage2
    IF NEW.status = 'CANCELLED' AND OLD.status IS DISTINCT FROM 'CANCELLED' THEN
        NEW.stage2_by := COALESCE(NEW.stage1_by, NEW.updated_by);
        NEW.stage2_at := COALESCE(NEW.stage1_at, NOW());
    END IF;

    RETURN NEW;
END;
$function$;

create or replace function public.set_threads_updated_at()
 returns trigger
 language plpgsql
as $function$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$function$;

create trigger trigger_log_thread_change after insert or update on public.threads
  for each row execute function public.log_thread_change();
create trigger trigger_set_thread_stage_completion before update on public.threads
  for each row execute function public.set_thread_stage_completion();
create trigger trigger_set_threads_updated_at before update on public.threads
  for each row execute function public.set_threads_updated_at();

-- ─── Access ──────────────────────────────────────────────────────────────────
-- Only the bot (service role) gets in. Row level security with no rule for anyone else blocks the rest.
alter table public.request_counter enable row level security;
alter table public.threads         enable row level security;
alter table public.thread_history  enable row level security;
alter table public.employees       enable row level security;

create policy "service_role_only" on public.threads
  using (auth.role() = 'service_role')
  with check (auth.role() = 'service_role');

grant select, insert, update, delete on public.request_counter, public.threads, public.thread_history, public.employees to service_role;
grant usage, select on sequence public.threads_id_seq, public.thread_history_id_seq to service_role;
