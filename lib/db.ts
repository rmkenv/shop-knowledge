import { Pool } from "pg";

// Plain node-postgres pool. Works with Neon's pooled connection string (the one Vercel sets as DATABASE_URL).
const g = globalThis as unknown as { __pool?: Pool };
const pool = (g.__pool ??= new Pool({ connectionString: process.env.DATABASE_URL, max: 5, idleTimeoutMillis: 10_000 }));

export type Q = (strings: TemplateStringsArray, ...vals: any[]) => Promise<any[]>;
const tag = (c: { query: Pool["query"] }): Q => async (strings, ...vals) => {
  const text = strings.reduce((a, s, i) => a + s + (i < vals.length ? `$${i + 1}` : ""), "");
  return (await c.query(text, vals)).rows as any[];
};

// Runs everything inside one transaction as the restricted kc_app role with the org set, so
// Postgres row-level security hides and refuses every other org's rows, whatever the query says.
// Keep Claude calls OUTSIDE this callback so connections aren't held while waiting on a model.
export async function withOrg<T>(orgId: string, fn: (db: Q) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query("begin");
    await c.query("set local role kc_app");
    await c.query("select set_config('app.org_id', $1, true)", [orgId]);
    const out = await fn(tag(c as any));
    await c.query("commit");
    return out;
  } catch (e) {
    await c.query("rollback").catch(() => {});
    throw e;
  } finally { c.release(); }
}

// No tenant restriction. Only for the `orgs` table lookups in lib/tenant.ts. Never use for tenant data.
export const unscoped: Q = tag(pool as any);
