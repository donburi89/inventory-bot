-- Finished requests are final: once a thread is CONFIRMED:* or CANCELLED, its status
-- can never change again (stale buttons, double clicks, out-of-order writes).
-- The bot shows "already finalised" when it hits the ALREADY_FINAL error.
--
-- Manual correction by Ops (SQL editor), in one transaction:
--   begin; set local app.allow_reopen = 'on'; update threads set status = ... where ...; commit;
--
-- Replaces the function from 20261216110000_keep_first_stage1.sql and keeps its stage 1 rule.

CREATE OR REPLACE FUNCTION public.set_thread_stage_completion()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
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
