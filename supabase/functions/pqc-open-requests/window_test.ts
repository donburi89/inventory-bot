// Runs the real index.ts with a stand-in database. deno run --allow-env --allow-read window_test.ts
let handler: (req: Request) => Promise<Response> = async () => new Response("no handler", { status: 500 });
// deno-lint-ignore no-explicit-any
(Deno as any).serve = (h: typeof handler) => { handler = h; return {}; };

type Call = { url: string; method: string; headers: Record<string, string> };
let calls: Call[] = [];
let answer: (c: Call) => Response = () => new Response("[]");
globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => {
  const c: Call = { url: String(input), method: init?.method ?? "GET", headers: (init?.headers ?? {}) as Record<string, string> };
  calls.push(c);
  return Promise.resolve(answer(c));
}) as typeof fetch;

let pass = 0, fail = 0;
const ok = (cond: boolean, name: string, extra?: unknown) => { if (cond) pass++; else { fail++; console.log("FAIL:", name, extra ?? ""); } };
const WORD = "test-word-" + "x".repeat(40);
const URL0 = "http://window.test/functions/v1/pqc-open-requests";
const call = (headers: Record<string, string> = {}) => { calls = []; return handler(new Request(URL0, { headers })); };
// the stand-in database answers like Supabase: the rows, and "first-last/total" in Content-Range
const list = (rows: unknown[], total: number | string = rows.length) =>
  new Response(JSON.stringify(rows), { headers: { "Content-Range": (rows.length ? "0-" + (rows.length - 1) : "*") + "/" + total } });
const ROWS = [
  { id: 7, submission_id: "REQ-007", thread_id: "1584730170093469912", department: "Operations", status: "TECH", notes: "n", ops_note: null, created_at: "2026-12-01T00:00:00+00:00", units_given_at: "2026-12-01T01:00:00+00:00",
    submitter_name: "SOMEONE", message_id: "456", updated_by: "X", stage1_by: "Y",
    items: [{ sku: "A1", item_name: "Thing", qty: 3, price: 999, serial: "SECRET" }, { sku: "B2", item_name: "Other", qty: 1 }] },
  { id: 9, submission_id: "REQ-009", thread_id: "1584484391101665281", department: "OPERATIONS", status: "PENDING", notes: null, ops_note: "ops", created_at: "2026-12-02T00:00:00+00:00", items: "not a list" },
];

Deno.env.set("SUPABASE_URL", "http://db.test");
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "legacy-key"); // Supabase still sets it; the window must not use it
Deno.env.set("SUPABASE_SECRET_KEYS", JSON.stringify({ default: "sb_secret_new" }));
await import("./index.ts");

// 1. no secret word set: switched off, for everyone, and the database is never asked
let r = await call({ "x-pqc-key": WORD });
ok(r.status === 503 && calls.length === 0, "no word set: 503, no database call", r.status);
Deno.env.set("PQC_WINDOW_KEY", "short");
r = await call({ "x-pqc-key": "short" });
ok(r.status === 503 && calls.length === 0, "a word under 32 letters counts as not set", r.status);

// 2. wrong, missing or nearly right word: refused, and the database is never asked
Deno.env.set("PQC_WINDOW_KEY", WORD);
for (const [name, h] of [["missing", {}], ["wrong", { "x-pqc-key": "nope" }], ["empty", { "x-pqc-key": "" }],
  ["right start only", { "x-pqc-key": WORD.slice(0, -1) }], ["right word plus one letter", { "x-pqc-key": WORD + "x" }],
  ["word in the wrong header", { authorization: "Bearer " + WORD }], ["the logbook's public key", { apikey: "public-key", authorization: "Bearer public-key" }]] as const) {
  r = await call(h as Record<string, string>);
  const body = await r.json();
  ok(r.status === 401 && calls.length === 0 && !("requests" in body), "refused: " + name, r.status);
}

