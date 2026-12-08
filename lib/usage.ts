import { withOrg, type Q } from "./db";
import { getOrg } from "./tenant";
import { HttpError } from "./api";

// Tokens per org per calendar month (UTC). Override per org: update orgs set settings = settings || '{"monthly_token_cap": 10000000}' where slug = '...';
const DEFAULT_CAP = Number(process.env.DEFAULT_MONTHLY_TOKEN_CAP ?? 3_000_000);

export async function assertUnderCap(orgId: string) {
  const org = await getOrg();
  const cap = Number(org?.settings?.monthly_token_cap ?? DEFAULT_CAP);
  const [{ t }] = await withOrg(orgId, (db) => db`select coalesce(sum(input_tokens + output_tokens), 0)::float8 t from usage where created_at >= date_trunc('month', now())`);
  if (t >= cap) throw new HttpError(429, "This workspace has reached its monthly AI limit. Contact your administrator to raise it.");
}

// Call inside the same withOrg transaction that saves the result.
export async function logUsage(db: Q, kind: string, model: string, r: { usage?: any }) {
  const u = r.usage ?? {};
  const input = (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0);
  await db`insert into usage (kind, model, input_tokens, output_tokens) values (${kind}, ${model}, ${input}, ${u.output_tokens ?? 0})`;
}
