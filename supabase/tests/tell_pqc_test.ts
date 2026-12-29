// Runs the real migrations in a small Postgres in memory, with stand-ins for Vault and pg_net: when PQC is told,
// when the units count as given, and what goes in the history.
// deno run -A --node-modules-dir=none --no-lock supabase/tests/tell_pqc_test.ts   (nothing is sent anywhere)
import { PGlite } from "npm:@electric-sql/pglite@0.3.14";

const db = new PGlite();
await db.exec(`
  create table public.threads (id serial primary key, submission_id text unique, department text default 'Operations',
    status text default 'PENDING', notes text, ops_note text, items jsonb default '[]', updated_by text);
  create table public.thread_history (id serial primary key, submission_id text, change_type text, old_value text,
    new_value text, changed_by text, changed_at timestamptz default now());
  create schema vault; create table vault.decrypted_secrets (name text, decrypted_secret text);
  create schema net;   create table net.sent (url text, body jsonb, headers jsonb);
  create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}',
    headers jsonb default '{}', timeout_milliseconds int default 5000) returns bigint language plpgsql as
    $$ begin insert into net.sent values (url, body, headers); return 1; end $$;`);
const migration = (name: string) => Deno.readTextFile(new URL(`../migrations/${name}.sql`, import.meta.url));
for (const name of ["20261222090000_tell_pqc_about_tech", "20261222120000_claimed_by", "20261222130000_claim_history"]) {
  await db.exec(await migration(name));
}
await db.exec("insert into threads (submission_id, status) values ('REQ-0', 'TECH')"); // in Tech since before the migration
const steps = await migration("20261229100000_pqc_claim_steps");
await db.exec(steps);
await db.exec(steps); // running it twice must be harmless

let pass = 0, fail = 0;
const ok = (good: boolean, name: string, extra?: unknown) => { if (good) pass++; else { fail++; console.log("FAIL:", name, extra ?? ""); } };
// runs the SQL and checks how many calls to PQC it made
async function sends(n: number, sql: string, name: string) {
  await db.exec("delete from net.sent;" + sql);
  const { rows } = await db.query<{ url: string; body: unknown; headers: unknown }>("select * from net.sent");
  ok(rows.length === n, name, `sent ${rows.length}, expected ${n}`);
  return rows;
}
const change = (what: string, req = "REQ-1") => `update threads set ${what} where submission_id = '${req}';`;
const set = (status: string, req = "REQ-1") => change(`status = '${status}', updated_by = 'Ops'`, req);
const given = async (req = "REQ-1") =>
  (await db.query<{ at: Date | null }>("select units_given_at as at from threads where submission_id = $1", [req])).rows[0].at;
const trail = async (type: string, req = "REQ-1") =>
  (await db.query<{ v: string | null; by: string }>("select new_value as v, changed_by as by from thread_history where change_type = $1 and submission_id = $2 order by id", [type, req])).rows;

// ─── The signal ──────────────────────────────────────────────────────────────
await sends(0, "insert into threads (submission_id) values ('REQ-1');" + set("TECH") + set("PENDING"), "no secrets in Vault: nothing sent");
await db.exec("insert into vault.decrypted_secrets values ('pqc_logbook_url', 'http://pqc.test/logbook')");
await sends(0, set("TECH") + set("PENDING"), "address but no word: nothing sent");
await db.exec("insert into vault.decrypted_secrets values ('pqc_logbook_word', 'test-word')");

const [call] = await sends(1, set("TECH"), "PENDING to TECH: once, also with the units given");
const want = JSON.stringify({ url: "http://pqc.test/logbook", body: { submission_id: "REQ-1" }, headers: { "Content-Type": "application/json", "x-logbook-key": "test-word" } });
ok(JSON.stringify(call) === want, "what is sent", call);

