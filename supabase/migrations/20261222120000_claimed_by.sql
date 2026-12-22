-- Who holds the units of a request in PQC (Claim Tasks), for the "Claimed By" box on the request card.
-- The bot copies both from the newest "Claimed in PQC" card in the request's post (src/bot/claims.js).
-- Nobody holds a claim: claimed_by is empty, claimed_at keeps the time of that card, so an older card can't win.
-- Apply it BEFORE the bot version that uses it.
alter table public.threads
  add column if not exists claimed_by text,
  add column if not exists claimed_at timestamptz;
