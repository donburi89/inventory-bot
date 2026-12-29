# pqc-open-requests (the "service window")

A small Supabase Edge Function that lets the PQC system read the open requests of Operations. It only reads.

- A caller sends the secret word in the header `x-pqc-key` and gets back the requests of Operations
  that are `PENDING` or `TECH`, with only these columns: `id`, `submission_id` (the REQ number), `thread_id` (the Discord thread),
  `department`, `status`, `items` (`sku`, `item_name`, `qty`), `notes`, `ops_note`, `created_at`, `units_given_at`
  (when Operations last gave the units; `null`: not yet, or before this column existed).
- A wrong or missing word is refused (`401`). No word set in Supabase: the window is off (`503`).
- The answer has `complete`: `true` only when it holds every one of those requests.
- It is not part of the Discord bot. Railway does not run it, and the bot does not need it.

## The secret word

It is the function secret `PQC_WINDOW_KEY` in the Supabase project (Edge Functions > Secrets), at least 32
letters. Never write it in this repo, in an issue or in a chat. Use a different word for beta and for live.
To switch the window off, delete the secret or change it.

## Test

```
cd supabase/functions/pqc-open-requests
deno run --allow-env --allow-read window_test.ts
```

It runs the real `index.ts` against a stand-in database and should end with `32 passed, 0 failed`.

## Put it on Supabase

Run the migration `20261229100000_pqc_claim_steps.sql` first: it adds `units_given_at`, and without it every call
ends in `502`. Deploy `index.ts` as the Edge Function `pqc-open-requests` with **Verify JWT off** (the function checks the
caller itself). Try it on the beta project first. The project needs a secret key named `default`
(Settings > API Keys): the window reads the logbook with it. Without it every call ends in `502`.