// 4. the right word: the list, with only the allowed columns and item details
answer = () => list(ROWS);
r = await call({ "x-pqc-key": WORD });
let b = await r.json();
ok(r.status === 200 && b.requests.length === 2 && b.complete === true, "right word: 200, both requests, complete", [r.status, b.requests.length]);
ok(JSON.stringify(Object.keys(b.requests[0])) === JSON.stringify(["id", "submission_id", "thread_id", "department", "status", "items", "notes", "ops_note", "created_at", "units_given_at"]), "only the 10 allowed columns go out", Object.keys(b.requests[0]));
ok(JSON.stringify(b.requests[0].items) === JSON.stringify([{ sku: "A1", item_name: "Thing", qty: 3 }, { sku: "B2", item_name: "Other", qty: 1 }]), "items: only sku, item_name, qty, in the same order", b.requests[0].items);
ok(b.requests[0].submission_id === "REQ-007" && b.requests[0].thread_id === "1584730170093469912", "the REQ number and the Discord thread go out, the thread as text (too long for a number)");
ok(!/SOMEONE|SECRET|999|message_id|stage1_by/.test(JSON.stringify(b)), "nothing else from the row leaks out");
ok(Array.isArray(b.requests[1].items) && b.requests[1].items.length === 0, "items that are not a list become an empty list");
ok(r.headers.get("cache-control") === "no-store", "the answer is not to be cached");
ok(calls.length === 1 && calls[0].method === "GET", "one database call, a read");
const u = new URL(calls[0].url);
ok(u.pathname === "/rest/v1/threads" && u.searchParams.get("select") === "id,submission_id,thread_id,department,status,items,notes,ops_note,created_at,units_given_at" &&
  u.searchParams.get("status") === "in.(PENDING,TECH)" && u.searchParams.get("department") === "ilike.operations",
  "the read asks only for the 10 columns, PENDING and TECH, and Operations", calls[0].url);
ok(calls[0].headers.apikey === "sb_secret_new" && !("Authorization" in calls[0].headers), "the secret key goes on the apikey header only");
ok(calls[0].headers.Prefer === "count=exact", "the read asks Supabase for the true total");
ok(!JSON.stringify(b).includes("sb_secret_new") && !JSON.stringify(b).includes(WORD), "the answer holds neither the logbook's key nor the secret word");

ok(b.requests[0].units_given_at === "2026-12-01T01:00:00+00:00" && b.requests[1].units_given_at === null, "when the units were given goes out, null when not yet");

// 5. the secret key is refused: a plain error, and the old service_role key is not tried
answer = () => new Response("{}", { status: 401 });
r = await call({ "x-pqc-key": WORD });
ok(r.status === 502 && calls.length === 1, "secret key refused: 502, no second try", [r.status, calls.length]);

// 6. the database does not answer: a plain error, nothing of the database's own message
answer = () => new Response(JSON.stringify({ message: "relation secret_table does not exist" }), { status: 500 });
r = await call({ "x-pqc-key": WORD });
b = await r.json();
ok(r.status === 502 && !JSON.stringify(b).includes("secret_table"), "database problem: 502, its message is not passed on", r.status);
answer = () => new Response(JSON.stringify({ message: "an object, not a list" }));
r = await call({ "x-pqc-key": WORD });
ok(r.status === 502, "an answer that is not a list: 502", r.status);

// 7. complete = true only when Supabase's own total matches the rows read
const many = (n: number) => Array.from({ length: n }, (_, i) => ({ id: i, items: [] }));
const flag = async (res: Response) => { answer = () => res; const x = await (await call({ "x-pqc-key": WORD })).json(); return [x.requests.length, x.complete]; };
ok(JSON.stringify(await flag(list(many(50), 60))) === "[50,false]", "Supabase cut the list at 50 of 60: complete = false");
ok(JSON.stringify(await flag(list(many(1000), 1500))) === "[1000,false]", "1000 of 1500: complete = false");
ok(JSON.stringify(await flag(list(many(1000), 1000))) === "[1000,true]", "exactly 1000 of 1000: complete = true");
ok(JSON.stringify(await flag(list([], 0))) === "[0,true]", "no request (*/0): complete = true");
ok(JSON.stringify(await flag(new Response(JSON.stringify(ROWS)))) === "[2,false]", "no total given: complete = false");
ok(JSON.stringify(await flag(list(ROWS, "*"))) === "[2,false]", "total unknown (0-1/*): complete = false");

// 8. the code never writes
const src = await Deno.readTextFile(new URL("./index.ts", import.meta.url));
ok(!/method:\s*["'](POST|PUT|PATCH|DELETE)/i.test(src) && (src.match(/fetch\(/g) ?? []).length === 1, "index.ts has one fetch, and no write method");

console.log(pass + " passed, " + fail + " failed");
if (fail) Deno.exit(1);
