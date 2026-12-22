// pqc-open-requests: the "service window" for PQC's Claim Tasks (PQC issue 15, 2026-12-14).
// It only READS. A caller that sends the right secret word gets the list of requests in Tech, with only the
// columns PQC needs. It has no code that writes, and the caller can never run a database command.
// The secret word is the function secret PQC_WINDOW_KEY (Edge Functions > Secrets). Not set: the window is off.
// Deployed with "Verify JWT" off: this function checks the caller itself.

const COLUMNS = "id,submission_id,thread_id,department,status,items,notes,ops_note,created_at";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

// compares two words through their SHA-256, so the time it takes says nothing about the right word
async function same(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [x, y] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(a)),
    crypto.subtle.digest("SHA-256", enc.encode(b)),
  ]);
  const p = new Uint8Array(x), q = new Uint8Array(y);
  let diff = 0;
  for (let i = 0; i < p.length; i++) diff |= p[i] ^ q[i];
  return diff === 0;
}

// the logbook's own key (it never leaves this function): a new secret key first, then the legacy service_role key
function ownKeys(): Record<string, string>[] {
  const out: Record<string, string>[] = [];
  try {
    const k = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}").default;
    if (typeof k === "string" && k) out.push({ apikey: k }); // new keys go on the apikey header only
  } catch { /* not set */ }
  const legacy = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (legacy) out.push({ apikey: legacy, Authorization: "Bearer " + legacy });
  return out;
}

Deno.serve(async (req: Request) => {
  const word = Deno.env.get("PQC_WINDOW_KEY") ?? "";
  if (word.length < 32) return json({ error: "The window is switched off." }, 503);
  if (!(await same(req.headers.get("x-pqc-key") ?? "", word))) return json({ error: "Not allowed." }, 401);

  const url = (Deno.env.get("SUPABASE_URL") ?? "") + "/rest/v1/threads?select=" + COLUMNS +
    "&status=eq.TECH&order=id.asc";
  let rows: unknown = null, total = NaN;
  for (const headers of ownKeys()) {
    try {
      const res = await fetch(url, { headers: { ...headers, Prefer: "count=exact" } });
      if (res.ok) {
        rows = await res.json();
        // "0-59/60": the number after "/" is how many requests in Tech there really are (Supabase may cut a list short)
        total = Number((res.headers.get("content-range") ?? "").split("/")[1]);
        break;
      }
      await res.body?.cancel();
    } catch { /* the next key, or the error below */ }
  }
  if (!Array.isArray(rows)) return json({ error: "Could not read the requests. Try again." }, 502);

  // built field by field: a column or an item detail that is not listed here can never go out
  const requests = rows.map((r) => ({
    id: r.id,
    submission_id: r.submission_id, // the REQ number
    thread_id: r.thread_id, // the Discord thread
    department: r.department,
    status: r.status,
    items: (Array.isArray(r.items) ? r.items : []).map((it: Record<string, unknown> | null) => ({
      sku: it?.sku ?? null,
      item_name: it?.item_name ?? null,
      qty: it?.qty ?? null,
    })),
    notes: r.notes ?? null,
    ops_note: r.ops_note ?? null,
    created_at: r.created_at,
  }));
  // complete only when Supabase's own total matches what was read; no total given counts as not complete
  return json({ requests, complete: total === requests.length });
});