await sends(0, set("TECH"), "saved again as TECH");
await sends(0, change("claimed_by = 'Alex 5', claimed_at = now()"), "a claim: PQC made it");
await sends(1, change("notes = 'For Cloning'"), "the note changed");
await sends(1, change("ops_note = 'x'"), "the note of Operations changed");
await sends(1, change("items = '[{\"sku\":\"A\",\"qty\":2}]'"), "the items changed");
await sends(1, change("units_given_at = now()"), "units given again");
await sends(1, set("PENDING"), "back to PENDING");
await sends(1, set("CANCELLED"), "cancelled: PQC sees that it is gone");
await sends(0, change("ops_note = 'why'"), "a note after it closed");
await sends(1, "insert into threads (submission_id) values ('REQ-2');", "new request, PENDING");
await sends(2, set("TECHTIME", "REQ-2") + set("PENDING", "REQ-2"), "to TECHTIME, and back");
await sends(0, set("TECHTIME", "REQ-2").replace("TECHTIME", "PENDING"), "saved again as PENDING");
await sends(0, "insert into threads (submission_id, department) values ('REQ-3', 'Tech'), ('REQ-4', 'Sales');" + set("TECH", "REQ-3") + set("CANCELLED", "REQ-4"), "other departments");
await sends(1, "insert into threads (submission_id, department) values ('REQ-5', 'OPERATIONS');", "the department in capitals");
const { rows: old } = await db.query("select 1 from pg_proc where proname = 'tell_pqc_about_tech'");
ok(old.length === 0, "the old signal is gone");

// ─── The units given ─────────────────────────────────────────────────────────
ok(await given("REQ-0") === null, "in Tech since before the migration: stays empty");
ok(await given("REQ-3") === null, "Tech's own request: not for PQC");
await db.exec("insert into threads (submission_id) values ('REQ-6');");
ok(await given("REQ-6") === null, "PENDING: not given yet");
await db.exec(change("claimed_by = 'Alex 10', claimed_at = now()", "REQ-6") + set("TECH", "REQ-6"));
const first = await given("REQ-6");
ok(first !== null, "TECH: given");
await db.exec(change("notes = 'x'", "REQ-6") + set("TECH", "REQ-6"));
ok(String(await given("REQ-6")) === String(first), "other changes keep the time");
await db.exec(change("claimed_by = 'Alex 10, Sam 4', claimed_at = now()", "REQ-6") + change("units_given_at = now(), updated_by = 'Boss'", "REQ-6"));
ok(JSON.stringify(await trail("GIVEN", "REQ-6")) === JSON.stringify([{ v: "Alex 10", by: "Ops" }, { v: "Alex 10, Sam 4", by: "Boss" }]), "both times in the history, with who", await trail("GIVEN", "REQ-6"));
await db.exec(set("PENDING", "REQ-6") + change("claimed_by = null", "REQ-6") + set("TECH", "REQ-6"));
ok((await trail("GIVEN", "REQ-6")).length === 3 && (await trail("GIVEN", "REQ-6"))[2].v === null, "TECH with nobody holding a claim: also a line");

// ─── A step of PQC is saved once ─────────────────────────────────────────────
const step = "insert into thread_history (submission_id, change_type, new_value, changed_by, pqc_step) values ('REQ-6', 'RECEIVED', 'Alex 3 of 5', 'PQC', 812) on conflict (pqc_step) do nothing;";
await db.exec(step + step);
ok((await trail("RECEIVED", "REQ-6")).length === 1, "the same step twice: one line");

// PQC's side broken: the request is still saved
await db.exec("create or replace function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds int default 5000) returns bigint language plpgsql as $$ begin raise exception 'pg_net is down'; end $$;");
await sends(0, set("TECH", "REQ-2"), "sending fails");
const { rows } = await db.query<{ status: string }>("select status from threads where submission_id = 'REQ-2'");
ok(rows[0].status === "TECH", "the request is saved anyway", rows);

console.log(pass + " passed, " + fail + " failed");
if (fail) Deno.exit(1);
