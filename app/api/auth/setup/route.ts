import { withOrg } from "@/lib/db";
import { handle, HttpError } from "@/lib/api";
import { requireOrg } from "@/lib/tenant";
import { hashPassword, startSession } from "@/lib/auth";
import { timingSafeEqual } from "node:crypto";

// Creates an org's first supervisor. Only works while that org has no users, and needs the AUTH_SECRET value as a setup code.
// Customer orgs get their first supervisor from scripts/create-org.mjs instead, so customers never need the code.
export const POST = handle(async (req) => {
  const org = await requireOrg();
  const { name, password, code } = await req.json();
  const secret = process.env.AUTH_SECRET ?? "";
  const a = Buffer.from(String(code ?? "")), b = Buffer.from(secret);
  if (secret.length < 16) throw new HttpError(500, "AUTH_SECRET is not set (16+ characters).");
  if (a.length !== b.length || !timingSafeEqual(a, b)) throw new HttpError(403, "Setup code is wrong. Use the AUTH_SECRET value from Vercel.");
  if (!String(name ?? "").trim() || String(password ?? "").length < 10) throw new HttpError(400, "Enter a name and a password of at least 10 characters.");
  // Single statement so two people can't both claim the first account.
  const rows = await withOrg(org.id, (db) => db`insert into users (name, role, password_hash) select ${String(name).trim()}, 'supervisor', ${hashPassword(String(password))} where not exists (select 1 from users) returning id`);
  if (!rows.length) throw new HttpError(409, "Setup is already done. Sign in instead.");
  await startSession(Number(rows[0].id), org.id);
  return Response.json({ ok: true });
});
