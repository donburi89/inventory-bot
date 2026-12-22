-- Replaced by 20261216120000_finished_requests_are_final.sql: never run this file alone after that one.
-- Change Status now saves PENDING, so a request can leave PENDING more than once.
-- 1. A finished request can't go back to PENDING, even when two people press at the same moment.
-- 2. Keep the first stage 1 person and time (the "S1" in the LOGBOOK) instead of overwriting them.
-- Apply to production BEFORE deploying the bot change. The rest is the function live on 2026-12-16.

CREATE OR REPLACE FUNCTION public.set_thread_stage_completion()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
    IF NEW.status = 'PENDING' AND (OLD.status LIKE 'CONFIRMED:%' OR OLD.status = 'CANCELLED') THEN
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
