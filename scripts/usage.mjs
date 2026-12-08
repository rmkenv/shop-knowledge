// Shows AI usage per organization for the current month.   DATABASE_URL=... npm run usage
import pg from "pg";
if (!process.env.DATABASE_URL) { console.error("Set DATABASE_URL first."); process.exit(1); }
const cap = Number(process.env.DEFAULT_MONTHLY_TOKEN_CAP ?? 3_000_000);
const c = new pg.Client({ connectionString: process.env.DATABASE_URL }); await c.connect();
const { rows } = await c.query(`select o.slug, o.status, coalesce((o.settings->>'monthly_token_cap')::float8, $1) cap,
  count(u.id)::int calls, coalesce(sum(u.input_tokens),0)::float8 input, coalesce(sum(u.output_tokens),0)::float8 output
  from orgs o left join usage u on u.org_id = o.id and u.created_at >= date_trunc('month', now()) group by o.id order by o.slug`, [cap]);
console.log("org".padEnd(20), "calls".padStart(6), "input".padStart(12), "output".padStart(10), "% of cap".padStart(9));
for (const r of rows) console.log((r.slug + (r.status !== "active" ? " (suspended)" : "")).padEnd(20), String(r.calls).padStart(6), r.input.toLocaleString().padStart(12), r.output.toLocaleString().padStart(10), (((r.input + r.output) / r.cap) * 100).toFixed(1).padStart(8) + "%");
await c.end();
