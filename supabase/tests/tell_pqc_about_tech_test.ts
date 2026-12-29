// Runs the real migration in a small Postgres in memory, with stand-ins for Vault and pg_net.
// deno run -A --node-modules-dir=none --no-lock supabase/tests/tell_pqc_about_tech_test.ts   (nothing is sent anywhere)
import { PGlite } from "npm:@electric-sql/pglite@0.3.14";

const db = new PGlite();
await db.exec(`
  create table public.threads (id serial primary key, submission_id text, status text, notes text);
  create schema vault; create table vault.decrypted_secrets (name text, decrypted_secret text);
  create schema net;   create table net.sent (url text, body jsonb, headers jsonb);
  create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}',
    headers jsonb default '{}', timeout_milliseconds int default 5000) returns bigint language plpgsql as
    $$ begin insert into net.sent values (url, body, headers); return 1; end $$;`);
const migration = await Deno.readTextFile(new URL("../migrations/20261222090000_tell_pqc_about_tech.sql", import.meta.url));
await db.exec(migration);
await db.exec(migration); // running it twice must be harmless

let pass = 0, fail = 0;
// runs the SQL and checks how many calls to PQC it made
async function sends(n: number, sql: string, name: string) {
  await db.exec("delete from net.sent;" + sql);
  const { rows } = await db.query<{ url: string; body: unknown; headers: unknown }>("select * from net.sent");
  if (rows.length === n) pass++; else { fail++; console.log("FAIL:", name, "- sent", rows.length, "expected", n); }
  return rows;
}
const set = (status: string, req = "REQ-1") => `update threads set status = '${status}' where submission_id = '${req}';`;

await sends(0, "insert into threads (submission_id, status) values ('REQ-1', 'PENDING');" + set("TECH") + set("PENDING"), "no secrets in Vault: nothing sent");
await db.exec("insert into vault.decrypted_secrets values ('pqc_logbook_url', 'http://pqc.test/logbook')");
await sends(0, set("TECH") + set("PENDING"), "address but no word: nothing sent");
await db.exec("insert into vault.decrypted_secrets values ('pqc_logbook_word', 'test-word')");

const [call] = await sends(1, set("TECH"), "PENDING to TECH");
const want = JSON.stringify({ url: "http://pqc.test/logbook", body: { submission_id: "REQ-1" }, headers: { "Content-Type": "application/json", "x-logbook-key": "test-word" } });
if (JSON.stringify(call) === want) pass++; else { fail++; console.log("FAIL: what is sent", call); }

await sends(0, set("TECH"), "saved again as TECH");
await sends(0, "update threads set notes = 'x' where submission_id = 'REQ-1';", "a note changed while in TECH");
for (const s of ["PENDING", "TECHTIME", "TRANSFERRED", "CANCELLED", "CONFIRMED:REPAIRED"]) await sends(0, set(s), "to " + s);
await sends(1, set("PENDING") + set("TECH"), "back to PENDING, then TECH again");
await sends(0, "insert into threads (submission_id, status) values ('REQ-2', 'PENDING');", "new request, PENDING");
await sends(1, "insert into threads (submission_id, status) values ('REQ-3', 'TECH');", "new request, already TECH");

// PQC's side broken: the request is still saved
await db.exec("create or replace function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds int default 5000) returns bigint language plpgsql as $$ begin raise exception 'pg_net is down'; end $$;");
await sends(0, set("TECH", "REQ-2"), "sending fails");
const { rows } = await db.query<{ status: string }>("select status from threads where submission_id = 'REQ-2'");
if (rows[0].status === "TECH") pass++; else { fail++; console.log("FAIL: the request was not saved", rows); }

console.log(pass + " passed, " + fail + " failed");
if (fail) Deno.exit(1);
